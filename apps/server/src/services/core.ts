import { nanoid } from 'nanoid'
import {
  agents,
  and,
  attachments,
  channels,
  eq,
  gateStates,
  inArray,
  projectMembers,
  projects,
  proposals,
  requirements,
  users,
  type DB,
} from '@specgate/db'
import {
  DomainError,
  type AgentConfigDTO,
  type GateStateDTO,
  type MemberDTO,
  type MessageDTO,
  type ProjectDTO,
  type ProposalDTO,
  type RequirementDTO,
} from '@specgate/shared'
import * as S from '@specgate/db'

export const id = () => nanoid(12)

export function toProject(p: typeof projects.$inferSelect): ProjectDTO {
  return { id: p.id, name: p.name, description: p.description, color: p.color, abbr: p.abbr, createdAt: p.createdAt }
}

export function toAgent(a: typeof agents.$inferSelect): AgentConfigDTO {
  return {
    id: a.id,
    projectId: a.projectId,
    name: a.name,
    role: a.role,
    roleKey: a.roleKey,
    color: a.color,
    owns: a.owns,
    modelId: a.modelId,
    writeMode: a.writeMode,
    skills: a.skills,
    promptExtra: a.promptExtra,
    escalationRules: a.escalationRules,
    enabled: a.enabled,
  }
}

export function toGate(g: typeof gateStates.$inferSelect | undefined): GateStateDTO | null {
  if (!g) return null
  return { reqId: g.reqId, items: g.items, ready: g.ready, total: g.total, blocking: g.blocking, passed: g.passed, updatedAt: g.updatedAt }
}

export function toReq(db: DB, r: typeof requirements.$inferSelect): RequirementDTO {
  const ch = db.select({ id: channels.id }).from(channels).where(eq(channels.reqId, r.id)).get()
  const g = db.select().from(gateStates).where(eq(gateStates.reqId, r.id)).get()
  return {
    id: r.id,
    projectId: r.projectId,
    number: r.number,
    featureId: r.featureId,
    title: r.title,
    description: r.description,
    priority: r.priority,
    level: r.level,
    status: r.status,
    ownerId: r.ownerId,
    iteration: r.iteration,
    source: r.source,
    docName: r.docName,
    channelId: ch?.id ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    gate: toGate(g),
  }
}

export function toProposal(p: typeof proposals.$inferSelect): ProposalDTO {
  return {
    id: p.id,
    reqId: p.reqId,
    artifact: p.artifact,
    agentId: p.agentId,
    runId: p.runId,
    ops: p.ops,
    preview: p.preview,
    rationale: p.rationale,
    sources: p.sources,
    baseVersionNo: p.baseVersionNo,
    status: p.status,
    decidedBy: p.decidedBy,
    decidedAt: p.decidedAt,
    createdAt: p.createdAt,
  }
}

export function toMessages(db: DB, rows: (typeof S.messages.$inferSelect)[]): MessageDTO[] {
  if (!rows.length) return []
  const userIds = [...new Set(rows.filter((r) => r.authorKind === 'user' && r.authorId).map((r) => r.authorId!))]
  const agentIds = [...new Set(rows.filter((r) => r.authorKind === 'agent' && r.authorId).map((r) => r.authorId!))]
  const us = userIds.length ? db.select().from(users).where(inArray(users.id, userIds)).all() : []
  const as = agentIds.length ? db.select().from(agents).where(inArray(agents.id, agentIds)).all() : []
  const atts = db
    .select()
    .from(attachments)
    .where(inArray(attachments.messageId, rows.map((r) => r.id)))
    .all()
  const chs = db
    .select()
    .from(channels)
    .where(inArray(channels.id, [...new Set(rows.map((r) => r.channelId))]))
    .all()
  const replyIds = [...new Set(rows.map((r) => r.replyTo).filter((x): x is string => Boolean(x)))]
  const replies = replyIds.length ? db.select().from(S.messages).where(inArray(S.messages.id, replyIds)).all() : []
  const replyAuthorsU = replies.length ? db.select().from(users).where(inArray(users.id, replies.map((r) => r.authorId ?? ''))).all() : []
  const replyAuthorsA = replies.length ? db.select().from(agents).where(inArray(agents.id, replies.map((r) => r.authorId ?? ''))).all() : []
  const kbIds = [...new Set(rows.flatMap((r) => r.kbRefs ?? []))]
  const kbs = kbIds.length ? db.select({ id: S.kbDocs.id, name: S.kbDocs.name, category: S.kbDocs.category }).from(S.kbDocs).where(inArray(S.kbDocs.id, kbIds)).all() : []
  const nameOf = (kind: string, id: string | null, us2: typeof us, as2: typeof as) =>
    kind === 'system' ? '系统' : kind === 'agent' ? (as2.find((a) => a.id === id)?.name ?? '智能体') : (us2.find((u) => u.id === id)?.name ?? '成员')
  return rows.map((r) => ({
    id: r.id,
    channelId: r.channelId,
    reqId: chs.find((c) => c.id === r.channelId)?.reqId ?? null,
    authorKind: r.authorKind,
    authorId: r.authorId,
    authorName: r.authorKind === 'system' ? '系统' : r.authorKind === 'agent' ? (as.find((a) => a.id === r.authorId)?.name ?? '智能体') : (us.find((u) => u.id === r.authorId)?.name ?? '成员'),
    body: r.body,
    quotes: r.quotes,
    refs: r.refs,
    attachments: atts.filter((a) => a.messageId === r.id).map((a) => ({ id: a.id, name: a.name, size: a.size, mime: a.mime })),
    proposalIds: r.proposalIds,
    agentRunId: r.agentRunId,
    replyTo: (() => {
      const p = r.replyTo ? replies.find((x) => x.id === r.replyTo) : undefined
      return p ? { id: p.id, authorName: nameOf(p.authorKind, p.authorId, replyAuthorsU, replyAuthorsA), excerpt: p.body.slice(0, 120) || '（附件）' } : null
    })(),
    kbRefs: (r.kbRefs ?? []).map((id) => kbs.find((k) => k.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
    createdAt: r.createdAt,
  }))
}

export function listMembers(db: DB, projectId: string): MemberDTO[] {
  return db
    .select({ m: projectMembers, u: users })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId))
    .all()
    .map(({ m, u }) => ({ userId: u.id, name: u.name, initials: u.initials, email: u.email, role: m.role, perm: m.perm, signoff: m.signoff }))
}

/** 项目成员；组织管理员即使未加入也隐式拥有管理员权限（implicit=true） */
export function getMember(db: DB, projectId: string, userId: string): (typeof projectMembers.$inferSelect & { implicit?: boolean }) | undefined {
  const m = db
    .select()
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .get()
  if (m) return m
  const row = db.$client
    .prepare(`SELECT om.role, om.joined_at FROM projects p JOIN org_members om ON om.org_id = p.org_id JOIN organizations o ON o.id = p.org_id
              WHERE p.id = ? AND om.user_id = ? AND om.suspended_at IS NULL AND o.deleted_at IS NULL`)
    .get(projectId, userId) as { role: string; joined_at: number } | undefined
  if (!row || (row.role !== 'owner' && row.role !== 'admin')) return undefined
  return { projectId, userId, role: 'product', perm: 'admin', signoff: null, joinedAt: row.joined_at, implicit: true }
}

export function mustReq(db: DB, reqId: string) {
  const r = db.select().from(requirements).where(eq(requirements.id, reqId)).get()
  if (!r) throw new DomainError('NOT_FOUND', '需求不存在')
  return r
}

export function reqByNumber(db: DB, projectId: string, n: number) {
  const r = db
    .select()
    .from(requirements)
    .where(and(eq(requirements.projectId, projectId), eq(requirements.number, n)))
    .get()
  if (!r) throw new DomainError('NOT_FOUND', '需求不存在')
  return r
}

export function reqChannel(db: DB, reqId: string) {
  return db.select().from(channels).where(eq(channels.reqId, reqId)).get()
}

export function projectAgents(db: DB, projectId: string) {
  return db.select().from(agents).where(eq(agents.projectId, projectId)).all()
}

/** 简单的按 key 串行化锁（同一需求的采纳、签核串行执行） */
const locks = new Map<string, Promise<unknown>>()
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve()
  const p = prev.then(fn, fn)
  const tail = p.catch(() => {})
  locks.set(key, tail)
  try {
    return await p
  } finally {
    if (locks.get(key) === tail) locks.delete(key)
  }
}
