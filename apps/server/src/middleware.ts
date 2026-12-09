import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { ZodError } from 'zod'
import { eq, organizations, projects } from '@specgate/db'
import { DomainError, ERROR_STATUS } from '@specgate/shared'
import { can, type Action } from '@specgate/domain'
import type { Deps } from './deps.js'
import { SESSION_COOKIE, type AppEnv } from './context.js'
import { getMember } from './services/core.js'
import { resolveApiToken, resolveSession } from './auth/sessions.js'
import { reqMeta } from './auth/audit.js'

/** 供 WebSocket 等非 Hono 场景使用 */
export function userFromCookie(deps: Deps, cookie: string | undefined) {
  return resolveSession(deps, cookie)
}

/** 未验证邮箱时仍可访问的接口 */
const UNVERIFIED_OK = [/^\/api\/account(\/|$)/, /^\/api\/notifications/]

export const auth = (deps: Deps): MiddlewareHandler<AppEnv> => async (c, next) => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (bearer) {
    const t = resolveApiToken(deps, bearer, reqMeta(c).ip)
    if (!t) throw new DomainError('UNAUTHORIZED', '访问令牌无效或已过期')
    // 令牌不能管理账号本身（改密码、建令牌等）
    if (c.req.path.startsWith('/api/account')) throw new DomainError('FORBIDDEN', '访问令牌不能访问账号设置')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !t.scopes.includes('write')) throw new DomainError('FORBIDDEN', '令牌没有写入权限（需要 write）')
    c.set('user', t.user)
    c.set('via', { kind: 'token', tokenId: t.tokenId, scopes: t.scopes })
  } else {
    const s = resolveSession(deps, getCookie(c, SESSION_COOKIE))
    if (!s) throw new DomainError('UNAUTHORIZED', '请先登录')
    c.set('user', s.user)
    c.set('via', { kind: 'session', sessionId: s.sessionId })
  }
  const u = c.get('user')
  if (deps.env.REQUIRE_EMAIL_VERIFICATION && !u.emailVerifiedAt && !UNVERIFIED_OK.some((r) => r.test(c.req.path)))
    throw new DomainError('FORBIDDEN', '请先验证邮箱', { reason: 'email_unverified' })
  await next()
}

/** 项目成员校验：非成员返回 404，避免暴露项目存在；组织要求两步验证时一并校验 */
export const projectMember = (deps: Deps): MiddlewareHandler<AppEnv> => async (c, next) => {
  const pid = c.req.param('pid')
  const m = pid ? getMember(deps.db, pid, c.get('user').id) : undefined
  if (!m) throw new DomainError('NOT_FOUND', '项目不存在')
  const org = deps.db.select({ requireMfa: organizations.requireMfa, name: organizations.name }).from(projects).innerJoin(organizations, eq(organizations.id, projects.orgId)).where(eq(projects.id, pid!)).get()
  if (org?.requireMfa && !c.get('user').totpEnabledAt) throw new DomainError('FORBIDDEN', `${org.name} 要求开启两步验证后才能访问项目`, { reason: 'mfa_required' })
  c.set('member', m)
  await next()
}

export function requirePerm(c: Context<AppEnv>, action: Action): void {
  const m = c.get('member')
  if (!can({ perm: m.perm, signoff: m.signoff }, action)) throw new DomainError('FORBIDDEN', '没有权限')
}

export function errorHandler(err: Error, c: Context): Response {
  if (err instanceof DomainError) {
    if (err.code === 'RATE_LIMITED') c.header('Retry-After', '60')
    return c.json({ error: { code: err.code, message: err.message, details: err.details } }, ERROR_STATUS[err.code] as 400)
  }
  if (err instanceof ZodError) return c.json({ error: { code: 'VALIDATION', message: '参数错误', details: err.issues } }, 400)
  console.error('[server] unhandled', err)
  return c.json({ error: { code: 'INTERNAL', message: '服务器错误' } }, 500)
}
