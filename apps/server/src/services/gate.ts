import { artifactSummaries, eq, and, isNull, gateOverrides, gateStates, gateRules, requirements, signoffs, users, inArray } from '@specgate/db'
import { computeGate, transition, type CustomCheck, type GateRuleMatrix } from '@specgate/domain'
import type { ArtifactSummary, DomainEvent, SignoffKey } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { mustReq, toReq } from './core.js'

export function getSummary(deps: Deps, reqId: string): ArtifactSummary | null {
  return deps.db.select().from(artifactSummaries).where(eq(artifactSummaries.reqId, reqId)).get()?.summary ?? null
}

export function validSignoffs(deps: Deps, reqId: string) {
  return deps.db
    .select()
    .from(signoffs)
    .where(and(eq(signoffs.reqId, reqId), isNull(signoffs.revokedAt)))
    .all()
}

/** 签核记录的哈希与当前产物哈希不一致时撤销（ux 与 ac 共用 ac 哈希） */
export function revokeStaleSignoffs(deps: Deps, reqId: string, summary: ArtifactSummary): SignoffKey[] {
  const revoked: SignoffKey[] = []
  for (const s of validSignoffs(deps, reqId)) {
    const key = s.artifact === 'ux' ? 'ac' : s.artifact
    if ((summary.hashes[key] ?? '') !== s.contentHash) {
      deps.db.update(signoffs).set({ revokedAt: deps.clock() }).where(eq(signoffs.id, s.id)).run()
      revoked.push(s.artifact)
    }
  }
  return revoked
}

/** 重算门禁并按结果推进 / 回退需求状态；返回要发布的事件 */
export function recomputeGate(deps: Deps, reqId: string): DomainEvent[] {
  const req = mustReq(deps.db, reqId)
  const summary = getSummary(deps, reqId)
  const signed: Partial<Record<SignoffKey, boolean>> = {}
  for (const s of validSignoffs(deps, reqId)) signed[s.artifact] = true
  const custom = deps.db.select().from(gateRules).where(eq(gateRules.projectId, req.projectId)).get()
  const ovs = deps.db.select().from(gateOverrides).where(and(eq(gateOverrides.reqId, reqId), isNull(gateOverrides.revokedAt))).all()
  const names = ovs.length ? deps.db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ovs.map((o) => o.userId))).all() : []
  const overrides = (custom?.allowWaiver === false ? ovs.filter((o) => o.kind === 'confirm') : ovs).map((o) => ({ key: o.key, kind: o.kind, by: names.find((n) => n.id === o.userId)?.name ?? '成员', reason: o.reason, at: o.createdAt }))
  const g = computeGate({
    reqId,
    level: req.level,
    summary,
    signed,
    now: deps.clock(),
    overrides,
    ...(custom
      ? { rules: custom.matrix as GateRuleMatrix, vagueWords: custom.vagueWords, autoRatio: custom.autoRatio ?? undefined, customChecks: (custom.customChecks as CustomCheck[] | null) ?? [] }
      : {}),
  })
  deps.db
    .insert(gateStates)
    .values({ reqId, items: g.items, ready: g.ready, total: g.total, blocking: g.blocking, passed: g.passed, updatedAt: g.updatedAt })
    .onConflictDoUpdate({ target: gateStates.reqId, set: { items: g.items, ready: g.ready, total: g.total, blocking: g.blocking, passed: g.passed, updatedAt: g.updatedAt } })
    .run()
  let status = req.status
  if (summary && summary.rules.length > 0 && status === 'drafting') status = transition(status, 'first_rule_accepted')
  if (g.passed && (status === 'drafting' || status === 'discussing')) status = transition(status, 'all_gates_passed')
  if (!g.passed && status === 'ready') status = transition(status, 'content_changed')
  if (status !== req.status) deps.db.update(requirements).set({ status, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
  const dto = toReq(deps.db, mustReq(deps.db, reqId))
  return [
    { type: 'gate.updated', topic: `req:${reqId}`, reqId, gate: g },
    { type: 'req.updated', topic: `project:${req.projectId}`, req: dto },
    { type: 'req.updated', topic: `req:${reqId}`, req: dto },
  ]
}
