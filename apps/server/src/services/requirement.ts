import { channels, eq, projects, requirements, sql, users, features } from '@specgate/db'
import { transition } from '@specgate/domain'
import type { DomainEvent, Level, Priority, RequirementDTO } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, mustReq, projectAgents, toReq } from './core.js'
import { recomputeGate } from './gate.js'
import { insertMessage, messageEvent, postSystem } from './message.js'

export function createRequirement(
  deps: Deps,
  userId: string,
  projectId: string,
  input: { title: string; description: string; featureId: string | null; priority: Priority; level: Level; iteration: string | null },
): RequirementDTO {
  const now = deps.clock()
  const rid = id()
  deps.db.transaction((tx) => {
    const p = tx.update(projects).set({ reqSeq: sql`${projects.reqSeq} + 1` }).where(eq(projects.id, projectId)).returning({ n: projects.reqSeq }).get()!
    tx.insert(requirements)
      .values({ id: rid, projectId, number: p.n, featureId: input.featureId, title: input.title, description: input.description, priority: input.priority, level: input.level, status: 'backlog', ownerId: userId, iteration: input.iteration, source: '手动创建', docName: `req:${rid}`, createdBy: userId, createdAt: now, updatedAt: now })
      .run()
  })
  const dto = toReq(deps.db, mustReq(deps.db, rid))
  deps.bus.publish({ type: 'req.updated', topic: `project:${projectId}`, req: dto })
  return dto
}

export function createFeature(deps: Deps, projectId: string, input: { name: string; goal: string; scope: string; metric: string; iteration: string | null }) {
  const fid = id()
  deps.db.transaction((tx) => {
    const p = tx.update(projects).set({ featureSeq: sql`${projects.featureSeq} + 1` }).where(eq(projects.id, projectId)).returning({ n: projects.featureSeq }).get()!
    tx.insert(features).values({ id: fid, projectId, number: p.n, ...input, status: 'planning', createdAt: deps.clock() }).run()
  })
  return deps.db.select().from(features).where(eq(features.id, fid)).get()!
}

/** 开启讨论：状态 → drafting、建频道、写系统消息、初始化协同文档、触发 Steve */
export async function startDiscussion(deps: Deps, userId: string, reqId: string): Promise<RequirementDTO> {
  const req = mustReq(deps.db, reqId)
  const next = transition(req.status, 'start_discussion')
  const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  const now = deps.clock()
  const events: DomainEvent[] = []
  const chId = id()
  deps.db.transaction((tx) => {
    tx.update(requirements).set({ status: next, ownerId: req.ownerId ?? userId, updatedAt: now }).where(eq(requirements.id, reqId)).run()
    tx.insert(channels).values({ id: chId, projectId: req.projectId, kind: 'req', reqId, name: `REQ-${req.number}`, createdAt: now }).run()
  })
  events.push(postSystem(deps, chId, `${user.name} 开启了讨论`))
  if (req.description.trim()) events.push(messageEvent(insertMessage(deps, { channelId: chId, authorKind: 'user', authorId: userId, body: req.description })))
  try {
    await deps.collab.init(req.docName, { reqId, title: req.title, background: req.description })
  } catch (e) {
    deps.log.warn('collab init failed, will retry', String(e))
    deps.db.update(requirements).set({ pendingInit: true }).where(eq(requirements.id, reqId)).run()
  }
  events.push(...recomputeGate(deps, reqId))
  deps.bus.publishAll(events)
  const pm = projectAgents(deps.db, req.projectId).find((a) => a.roleKey === 'pm' && a.enabled)
  if (pm) deps.agentRuntime?.enqueue({ projectId: req.projectId, reqId, agentId: pm.id, trigger: 'discussion_started', input: {} })
  return toReq(deps.db, mustReq(deps.db, reqId))
}

/** collab 初始化失败的需求，后台重试 */
export async function retryPendingInit(deps: Deps): Promise<void> {
  const rows = deps.db.select().from(requirements).where(eq(requirements.pendingInit, true)).all()
  for (const r of rows) {
    try {
      await deps.collab.init(r.docName, { reqId: r.id, title: r.title, background: r.description })
      deps.db.update(requirements).set({ pendingInit: false }).where(eq(requirements.id, r.id)).run()
    } catch {
      /* 下次再试 */
    }
  }
}
