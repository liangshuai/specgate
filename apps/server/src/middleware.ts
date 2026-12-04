import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { ZodError } from 'zod'
import { verifyJwt } from '@specgate/config'
import { eq, users } from '@specgate/db'
import { DomainError, ERROR_STATUS } from '@specgate/shared'
import { can, type Action } from '@specgate/domain'
import type { Deps } from './deps.js'
import { SESSION_COOKIE, type AppEnv } from './context.js'
import { getMember } from './services/core.js'

export function userFromToken(deps: Deps, token: string | undefined) {
  if (!token) return null
  const p = verifyJwt<{ sub: string }>(token, deps.env.JWT_SECRET)
  if (!p) return null
  return deps.db.select().from(users).where(eq(users.id, p.sub)).get() ?? null
}

export const auth = (deps: Deps): MiddlewareHandler<AppEnv> => async (c, next) => {
  const u = userFromToken(deps, getCookie(c, SESSION_COOKIE))
  if (!u) throw new DomainError('UNAUTHORIZED', '请先登录')
  c.set('user', u)
  await next()
}

/** 项目成员校验：非成员返回 404，避免暴露项目存在 */
export const projectMember = (deps: Deps): MiddlewareHandler<AppEnv> => async (c, next) => {
  const pid = c.req.param('pid')
  const m = pid ? getMember(deps.db, pid, c.get('user').id) : undefined
  if (!m) throw new DomainError('NOT_FOUND', '项目不存在')
  c.set('member', m)
  await next()
}

export function requirePerm(c: Context<AppEnv>, action: Action): void {
  const m = c.get('member')
  if (!can({ perm: m.perm, signoff: m.signoff }, action)) throw new DomainError('FORBIDDEN', '没有权限')
}

export function errorHandler(err: Error, c: Context): Response {
  if (err instanceof DomainError) return c.json({ error: { code: err.code, message: err.message, details: err.details } }, ERROR_STATUS[err.code] as 400)
  if (err instanceof ZodError) return c.json({ error: { code: 'VALIDATION', message: '参数错误', details: err.issues } }, 400)
  console.error('[server] unhandled', err)
  return c.json({ error: { code: 'INTERNAL', message: '服务器错误' } }, 500)
}
