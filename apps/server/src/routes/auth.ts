import { Hono } from 'hono'
import { setCookie, deleteCookie, getCookie } from 'hono/cookie'
import { signJwt } from '@specgate/config'
import { eq, users, verifyPassword } from '@specgate/db'
import { DomainError, LoginZ } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { SESSION_COOKIE, type AppEnv } from '../context.js'
import { userFromToken } from '../middleware.js'
import { acceptInvite, inviteInfo } from '../services/members.js'

export function authRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.post('/login', async (c) => {
    const body = LoginZ.parse(await c.req.json())
    const u = deps.db.select().from(users).where(eq(users.email, body.email.toLowerCase())).get()
    if (!u || !verifyPassword(body.password, u.passwordHash)) throw new DomainError('UNAUTHORIZED', '邮箱或密码错误')
    const token = signJwt({ sub: u.id }, deps.env.JWT_SECRET, 7 * 24 * 3600)
    setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: deps.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 24 * 3600 })
    return c.json({ user: { id: u.id, email: u.email, name: u.name, initials: u.initials } })
  })
  r.post('/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.json({ ok: true })
  })
  r.get('/invite/:token', (c) => c.json(inviteInfo(deps, c.req.param('token'))))
  r.post('/accept-invite', async (c) => {
    const body = (await c.req.json()) as { token: string; name?: string; password?: string }
    const { user: u, projectId } = acceptInvite(deps, body.token, body)
    const token = signJwt({ sub: u.id }, deps.env.JWT_SECRET, 7 * 24 * 3600)
    setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: deps.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 24 * 3600 })
    return c.json({ user: { id: u.id, email: u.email, name: u.name, initials: u.initials }, projectId })
  })
  r.get('/session', (c) => {
    const u = userFromToken(deps, getCookie(c, SESSION_COOKIE))
    return c.json({ user: u ? { id: u.id, email: u.email, name: u.name, initials: u.initials } : null })
  })
  return r
}
