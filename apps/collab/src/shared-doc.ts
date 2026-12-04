import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import type { WebSocket } from 'ws'
import { assignNumbers, summarize } from '@specgate/collab-core'
import type { ArtifactSummary } from '@specgate/shared'
import type { Persistence } from './persistence.js'

export const MSG_SYNC = 0
export const MSG_AWARENESS = 1

export interface ConnInfo {
  userId: string
  projectId: string
  readOnly: boolean
  clientIds: Set<number>
  alive: boolean
}

export interface DocHooks {
  onSummary(docName: string, summary: ArtifactSummary): void
}

/**
 * 内存中唯一可写的 Y.Doc 副本。
 * - update 事件：广播给除来源外的连接、进入持久化缓冲、标记摘要为脏
 * - 摘要去抖 1 秒，与上次不同才回调；同时给新条目分配编号
 */
export class SharedDoc {
  readonly ydoc = new Y.Doc({ gc: true })
  readonly awareness = new awarenessProtocol.Awareness(this.ydoc)
  readonly conns = new Map<WebSocket, ConnInfo>()
  appliedOrigins = new Set<string>()
  private buffer: Uint8Array[] = []
  private bufferBytes = 0
  private flushTimer: NodeJS.Timeout | null = null
  private summaryTimer: NodeJS.Timeout | null = null
  private lastSummaryJson = ''
  unloadTimer: NodeJS.Timeout | null = null

  constructor(
    readonly name: string,
    private persistence: Persistence,
    private hooks: DocHooks,
    private opts: { flushMs: number; summaryMs: number } = { flushMs: 200, summaryMs: 1000 },
  ) {
    this.awareness.setLocalState(null)
    this.ydoc.on('update', (update: Uint8Array, origin: unknown) => this.onUpdate(update, origin))
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const changed = [...added, ...updated, ...removed]
      const conn = this.conns.get(origin as WebSocket)
      if (conn) {
        added.forEach((id) => conn.clientIds.add(id))
        removed.forEach((id) => conn.clientIds.delete(id))
      }
      const enc = encoding.createEncoder()
      encoding.writeVarUint(enc, MSG_AWARENESS)
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed))
      this.broadcast(encoding.toUint8Array(enc))
    })
  }

  /** 加载后先算一次摘要基线，避免重启后重复回调 */
  primeSummary(): void {
    this.lastSummaryJson = JSON.stringify(summarize(this.ydoc))
  }

  private suppress = false

  /** 从持久化恢复：不广播、不重复落盘 */
  restore(state: Uint8Array | null, updates: Uint8Array[], appliedOrigins: string[]): void {
    this.suppress = true
    try {
      Y.transact(this.ydoc, () => {
        if (state) Y.applyUpdate(this.ydoc, state, 'load')
        for (const u of updates) Y.applyUpdate(this.ydoc, u, 'load')
      }, 'load')
    } finally {
      this.suppress = false
    }
    this.appliedOrigins = new Set(appliedOrigins)
    this.primeSummary()
  }

  private onUpdate(update: Uint8Array, origin: unknown) {
    if (this.suppress) return
    const enc = encoding.createEncoder()
    encoding.writeVarUint(enc, MSG_SYNC)
    syncProtocol.writeUpdate(enc, update)
    const msg = encoding.toUint8Array(enc)
    for (const ws of this.conns.keys()) if (ws !== origin) send(ws, msg)

    this.buffer.push(update)
    this.bufferBytes += update.byteLength
    if (this.bufferBytes > 64 * 1024) this.flush()
    else if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), this.opts.flushMs)

    if (this.summaryTimer) clearTimeout(this.summaryTimer)
    this.summaryTimer = setTimeout(() => this.computeSummary(), this.opts.summaryMs)
  }

  computeSummary(): void {
    this.summaryTimer = null
    assignNumbers(this.ydoc) // 会再触发 update，但编号齐全后不再变化
    const s = summarize(this.ydoc)
    const json = JSON.stringify(s)
    if (json === this.lastSummaryJson) return
    this.lastSummaryJson = json
    this.persistence.saveSummary(this.name, s)
    this.hooks.onSummary(this.name, s)
  }

  flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    if (!this.buffer.length) return
    const merged = Y.mergeUpdates(this.buffer)
    this.buffer = []
    this.bufferBytes = 0
    this.persistence.appendUpdate(this.name, merged)
    if (this.persistence.updateCount(this.name) > 500) this.compact()
  }

  compact(): void {
    this.flush()
    this.persistence.compact(this.name, Y.encodeStateAsUpdate(this.ydoc), [...this.appliedOrigins])
  }

  /** 立即落盘并计算摘要（内部 API 写入后调用，保证返回时数据已持久化） */
  settle(): ArtifactSummary {
    if (this.summaryTimer) clearTimeout(this.summaryTimer)
    this.computeSummary()
    this.flush()
    this.persistence.saveOrigins(this.name, [...this.appliedOrigins])
    return summarize(this.ydoc)
  }

  broadcast(msg: Uint8Array): void {
    for (const ws of this.conns.keys()) send(ws, msg)
  }

  removeConn(ws: WebSocket): void {
    const c = this.conns.get(ws)
    if (!c) return
    this.conns.delete(ws)
    awarenessProtocol.removeAwarenessStates(this.awareness, [...c.clientIds], null)
  }

  destroy(): void {
    if (this.summaryTimer) {
      clearTimeout(this.summaryTimer)
      this.computeSummary()
    }
    this.compact()
    this.awareness.destroy()
    this.ydoc.destroy()
  }
}

export function send(ws: WebSocket, msg: Uint8Array): void {
  if (ws.readyState !== 1) return
  try {
    ws.send(msg)
  } catch {
    ws.close()
  }
}
