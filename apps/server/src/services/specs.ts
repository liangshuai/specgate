import { and, desc, docVersions, eq, features, inArray, kbDocs, repos, reqRefs, requirements } from '@specgate/db'
import { DomainError, REQ_STATUS_LABEL } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { mustReq, reqByNumber } from './core.js'

/** 历史规约：每个需求最新版本的规约全文，支持按标题与正文检索 */
export function listSpecs(deps: Deps, pid: string, q = '', limit = 100) {
  const reqs = deps.db.select().from(requirements).where(eq(requirements.projectId, pid)).all()
  if (!reqs.length) return []
  const vers = deps.db
    .select({ reqId: docVersions.reqId, versionNo: docVersions.versionNo, markdown: docVersions.markdown, createdAt: docVersions.createdAt, reason: docVersions.reason })
    .from(docVersions)
    .where(inArray(docVersions.reqId, reqs.map((r) => r.id)))
    .orderBy(desc(docVersions.versionNo))
    .all()
  const fs = deps.db.select({ id: features.id, name: features.name, number: features.number }).from(features).where(eq(features.projectId, pid)).all()
  const query = q.trim()
  const out = []
  for (const r of reqs.sort((a, b) => b.updatedAt - a.updatedAt)) {
    const vs = vers.filter((v) => v.reqId === r.id)
    const latest = vs[0]
    if (!latest) continue
    if (query && !r.title.includes(query) && !latest.markdown.includes(query)) continue
    const i = query ? latest.markdown.indexOf(query) : -1
    out.push({
      number: r.number,
      title: r.title,
      status: r.status,
      statusLabel: REQ_STATUS_LABEL[r.status],
      level: r.level,
      feature: fs.find((f) => f.id === r.featureId) ?? null,
      versions: vs.length,
      latestVersion: latest.versionNo,
      frozen: vs.some((v) => v.reason === 'handoff'),
      updatedAt: latest.createdAt,
      snippet: i >= 0 ? '…' + latest.markdown.slice(Math.max(0, i - 30), i + 60).replace(/\n/g, ' ') + '…' : latest.markdown.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.slice(0, 90) ?? '',
    })
    if (out.length >= limit) break
  }
  return out
}

export function readSpec(deps: Deps, pid: string, num: number, versionNo?: number) {
  const r = reqByNumber(deps.db, pid, num)
  const v = deps.db
    .select()
    .from(docVersions)
    .where(and(eq(docVersions.reqId, r.id), versionNo ? eq(docVersions.versionNo, versionNo) : undefined))
    .orderBy(desc(docVersions.versionNo))
    .get()
  if (!v) throw new DomainError('NOT_FOUND', '这个需求还没有规约版本')
  return { number: r.number, title: r.title, versionNo: v.versionNo, markdown: v.markdown }
}

/* ---------- 需求参考资料 ---------- */

export function listRefs(deps: Deps, reqId: string) {
  const req = mustReq(deps.db, reqId)
  const rows = deps.db.select().from(reqRefs).where(eq(reqRefs.reqId, reqId)).all()
  const ids = (k: string) => rows.filter((r) => r.kind === k).map((r) => r.refId)
  const kb = ids('kb').length ? deps.db.select({ id: kbDocs.id, name: kbDocs.name, category: kbDocs.category }).from(kbDocs).where(inArray(kbDocs.id, ids('kb'))).all() : []
  const specs = ids('spec').length ? deps.db.select({ id: requirements.id, number: requirements.number, title: requirements.title, status: requirements.status }).from(requirements).where(and(inArray(requirements.id, ids('spec')), eq(requirements.projectId, req.projectId))).all() : []
  const rs = ids('repo').length ? deps.db.select({ id: repos.id, name: repos.name, status: repos.status, fileCount: repos.fileCount }).from(repos).where(inArray(repos.id, ids('repo'))).all() : []
  return rows
    .map((r) => {
      const t = r.kind === 'kb' ? kb.find((x) => x.id === r.refId) : r.kind === 'spec' ? specs.find((x) => x.id === r.refId) : rs.find((x) => x.id === r.refId)
      return t ? { kind: r.kind, refId: r.refId, note: r.note, target: t } : null
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
}

export function addRef(deps: Deps, userId: string, reqId: string, input: { kind: 'kb' | 'spec' | 'repo'; refId: string; note: string }) {
  const req = mustReq(deps.db, reqId)
  const ok =
    input.kind === 'kb'
      ? deps.db.select().from(kbDocs).where(and(eq(kbDocs.id, input.refId), eq(kbDocs.projectId, req.projectId))).get()
      : input.kind === 'repo'
        ? deps.db.select().from(repos).where(and(eq(repos.id, input.refId), eq(repos.projectId, req.projectId))).get()
        : input.refId !== reqId && deps.db.select().from(requirements).where(and(eq(requirements.id, input.refId), eq(requirements.projectId, req.projectId))).get()
  if (!ok) throw new DomainError('NOT_FOUND', '引用对象不存在')
  deps.db.insert(reqRefs).values({ reqId, ...input, createdBy: userId, createdAt: deps.clock() }).onConflictDoUpdate({ target: [reqRefs.reqId, reqRefs.kind, reqRefs.refId], set: { note: input.note } }).run()
  deps.bus.publish({ type: 'refs.changed', topic: `req:${reqId}` })
}

export function removeRef(deps: Deps, reqId: string, kind: 'kb' | 'spec' | 'repo', refId: string) {
  deps.db.delete(reqRefs).where(and(eq(reqRefs.reqId, reqId), eq(reqRefs.kind, kind), eq(reqRefs.refId, refId))).run()
  deps.bus.publish({ type: 'refs.changed', topic: `req:${reqId}` })
}

/** 给智能体的参考资料文本：知识库全文、历史规约、关联代码库列表 */
export function refsForAgent(deps: Deps, reqId: string): { text: string; repoIds: string[] } {
  const refs = listRefs(deps, reqId)
  const parts: string[] = []
  const repoIds: string[] = []
  for (const r of refs) {
    if (r.kind === 'kb') {
      const d = deps.db.select().from(kbDocs).where(eq(kbDocs.id, r.refId)).get()
      if (d) parts.push(`### 知识库：${d.category} / ${d.name}${r.note ? `（${r.note}）` : ''}\n${d.contentText.slice(0, 6000)}`)
    } else if (r.kind === 'spec') {
      const v = deps.db.select().from(docVersions).where(eq(docVersions.reqId, r.refId)).orderBy(desc(docVersions.versionNo)).get()
      const q = deps.db.select().from(requirements).where(eq(requirements.id, r.refId)).get()
      if (v && q) parts.push(`### 历史规约：REQ-${q.number} ${q.title} v${v.versionNo}${r.note ? `（${r.note}）` : ''}\n${v.markdown.slice(0, 6000)}`)
    } else {
      const t = r.target as { id: string; name: string; fileCount: number }
      repoIds.push(t.id)
      parts.push(`### 关联代码库：${t.name}（id ${t.id}，${t.fileCount} 个文件）${r.note ? `，${r.note}` : ''}。用 search_code / read_code 查看。`)
    }
  }
  return { text: parts.join('\n\n'), repoIds }
}
