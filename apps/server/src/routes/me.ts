import { Hono } from 'hono'
import { z } from 'zod'
import { eq, hashPassword, users, verifyPassword } from '@specgate/db'
import { listModelIds } from '@specgate/agent'
import { DomainError, initials } from '@specgate/shared'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'

/** 全局设置：个人资料、密码、系统信息 */
export function meRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.patch('/', async (c) => {
    const { name } = z.object({ name: z.string().min(1).max(20) }).parse(await c.req.json())
    deps.db.update(users).set({ name, initials: initials(name) }).where(eq(users.id, c.get('user').id)).run()
    const u = deps.db.select().from(users).where(eq(users.id, c.get('user').id)).get()!
    return c.json({ user: { id: u.id, email: u.email, name: u.name, initials: u.initials } })
  })
  r.post('/password', async (c) => {
    const body = z.object({ current: z.string().min(1), next: z.string().min(8, '新密码至少 8 位').max(100) }).parse(await c.req.json())
    const u = deps.db.select().from(users).where(eq(users.id, c.get('user').id)).get()!
    if (!verifyPassword(body.current, u.passwordHash)) throw new DomainError('VALIDATION', '当前密码不正确')
    deps.db.update(users).set({ passwordHash: hashPassword(body.next) }).where(eq(users.id, u.id)).run()
    return c.json({ ok: true })
  })
  r.get('/system', (c) =>
    c.json({
      llm: { mode: deps.env.LLM_FAUX ? 'faux' : 'live', baseUrl: deps.env.LLM_FAUX ? null : deps.env.LLM_BASE_URL, defaultModel: deps.env.LLM_DEFAULT_MODEL, models: listModelIds(deps.env) },
      agent: { concurrency: deps.env.AGENT_CONCURRENCY, maxTurns: deps.env.AGENT_MAX_TURNS },
      impl: { webhook: Boolean(deps.env.IMPL_WEBHOOK_URL) },
      version: '0.3.0',
    }),
  )
  return r
}
