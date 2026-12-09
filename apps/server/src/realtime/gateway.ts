import type { IncomingMessage, Server } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { ClientMsgZ, type DomainEvent, type ServerMsg } from '@specgate/shared'
import { eq, requirements } from '@specgate/db'
import type { Deps } from '../deps.js'
import { userFromCookie } from '../middleware.js'
import { getMember } from '../services/core.js'
import { SESSION_COOKIE } from '../context.js'

interface Conn {
  ws: WebSocket
  userId: string
  sessionId: string
  topics: Set<string>
  alive: boolean
}

function cookieValue(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers.cookie ?? ''
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return undefined
}

/** /ws 应用事件通道：按 topic 订阅，事件总线上的事件转发给订阅者 */
export function attachGateway(server: Server, deps: Deps) {
  const wss = new WebSocketServer({ noServer: true })
  const byTopic = new Map<string, Set<Conn>>()

  const allowed = (userId: string, topic: string): boolean => {
    const [kind, idPart] = topic.split(':') as [string, string]
    if (kind === 'user') return idPart === userId
    if (kind === 'project' || kind === 'channel') {
      const pid = kind === 'project' ? idPart : deps.db.$client.prepare('SELECT project_id FROM channels WHERE id = ?').pluck().get(idPart) as string | undefined
      return Boolean(pid && getMember(deps.db, pid, userId))
    }
    if (kind === 'req') {
      const r = deps.db.select({ p: requirements.projectId }).from(requirements).where(eq(requirements.id, idPart)).get()
      return Boolean(r && getMember(deps.db, r.p, userId))
    }
    return false
  }

  const send = (c: Conn, m: ServerMsg) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m))

  // agent.delta 按 messageId 合并 50ms 再发
  const pendingDelta = new Map<string, { e: Extract<DomainEvent, { type: 'agent.delta' }>; timer: NodeJS.Timeout }>()
  const fanout = (e: DomainEvent) => {
    for (const c of byTopic.get(e.topic) ?? []) send(c, { op: 'event', event: e })
  }
  const live = new Set<Conn>()
  deps.bus.subscribe((e) => {
    // 会话被注销：立即断开该会话的实时连接
    if (e.type === 'session.revoked') {
      for (const c of live) if (e.sessionIds.includes(c.sessionId)) c.ws.close(4401, 'session revoked')
    }
    if (e.type === 'agent.delta') {
      const p = pendingDelta.get(e.messageId)
      if (p) p.e = { ...p.e, delta: p.e.delta + e.delta }
      else
        pendingDelta.set(e.messageId, {
          e,
          timer: setTimeout(() => {
            const x = pendingDelta.get(e.messageId)
            pendingDelta.delete(e.messageId)
            if (x) fanout(x.e)
          }, 50),
        })
      return
    }
    if (e.type === 'message.created' && e.message.authorKind === 'agent') {
      // 正式消息到达前先把缓冲的增量发完
      const p = pendingDelta.get(e.message.id)
      if (p) {
        clearTimeout(p.timer)
        pendingDelta.delete(e.message.id)
        fanout(p.e)
      }
    }
    fanout(e)
  })

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname !== '/ws') return
    const s = userFromCookie(deps, cookieValue(req, SESSION_COOKIE))
    const user = s?.user
    if (!s || !user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      return socket.destroy()
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const conn: Conn = { ws, userId: user.id, sessionId: s.sessionId, topics: new Set(), alive: true }
      live.add(conn)
      ws.on('pong', () => (conn.alive = true))
      ws.on('message', (data) => {
        let msg
        try {
          msg = ClientMsgZ.parse(JSON.parse(String(data)))
        } catch {
          return send(conn, { op: 'error', code: 'VALIDATION' })
        }
        if (msg.op === 'ping') return send(conn, { op: 'pong' })
        for (const t of msg.topics) {
          if (msg.op === 'sub') {
            if (!allowed(user.id, t)) {
              send(conn, { op: 'error', code: 'FORBIDDEN', topic: t })
              continue
            }
            conn.topics.add(t)
            if (!byTopic.has(t)) byTopic.set(t, new Set())
            byTopic.get(t)!.add(conn)
          } else {
            conn.topics.delete(t)
            byTopic.get(t)?.delete(conn)
          }
        }
      })
      ws.on('close', () => {
        live.delete(conn)
        for (const t of conn.topics) byTopic.get(t)?.delete(conn)
      })
    })
  })

  const hb = setInterval(() => {
    for (const c of wss.clients) {
      const conn = [...byTopic.values()].flatMap((s) => [...s]).find((x) => x.ws === c)
      if (conn && !conn.alive) {
        c.terminate()
        continue
      }
      if (conn) conn.alive = false
      c.ping()
    }
  }, 30_000)

  return { close: () => (clearInterval(hb), wss.close()), connections: () => wss.clients.size }
}
