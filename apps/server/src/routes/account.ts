import { Hono, type Context } from 'hono'
import { z } from 'zod'
import QRCode from 'qrcode'
import { and, apiTokens, auditLog, desc, eq, identities, inArray, isNull, orgMembers, sessions, users, apiTokens as T } from '@specgate/db'
import { DomainError, EmailZ, NOTIFICATION_TYPES, PasswordZ, TOKEN_SCOPES, initials, type ApiTokenDTO, type DeviceSessionDTO, type IdentityDTO, type NotificationType } from '@specgate/shared'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { audit, reqMeta } from '../auth/audit.js'
import {
  assertReauth,
  beginTotp,
  changePassword,
  confirmTotp,
  describeUa,
  disableTotp,
  recoveryLeft,
  regenerateRecovery,
  requestEmailChange,
  sendVerifyEmail,
  unlinkIdentity,
  userById,
} from '../auth/accounts.js'
import { createApiToken, listSessions, revokeSessions } from '../auth/sessions.js'
import { providerName, socialProviders } from '../auth/providers.js'
import { toSessionUser } from '../auth/view.js'
import { getPrefs, setPref } from '../services/notify.js'
import { toAudit } from './orgs.js'

const ProofZ = z.object({ password: z.string().optional(), code: z.string().optional() })

/** 账号设置：资料、安全（密码 / 两步验证 / 第三方绑定 / 设备）、访问令牌、通知偏好 */
export function accountRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const me = (c: Context<AppEnv>) => userById(deps, c.get('user').id)!
  const sid = (c: Context<AppEnv>) => (c.get('via').kind === 'session' ? (c.get('via') as { sessionId: string }).sessionId : null)
  const sessionCreatedAt = (c: Context<AppEnv>) => {
    const id = sid(c)
    return id ? deps.db.select({ t: sessions.createdAt }).from(sessions).where(eq(sessions.id, id)).get()?.t : undefined
  }

  /* ---------- 资料 ---------- */

  r.patch('/profile', async (c) => {
    const body = z.object({ name: z.string().trim().min(1).max(20).optional(), locale: z.enum(['zh-CN', 'en-US']).optional(), timezone: z.string().max(60).optional() }).parse(await c.req.json())
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: deps.clock() }
    if (body.name) Object.assign(patch, { name: body.name, initials: initials(body.name) })
    if (body.locale) patch.locale = body.locale
    if (body.timezone) patch.timezone = body.timezone
    deps.db.update(users).set(patch).where(eq(users.id, c.get('user').id)).run()
    return c.json({ user: toSessionUser(me(c)) })
  })

  r.post('/resend-verification', (c) => {
    const u = me(c)
    if (u.emailVerifiedAt) return c.json({ ok: true, already: true })
    sendVerifyEmail(deps, u)
    return c.json({ ok: true })
  })

  r.post('/email', async (c) => {
    const body = ProofZ.extend({ email: EmailZ }).parse(await c.req.json())
    const u = me(c)
    assertReauth(deps, u, body, sessionCreatedAt(c))
    requestEmailChange(deps, u, body.email)
    return c.json({ ok: true })
  })

  /* ---------- 安全概览 ---------- */

  r.get('/security', (c) => {
    const u = me(c)
    const ids = deps.db.select().from(identities).where(eq(identities.userId, u.id)).all()
    return c.json({
      hasPassword: Boolean(u.passwordHash),
      mfa: { enabled: Boolean(u.totpEnabledAt), enabledAt: u.totpEnabledAt, recoveryLeft: u.totpEnabledAt ? recoveryLeft(deps, u.id) : 0 },
      identities: ids.map((i): IdentityDTO => ({ id: i.id, provider: i.provider, providerName: providerName(deps, i.provider), email: i.email, name: i.name, createdAt: i.createdAt, lastUsedAt: i.lastUsedAt })),
      providers: socialProviders(deps).map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
      lastLoginAt: u.lastLoginAt,
    })
  })

  r.post('/password', async (c) => {
    const body = z.object({ current: z.string().optional(), next: PasswordZ }).parse(await c.req.json())
    changePassword(deps, me(c), body.current, body.next, sid(c), reqMeta(c))
    return c.json({ ok: true })
  })

  /* ---------- 两步验证 ---------- */

  r.post('/mfa/setup', async (c) => {
    const u = me(c)
    const { secret, uri } = beginTotp(deps, u)
    const qr = await QRCode.toString(uri, { type: 'svg', margin: 0, color: { dark: '#16181d', light: '#ffffff' } })
    return c.json({ secret, uri, qr })
  })
  r.post('/mfa/confirm', async (c) => {
    const { code } = z.object({ code: z.string().trim() }).parse(await c.req.json())
    return c.json({ recoveryCodes: confirmTotp(deps, me(c), code, reqMeta(c)) })
  })
  r.post('/mfa/disable', async (c) => {
    const u = me(c)
    assertReauth(deps, u, ProofZ.parse(await c.req.json()), sessionCreatedAt(c))
    // 组织强制两步验证时不允许关闭
    const forced = deps.db.$client.prepare(`SELECT o.name FROM org_members m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? AND o.require_mfa = 1 AND o.deleted_at IS NULL LIMIT 1`).pluck().get(u.id) as string | undefined
    if (forced) throw new DomainError('FORBIDDEN', `${forced} 要求成员开启两步验证，不能关闭`)
    disableTotp(deps, u, reqMeta(c))
    return c.json({ ok: true })
  })
  r.post('/mfa/recovery-codes', async (c) => {
    const u = me(c)
    assertReauth(deps, u, ProofZ.parse(await c.req.json()), sessionCreatedAt(c))
    return c.json({ recoveryCodes: regenerateRecovery(deps, u, reqMeta(c)) })
  })

  /* ---------- 第三方绑定 ---------- */

  r.delete('/identities/:id', (c) => {
    unlinkIdentity(deps, me(c), c.req.param('id'), reqMeta(c))
    return c.json({ ok: true })
  })

  /* ---------- 设备与会话 ---------- */

  r.get('/sessions', (c) => {
    const cur = sid(c)
    return c.json({
      sessions: listSessions(deps, c.get('user').id).map(
        (s): DeviceSessionDTO => ({ id: s.id, method: s.method === 'password' ? '密码' : s.method === 'invite' ? '邀请链接' : providerName(deps, s.method), userAgent: describeUa(s.userAgent), ip: s.ip, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === cur }),
      ),
    })
  })
  r.delete('/sessions/:id', (c) => {
    const n = revokeSessions(deps, c.get('user').id, { only: c.req.param('id') })
    if (!n.length) throw new DomainError('NOT_FOUND', '会话不存在')
    audit(deps, { action: 'session.revoked', actorId: c.get('user').id, target: c.req.param('id'), meta: reqMeta(c) })
    return c.json({ ok: true })
  })
  r.post('/sessions/revoke-others', (c) => {
    const cur = sid(c)
    const n = revokeSessions(deps, c.get('user').id, cur ? { except: cur } : {})
    if (n.length) audit(deps, { action: 'session.revoked', actorId: c.get('user').id, data: { count: n.length }, meta: reqMeta(c) })
    return c.json({ revoked: n.length })
  })

  /* ---------- 个人访问令牌 ---------- */

  const toToken = (t: typeof apiTokens.$inferSelect): ApiTokenDTO => ({ id: t.id, name: t.name, prefix: t.prefix, scopes: t.scopes as ApiTokenDTO['scopes'], expiresAt: t.expiresAt, lastUsedAt: t.lastUsedAt, lastUsedIp: t.lastUsedIp, createdAt: t.createdAt })
  r.get('/tokens', (c) => c.json({ tokens: deps.db.select().from(T).where(and(eq(T.userId, c.get('user').id), isNull(T.revokedAt))).orderBy(desc(T.createdAt)).all().map(toToken) }))
  r.post('/tokens', async (c) => {
    const body = z.object({ name: z.string().trim().min(1).max(40), scopes: z.array(z.enum(TOKEN_SCOPES)).min(1), expiresInDays: z.number().int().min(1).max(366).nullable() }).parse(await c.req.json())
    const active = deps.db.select().from(T).where(and(eq(T.userId, c.get('user').id), isNull(T.revokedAt))).all().length
    if (active >= 20) throw new DomainError('VALIDATION', '最多同时保留 20 个令牌')
    const { token, row } = createApiToken(deps, c.get('user').id, body)
    audit(deps, { action: 'token.created', actorId: c.get('user').id, target: row.id, targetName: body.name, data: { scopes: body.scopes, expiresInDays: body.expiresInDays }, meta: reqMeta(c) })
    return c.json({ token, item: toToken({ ...row, lastUsedAt: null, lastUsedIp: null, revokedAt: null, expiresAt: row.expiresAt }) }, 201)
  })
  r.delete('/tokens/:id', (c) => {
    const t = deps.db.select().from(T).where(and(eq(T.id, c.req.param('id')), eq(T.userId, c.get('user').id))).get()
    if (!t || t.revokedAt) throw new DomainError('NOT_FOUND', '令牌不存在')
    deps.db.update(T).set({ revokedAt: deps.clock() }).where(eq(T.id, t.id)).run()
    audit(deps, { action: 'token.revoked', actorId: c.get('user').id, target: t.id, targetName: t.name, meta: reqMeta(c) })
    return c.json({ ok: true })
  })

  /* ---------- 通知偏好 ---------- */

  r.get('/notification-prefs', (c) => c.json({ prefs: getPrefs(deps, c.get('user').id) }))
  r.put('/notification-prefs/:type', async (c) => {
    const type = c.req.param('type') as NotificationType
    if (!(type in NOTIFICATION_TYPES)) throw new DomainError('NOT_FOUND', '未知的通知类型')
    const body = z.object({ inApp: z.boolean().optional(), email: z.boolean().optional() }).parse(await c.req.json())
    return c.json({ prefs: setPref(deps, c.get('user').id, type, body) })
  })

  /* ---------- 个人安全日志 ---------- */

  r.get('/activity', (c) => {
    const rows = deps.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, c.get('user').id), inArray(auditLog.action, ['auth.login', 'auth.login_failed', 'auth.locked', 'auth.mfa_failed', 'auth.logout', 'user.registered', 'user.email_verified', 'user.email_changed', 'user.password_changed', 'user.password_reset', 'user.mfa_enabled', 'user.mfa_disabled', 'user.recovery_regenerated', 'user.identity_linked', 'user.identity_unlinked', 'session.revoked', 'token.created', 'token.revoked'])))
      .orderBy(desc(auditLog.id))
      .limit(50)
      .all()
    return c.json({ items: toAudit(deps, rows).map((x) => ({ ...x, userAgent: x.userAgent ? describeUa(x.userAgent) : null })) })
  })

  /* ---------- 注销账号 ---------- */

  r.post('/delete', async (c) => {
    const u = me(c)
    const body = ProofZ.extend({ confirm: z.string() }).parse(await c.req.json())
    if (body.confirm !== u.email) throw new DomainError('VALIDATION', '请输入当前邮箱以确认')
    assertReauth(deps, u, body, sessionCreatedAt(c))
    const owned = deps.db.$client
      .prepare(`SELECT o.name FROM org_members m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? AND m.role = 'owner' AND o.deleted_at IS NULL
                AND (SELECT COUNT(*) FROM org_members x WHERE x.org_id = m.org_id AND x.role = 'owner') = 1`)
      .pluck()
      .all(u.id) as string[]
    if (owned.length) throw new DomainError('VALIDATION', `你是「${owned.join('、')}」唯一的所有者，请先转让所有权或删除组织`)
    const now = deps.clock()
    deps.db.transaction((tx) => {
      tx.update(users).set({ status: 'disabled', email: `deleted+${u.id}@invalid`, passwordHash: '', totpSecret: null, totpEnabledAt: null, avatarUrl: null, name: '已注销用户', initials: '注', updatedAt: now }).where(eq(users.id, u.id)).run()
      tx.delete(identities).where(eq(identities.userId, u.id)).run()
      tx.update(T).set({ revokedAt: now }).where(and(eq(T.userId, u.id), isNull(T.revokedAt))).run()
      tx.delete(orgMembers).where(eq(orgMembers.userId, u.id)).run()
    })
    revokeSessions(deps, u.id)
    audit(deps, { action: 'user.deleted', actorId: u.id, target: u.id, meta: reqMeta(c) })
    return c.json({ ok: true })
  })

  return r
}
