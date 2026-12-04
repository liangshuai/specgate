import type { ArtifactSummary } from '@specgate/shared'
import { Persistence } from './persistence.js'
import { SharedDoc } from './shared-doc.js'

export class DocManager {
  private docs = new Map<string, SharedDoc>()
  private loading = new Map<string, Promise<SharedDoc>>()

  constructor(
    private persistence: Persistence,
    private onSummary: (docName: string, s: ArtifactSummary) => void,
    private opts: { unloadMs: number; flushMs: number; summaryMs: number } = { unloadMs: 60_000, flushMs: 200, summaryMs: 1000 },
  ) {}

  get size(): number {
    return this.docs.size
  }

  /** 同一文档的并发加载共用一个 Promise */
  async get(name: string): Promise<SharedDoc> {
    const d = this.docs.get(name)
    if (d) {
      this.touch(d)
      return d
    }
    let p = this.loading.get(name)
    if (!p) {
      p = Promise.resolve().then(() => {
        const sd = new SharedDoc(name, this.persistence, { onSummary: this.onSummary }, this.opts)
        const { state, updates, appliedOrigins } = this.persistence.load(name)
        sd.restore(state, updates, appliedOrigins)
        this.docs.set(name, sd)
        this.loading.delete(name)
        this.touch(sd)
        return sd
      })
      this.loading.set(name, p)
    }
    return p
  }

  /** 没有连接时在 unloadMs 后卸载 */
  touch(d: SharedDoc): void {
    if (d.unloadTimer) clearTimeout(d.unloadTimer)
    d.unloadTimer = null
    if (d.conns.size === 0) {
      d.unloadTimer = setTimeout(() => {
        if (d.conns.size === 0) this.unload(d.name)
      }, this.opts.unloadMs)
    }
  }

  unload(name: string): void {
    const d = this.docs.get(name)
    if (!d) return
    if (d.unloadTimer) clearTimeout(d.unloadTimer)
    d.destroy()
    this.docs.delete(name)
  }

  all(): SharedDoc[] {
    return [...this.docs.values()]
  }

  shutdown(): void {
    for (const name of [...this.docs.keys()]) this.unload(name)
  }
}
