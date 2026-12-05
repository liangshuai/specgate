import { and, eq, gateOverrides, isNull } from '@specgate/db'
import { can, isEditable, type CustomCheck } from '@specgate/domain'
import { DomainError } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { getMember, id, mustReq, reqChannel, withLock } from './core.js'
import { recomputeGate } from './gate.js'
import { insertMessage, messageEvent } from './message.js'
import { getGateRules } from './settings.js'
import { users } from '@specgate/db'

/** 豁免一项未通过的检查（管理员，需填写原因）或确认一项人工检查（指定签核人） */
export function setOverride(deps: Deps, userId: string, reqId: string, input: { key: string; kind: 'waive' | 'confirm'; reason: string }) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    if (!isEditable(req.status)) throw new DomainError('INVALID_TRANSITION', '需求已交付，门禁不能再调整')
    const m = getMember(deps.db, req.projectId, userId)
    if (!m) throw new DomainError('FORBIDDEN', '不是项目成员')
    const policy = getGateRules(deps, req.projectId)
    let label = input.key
    if (input.kind === 'waive') {
      if (!policy.allowWaiver) throw new DomainError('FORBIDDEN', '项目未开启门禁豁免')
      if (m.perm !== 'admin') throw new DomainError('FORBIDDEN', '只有管理员可以豁免检查项')
      if (input.reason.trim().length < 4) throw new DomainError('VALIDATION', '请写明豁免原因')
    } else {
      const c = policy.customChecks.find((x: CustomCheck) => x.id === input.key)
      if (!c) throw new DomainError('NOT_FOUND', '人工检查项不存在')
      label = c.label
      const ok = c.confirmBy === 'admin' ? m.perm === 'admin' : can({ perm: m.perm, signoff: m.signoff }, 'signoff', c.confirmBy)
      if (!ok) throw new DomainError('FORBIDDEN', '你不是这项检查的确认人')
    }
    deps.db.update(gateOverrides).set({ revokedAt: deps.clock() }).where(and(eq(gateOverrides.reqId, reqId), eq(gateOverrides.key, input.key), isNull(gateOverrides.revokedAt))).run()
    deps.db.insert(gateOverrides).values({ id: id(), reqId, key: input.key, kind: input.kind, reason: input.reason, userId, createdAt: deps.clock() }).run()
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const ch = reqChannel(deps.db, reqId)
    const body = input.kind === 'waive' ? `${user.name} 豁免了门禁检查「${input.key}」：${input.reason}` : `${user.name} 确认了人工检查「${label}」${input.reason ? `：${input.reason}` : ''}`
    deps.bus.publishAll([...(ch ? [messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body }))] : []), ...recomputeGate(deps, reqId)])
  })
}

export function revokeOverride(deps: Deps, userId: string, reqId: string, key: string) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    const m = getMember(deps.db, req.projectId, userId)
    if (!m || m.perm === 'readonly') throw new DomainError('FORBIDDEN', '没有权限')
    deps.db.update(gateOverrides).set({ revokedAt: deps.clock() }).where(and(eq(gateOverrides.reqId, reqId), eq(gateOverrides.key, key), isNull(gateOverrides.revokedAt))).run()
    deps.bus.publishAll(recomputeGate(deps, reqId))
  })
}
