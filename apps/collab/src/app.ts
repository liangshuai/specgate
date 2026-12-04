import { createServer, type IncomingMessage, type Server } from 'node:http'
import { Hono } from 'hono'
import { getRequestListener } from '@hono/node-server'
import { WebSocketServer, type WebSocket } from 'ws'
import * as Y from 'yjs'
import { z } from 'zod'
import { verifyJwt, type Env } from '@specgate/config'
import { applyOps, artifactsFromSnapshot, initDoc, readArtifacts, restoreFromJSON, summarize, toMarkdown, toMarkdownJSON } from '@specgate/collab-core'
import { ProposalOpZ, type ArtifactSummary } from '@specgate/shared'
import type { DB } from '@specgate/db'
import { DocManager } from './doc-manager.js'
import { Persistence } from './persistence.js'
import { handleConnection, type Ticket } from './connection.js'

export interface CollabOptions {
  env: Pick<Env, 'INTERNAL_TOKEN' | 'JWT_SECRET' | 'SERVER_INTERNAL_URL'>
  db: DB
  /** 摘要变化回调；默认 POST 到 server /internal/summary-changed */
  notify?: (docName: string, summary: ArtifactSummary) => void
  timings?: { unloadMs: number; flushMs: number; summaryMs: number }
  log?: (msg: string, extra?: unknown) => void
}

const docNameZ = z.string().regex(/^req:[\w-]+$/)

export function createCollab(opts: CollabOptions) {
  const log = opts.log ?? ((m: string, e?: unknown) => console.log(`[collab] ${m}`, e ?? ''))
  const notify =
    opts.notify ??
    ((docName: string, summary: ArtifactSummary) => {
      fetch(`${opts.env.SERVER_INTERNAL_URL}/internal/summary-changed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.env.INTERNAL_TOKEN}` },
        body: JSON.stringify({ docName, summary }),
      }).catch((e) => log('summary notify failed', String(e)))
    })
  const persistence = new Persistence(opts.db)
  const docs = new DocManager(persistence, notify, opts.timings)

  const app = new Hono()
  app.get('/healthz', (c) => c.json({ ok: true, docs: docs.size }))

  app.use('/internal/*', async (c, next) => {
    if (c.req.header('authorization') !== `Bearer ${opts.env.INTERNAL_TOKEN}`) return c.json({ error: { code: 'UNAUTHORIZED', message: 'bad token' } }, 401)
    await next()
  })

  app.post('/internal/docs/:docName/init', async (c) => {
    const docName = docNameZ.parse(c.req.param('docName'))
    const body = z.object({ reqId: z.string(), title: z.string(), background: z.string().optional() }).parse(await c.req.json())
    const d = await docs.get(docName)
    const created = initDoc(d.ydoc, body)
    const summary = d.settle()
    return c.json({ created, summary })
  })

  app.post('/internal/docs/:docName/apply', async (c) => {
    const docName = docNameZ.parse(c.req.param('docName'))
    const body = z.object({ ops: z.array(ProposalOpZ).min(1), origin: z.string().min(1) }).parse(await c.req.json())
    const d = await docs.get(docName)
    // 幂等：同一 origin 只执行一次
    if (d.appliedOrigins.has(body.origin)) return c.json({ ok: true, duplicate: true, conflicts: [], created: { ruleIds: [], acIds: [], questionIds: [] }, summary: summarize(d.ydoc) })
    const res = applyOps(d.ydoc, body.ops, body.origin)
    if (!res.ok) return c.json({ ...res, summary: summarize(d.ydoc) }, 409)
    d.appliedOrigins.add(body.origin)
    const summary = d.settle()
    return c.json({ ...res, summary })
  })

  app.get('/internal/docs/:docName/export', async (c) => {
    const docName = docNameZ.parse(c.req.param('docName'))
    const d = await docs.get(docName)
    const fmt = c.req.query('format') ?? 'json'
    if (fmt === 'md') {
      const artifact = (c.req.query('artifact') ?? 'all') as 'all'
      return c.text(toMarkdown(d.ydoc, artifact))
    }
    return c.json(readArtifacts(d.ydoc))
  })

  app.post('/internal/docs/:docName/snapshot', async (c) => {
    const docName = docNameZ.parse(c.req.param('docName'))
    const d = await docs.get(docName)
    const summary = d.settle()
    const json = readArtifacts(d.ydoc)
    return c.json({ state: Buffer.from(Y.encodeStateAsUpdate(d.ydoc)).toString('base64'), summary, markdown: toMarkdownJSON(json), artifacts: json })
  })

  app.post('/internal/docs/:docName/restore', async (c) => {
    const docName = docNameZ.parse(c.req.param('docName'))
    const body = z.object({ state: z.string(), origin: z.string() }).parse(await c.req.json())
    const d = await docs.get(docName)
    restoreFromJSON(d.ydoc, artifactsFromSnapshot(new Uint8Array(Buffer.from(body.state, 'base64'))), body.origin)
    const summary = d.settle()
    return c.json({ summary })
  })

  app.post('/internal/kick', async (c) => {
    const body = z.object({ userId: z.string(), projectId: z.string() }).parse(await c.req.json())
    let closed = 0
    for (const d of docs.all())
      for (const [ws, info] of d.conns)
        if (info.userId === body.userId && info.projectId === body.projectId) {
          ws.close(4003, 'removed')
          closed++
        }
    return c.json({ closed })
  })

  app.onError((err, c) => {
    if (err instanceof z.ZodError) return c.json({ error: { code: 'VALIDATION', message: '参数错误', details: err.issues } }, 400)
    log('error', err)
    return c.json({ error: { code: 'INTERNAL', message: String(err) } }, 500)
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 })

  function attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://x')
      const m = url.pathname.match(/^\/collab\/(req:[\w-]+)$/)
      if (!m) return socket.destroy()
      const docName = m[1]!
      const ticket = verifyJwt<Ticket>(url.searchParams.get('ticket') ?? '', opts.env.JWT_SECRET)
      if (!ticket || ticket.docName !== docName) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
        return socket.destroy()
      }
      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        docs
          .get(docName)
          .then((d) => {
            handleConnection(ws, d, ticket, () => docs.touch(d))
            docs.touch(d)
          })
          .catch((e) => {
            log('load failed', e)
            ws.close(1011)
          })
      })
    })
  }

  // 心跳：30 秒 ping，下一轮仍无 pong 则断开
  const heartbeat = setInterval(() => {
    for (const d of docs.all())
      for (const [ws, info] of d.conns) {
        if (!info.alive) {
          ws.terminate()
          continue
        }
        info.alive = false
        ws.ping()
      }
  }, 30_000)

  function listen(port: number): Promise<Server> {
    const server = createServer(getRequestListener(app.fetch))
    attach(server)
    return new Promise((r) => server.listen(port, () => r(server)))
  }

  function close(): void {
    clearInterval(heartbeat)
    docs.shutdown()
    wss.close()
  }

  return { app, docs, attach, listen, close }
}
