import type { DomainEvent } from '@specgate/shared'

type Handler = (e: DomainEvent) => void

/** 进程内事件总线；多实例部署时换成 Redis Pub/Sub 实现同一接口 */
export class Bus {
  private handlers = new Set<Handler>()
  subscribe(h: Handler): () => void {
    this.handlers.add(h)
    return () => this.handlers.delete(h)
  }
  publish(e: DomainEvent): void {
    for (const h of this.handlers) {
      try {
        h(e)
      } catch (err) {
        console.error('[bus] handler error', err)
      }
    }
  }
  /** 事务成功后统一发布 */
  publishAll(es: DomainEvent[]): void {
    es.forEach((e) => this.publish(e))
  }
}
