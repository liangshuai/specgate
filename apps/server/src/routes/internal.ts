import { Hono } from 'hono'
import { z } from 'zod'
import { eq, requirements } from '@specgate/db'
import type { ArtifactSummary } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { recomputeGate, revokeStaleSignoffs } from '../services/gate.js'

/** collab → server 回调 */
export function internalRoutes(deps: Deps) {
  const r = new Hono()
  r.use('*', async (c, next) => {
    if (c.req.header('authorization') !== `Bearer ${deps.env.INTERNAL_TOKEN}`) return c.json({ error: { code: 'UNAUTHORIZED', message: 'bad token' } }, 401)
    await next()
  })
  r.post('/summary-changed', async (c) => {
    const body = z.object({ docName: z.string(), summary: z.custom<ArtifactSummary>() }).parse(await c.req.json())
    const req = deps.db.select().from(requirements).where(eq(requirements.docName, body.docName)).get()
    if (!req) return c.json({ ok: false })
    revokeStaleSignoffs(deps, req.id, body.summary)
    deps.bus.publishAll(recomputeGate(deps, req.id))
    return c.json({ ok: true })
  })
  return r
}
