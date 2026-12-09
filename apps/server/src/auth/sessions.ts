import type { Context } from 'hono'
import { setCookie, deleteCookie } from 'hono/cookie'
import { and, apiTokens, eq, gt, isNull, sessions, users } from '@specgate/db'
import type { TokenScope } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { SESSION_COOKIE } from '../context.js'
import { randomToken, safeEqual, sha256 } from './crypto.js'
import type { ReqMeta } from './audit.js'

type User = typeof users.$inferSelect

const newId = () => randomToken(12)

export function createSession(deps: Deps, userId: string, method: string, meta: ReqMeta) {
  const id = newId()
  const secret = randomToken(32)
  const now = deps.clock()
  const ttl = deps.env.SESSION_TTL_DAYS * 86400_000
  deps.db.insert(sessions).values({ id, userId, secretHash: sha256(secret), method, userAgent: meta.ua, ip: meta.ip, createdAt: now, lastSeenAt: now, expiresAt: now + ttl }).run()
  deps.db.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId)).run()
  return { id, value: `${id}.${secret}`, maxAge: Math.floor(ttl / 1000) }
}

export function setSessionCookie(deps: Deps, c: Context, s: { value: string; maxAge: number }) {
  setCookie(c, SESSION_COOKIE, s.value, { httpOnly: true, sameSite: 'Lax', secure: deps.env.NODE_ENV === 'production', path: '/', maxAge: s.maxAge })
}
export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

/** 校验 cookie 中的会话；顺带刷新最近活跃时间（每分钟最多写一次） */
export function resolveSession(deps: Deps, cookie: string | undefined): { user: User; sessionId: string } | null {
  if (!cookie) return null
  const [sid, secret] = cookie.split('.')
  if (!sid || !secret) return null
  const s = deps.db.select().from(sessions).where(eq(sessions.id, sid)).get()
  const now = deps.clock()
  if (!s || s.revokedAt || s.expiresAt < now || !safeEqual(s.secretHash, sha256(secret))) return null
  const user = deps.db.select().from(users).where(eq(users.id, s.userId)).get()
  if (!user || user.status !== 'active') return null
  if (now - s.lastSeenAt > 60_000) deps.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, sid)).run()
  return { user, sessionId: sid }
}

export function revokeSessions(deps: Deps, userId: string, opts: { only?: string; except?: string } = {}): string[] {
  const now = deps.clock()
  const live = deps.db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, now))).all()
  const ids = live.map((x) => x.id).filter((id) => (opts.only ? id === opts.only : id !== opts.except))
  for (const id of ids) deps.db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, id)).run()
  if (ids.length) deps.bus.publish({ type: 'session.revoked', topic: `user:${userId}`, sessionIds: ids })
  return ids
}

export function listSessions(deps: Deps, userId: string) {
  const now = deps.clock()
  return deps.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
    .all()
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
}

/* ---------- 个人访问令牌 ---------- */

export const TOKEN_PREFIX = 'sgp_'

export function createApiToken(deps: Deps, userId: string, input: { name: string; scopes: TokenScope[]; expiresInDays: number | null }) {
  const raw = TOKEN_PREFIX + randomToken(30)
  const row = {
    id: newId(),
    userId,
    name: input.name,
    prefix: raw.slice(0, 10),
    tokenHash: sha256(raw),
    scopes: input.scopes,
    expiresAt: input.expiresInDays ? deps.clock() + input.expiresInDays * 86400_000 : null,
    createdAt: deps.clock(),
  }
  deps.db.insert(apiTokens).values(row).run()
  return { token: raw, row }
}

export function resolveApiToken(deps: Deps, raw: string, ip: string): { user: User; tokenId: string; scopes: TokenScope[] } | null {
  if (!raw.startsWith(TOKEN_PREFIX)) return null
  const t = deps.db.select().from(apiTokens).where(eq(apiTokens.tokenHash, sha256(raw))).get()
  const now = deps.clock()
  if (!t || t.revokedAt || (t.expiresAt && t.expiresAt < now)) return null
  const user = deps.db.select().from(users).where(eq(users.id, t.userId)).get()
  if (!user || user.status !== 'active') return null
  if (!t.lastUsedAt || now - t.lastUsedAt > 60_000 || t.lastUsedIp !== ip) deps.db.update(apiTokens).set({ lastUsedAt: now, lastUsedIp: ip }).where(eq(apiTokens.id, t.id)).run()
  return { user, tokenId: t.id, scopes: t.scopes as TokenScope[] }
}
