import { acceptanceEvidence, desc, docVersions, eq, requirements, users } from '@specgate/db'
import { can, transition } from '@specgate/domain'
import { toMarkdownJSON } from '@specgate/collab-core'
import { DomainError, type DomainEvent } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { getMember, id, mustReq, projectAgents, reqChannel, toReq, withLock } from './core.js'
import { addInbox, signers } from './inbox.js'
import { addKbText } from './kb.js'
import { insertMessage, messageEvent } from './message.js'
import { currentVersionNo } from './proposal.js'

export interface ImplPackage {
  reqId: string
  projectId: string
  title: string
  specMd: string
  techMd: string
  acMd: string
  ac: { id: string; label: string; given: string; when: string; then: string; method: string }[]
  versionNo: number
  callbackUrl: string
  callbackToken: string
}

export interface ImplementationAdapter {
  submit(pkg: ImplPackage): Promise<void>
}

/** 把规约包 POST 给外部编码 Agent，由它通过回调接口登记证据 */
export function webhookAdapter(url: string): ImplementationAdapter {
  return {
    submit: async (pkg) => {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pkg), signal: AbortSignal.timeout(15_000) })
      if (!res.ok) throw new DomainError('LLM_ERROR', `外部实现服务返回 ${res.status}`)
    },
  }
}

/** 内置模拟实现：James 逐条“实现”并登记 AC 证据，用于演示和测试 */
export function simulatedAdapter(deps: Deps, delayMs = 1500): ImplementationAdapter {
  return {
    submit: async (pkg) => {
      const james = projectAgents(deps.db, pkg.projectId).find((a) => a.roleKey === 'dev' && a.enabled)
      const say = (body: string) => {
        const ch = reqChannel(deps.db, pkg.reqId)
        if (ch) deps.bus.publish(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: james ? 'agent' : 'system', authorId: james?.id ?? null, body })))
      }
      setTimeout(() => {
        try {
          say(`收到规约包 v${pkg.versionNo}，开始实现：拆成 ${Math.max(1, pkg.ac.length)} 个子任务，每个子任务对应一条验收标准。`)
          for (const a of pkg.ac) recordEvidence(deps, pkg.reqId, { acId: a.id, title: `${a.label} ${a.then.slice(0, 40)}`, status: 'passed', summary: `${a.method.toUpperCase()} 自动化用例通过`, reportedBy: james?.name ?? '模拟实现' })
          recordEvidence(deps, pkg.reqId, { acId: null, title: '质量门禁', status: 'passed', summary: '单测覆盖率 86% · 安全扫描 0 高危 · 回归用例全部通过', reportedBy: james?.name ?? '模拟实现' })
          implementationDone(deps, pkg.reqId, `实现完成，${pkg.ac.length} 条验收标准的证据已登记，请验收。`)
        } catch (e) {
          deps.log.error('simulated implementation failed', e)
        }
      }, delayMs)
    },
  }
}

let adapterOverride: ImplementationAdapter | null = null
export function setImplementationAdapter(a: ImplementationAdapter | null) {
  adapterOverride = a
}
function adapter(deps: Deps): ImplementationAdapter {
  return adapterOverride ?? (deps.env.IMPL_WEBHOOK_URL ? webhookAdapter(deps.env.IMPL_WEBHOOK_URL) : simulatedAdapter(deps))
}

async function buildPackage(deps: Deps, reqId: string): Promise<ImplPackage> {
  const req = mustReq(deps.db, reqId)
  const a = await deps.collab.exportJson(req.docName)
  return {
    reqId,
    projectId: req.projectId,
    title: `REQ-${req.number} ${req.title}`,
    specMd: toMarkdownJSON(a, 'spec'),
    techMd: toMarkdownJSON(a, 'tech'),
    acMd: toMarkdownJSON(a, 'ac'),
    ac: a.ac.map((x) => ({ id: x.id, label: `AC${x.no ?? '?'}`, given: x.given, when: x.when, then: x.then, method: x.method })),
    versionNo: currentVersionNo(deps, reqId),
    callbackUrl: `${deps.env.PUBLIC_URL}/hooks/impl/${reqId}`,
    callbackToken: deps.env.IMPL_CALLBACK_TOKEN,
  }
}

/** 交付 AI 实现：门禁必须全部通过；冻结版本；状态 → implementing；提交规约包 */
export function handoff(deps: Deps, userId: string, reqId: string) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    const m = getMember(deps.db, req.projectId, userId)
    if (!m || !can({ perm: m.perm, signoff: m.signoff }, 'signoff', 'spec')) throw new DomainError('FORBIDDEN', '只有需求规格签核人可以交付实现')
    const gate = toReq(deps.db, req).gate
    if (!gate?.passed) throw new DomainError('GATE_NOT_PASSED', `门禁未通过，还差 ${gate?.blocking ?? '?'} 项`)
    const next = transition(req.status, 'handoff')
    const snap = await deps.collab.snapshot(req.docName)
    const versionNo = currentVersionNo(deps, reqId) + 1
    deps.db.transaction((tx) => {
      tx.insert(docVersions).values({ id: id(), reqId, versionNo, snapshot: Buffer.from(snap.state, 'base64'), markdown: snap.markdown, reason: 'handoff', createdBy: userId, createdAt: deps.clock() }).run()
      tx.update(requirements).set({ status: next, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
    })
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const ch = reqChannel(deps.db, reqId)!
    const dto = toReq(deps.db, mustReq(deps.db, reqId))
    deps.bus.publishAll([
      messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 把规约 v${versionNo} 交付给智能体实现，产物已冻结` })),
      { type: 'req.updated', topic: `project:${req.projectId}`, req: dto },
      { type: 'req.updated', topic: `req:${reqId}`, req: dto },
    ])
    await adapter(deps).submit(await buildPackage(deps, reqId))
    return dto
  })
}

export function recordEvidence(deps: Deps, reqId: string, e: { acId: string | null; title: string; status: 'passed' | 'failed' | 'info'; summary: string; artifactUrl?: string | null; reportedBy: string }) {
  const req = mustReq(deps.db, reqId)
  if (req.status !== 'implementing' && req.status !== 'accepting') throw new DomainError('INVALID_TRANSITION', '需求不在实现或验收阶段')
  const eid = id()
  deps.db.insert(acceptanceEvidence).values({ id: eid, reqId, acId: e.acId, title: e.title, status: e.status, summary: e.summary, artifactUrl: e.artifactUrl ?? null, reportedBy: e.reportedBy, createdAt: deps.clock() }).run()
  deps.bus.publish({ type: 'req.updated', topic: `req:${reqId}`, req: toReq(deps.db, req) })
  return eid
}

export function listEvidence(deps: Deps, reqId: string) {
  return deps.db.select().from(acceptanceEvidence).where(eq(acceptanceEvidence.reqId, reqId)).orderBy(desc(acceptanceEvidence.createdAt)).all()
}

export function implementationDone(deps: Deps, reqId: string, note: string) {
  const req = mustReq(deps.db, reqId)
  const next = transition(req.status, 'implementation_done')
  deps.db.update(requirements).set({ status: next, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
  const ch = reqChannel(deps.db, reqId)!
  const dto = toReq(deps.db, mustReq(deps.db, reqId))
  const events: DomainEvent[] = [
    messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: note || '实现完成，进入验收' })),
    { type: 'req.updated', topic: `project:${req.projectId}`, req: dto },
    { type: 'req.updated', topic: `req:${reqId}`, req: dto },
    ...addInbox(deps, signers(deps, req.projectId, 'spec').map((u) => ({ projectId: req.projectId, userId: u, type: 'acceptance' as const, title: `REQ-${req.number} ${req.title} 待验收`, body: '查看验收证据并在测试环境体验抽查', reqId, refId: `accept:${reqId}` }))),
  ]
  deps.bus.publishAll(events)
}

const CAUSE_LABEL = { spec: '需求没写清', tech: '方案偏差', ac: '验收标准遗漏', impl: '实现偏差' } as const

export function decideAcceptance(deps: Deps, userId: string, reqId: string, input: { decision: 'accept' | 'reject'; reason?: string; cause?: keyof typeof CAUSE_LABEL }) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    const m = getMember(deps.db, req.projectId, userId)
    if (!m || !can({ perm: m.perm, signoff: m.signoff }, 'signoff', 'spec')) throw new DomainError('FORBIDDEN', '只有需求规格签核人可以验收')
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const ch = reqChannel(deps.db, reqId)!
    const next = transition(req.status, input.decision)
    deps.db.update(requirements).set({ status: next, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
    const events: DomainEvent[] = []
    if (input.decision === 'accept') {
      events.push(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 验收通过，需求关闭` })))
    } else {
      const cause = CAUSE_LABEL[input.cause ?? 'impl']
      // 偏差回流：记入知识库，供智能体后续检索
      addKbText(deps, userId, req.projectId, { name: `REQ-${req.number} 偏差：${(input.reason ?? '').slice(0, 30)}`, category: '偏差记录', text: `需求：REQ-${req.number} ${req.title}\n归因：${cause}\n描述：${input.reason ?? ''}\n记录人：${user.name}` })
      events.push(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 打回修改（${cause}）：${input.reason ?? ''}。偏差已记入知识库「偏差记录」` })))
    }
    const dto = toReq(deps.db, mustReq(deps.db, reqId))
    events.push({ type: 'req.updated', topic: `project:${req.projectId}`, req: dto }, { type: 'req.updated', topic: `req:${reqId}`, req: dto })
    deps.bus.publishAll(events)
    if (input.decision === 'reject') await adapter(deps).submit(await buildPackage(deps, reqId))
    return dto
  })
}
