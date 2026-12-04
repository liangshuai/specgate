import { and, desc, docVersions, eq } from '@specgate/db'
import { isEditable } from '@specgate/domain'
import { DomainError } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, mustReq, reqChannel, withLock } from './core.js'
import { recomputeGate, revokeStaleSignoffs } from './gate.js'
import { insertMessage, messageEvent } from './message.js'
import { currentVersionNo } from './proposal.js'
import { users } from '@specgate/db'

export function listVersions(deps: Deps, reqId: string) {
  return deps.db
    .select({ versionNo: docVersions.versionNo, reason: docVersions.reason, createdBy: docVersions.createdBy, createdAt: docVersions.createdAt })
    .from(docVersions)
    .where(eq(docVersions.reqId, reqId))
    .orderBy(desc(docVersions.versionNo))
    .all()
}

export function getVersion(deps: Deps, reqId: string, no: number) {
  const v = deps.db.select().from(docVersions).where(and(eq(docVersions.reqId, reqId), eq(docVersions.versionNo, no))).get()
  if (!v) throw new DomainError('NOT_FOUND', '版本不存在')
  return v
}

/** 回滚：按 id 把文档改写回历史版本内容，并生成新版本（保留完整历史） */
export function restoreVersion(deps: Deps, userId: string, reqId: string, no: number) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    if (!isEditable(req.status)) throw new DomainError('INVALID_TRANSITION', '需求已进入实现或验收，不能回滚产物')
    const v = getVersion(deps, reqId, no)
    const { summary } = await deps.collab.restore(req.docName, v.snapshot.toString('base64'), `restore:v${no}:${Date.now()}`)
    const snap = await deps.collab.snapshot(req.docName)
    const versionNo = currentVersionNo(deps, reqId) + 1
    deps.db.insert(docVersions).values({ id: id(), reqId, versionNo, snapshot: Buffer.from(snap.state, 'base64'), markdown: snap.markdown, reason: `restore:v${no}`, createdBy: userId, createdAt: deps.clock() }).run()
    revokeStaleSignoffs(deps, reqId, summary)
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const ch = reqChannel(deps.db, reqId)!
    deps.bus.publishAll([messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 把产物回滚到 v${no}（生成 v${versionNo}）` })), ...recomputeGate(deps, reqId)])
    return versionNo
  })
}
