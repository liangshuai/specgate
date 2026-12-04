import { afterEach, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WS from 'ws'
import { signJwt } from '@specgate/config'
import { openTestDb, type DB } from '@specgate/db'
import { readArtifacts, rules, newRule } from '@specgate/collab-core'
import type { ArtifactSummary } from '@specgate/shared'
import { createCollab } from '../src/app.js'

const env = { INTERNAL_TOKEN: 'internal-token', JWT_SECRET: 'jwt-secret-for-tests-123', SERVER_INTERNAL_URL: 'http://127.0.0.1:1' }
const timings = { unloadMs: 50, flushMs: 10, summaryMs: 20 }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(fn: () => boolean, ms = 3000) {
  const t = Date.now()
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error('timeout')
    await wait(10)
  }
}

let cleanup: (() => void)[] = []
afterEach(() => {
  cleanup.forEach((f) => f())
  cleanup = []
})

async function start(db: DB, notify?: (n: string, s: ArtifactSummary) => void) {
  const c = createCollab({ env, db, timings, notify: notify ?? (() => {}), log: () => {} })
  const server: Server = await c.listen(0)
  const port = (server.address() as AddressInfo).port
  const stop = () => {
    c.close()
    server.close()
  }
  cleanup.push(stop)
  return { c, port, stop }
}

function client(port: number, docName: string, perm: 'read' | 'write' = 'write') {
  const doc = new Y.Doc()
  const ticket = signJwt({ docName, userId: 'u1', projectId: 'p1', perm }, env.JWT_SECRET, 600)
  const p = new WebsocketProvider(`ws://127.0.0.1:${port}/collab`, docName, doc, { params: { ticket }, WebSocketPolyfill: WS as never, disableBc: true })
  cleanup.unshift(() => {
    p.destroy()
    doc.destroy()
  })
  return { doc, p }
}

const internal = (port: number, path: string, body?: unknown) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.INTERNAL_TOKEN}` },
    body: body ? JSON.stringify(body) : undefined,
  })

describe('collab 服务', () => {
  it('两个客户端双向同步，服务端编号', async () => {
    const db = openTestDb()
    const { port } = await start(db)
    await internal(port, '/internal/docs/req:r1/init', { reqId: 'r1', title: 'T', background: 'bg' })
    const a = client(port, 'req:r1')
    const b = client(port, 'req:r1')
    await until(() => a.p.synced && b.p.synced)
    rules(a.doc).push([newRule('来自 A')])
    await until(() => rules(b.doc).length === 1)
    await until(() => readArtifacts(b.doc).spec.rules[0]!.no === 1)
    expect(readArtifacts(b.doc).spec.background).toBe('bg')
  })

  it('只读连接的写入被丢弃', async () => {
    const db = openTestDb()
    const { port } = await start(db)
    const w = client(port, 'req:r2')
    const r = client(port, 'req:r2', 'read')
    await until(() => w.p.synced && r.p.synced)
    rules(r.doc).push([newRule('只读写入')])
    await wait(200)
    expect(rules(w.doc).length).toBe(0)
  })

  it('apply 幂等、冲突 409、结果同步到客户端并回调摘要', async () => {
    const db = openTestDb()
    const seen: ArtifactSummary[] = []
    const { port } = await start(db, (_n, s) => seen.push(s))
    const a = client(port, 'req:r3')
    await until(() => a.p.synced)
    const ops = [{ op: 'add_rule', text: '单个文件不超过 10 MB' }]
    const r1 = (await (await internal(port, '/internal/docs/req:r3/apply', { ops, origin: 'proposal:p1' })).json()) as any as any
    const r2 = (await (await internal(port, '/internal/docs/req:r3/apply', { ops, origin: 'proposal:p1' })).json()) as any as any
    expect(r1.ok).toBe(true)
    expect(r2.duplicate).toBe(true)
    await until(() => rules(a.doc).length === 1)
    const bad = await internal(port, '/internal/docs/req:r3/apply', { ops: [{ op: 'update_rule', ruleId: 'nope', text: 'x', expectHash: 'x' }], origin: 'proposal:p2' })
    expect(bad.status).toBe(409)
    expect(seen.at(-1)?.rules).toHaveLength(1)
  })

  it('重启后内容恢复（含压缩）', async () => {
    const db = openTestDb()
    const s1 = await start(db)
    await internal(s1.port, '/internal/docs/req:r4/apply', { ops: [{ op: 'add_rule', text: '持久化规则' }], origin: 'proposal:x' })
    s1.stop() // close 会压缩并卸载
    const s2 = await start(db)
    const json = (await (await internal(s2.port, '/internal/docs/req:r4/export')).json()) as any as any
    expect(json.spec.rules[0].text).toBe('持久化规则')
    const again = (await (await internal(s2.port, '/internal/docs/req:r4/apply', { ops: [{ op: 'add_rule', text: '持久化规则' }], origin: 'proposal:x' })).json()) as any as any
    expect(again.duplicate).toBe(true)
  })

  it('票据错误被拒绝', async () => {
    const db = openTestDb()
    const { port } = await start(db)
    const res = await new Promise<number>((resolve) => {
      const ws = new WS(`ws://127.0.0.1:${port}/collab/req:r5?ticket=bad`)
      ws.on('unexpected-response', (_req, r) => resolve(r.statusCode ?? 0))
      ws.on('error', () => resolve(-1))
    })
    expect(res).toBe(401)
  })
})
