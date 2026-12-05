import { previewOps } from '@specgate/collab-core'
import { can, isEditable } from '@specgate/domain'
import { and, docVersions, eq, desc, proposals, signoffs, users } from '@specgate/db'
import { DomainError, type ArtifactKey, type DomainEvent, type ProposalDTO, type ProposalOp, type SignoffKey, type SourceRef } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { getMember, id, mustReq, projectAgents, reqChannel, toProposal, withLock } from './core.js'
import { recomputeGate, revokeStaleSignoffs } from './gate.js'
import { addInbox, resolveInboxByRef, signers } from './inbox.js'
import { messageEvent, insertMessage } from './message.js'

export function currentVersionNo(deps: Deps, reqId: string): number {
  return deps.db.select({ n: docVersions.versionNo }).from(docVersions).where(eq(docVersions.reqId, reqId)).orderBy(desc(docVersions.versionNo)).get()?.n ?? 0
}

export async function createProposal(
  deps: Deps,
  input: { reqId: string; agentId: string; runId: string; artifact: ArtifactKey; ops: ProposalOp[]; rationale: string; sources: SourceRef[] },
): Promise<ProposalDTO> {
  const req = mustReq(deps.db, input.reqId)
  const artifacts = await deps.collab.exportJson(req.docName)
  const pid = id()
  deps.db
    .insert(proposals)
    .values({ id: pid, reqId: req.id, artifact: input.artifact, agentId: input.agentId, runId: input.runId, ops: input.ops, preview: previewOps(artifacts, input.ops), rationale: input.rationale, sources: input.sources, baseVersionNo: currentVersionNo(deps, req.id), status: 'pending', createdAt: deps.clock() })
    .run()
  const dto = toProposal(deps.db.select().from(proposals).where(eq(proposals.id, pid)).get()!)
  const key: SignoffKey = input.artifact === 'questions' ? 'spec' : input.artifact
  deps.bus.publishAll([
    { type: 'proposal.created', topic: `req:${req.id}`, proposal: dto },
    ...addInbox(
      deps,
      signers(deps, req.projectId, key).map((u) => ({ projectId: req.projectId, userId: u, type: 'proposal' as const, title: `REQ-${req.number} 有新提案待采纳`, body: dto.preview.map((p) => p.label).join('、'), reqId: req.id, refId: pid })),
    ),
  ])
  return dto
}

function assertCanDecide(deps: Deps, userId: string, projectId: string, artifact: ArtifactKey) {
  const m = getMember(deps.db, projectId, userId)
  if (!m || !can({ perm: m.perm, signoff: m.signoff }, 'proposal.decide', artifact)) throw new DomainError('FORBIDDEN', '只有该产物的签核人可以采纳或驳回提案')
}

/** 采纳：校验 → collab 单事务执行（幂等）→ 快照版本 → 记账 → 重算门禁 → 触发后续智能体 */
export function acceptProposal(deps: Deps, userId: string, proposalId: string): Promise<ProposalDTO> {
  const p0 = deps.db.select().from(proposals).where(eq(proposals.id, proposalId)).get()
  if (!p0) throw new DomainError('NOT_FOUND', '提案不存在')
  return withLock(`req:${p0.reqId}`, async () => {
    const p = deps.db.select().from(proposals).where(eq(proposals.id, proposalId)).get()!
    if (p.status !== 'pending') throw new DomainError('PROPOSAL_STALE', '提案已处理')
    const req = mustReq(deps.db, p.reqId)
    assertCanDecide(deps, userId, req.projectId, p.artifact)
    if (!isEditable(req.status)) throw new DomainError('INVALID_TRANSITION', '需求已进入实现或验收，不能再修改产物')
    const ch = reqChannel(deps.db, req.id)!
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const events: DomainEvent[] = []

    const res = await deps.collab.apply(req.docName, p.ops, `proposal:${p.id}`)
    if (!res.ok) {
      deps.db.update(proposals).set({ status: 'conflict', decidedAt: deps.clock(), decidedBy: userId }).where(eq(proposals.id, p.id)).run()
      const dto = toProposal(deps.db.select().from(proposals).where(eq(proposals.id, p.id)).get()!)
      deps.bus.publishAll([
        { type: 'proposal.updated', topic: `req:${req.id}`, proposal: dto },
        messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `提案无法采纳：${res.conflicts.map((c) => c.reason).join('；')}。请让智能体基于最新内容重新生成。` })),
      ])
      throw new DomainError('PROPOSAL_CONFLICT', '产物内容已变化，提案无法直接采纳', res.conflicts)
    }

    const snap = await deps.collab.snapshot(req.docName)
    const versionNo = currentVersionNo(deps, req.id) + 1
    const now = deps.clock()
    deps.db.transaction((tx) => {
      tx.insert(docVersions).values({ id: id(), reqId: req.id, versionNo, snapshot: Buffer.from(snap.state, 'base64'), markdown: snap.markdown, reason: `proposal:${p.id}`, createdBy: userId, createdAt: now }).run()
      tx.update(proposals).set({ status: 'accepted', decidedBy: userId, decidedAt: now, resultVersionNo: versionNo }).where(eq(proposals.id, p.id)).run()
    })
    // 同一条目上的其他待处理提案作废
    const touched = new Set(p.ops.flatMap((o) => ('ruleId' in o ? [o.ruleId] : 'acId' in o ? [o.acId] : 'questionId' in o ? [o.questionId] : [])))
    if (touched.size) {
      for (const other of deps.db.select().from(proposals).where(and(eq(proposals.reqId, req.id), eq(proposals.status, 'pending'))).all()) {
        if (other.ops.some((o) => ('ruleId' in o && touched.has(o.ruleId)) || ('acId' in o && touched.has(o.acId)) || ('questionId' in o && touched.has(o.questionId)))) {
          deps.db.update(proposals).set({ status: 'superseded', decidedAt: now }).where(eq(proposals.id, other.id)).run()
          events.push({ type: 'proposal.updated', topic: `req:${req.id}`, proposal: toProposal(deps.db.select().from(proposals).where(eq(proposals.id, other.id)).get()!) })
        }
      }
    }
    const dto = toProposal(deps.db.select().from(proposals).where(eq(proposals.id, p.id)).get()!)
    events.push({ type: 'proposal.updated', topic: `req:${req.id}`, proposal: dto })
    events.push(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 采纳了提案：${p.preview.map((x) => x.label).join('、')} · 产物版本 v${versionNo}` })))
    events.push(...resolveInboxByRef(deps, p.id))
    revokeStaleSignoffs(deps, req.id, res.summary)
    events.push(...recomputeGate(deps, req.id))
    deps.bus.publishAll(events)

    // 规则变化后让测试智能体同步验收标准
    if (p.artifact === 'spec' && p.ops.some((o) => o.op === 'add_rule' || o.op === 'update_rule' || o.op === 'remove_rule')) {
      const kent = projectAgents(deps.db, req.projectId).find((a) => a.roleKey === 'test' && a.enabled)
      if (kent) deps.agentRuntime?.enqueue({ projectId: req.projectId, reqId: req.id, agentId: kent.id, trigger: 'proposal_accepted', input: { proposalId: p.id } })
    }
    return dto
  })
}

export function rejectProposal(deps: Deps, userId: string, proposalId: string, reason: string): ProposalDTO {
  const p = deps.db.select().from(proposals).where(eq(proposals.id, proposalId)).get()
  if (!p) throw new DomainError('NOT_FOUND', '提案不存在')
  if (p.status !== 'pending' && p.status !== 'conflict') throw new DomainError('PROPOSAL_STALE', '提案已处理')
  const req = mustReq(deps.db, p.reqId)
  assertCanDecide(deps, userId, req.projectId, p.artifact)
  deps.db.update(proposals).set({ status: 'rejected', decidedBy: userId, decidedAt: deps.clock(), decisionNote: reason }).where(eq(proposals.id, p.id)).run()
  const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  const dto = toProposal(deps.db.select().from(proposals).where(eq(proposals.id, p.id)).get()!)
  const ch = reqChannel(deps.db, req.id)!
  deps.bus.publishAll([
    { type: 'proposal.updated', topic: `req:${req.id}`, proposal: dto },
    messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 驳回了提案${reason ? `：${reason}` : ''}` })),
    ...resolveInboxByRef(deps, p.id),
  ])
  return dto
}

/** 签核当前版本：记录内容哈希，之后内容变化会自动失效 */
export function signoff(deps: Deps, userId: string, reqId: string, artifact: SignoffKey): Promise<void> {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    const m = getMember(deps.db, req.projectId, userId)
    if (!m || !can({ perm: m.perm, signoff: m.signoff }, 'signoff', artifact)) throw new DomainError('FORBIDDEN', '你不是该产物的签核人')
    if (!isEditable(req.status)) throw new DomainError('INVALID_TRANSITION', '当前状态不能签核')
    const snap = await deps.collab.snapshot(req.docName)
    const versionNo = currentVersionNo(deps, reqId) + 1
    const now = deps.clock()
    const hashKey = artifact === 'ux' ? 'ac' : artifact
    deps.db.transaction((tx) => {
      tx.insert(docVersions).values({ id: id(), reqId, versionNo, snapshot: Buffer.from(snap.state, 'base64'), markdown: snap.markdown, reason: `signoff:${artifact}`, createdBy: userId, createdAt: now }).run()
      tx.insert(signoffs).values({ id: id(), reqId, artifact, versionNo, contentHash: snap.summary.hashes[hashKey] ?? '', userId, createdAt: now }).run()
    })
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const label = { spec: '需求规格', tech: '技术方案', ac: '验收标准', ux: '体验抽查', design: '设计稿' }[artifact]
    const ch = reqChannel(deps.db, reqId)!
    deps.bus.publishAll([messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 签核了${label} v${versionNo}` })), ...recomputeGate(deps, reqId)])
  })
}
