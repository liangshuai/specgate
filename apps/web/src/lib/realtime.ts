import { useEffect } from 'react'
import type { DomainEvent, ServerMsg } from '@specgate/shared'

type Handler = (e: DomainEvent) => void

/** /ws 客户端：引用计数订阅、指数退避重连、重连后触发 resync */
class Realtime {
  private ws: WebSocket | null = null
  private topics = new Map<string, number>()
  private handlers = new Set<Handler>()
  private resyncHandlers = new Set<() => void>()
  private backoff = 500
  private started = false
  private pingTimer: number | undefined
  status: 'connecting' | 'open' | 'closed' = 'closed'

  start() {
    if (this.started) return
    this.started = true
    this.connect()
  }

  stop() {
    this.started = false
    this.ws?.close()
  }

  private connect() {
    if (!this.started) return
    this.status = 'connecting'
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
    this.ws = ws
    let wasOpen = false
    ws.onopen = () => {
      wasOpen = true
      this.status = 'open'
      this.backoff = 500
      if (this.topics.size) ws.send(JSON.stringify({ op: 'sub', topics: [...this.topics.keys()] }))
      this.resyncHandlers.forEach((h) => h())
      this.pingTimer = window.setInterval(() => ws.readyState === 1 && ws.send('{"op":"ping"}'), 25_000)
    }
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as ServerMsg
      if (m.op === 'event') this.handlers.forEach((h) => h(m.event))
    }
    ws.onclose = (ev) => {
      window.clearInterval(this.pingTimer)
      this.status = 'closed'
      // 会话被注销（其他设备上「注销此设备」/ 改密码）
      if (ev.code === 4401) {
        this.started = false
        window.dispatchEvent(new Event('sg:unauthorized'))
        return
      }
      if (!this.started) return
      setTimeout(() => this.connect(), wasOpen ? 500 : this.backoff)
      this.backoff = Math.min(this.backoff * 2, 15_000)
    }
  }

  subscribe(topic: string): () => void {
    const n = this.topics.get(topic) ?? 0
    this.topics.set(topic, n + 1)
    if (n === 0 && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ op: 'sub', topics: [topic] }))
    return () => {
      const c = (this.topics.get(topic) ?? 1) - 1
      if (c <= 0) {
        this.topics.delete(topic)
        if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ op: 'unsub', topics: [topic] }))
      } else this.topics.set(topic, c)
    }
  }

  on(h: Handler): () => void {
    this.handlers.add(h)
    return () => this.handlers.delete(h)
  }

  onResync(h: () => void): () => void {
    this.resyncHandlers.add(h)
    return () => this.resyncHandlers.delete(h)
  }
}

export const realtime = new Realtime()

export function useTopic(topic: string | null | undefined) {
  useEffect(() => {
    if (!topic) return
    return realtime.subscribe(topic)
  }, [topic])
}

export function useRealtimeEvent(h: Handler, deps: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => realtime.on(h), deps)
}
