import { Hono } from 'hono'
import { z } from 'zod'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { listNotifications, markRead } from '../services/notify.js'

export function notificationRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.get('/', (c) => {
    const q = c.req.query()
    return c.json(listNotifications(deps, c.get('user').id, { unread: q.unread === '1', ...(q.before ? { before: Number(q.before) } : {}), limit: Math.min(Number(q.limit ?? 30), 100) }))
  })
  r.post('/read', async (c) => {
    const body = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.string()).min(1).max(200) })]).parse(await c.req.json())
    return c.json({ unread: markRead(deps, c.get('user').id, 'all' in body ? 'all' : body.ids) })
  })
  return r
}
