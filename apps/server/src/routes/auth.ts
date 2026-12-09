import { Hono, type Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { z } from 'zod'
import { signJwt, verifyJwt } from '@specgate/config'
import { and, eq, isNull, orgDomains, orgInvites, orgSso, organizations, projects } from '@specgate/db'
import { DomainError, EmailZ, PasswordZ, ForgotZ, MfaLoginZ, PasswordLoginZ, RegisterZ, ResetZ, type AuthConfigDTO } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { OAUTH_COOKIE, SESSION_COOKIE, type AppEnv } from '../context.js'
import { audit, reqMeta } from '../auth/audit.js'
import {
  completeMfa,
  confirmEmailChange,
  createUser,
  finishOAuthSignup,
  handleOAuth,
  issueMfaChallenge,
  needsMfa,
  newDeviceCheck,
  passwordLogin,
  peekToken,
  requestPasswordReset,
  resetPassword,
  sendVerifyEmail,
  startOAuthSignup,
  userByEmail,
  verifyEmail,
} from '../auth/accounts.js'
import { clearSessionCookie, createSession, resolveSession, revokeSessions, setSessionCookie } from '../auth/sessions.js'
import { getProvider, newVerifier, pkceChallenge, socialProviders } from '../auth/providers.js'
import { randomToken, sha256 } from '../auth/crypto.js'
import { rateLimit } from '../auth/ratelimit.js'
import { safeNext, sessionView, toSessionUser } from '../auth/view.js'
import { acceptInvite, inviteInfo } from '../services/members.js'
import { emailDomain, ssoEnforcement } from '../services/orgs.js'
import type { users } from '@specgate/db'

type User = typeof users.$inferSelect

export function authRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const current = (c: Context) => resolveSession(deps, getCookie(c, SESSION_COOKIE))

  /** 登录成功：建会话、写 cookie、审计、新设备提醒 */
  const establish = (c: Context, user: User, method: string) => {
    const meta = reqMeta(c)
    newDeviceCheck(deps, user, meta)
    const s = createSession(deps, user.id, method, meta)
    setSessionCookie(deps, c, s)
    audit(deps, { action: 'auth.login', actorId: user.id, target: user.id, data: { method }, meta })
    return s
  }

  r.get('/config', (c) =>
    c.json({
      providers: socialProviders(deps).map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
      allowSignup: deps.env.ALLOW_SIGNUP,
      requireEmailVerification: deps.env.REQUIRE_EMAIL_VERIFICATION,
      devTools: deps.env.AUTH_DEV_TOOLS && deps.env.NODE_ENV !== 'production',
    } satisfies AuthConfigDTO),
  )

  r.get('/session', (c) => c.json(sessionView(deps, current(c))))

  /* ---------- 注册 / 密码登录 ---------- */

  r.post('/register', async (c) => {
    const meta = reqMeta(c)
    if (!rateLimit(`register:${meta.ip}`, 10, 3600_000).ok) throw new DomainError('RATE_LIMITED', '注册过于频繁，请稍后再试')
    const body = RegisterZ.parse(await c.req.json())
    // 通过组织邀请注册：邀请邮件证明了邮箱归属
    const inv = body.inviteToken ? deps.db.select().from(orgInvites).where(eq(orgInvites.tokenHash, sha256(body.inviteToken))).get() : undefined
    const invited = Boolean(inv && !inv.acceptedAt && !inv.revokedAt && inv.expiresAt > deps.clock() && inv.email === body.email)
    if (!deps.env.ALLOW_SIGNUP && !invited) throw new DomainError('FORBIDDEN', '当前未开放注册，请联系管理员邀请')
    const sso = ssoEnforcement(deps, body.email)
    if (sso) throw new DomainError('FORBIDDEN', `${sso.orgName} 要求使用企业 SSO 登录`, { reason: 'sso_required', orgId: sso.orgId })
    const verified = invited || !deps.env.REQUIRE_EMAIL_VERIFICATION
    const u = createUser(deps, { email: body.email, name: body.name, password: body.password, verified }, meta, 'password')
    if (!verified) sendVerifyEmail(deps, u)
    establish(c, u, 'password')
    return c.json({ user: toSessionUser(u), needsEmailVerification: !verified }, 201)
  })

  r.post('/login', async (c) => {
    const body = PasswordLoginZ.extend({ next: z.string().optional() }).parse(await c.req.json())
    const { user, method } = passwordLogin(deps, body.email, body.password, reqMeta(c))
    if (needsMfa(user)) return c.json({ mfa: { challenge: issueMfaChallenge(deps, user, method, safeNext(body.next)) } })
    establish(c, user, method)
    return c.json({ user: toSessionUser(user) })
  })

  r.post('/login/mfa', async (c) => {
    const meta = reqMeta(c)
    if (!rateLimit(`mfa:${meta.ip}`, 30, 15 * 60_000).ok) throw new DomainError('RATE_LIMITED', '尝试次数过多，请稍后再试')
    const body = MfaLoginZ.parse(await c.req.json())
    const { user, method, next } = completeMfa(deps, body.challenge, body.code, meta)
    establish(c, user, method)
    return c.json({ user: toSessionUser(user), next })
  })

  r.post('/logout', (c) => {
    const s = current(c)
    if (s) {
      revokeSessions(deps, s.user.id, { only: s.sessionId })
      audit(deps, { action: 'auth.logout', actorId: s.user.id, target: s.user.id, meta: reqMeta(c) })
    }
    clearSessionCookie(c)
    return c.json({ ok: true })
  })

  /* ---------- 邮箱与密码找回 ---------- */

  r.post('/verify-email', async (c) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(await c.req.json())
    const u = verifyEmail(deps, token, reqMeta(c))
    return c.json({ user: toSessionUser(u) })
  })
  r.post('/email-change/confirm', async (c) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(await c.req.json())
    const u = confirmEmailChange(deps, token, reqMeta(c))
    return c.json({ user: toSessionUser(u) })
  })
  r.post('/forgot', async (c) => {
    const { email } = ForgotZ.parse(await c.req.json())
    requestPasswordReset(deps, email, reqMeta(c))
    return c.json({ ok: true })
  })
  r.get('/reset/:token', (c) => c.json({ valid: Boolean(peekToken(deps, 'password_reset', c.req.param('token'))) }))
  r.post('/reset', async (c) => {
    const body = ResetZ.parse(await c.req.json())
    const u = resetPassword(deps, body.token, body.password, reqMeta(c))
    return c.json({ ok: true, email: u.email })
  })

  /* ---------- 企业 SSO ---------- */

  r.post('/sso/lookup', async (c) => {
    const { email } = z.object({ email: EmailZ }).parse(await c.req.json())
    const d = deps.db.select().from(orgDomains).where(eq(orgDomains.domain, emailDomain(email))).get()
    const sso = d?.verifiedAt ? deps.db.select().from(orgSso).where(eq(orgSso.orgId, d.orgId)).get() : undefined
    const org = sso?.enabled ? deps.db.select().from(organizations).where(eq(organizations.id, d!.orgId)).get() : undefined
    if (!org || org.deletedAt) return c.json({ sso: null })
    return c.json({ sso: { orgName: org.name, provider: `sso:${org.id}`, enforced: sso!.enforced } })
  })

  /* ---------- 第三方登录（OAuth 2.0 + PKCE） ---------- */

  const redirectUri = (provider: string) => `${deps.env.PUBLIC_URL.replace(/\/$/, '')}/api/auth/oauth/${encodeURIComponent(provider)}/callback`
  const back = (c: Context, path: string, params: Record<string, string>) => c.redirect(`${path}?${new URLSearchParams(params)}`)

  r.get('/oauth/:provider/start', async (c) => {
    const meta = reqMeta(c)
    if (!rateLimit(`oauth:${meta.ip}`, 60, 15 * 60_000).ok) throw new DomainError('RATE_LIMITED', '尝试次数过多，请稍后再试')
    const providerId = c.req.param('provider')
    const p = getProvider(deps, providerId)
    const intent = c.req.query('intent') === 'link' ? 'link' : 'login'
    const s = current(c)
    if (intent === 'link' && !s) return back(c, '/login', { error: 'session', message: '请先登录' })
    const state = randomToken(24)
    const verifier = newVerifier()
    const box = signJwt({ state, verifier, provider: providerId, intent, next: safeNext(c.req.query('next')), uid: s?.user.id ?? null }, deps.env.APP_SECRET, 600)
    setCookie(c, OAUTH_COOKIE, box, { httpOnly: true, sameSite: 'Lax', secure: deps.env.NODE_ENV === 'production', path: '/api/auth/oauth', maxAge: 600 })
    return c.redirect(await p.authorizeUrl({ state, redirectUri: redirectUri(providerId), codeChallenge: pkceChallenge(verifier) }))
  })

  r.get('/oauth/:provider/callback', async (c) => {
    const providerId = c.req.param('provider')
    const box = verifyJwt<{ state: string; verifier: string; provider: string; intent: 'login' | 'link'; next: string | null; uid: string | null }>(getCookie(c, OAUTH_COOKIE) ?? '', deps.env.APP_SECRET)
    deleteCookie(c, OAUTH_COOKIE, { path: '/api/auth/oauth' })
    const errPage = box?.intent === 'link' ? '/settings/security' : '/login'
    if (c.req.query('error')) return back(c, errPage, { error: 'denied', message: '已取消授权' })
    if (!box || box.provider !== providerId || box.state !== c.req.query('state')) return back(c, errPage, { error: 'state', message: '登录状态已失效，请重试' })
    const code = c.req.query('code') ?? c.req.query('authCode')
    if (!code) return back(c, errPage, { error: 'code', message: '缺少授权码' })
    const meta = reqMeta(c)
    try {
      const p = getProvider(deps, providerId)
      const profile = await p.exchange({ code, redirectUri: redirectUri(providerId), codeVerifier: box.verifier })
      // 绑定时必须仍是发起绑定的同一会话
      const s = current(c)
      if (box.intent === 'link' && s?.user.id !== box.uid) return back(c, errPage, { error: 'session', message: '会话已变化，请重新绑定' })
      const res = handleOAuth(deps, providerId, profile, { intent: box.intent, linkUserId: box.uid, orgId: p.orgId ?? null }, meta)
      if (res.kind === 'error') return back(c, errPage, { error: res.code, message: res.message })
      if (res.kind === 'linked') return back(c, '/settings/security', { linked: providerId })
      if (res.kind === 'signup') return back(c, '/signup/complete', { token: res.token })
      if (needsMfa(res.user)) return back(c, '/login/mfa', { challenge: issueMfaChallenge(deps, res.user, res.kind === 'login' ? res.method : providerId, box.next) })
      establish(c, res.user, res.method)
      return c.redirect(box.next ?? '/app')
    } catch (e) {
      deps.log.warn(`[oauth] ${providerId} callback failed`, (e as Error).message)
      return back(c, errPage, { error: 'provider', message: e instanceof DomainError ? e.message : '第三方登录失败，请稍后重试' })
    }
  })

  /** 第三方账号缺少可信邮箱时补全 */
  r.get('/oauth-signup/:token', (c) => {
    const t = peekToken(deps, 'oauth_signup', c.req.param('token'))
    if (!t) throw new DomainError('NOT_FOUND', '注册已过期，请重新使用第三方登录')
    const d = t.data as { provider: string; profile: { name: string | null; email: string | null } }
    return c.json({ provider: d.provider, providerName: getProvider(deps, d.provider).name, name: d.profile.name, email: d.profile.email })
  })
  r.post('/oauth-signup', async (c) => {
    const body = z.object({ token: z.string(), email: EmailZ, name: z.string().trim().min(1).max(20) }).parse(await c.req.json())
    startOAuthSignup(deps, body.token, body)
    return c.json({ ok: true })
  })
  r.post('/oauth-signup/confirm', async (c) => {
    const { token } = z.object({ token: z.string() }).parse(await c.req.json())
    const { user, method } = finishOAuthSignup(deps, token, reqMeta(c))
    establish(c, user, method)
    return c.json({ user: toSessionUser(user) })
  })

  /* ---------- 邀请（未登录也可查看） ---------- */

  r.get('/invite/:token', (c) => c.json(inviteInfo(deps, c.req.param('token'))))
  r.post('/accept-invite', async (c) => {
    const body = z.object({ token: z.string(), name: z.string().optional(), password: z.string().optional() }).parse(await c.req.json())
    const info = inviteInfo(deps, body.token)
    const s = current(c)
    // 已有账号必须已登录为同一用户，不能凭邀请链接登录别人的账号
    if (!info.needsPassword && s?.user.email !== info.email) throw new DomainError('UNAUTHORIZED', '请先登录该邮箱对应的账号', { reason: 'login_required', email: info.email })
    if (info.needsPassword && body.password) PasswordZ.parse(body.password)
    const { user: u, projectId, created } = acceptInvite(deps, body.token, body, reqMeta(c))
    if (created) establish(c, u, 'invite')
    return c.json({ user: toSessionUser(u), projectId })
  })

  r.get('/org-invite/:token', (c) => {
    const inv = deps.db.select().from(orgInvites).where(eq(orgInvites.tokenHash, sha256(c.req.param('token')))).get()
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < deps.clock()) throw new DomainError('NOT_FOUND', '邀请不存在或已失效')
    const org = deps.db.select().from(organizations).where(and(eq(organizations.id, inv.orgId), isNull(organizations.deletedAt))).get()
    if (!org) throw new DomainError('NOT_FOUND', '组织已不存在')
    const inviter = deps.db.$client.prepare('SELECT name FROM users WHERE id = ?').pluck().get(inv.invitedBy) as string | undefined
    const projectNames = inv.projectIds.length ? deps.db.select({ name: projects.name, id: projects.id }).from(projects).all().filter((p) => inv.projectIds.includes(p.id)).map((p) => p.name) : []
    return c.json({ email: inv.email, role: inv.role, org: { id: org.id, name: org.name, logoColor: org.logoColor }, inviter: inviter ?? null, projects: projectNames, hasAccount: Boolean(userByEmail(deps, inv.email)) })
  })

  return r
}
