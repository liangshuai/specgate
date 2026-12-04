import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { WebSocket } from 'ws'
import { MSG_AWARENESS, MSG_SYNC, send, type SharedDoc } from './shared-doc.js'

export interface Ticket {
  docName: string
  userId: string
  projectId: string
  perm: 'read' | 'write'
}

/** y-websocket 兼容的服务端连接处理；只读连接只允许拉取（sync step1），丢弃写入 */
export function handleConnection(ws: WebSocket, doc: SharedDoc, ticket: Ticket, onClose: () => void): void {
  doc.conns.set(ws, { userId: ticket.userId, projectId: ticket.projectId, readOnly: ticket.perm !== 'write', clientIds: new Set(), alive: true })
  ws.binaryType = 'arraybuffer'

  ws.on('message', (data: ArrayBuffer | Buffer) => {
    try {
      const buf = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      const decoder = decoding.createDecoder(buf)
      const encoder = encoding.createEncoder()
      const type = decoding.readVarUint(decoder)
      const conn = doc.conns.get(ws)
      if (!conn) return
      if (type === MSG_SYNC) {
        encoding.writeVarUint(encoder, MSG_SYNC)
        if (conn.readOnly) {
          const sub = decoding.peekVarUint(decoder)
          if (sub !== syncProtocol.messageYjsSyncStep1) return
        }
        syncProtocol.readSyncMessage(decoder, encoder, doc.ydoc, ws)
        if (encoding.length(encoder) > 1) send(ws, encoding.toUint8Array(encoder))
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(doc.awareness, decoding.readVarUint8Array(decoder), ws)
      }
    } catch (e) {
      console.error('[collab] bad message', e)
    }
  })

  ws.on('pong', () => {
    const c = doc.conns.get(ws)
    if (c) c.alive = true
  })
  ws.on('close', () => {
    doc.removeConn(ws)
    onClose()
  })

  // 握手：发送 sync step1 与当前感知状态
  const enc = encoding.createEncoder()
  encoding.writeVarUint(enc, MSG_SYNC)
  syncProtocol.writeSyncStep1(enc, doc.ydoc)
  send(ws, encoding.toUint8Array(enc))
  const states = doc.awareness.getStates()
  if (states.size > 0) {
    const e2 = encoding.createEncoder()
    encoding.writeVarUint(e2, MSG_AWARENESS)
    encoding.writeVarUint8Array(e2, awarenessProtocol.encodeAwarenessUpdate(doc.awareness, [...states.keys()]))
    send(ws, encoding.toUint8Array(e2))
  }
}
