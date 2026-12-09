import { and, eq, identities, isNull, recoveryCodes, sessions, users, verificationTokens, hashPassword, verifyPassword } from '@specgate/db'
import { DomainError, initials } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { audit, type ReqMeta } from './audit.js'
import { decrypt, encrypt, newTotpSecret, randomToken, recoveryCode, sha256, verifyTotp } from './crypto.js'
import { sendMail } from './mailer.js'
import { rateLimit } from './ratelimit.js'
import { revokeSessions } from './sessions.js'
import { notify } from '../services/notify.js'
import { addOrgMember, autoJoinByDomain, ssoEnforcement } from '../services/orgs.js'
import type { OAuthProfile } from './providers.js'

type User = typeof users.$inferSelect
type Purpose = (typeof verificationTokens.$inferSelect)['purpose']

const TTL: Record<Purpose, number> = {
  email_verify: 48 * 3600_000,
  password_reset: 30 * 60_000,
  email_change: 24 * 3600_000,
  mfa_challenge: 5 * 60_000,
  oauth_signup: 30 * 60_000,
}

export const userById = (deps: Deps, id: string) => deps.db.select().from(users).where(eq(users.id, id)).get()
export const userByEmail = (deps: Deps, email: string) => deps.db.select().from(users).where(eq(users.email, email.toLowerCase())).get()

/* ---------- 一次性令牌 ---------- */

export function issueToken(deps: Deps, purpose: Purpose, userId: string | null, data: Record<string, unknown> = {}) {
  const raw = randomToken(32)
  // 同一用途同时只保留最新一个
  if (userId && purpose !== 'mfa_challenge') deps.db.delete(verificationTokens).where(and(eq(verificationTokens.userId, userId), eq(verificationTokens.purpose, purpose), isNull(verificationTokens.usedAt))).run()
  deps.db.insert(verificationTokens).values({ id: randomToken(9), userId, purpose, tokenHash: sha256(raw), data, expiresAt: deps.clock() + TTL[purpose], createdAt: deps.clock() }).run()
  return raw
}

export function peekToken(deps: Deps, purpose: Purpose, raw: string) {
  const t = deps.db.select().from(verificationTokens).where(eq(verificationTokens.tokenHash, sha256(raw))).get()
  if (!t || t.purpose !== purpose || t.usedAt || t.expiresAt < deps.clock() || t.attempts >= 5) return null
  return t
}

export function consumeToken(deps: Deps, purpose: Purpose, raw: string, invalid = '链接无效或已过期') {
  const t = peekToken(deps, purpose, raw)
  if (!t) throw new DomainError('VALIDATION', invalid)
  deps.db.update(verificationTokens).set({ usedAt: deps.clock() }).where(eq(verificationTokens.id, t.id)).run()
  return t
}

/* ---------- 注册与邮箱 ---------- */

export function createUser(deps: Deps, input: { email: string; name: string; password: string | null; verified: boolean; avatarUrl?: string | null }, meta: ReqMeta | null, via: string) {
  const email = input.email.toLowerCase()
  if (userByEmail(deps, email)) throw new DomainError('CONFLICT', '该邮箱已注册，请直接登录')
  const id = randomToken(9)
  const now = deps.clock()
  deps.db
    .insert(users)
    .values({ id, email, name: input.name.slice(0, 20), initials: initials(input.name), passwordHash: input.password ? hashPassword(input.password) : '', avatarUrl: input.avatarUrl ?? null, emailVerifiedAt: input.verified ? now : null, createdAt: now })
    .run()
  audit(deps, { action: 'user.registered', actorId: id, target: id, targetName: input.name, data: { via }, meta })
  if (input.verified) autoJoinByDomain(deps, id, email, meta)
  return userById(deps, id)!
}

export function sendVerifyEmail(deps: Deps, user: User, next?: string) {
  if (!rateLimit(`verify:${user.id}`, 5, 3600_000).ok) throw new DomainError('RATE_LIMITED', '发送过于频繁，请稍后再试')
  const t = issueToken(deps, 'email_verify', user.id, { email: user.email })
  const url = `${deps.env.PUBLIC_URL}/verify-email?token=${t}${next ? `&next=${encodeURIComponent(next)}` : ''}`
  sendMail(deps, { to: user.email, subject: '验证你的 SpecGate 邮箱', lines: [`${user.name}，你好：`, '请点击下方按钮验证邮箱地址，链接 48 小时内有效。'], action: { label: '验证邮箱', url }, footer: '如果不是你本人注册，请忽略此邮件。' })
}

export function verifyEmail(deps: Deps, raw: string, meta: ReqMeta) {
  const t = consumeToken(deps, 'email_verify', raw)
  const u = userById(deps, t.userId!)
  if (!u || u.email !== (t.data as { email: string }).email) throw new DomainError('VALIDATION', '链接已失效，请重新发送')
  if (!u.emailVerifiedAt) {
    deps.db.update(users).set({ emailVerifiedAt: deps.clock() }).where(eq(users.id, u.id)).run()
    audit(deps, { action: 'user.email_verified', actorId: u.id, target: u.id, meta })
    autoJoinByDomain(deps, u.id, u.email, meta)
  }
  return userById(deps, u.id)!
}

export function requestEmailChange(deps: Deps, user: User, newEmail: string) {
  const email = newEmail.toLowerCase()
  if (email === user.email) throw new DomainError('VALIDATION', '与当前邮箱相同')
  if (userByEmail(deps, email)) throw new DomainError('CONFLICT', '该邮箱已被其他账号使用')
  if (!rateLimit(`email-change:${user.id}`, 5, 3600_000).ok) throw new DomainError('RATE_LIMITED', '操作过于频繁，请稍后再试')
  const t = issueToken(deps, 'email_change', user.id, { email })
  sendMail(deps, { to: email, subject: '确认更换 SpecGate 登录邮箱', lines: [`${user.name}，你好：`, `你正在把登录邮箱从 ${user.email} 更换为 ${email}，点击下方按钮确认。`], action: { label: '确认更换', url: `${deps.env.PUBLIC_URL}/verify-email?change=1&token=${t}` }, footer: '如果不是你本人操作，请忽略此邮件。' })
  sendMail(deps, { to: user.email, subject: '有人申请更换你的登录邮箱', lines: [`${user.name}，你好：`, `有人申请把你的登录邮箱更换为 ${email}。如果不是你本人操作，请立即修改密码并检查已登录设备。`] })
}

export function confirmEmailChange(deps: Deps, raw: string, meta: ReqMeta) {
  const t = consumeToken(deps, 'email_change', raw)
  const email = (t.data as { email: string }).email
  if (userByEmail(deps, email)) throw new DomainError('CONFLICT', '该邮箱已被其他账号使用')
  const u = userById(deps, t.userId!)!
  deps.db.update(users).set({ email, emailVerifiedAt: deps.clock(), updatedAt: deps.clock() }).where(eq(users.id, u.id)).run()
  audit(deps, { action: 'user.email_changed', actorId: u.id, target: u.id, data: { from: u.email, to: email }, meta })
  notify(deps, [u.id], { type: 'security', title: '登录邮箱已更换', body: `${u.email} → ${email}`, link: '/settings/security' })
  autoJoinByDomain(deps, u.id, email, meta)
  return userById(deps, u.id)!
}

/* ---------- 密码 ---------- */

export function requestPasswordReset(deps: Deps, email: string, meta: ReqMeta) {
  if (!rateLimit(`reset:ip:${meta.ip}`, 20, 3600_000).ok || !rateLimit(`reset:${email}`, 3, 3600_000).ok) throw new DomainError('RATE_LIMITED', '操作过于频繁，请稍后再试')
  const u = userByEmail(deps, email)
  // 不论邮箱是否存在都返回成功，避免枚举账号
  if (!u || u.status !== 'active') return
  const t = issueToken(deps, 'password_reset', u.id)
  sendMail(deps, {
    to: u.email,
    subject: u.passwordHash ? '重置 SpecGate 密码' : '为 SpecGate 账号设置密码',
    lines: [`${u.name}，你好：`, '我们收到了重置密码的请求，链接 30 分钟内有效。重置后所有设备会退出登录。', `请求来源 IP：${meta.ip || '未知'}`],
    action: { label: u.passwordHash ? '重置密码' : '设置密码', url: `${deps.env.PUBLIC_URL}/reset-password?token=${t}` },
    footer: '如果不是你本人操作，请忽略此邮件，你的密码不会被修改。',
  })
}

export function resetPassword(deps: Deps, raw: string, password: string, meta: ReqMeta) {
  const t = consumeToken(deps, 'password_reset', raw)
  const u = userById(deps, t.userId!)!
  // 能收到邮件即证明拥有邮箱
  deps.db.update(users).set({ passwordHash: hashPassword(password), emailVerifiedAt: u.emailVerifiedAt ?? deps.clock(), updatedAt: deps.clock() }).where(eq(users.id, u.id)).run()
  revokeSessions(deps, u.id)
  audit(deps, { action: 'user.password_reset', actorId: u.id, target: u.id, meta })
  notify(deps, [u.id], { type: 'security', title: '你的密码已重置', body: '所有设备已退出登录。', link: '/settings/security' })
  return userById(deps, u.id)!
}

export function changePassword(deps: Deps, user: User, current: string | undefined, next: string, keepSession: string | null, meta: ReqMeta) {
  if (user.passwordHash && !verifyPassword(current ?? '', user.passwordHash)) throw new DomainError('VALIDATION', '当前密码不正确')
  deps.db.update(users).set({ passwordHash: hashPassword(next), updatedAt: deps.clock() }).where(eq(users.id, user.id)).run()
  revokeSessions(deps, user.id, keepSession ? { except: keepSession } : {})
  audit(deps, { action: 'user.password_changed', actorId: user.id, target: user.id, meta })
  notify(deps, [user.id], { type: 'security', title: user.passwordHash ? '你的密码已修改' : '你已设置登录密码', body: '其他设备已退出登录。', link: '/settings/security' })
}

/** 敏感操作前的再次确认：有密码验密码，开启了两步验证也可用验证码 */
export function assertReauth(deps: Deps, user: User, proof: { password?: string | undefined; code?: string | undefined }, sessionCreatedAt?: number) {
  if (proof.password && user.passwordHash && verifyPassword(proof.password, user.passwordHash)) return
  if (proof.code && user.totpEnabledAt && checkTotp(deps, user, proof.code)) return
  // 纯第三方登录且未开启两步验证：要求会话在 10 分钟内建立
  if (!user.passwordHash && !user.totpEnabledAt && sessionCreatedAt && deps.clock() - sessionCreatedAt < 10 * 60_000) return
  if (!user.passwordHash && !user.totpEnabledAt) throw new DomainError('FORBIDDEN', '请重新登录后再执行此操作', { reason: 'reauth' })
  throw new DomainError('VALIDATION', user.passwordHash ? '密码不正确' : '验证码不正确')
}

/* ---------- 两步验证 ---------- */

const lastCounter = new Map<string, number>()
export function checkTotp(deps: Deps, user: User, code: string): boolean {
  if (!user.totpSecret) return false
  const c = verifyTotp(decrypt(deps.env.APP_SECRET, user.totpSecret), code, deps.clock())
  if (c === null || (lastCounter.get(user.id) ?? -1) >= c) return false
  lastCounter.set(user.id, c)
  return true
}

export function beginTotp(deps: Deps, user: User) {
  if (user.totpEnabledAt) throw new DomainError('CONFLICT', '已开启两步验证')
  const secret = newTotpSecret()
  deps.db.update(users).set({ totpSecret: encrypt(deps.env.APP_SECRET, secret) }).where(eq(users.id, user.id)).run()
  const label = encodeURIComponent(`SpecGate:${user.email}`)
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=SpecGate&algorithm=SHA1&digits=6&period=30` }
}

function newRecoveryCodes(deps: Deps, userId: string) {
  deps.db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run()
  const codes = Array.from({ length: 10 }, recoveryCode)
  for (const c of codes) deps.db.insert(recoveryCodes).values({ userId, codeHash: sha256(c) }).run()
  return codes
}

export function confirmTotp(deps: Deps, user: User, code: string, meta: ReqMeta) {
  if (user.totpEnabledAt) throw new DomainError('CONFLICT', '已开启两步验证')
  if (!checkTotp(deps, user, code)) throw new DomainError('VALIDATION', '验证码不正确，请确认手机时间准确')
  deps.db.update(users).set({ totpEnabledAt: deps.clock() }).where(eq(users.id, user.id)).run()
  const codes = newRecoveryCodes(deps, user.id)
  audit(deps, { action: 'user.mfa_enabled', actorId: user.id, target: user.id, meta })
  notify(deps, [user.id], { type: 'security', title: '已开启两步验证', link: '/settings/security' })
  return codes
}

export function disableTotp(deps: Deps, user: User, meta: ReqMeta) {
  deps.db.update(users).set({ totpSecret: null, totpEnabledAt: null }).where(eq(users.id, user.id)).run()
  deps.db.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id)).run()
  audit(deps, { action: 'user.mfa_disabled', actorId: user.id, target: user.id, meta })
  notify(deps, [user.id], { type: 'security', title: '已关闭两步验证', body: '如果不是你本人操作，请立即修改密码。', link: '/settings/security' })
}

export function regenerateRecovery(deps: Deps, user: User, meta: ReqMeta) {
  if (!user.totpEnabledAt) throw new DomainError('VALIDATION', '尚未开启两步验证')
  audit(deps, { action: 'user.recovery_regenerated', actorId: user.id, target: user.id, meta })
  return newRecoveryCodes(deps, user.id)
}

export function recoveryLeft(deps: Deps, userId: string) {
  return deps.db.select().from(recoveryCodes).where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt))).all().length
}

/* ---------- 登录 ---------- */

export interface LoginOutcome {
  user: User
  method: string
}

/** 密码登录：IP 与账号双重限流，连续失败 10 次锁定 15 分钟 */
export function passwordLogin(deps: Deps, email: string, password: string, meta: ReqMeta): LoginOutcome {
  const ipLimit = rateLimit(`login:ip:${meta.ip}`, 60, 15 * 60_000)
  if (!ipLimit.ok) throw new DomainError('RATE_LIMITED', `尝试次数过多，请 ${Math.ceil(ipLimit.retryAfter / 60)} 分钟后再试`)
  const u = userByEmail(deps, email)
  const lockKey = `login:fail:${email}`
  const failures = failCount(lockKey, deps.clock())
  if (failures >= 10) throw new DomainError('RATE_LIMITED', '该账号登录失败次数过多，已临时锁定 15 分钟')
  if (!u || !u.passwordHash || !verifyPassword(password, u.passwordHash)) {
    const n = recordFail(lockKey, deps.clock())
    audit(deps, { action: 'auth.login_failed', actorId: u?.id ?? null, target: u?.id ?? null, data: { email }, meta })
    if (n === 10 && u) {
      audit(deps, { action: 'auth.locked', actorId: u.id, target: u.id, meta })
      notify(deps, [u.id], { type: 'security', title: '账号因多次登录失败被临时锁定', body: `来源 IP：${meta.ip || '未知'}。如果不是你本人操作，建议开启两步验证。`, link: '/settings/security' })
    }
    if (u && !u.passwordHash) throw new DomainError('UNAUTHORIZED', '该账号未设置密码，请使用第三方登录，或通过「忘记密码」设置')
    throw new DomainError('UNAUTHORIZED', '邮箱或密码错误')
  }
  if (u.status !== 'active') throw new DomainError('FORBIDDEN', '账号已停用，请联系管理员')
  const sso = ssoEnforcement(deps, u.email, u.id)
  if (sso) throw new DomainError('FORBIDDEN', `${sso.orgName} 要求使用企业 SSO 登录`, { reason: 'sso_required', orgId: sso.orgId })
  if (failures) clearFails(lockKey)
  return { user: u, method: 'password' }
}

const fails = new Map<string, number[]>()
const failCount = (k: string, now: number) => (fails.get(k) ?? []).filter((t) => t > now - 15 * 60_000).length
const recordFail = (k: string, now: number) => {
  const arr = (fails.get(k) ?? []).filter((t) => t > now - 15 * 60_000)
  arr.push(now)
  fails.set(k, arr)
  return arr.length
}
const clearFails = (k: string) => fails.delete(k)
export const resetLoginFailures = () => fails.clear()

export function needsMfa(user: User) {
  return Boolean(user.totpEnabledAt)
}

export function issueMfaChallenge(deps: Deps, user: User, method: string, next?: string | null) {
  return issueToken(deps, 'mfa_challenge', user.id, { method, next: next ?? null })
}

export function completeMfa(deps: Deps, raw: string, code: string, meta: ReqMeta): LoginOutcome & { next: string | null } {
  const t = peekToken(deps, 'mfa_challenge', raw)
  if (!t) throw new DomainError('VALIDATION', '验证已过期，请重新登录', { reason: 'expired' })
  const u = userById(deps, t.userId!)!
  const clean = code.trim().toLowerCase()
  let ok = false
  if (/^\d{6}$/.test(clean)) ok = checkTotp(deps, u, clean)
  else {
    const rc = deps.db.select().from(recoveryCodes).where(and(eq(recoveryCodes.userId, u.id), eq(recoveryCodes.codeHash, sha256(clean)), isNull(recoveryCodes.usedAt))).get()
    if (rc) {
      deps.db.update(recoveryCodes).set({ usedAt: deps.clock() }).where(eq(recoveryCodes.id, rc.id)).run()
      ok = true
      notify(deps, [u.id], { type: 'security', title: '使用了一个恢复码登录', body: `剩余 ${recoveryLeft(deps, u.id)} 个恢复码。`, link: '/settings/security' })
    }
  }
  if (!ok) {
    deps.db.update(verificationTokens).set({ attempts: t.attempts + 1 }).where(eq(verificationTokens.id, t.id)).run()
    audit(deps, { action: 'auth.mfa_failed', actorId: u.id, target: u.id, meta })
    throw new DomainError('VALIDATION', t.attempts + 1 >= 5 ? '错误次数过多，请重新登录' : '验证码不正确')
  }
  deps.db.update(verificationTokens).set({ usedAt: deps.clock() }).where(eq(verificationTokens.id, t.id)).run()
  const d = t.data as { method: string; next: string | null }
  return { user: u, method: d.method, next: d.next }
}

/** 新设备登录提醒：同一 UA 首次出现时通知 */
export function newDeviceCheck(deps: Deps, user: User, meta: ReqMeta) {
  const seen = deps.db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, user.id), eq(sessions.userAgent, meta.ua))).get()
  const any = deps.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, user.id)).get()
  if (!seen && any) notify(deps, [user.id], { type: 'security', title: '新设备登录', body: `${describeUa(meta.ua)} · IP ${meta.ip || '未知'}。如果不是你本人，请立即在「设备与会话」中注销并修改密码。`, link: '/settings/security' })
}

export function describeUa(ua: string) {
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '未知系统'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl|node|undici/i.test(ua) ? 'API 客户端' : '浏览器'
  return `${br} · ${os}`
}

/* ---------- 第三方登录 ---------- */

export type OAuthResult =
  | { kind: 'login'; user: User; method: string }
  | { kind: 'linked'; user: User }
  | { kind: 'signup'; token: string }
  | { kind: 'error'; code: string; message: string }

export function handleOAuth(deps: Deps, providerId: string, profile: OAuthProfile, ctx: { intent: 'login' | 'link'; linkUserId?: string | null; orgId?: string | null }, meta: ReqMeta): OAuthResult {
  const now = deps.clock()
  const existing = deps.db.select().from(identities).where(and(eq(identities.provider, providerId), eq(identities.subject, profile.subject))).get()
  const touch = (identityId: string) => deps.db.update(identities).set({ lastUsedAt: now, email: profile.email, name: profile.name, avatarUrl: profile.avatarUrl }).where(eq(identities.id, identityId)).run()
  const link = (userId: string) => {
    deps.db.insert(identities).values({ id: randomToken(9), userId, provider: providerId, subject: profile.subject, email: profile.email, name: profile.name, avatarUrl: profile.avatarUrl, profile: profile.raw, createdAt: now, lastUsedAt: now }).run()
    audit(deps, { action: 'user.identity_linked', actorId: userId, target: userId, data: { provider: providerId, email: profile.email }, meta })
  }

  if (ctx.intent === 'link') {
    if (!ctx.linkUserId) return { kind: 'error', code: 'session', message: '请先登录' }
    if (existing && existing.userId !== ctx.linkUserId) return { kind: 'error', code: 'identity_taken', message: '该第三方账号已绑定其他 SpecGate 账号' }
    if (deps.db.select().from(identities).where(and(eq(identities.userId, ctx.linkUserId), eq(identities.provider, providerId))).get() && !existing) return { kind: 'error', code: 'provider_linked', message: '已绑定过该登录方式，请先解绑' }
    if (!existing) {
      link(ctx.linkUserId)
      notify(deps, [ctx.linkUserId], { type: 'security', title: `已绑定 ${profile.name ?? providerId} 登录`, link: '/settings/security' })
    } else touch(existing.id)
    return { kind: 'linked', user: userById(deps, ctx.linkUserId)! }
  }

  if (existing) {
    touch(existing.id)
    const u = userById(deps, existing.userId)!
    if (u.status !== 'active') return { kind: 'error', code: 'disabled', message: '账号已停用' }
    const sso = ssoEnforcement(deps, u.email, u.id)
    if (sso && providerId !== `sso:${sso.orgId}`) return { kind: 'error', code: 'sso_required', message: `${sso.orgName} 要求使用企业 SSO 登录` }
    if (ctx.orgId) joinViaSso(deps, ctx.orgId, u, meta)
    return { kind: 'login', user: u, method: providerId }
  }

  // 自动关联：仅当提供方保证邮箱已验证且本地账号邮箱也已验证
  if (profile.email) {
    const local = userByEmail(deps, profile.email)
    if (local) {
      if (!profile.emailVerified || !local.emailVerifiedAt)
        return { kind: 'error', code: 'account_exists', message: `${profile.email} 已注册。请先用原方式登录，再在「账号设置 → 安全」中绑定` }
      const sso = ssoEnforcement(deps, local.email, local.id)
      if (sso && providerId !== `sso:${sso.orgId}`) return { kind: 'error', code: 'sso_required', message: `${sso.orgName} 要求使用企业 SSO 登录` }
      link(local.id)
      if (ctx.orgId) joinViaSso(deps, ctx.orgId, local, meta)
      return { kind: 'login', user: local, method: providerId }
    }
  }

  const ssoSignup = Boolean(ctx.orgId)
  if (!deps.env.ALLOW_SIGNUP && !ssoSignup) return { kind: 'error', code: 'signup_disabled', message: '当前未开放注册，请联系管理员邀请' }
  if (profile.email && profile.emailVerified) {
    const sso = ssoEnforcement(deps, profile.email)
    if (sso && providerId !== `sso:${sso.orgId}`) return { kind: 'error', code: 'sso_required', message: `${sso.orgName} 要求使用企业 SSO 登录` }
    const u = createUser(deps, { email: profile.email, name: profile.name ?? profile.email.split('@')[0]!, password: null, verified: true, avatarUrl: profile.avatarUrl }, meta, providerId)
    link(u.id)
    if (ctx.orgId) joinViaSso(deps, ctx.orgId, u, meta)
    return { kind: 'login', user: u, method: providerId }
  }
  // 没有可信邮箱：先补全邮箱，验证后才创建账号
  const token = issueToken(deps, 'oauth_signup', null, { provider: providerId, profile, orgId: ctx.orgId ?? null })
  return { kind: 'signup', token }
}

function joinViaSso(deps: Deps, orgId: string, user: User, meta: ReqMeta) {
  const jit = deps.db.$client.prepare('SELECT jit_provisioning FROM org_sso WHERE org_id = ?').pluck().get(orgId) as number | undefined
  if (jit) addOrgMember(deps, orgId, user.id, 'member', 'sso', null, meta)
}

/** 第三方账号没有可信邮箱时：用户填写邮箱 → 发验证邮件 → 点击后创建账号并绑定 */
export function startOAuthSignup(deps: Deps, raw: string, input: { email: string; name: string }) {
  const t = peekToken(deps, 'oauth_signup', raw)
  if (!t) throw new DomainError('VALIDATION', '注册已过期，请重新使用第三方登录')
  if (userByEmail(deps, input.email)) throw new DomainError('CONFLICT', '该邮箱已注册，请先用原方式登录后在设置中绑定')
  if (!rateLimit(`oauth-signup:${t.id}`, 3, 3600_000).ok) throw new DomainError('RATE_LIMITED', '发送过于频繁，请稍后再试')
  const confirm = issueToken(deps, 'oauth_signup', null, { ...(t.data as object), email: input.email.toLowerCase(), name: input.name, confirm: true })
  sendMail(deps, { to: input.email, subject: '完成 SpecGate 注册', lines: [`${input.name}，你好：`, '点击下方按钮验证邮箱并完成注册，链接 30 分钟内有效。'], action: { label: '完成注册', url: `${deps.env.PUBLIC_URL}/signup/complete?confirm=${confirm}` } })
}

export function finishOAuthSignup(deps: Deps, raw: string, meta: ReqMeta): LoginOutcome {
  const t = consumeToken(deps, 'oauth_signup', raw)
  const d = t.data as { provider: string; profile: OAuthProfile; orgId: string | null; email: string; name: string; confirm?: boolean }
  if (!d.confirm) throw new DomainError('VALIDATION', '链接无效')
  if (deps.db.select().from(identities).where(and(eq(identities.provider, d.provider), eq(identities.subject, d.profile.subject))).get()) throw new DomainError('CONFLICT', '该第三方账号已完成注册')
  const u = createUser(deps, { email: d.email, name: d.name, password: null, verified: true, avatarUrl: d.profile.avatarUrl }, meta, d.provider)
  deps.db.insert(identities).values({ id: randomToken(9), userId: u.id, provider: d.provider, subject: d.profile.subject, email: d.profile.email, name: d.profile.name, avatarUrl: d.profile.avatarUrl, profile: d.profile.raw, createdAt: deps.clock(), lastUsedAt: deps.clock() }).run()
  if (d.orgId) joinViaSso(deps, d.orgId, u, meta)
  return { user: u, method: d.provider }
}

export function unlinkIdentity(deps: Deps, user: User, identityId: string, meta: ReqMeta) {
  const ids = deps.db.select().from(identities).where(eq(identities.userId, user.id)).all()
  const target = ids.find((i) => i.id === identityId)
  if (!target) throw new DomainError('NOT_FOUND', '绑定不存在')
  if (!user.passwordHash && ids.length === 1) throw new DomainError('VALIDATION', '这是唯一的登录方式，请先设置密码或绑定其他账号')
  deps.db.delete(identities).where(eq(identities.id, identityId)).run()
  audit(deps, { action: 'user.identity_unlinked', actorId: user.id, target: user.id, data: { provider: target.provider }, meta })
  notify(deps, [user.id], { type: 'security', title: '已解绑第三方登录', body: target.email ?? '', link: '/settings/security' })
}
