import type { ArtifactSummary } from '@specgate/shared'
import type { DB } from '@specgate/db'

const reqIdOf = (docName: string) => docName.replace(/^req:/, '')

/** Yjs 增量与快照持久化：yjs_updates 追加，超过阈值压缩到 yjs_snapshots */
export class Persistence {
  private stmts
  constructor(private db: DB) {
    const c = db.$client
    this.stmts = {
      snap: c.prepare('SELECT state, seq_upto, applied_origins FROM yjs_snapshots WHERE doc_name = ?'),
      updates: c.prepare('SELECT seq, "update" FROM yjs_updates WHERE doc_name = ? AND seq > ? ORDER BY seq'),
      maxSeq: c.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM yjs_updates WHERE doc_name = ?'),
      count: c.prepare('SELECT COUNT(*) AS n FROM yjs_updates WHERE doc_name = ?'),
      insert: c.prepare('INSERT INTO yjs_updates (doc_name, seq, "update", created_at) VALUES (?, ?, ?, ?)'),
      upsertSnap: c.prepare(
        `INSERT INTO yjs_snapshots (doc_name, state, seq_upto, applied_origins, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(doc_name) DO UPDATE SET state = excluded.state, seq_upto = excluded.seq_upto, applied_origins = excluded.applied_origins, updated_at = excluded.updated_at`,
      ),
      delUpTo: c.prepare('DELETE FROM yjs_updates WHERE doc_name = ? AND seq <= ?'),
      origins: c.prepare(
        `INSERT INTO yjs_snapshots (doc_name, state, seq_upto, applied_origins, updated_at) VALUES (?, x'', 0, ?, ?)
         ON CONFLICT(doc_name) DO UPDATE SET applied_origins = excluded.applied_origins`,
      ),
      summary: c.prepare(
        `INSERT INTO artifact_summaries (req_id, summary, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(req_id) DO UPDATE SET summary = excluded.summary, updated_at = excluded.updated_at`,
      ),
    }
  }

  load(docName: string): { state: Uint8Array | null; updates: Uint8Array[]; appliedOrigins: string[] } {
    const snap = this.stmts.snap.get(docName) as { state: Buffer; seq_upto: number; applied_origins: string } | undefined
    const from = snap?.seq_upto ?? 0
    const rows = this.stmts.updates.all(docName, from) as { seq: number; update: Buffer }[]
    return {
      state: snap && snap.state.length ? new Uint8Array(snap.state) : null,
      updates: rows.map((r) => new Uint8Array(r.update)),
      appliedOrigins: snap ? (JSON.parse(snap.applied_origins) as string[]) : [],
    }
  }

  appendUpdate(docName: string, update: Uint8Array): void {
    const tx = this.db.$client.transaction(() => {
      const m = (this.stmts.maxSeq.get(docName) as { m: number }).m
      const snap = this.stmts.snap.get(docName) as { seq_upto: number } | undefined
      const seq = Math.max(m, snap?.seq_upto ?? 0) + 1
      this.stmts.insert.run(docName, seq, Buffer.from(update), Date.now())
    })
    tx()
  }

  updateCount(docName: string): number {
    return (this.stmts.count.get(docName) as { n: number }).n
  }

  compact(docName: string, state: Uint8Array, appliedOrigins: string[]): void {
    const tx = this.db.$client.transaction(() => {
      const m = (this.stmts.maxSeq.get(docName) as { m: number }).m
      const snap = this.stmts.snap.get(docName) as { seq_upto: number } | undefined
      const upto = Math.max(m, snap?.seq_upto ?? 0)
      this.stmts.upsertSnap.run(docName, Buffer.from(state), upto, JSON.stringify(appliedOrigins.slice(-500)), Date.now())
      this.stmts.delUpTo.run(docName, upto)
    })
    tx()
  }

  saveOrigins(docName: string, appliedOrigins: string[]): void {
    this.stmts.origins.run(docName, JSON.stringify(appliedOrigins.slice(-500)), Date.now())
  }

  saveSummary(docName: string, summary: ArtifactSummary): void {
    this.stmts.summary.run(reqIdOf(docName), JSON.stringify(summary), Date.now())
  }
}
