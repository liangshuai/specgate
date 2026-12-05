/** 技能、迭代、知识库分类、频道、需求状态与编辑、参与者、智能体运行 */
import { agentRunEvents, agentRuns, agents, and, asc, channels, desc, eq, features, inArray, iterations, kbCategories, kbDocs, messages, proposals, requirements, signoffs, skills, isNull } from '@specgate/db'
import { MANUAL_ACTIONS, transition, isEditable } from '@specgate/domain'
import { DomainError, type ChannelDTO, type DomainEvent, type IterationDTO, type Level, type Priority, type SkillDTO } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { getMember, id, listMembers, mustReq, projectAgents, reqChannel, toReq, withLock } from './core.js'
import { insertMessage, messageEvent } from './message.js'
import { createRequirement } from './requirement.js'
import { users } from '@specgate/db'

/* ---------- 技能 ---------- */

export const toSkill = (s: typeof skills.$inferSelect): SkillDTO => ({ id: s.id, name: s.name, description: s.description, content: s.content, createdAt: s.createdAt, updatedAt: s.updatedAt })
export const listSkills = (deps: Deps, pid: string) => deps.db.select().from(skills).where(eq(skills.projectId, pid)).orderBy(asc(skills.createdAt)).all().map(toSkill)

export function saveSkill(deps: Deps, userId: string, pid: string, input: { id?: string; name: string; description: string; content: string }) {
  const dup = deps.db.select().from(skills).where(and(eq(skills.projectId, pid), eq(skills.name, input.name))).get()
  if (dup && dup.id !== input.id) throw new DomainError('CONFLICT', '已有同名技能')
  const now = deps.clock()
  if (input.id) {
    deps.db.update(skills).set({ name: input.name, description: input.description, content: input.content, updatedAt: now }).where(and(eq(skills.id, input.id), eq(skills.projectId, pid))).run()
    return toSkill(deps.db.select().from(skills).where(eq(skills.id, input.id)).get()!)
  }
  const sid = id()
  deps.db.insert(skills).values({ id: sid, projectId: pid, name: input.name, description: input.description, content: input.content, createdBy: userId, createdAt: now, updatedAt: now }).run()
  return toSkill(deps.db.select().from(skills).where(eq(skills.id, sid)).get()!)
}

export function deleteSkill(deps: Deps, pid: string, sid: string) {
  deps.db.delete(skills).where(and(eq(skills.id, sid), eq(skills.projectId, pid))).run()
  // 从智能体上卸载
  for (const a of deps.db.select().from(agents).where(eq(agents.projectId, pid)).all())
    if (a.skills.includes(sid)) deps.db.update(agents).set({ skills: a.skills.filter((x) => x !== sid) }).where(eq(agents.id, a.id)).run()
}

/** 解析 SKILL.md：frontmatter 中的 name / description，正文为指令 */
export function parseSkillMd(md: string): { name: string; description: string; content: string } {
  const m = md.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/)
  if (!m) return { name: '', description: '', content: md.trim() }
  const fm = Object.fromEntries(m[1]!.split('\n').map((l) => l.split(/:\s*/, 2)).filter((x) => x.length === 2).map(([k, v]) => [k!.trim(), v!.trim().replace(/^["']|["']$/g, '')]))
  return { name: fm.name ?? '', description: fm.description ?? '', content: m[2]!.trim() }
}

/* ---------- 迭代 ---------- */

export const toIteration = (i: typeof iterations.$inferSelect): IterationDTO => ({ ...i })
export function listIterations(deps: Deps, pid: string) {
  return deps.db.select().from(iterations).where(eq(iterations.projectId, pid)).orderBy(asc(iterations.createdAt)).all().map(toIteration)
}

export function saveIteration(deps: Deps, pid: string, input: { id?: string; name: string; goal?: string; startDate?: string | null; endDate?: string | null; status?: IterationDTO['status'] }) {
  const dup = deps.db.select().from(iterations).where(and(eq(iterations.projectId, pid), eq(iterations.name, input.name))).get()
  if (dup && dup.id !== input.id) throw new DomainError('CONFLICT', '已有同名迭代')
  if (input.startDate && input.endDate && input.startDate > input.endDate) throw new DomainError('VALIDATION', '结束日期早于开始日期')
  const v = { name: input.name, goal: input.goal ?? '', startDate: input.startDate ?? null, endDate: input.endDate ?? null, ...(input.status ? { status: input.status } : {}) }
  // 同一时刻只有一个进行中的迭代
  if (input.status === 'active') deps.db.update(iterations).set({ status: 'planned' }).where(and(eq(iterations.projectId, pid), eq(iterations.status, 'active'))).run()
  if (input.id) {
    deps.db.update(iterations).set(v).where(and(eq(iterations.id, input.id), eq(iterations.projectId, pid))).run()
    return toIteration(deps.db.select().from(iterations).where(eq(iterations.id, input.id)).get()!)
  }
  const iid = id()
  deps.db.insert(iterations).values({ id: iid, projectId: pid, status: 'planned', ...v, createdAt: deps.clock() }).run()
  return toIteration(deps.db.select().from(iterations).where(eq(iterations.id, iid)).get()!)
}

/** 删除迭代：其中的需求和特性移到 moveTo（或未排期） */
export function deleteIteration(deps: Deps, pid: string, iid: string, moveTo: string | null) {
  deps.db.transaction((tx) => {
    tx.update(requirements).set({ iteration: moveTo }).where(and(eq(requirements.projectId, pid), eq(requirements.iteration, iid))).run()
    tx.update(features).set({ iteration: moveTo }).where(and(eq(features.projectId, pid), eq(features.iteration, iid))).run()
    tx.delete(iterations).where(and(eq(iterations.id, iid), eq(iterations.projectId, pid))).run()
  })
}

export function assertIteration(deps: Deps, pid: string, iid: string | null | undefined) {
  if (!iid) return
  if (!deps.db.select().from(iterations).where(and(eq(iterations.id, iid), eq(iterations.projectId, pid))).get()) throw new DomainError('VALIDATION', '迭代不存在')
}

/* ---------- 知识库分类 ---------- */

export function listCategories(deps: Deps, pid: string) {
  const cats = deps.db.select().from(kbCategories).where(eq(kbCategories.projectId, pid)).orderBy(asc(kbCategories.sort), asc(kbCategories.createdAt)).all()
  const counts = deps.db.select({ c: kbDocs.category }).from(kbDocs).where(eq(kbDocs.projectId, pid)).all()
  return cats.map((c) => ({ ...c, count: counts.filter((x) => x.c === c.name).length }))
}

export function ensureDefaultCategories(deps: Deps, pid: string) {
  const now = deps.clock()
  const defs: [string, string, number, boolean][] = [
    ['业务规范', '业务流程、规则口径、合规要求', 1, false],
    ['技术规范', '架构约定、编码规范、技术选型', 2, false],
    ['接口文档', '对内对外接口契约', 3, false],
    ['偏差记录', '验收打回时自动记录的偏差，供智能体复盘', 99, true],
  ]
  const have = new Set(deps.db.select({ n: kbCategories.name }).from(kbCategories).where(eq(kbCategories.projectId, pid)).all().map((x) => x.n))
  for (const [name, description, sort, system] of defs) if (!have.has(name)) deps.db.insert(kbCategories).values({ id: id(), projectId: pid, name, description, sort, system, createdAt: now }).run()
}

export function ensureCategory(deps: Deps, pid: string, name: string) {
  if (!deps.db.select().from(kbCategories).where(and(eq(kbCategories.projectId, pid), eq(kbCategories.name, name))).get())
    deps.db.insert(kbCategories).values({ id: id(), projectId: pid, name, sort: 50, createdAt: deps.clock() }).run()
}

export function saveCategory(deps: Deps, pid: string, input: { id?: string; name: string; description?: string; sort?: number }) {
  const dup = deps.db.select().from(kbCategories).where(and(eq(kbCategories.projectId, pid), eq(kbCategories.name, input.name))).get()
  if (dup && dup.id !== input.id) throw new DomainError('CONFLICT', '已有同名分类')
  if (input.id) {
    const cur = deps.db.select().from(kbCategories).where(and(eq(kbCategories.id, input.id), eq(kbCategories.projectId, pid))).get()
    if (!cur) throw new DomainError('NOT_FOUND', '分类不存在')
    if (cur.system && cur.name !== input.name) throw new DomainError('VALIDATION', '系统分类不能改名')
    deps.db.transaction((tx) => {
      tx.update(kbCategories).set({ name: input.name, description: input.description ?? cur.description, sort: input.sort ?? cur.sort }).where(eq(kbCategories.id, cur.id)).run()
      if (cur.name !== input.name) tx.update(kbDocs).set({ category: input.name }).where(and(eq(kbDocs.projectId, pid), eq(kbDocs.category, cur.name))).run()
    })
    return
  }
  deps.db.insert(kbCategories).values({ id: id(), projectId: pid, name: input.name, description: input.description ?? '', sort: input.sort ?? 50, createdAt: deps.clock() }).run()
}

export function deleteCategory(deps: Deps, pid: string, cid: string, moveTo: string) {
  const cur = deps.db.select().from(kbCategories).where(and(eq(kbCategories.id, cid), eq(kbCategories.projectId, pid))).get()
  if (!cur) throw new DomainError('NOT_FOUND', '分类不存在')
  if (cur.system) throw new DomainError('VALIDATION', '系统分类不能删除')
  ensureCategory(deps, pid, moveTo)
  deps.db.transaction((tx) => {
    tx.update(kbDocs).set({ category: moveTo }).where(and(eq(kbDocs.projectId, pid), eq(kbDocs.category, cur.name))).run()
    tx.delete(kbCategories).where(eq(kbCategories.id, cid)).run()
  })
}

/* ---------- 频道 ---------- */

export const toChannel = (c: typeof channels.$inferSelect): ChannelDTO => ({ id: c.id, name: c.name, description: c.description, createdBy: c.createdBy, archivedAt: c.archivedAt, createdAt: c.createdAt })
export function listChannels(deps: Deps, pid: string) {
  return deps.db.select().from(channels).where(and(eq(channels.projectId, pid), eq(channels.kind, 'channel'))).orderBy(asc(channels.createdAt)).all().map(toChannel)
}

const CH_NAME = /^[\p{L}\p{N}_-]{1,24}$/u
export function createChannel(deps: Deps, userId: string, pid: string, input: { name: string; description: string }) {
  if (!CH_NAME.test(input.name)) throw new DomainError('VALIDATION', '频道名只能包含文字、数字、- 和 _，最多 24 个字符')
  if (deps.db.select().from(channels).where(and(eq(channels.projectId, pid), eq(channels.kind, 'channel'), eq(channels.name, input.name))).get()) throw new DomainError('CONFLICT', '频道已存在')
  const cid = id()
  deps.db.insert(channels).values({ id: cid, projectId: pid, kind: 'channel', reqId: null, name: input.name, description: input.description, createdBy: userId, createdAt: deps.clock() }).run()
  const ch = toChannel(deps.db.select().from(channels).where(eq(channels.id, cid)).get()!)
  const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  insertMessage(deps, { channelId: cid, authorKind: 'system', authorId: null, body: `${user.name} 创建了频道 #${input.name}${input.description ? `：${input.description}` : ''}` })
  deps.bus.publish({ type: 'channels.changed', topic: `project:${pid}` })
  return ch
}

function mustChannel(deps: Deps, pid: string, cid: string) {
  const ch = deps.db.select().from(channels).where(and(eq(channels.id, cid), eq(channels.projectId, pid), eq(channels.kind, 'channel'))).get()
  if (!ch) throw new DomainError('NOT_FOUND', '频道不存在')
  return ch
}

function assertChannelAdmin(deps: Deps, userId: string, pid: string, ch: typeof channels.$inferSelect) {
  const m = getMember(deps.db, pid, userId)
  if (!m || (m.perm !== 'admin' && ch.createdBy !== userId)) throw new DomainError('FORBIDDEN', '只有频道创建者或管理员可以管理频道')
}

export function updateChannel(deps: Deps, userId: string, pid: string, cid: string, patch: { name?: string; description?: string; archived?: boolean }) {
  const ch = mustChannel(deps, pid, cid)
  assertChannelAdmin(deps, userId, pid, ch)
  if (ch.name === 'general' && (patch.name && patch.name !== 'general' || patch.archived)) throw new DomainError('VALIDATION', 'general 是默认频道，不能改名或归档')
  if (patch.name && !CH_NAME.test(patch.name)) throw new DomainError('VALIDATION', '频道名只能包含文字、数字、- 和 _')
  deps.db.update(channels).set({ ...(patch.name ? { name: patch.name } : {}), ...(patch.description != null ? { description: patch.description } : {}), ...(patch.archived != null ? { archivedAt: patch.archived ? deps.clock() : null } : {}) }).where(eq(channels.id, cid)).run()
  deps.bus.publish({ type: 'channels.changed', topic: `project:${pid}` })
  return toChannel(deps.db.select().from(channels).where(eq(channels.id, cid)).get()!)
}

export function deleteChannel(deps: Deps, userId: string, pid: string, cid: string) {
  const ch = mustChannel(deps, pid, cid)
  assertChannelAdmin(deps, userId, pid, ch)
  if (ch.name === 'general') throw new DomainError('VALIDATION', 'general 是默认频道，不能删除')
  deps.db.delete(channels).where(eq(channels.id, cid)).run()
  deps.bus.publish({ type: 'channels.changed', topic: `project:${pid}` })
}

/** 把频道里的一条消息转成需求池中的需求 */
export function messageToRequirement(deps: Deps, userId: string, pid: string, mid: string, input: { title: string; featureId?: string | null; priority?: Priority; level?: Level }) {
  const msg = deps.db.select().from(messages).where(eq(messages.id, mid)).get()
  const ch = msg && deps.db.select().from(channels).where(eq(channels.id, msg.channelId)).get()
  if (!msg || !ch || ch.projectId !== pid) throw new DomainError('NOT_FOUND', '消息不存在')
  const r = createRequirement(deps, userId, pid, { title: input.title, description: msg.body, featureId: input.featureId ?? null, priority: input.priority ?? 'P1', level: input.level ?? 'L2', iteration: null })
  deps.db.update(requirements).set({ source: `#${ch.name}` }).where(eq(requirements.id, r.id)).run()
  const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  deps.bus.publish(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} 把这条消息转为需求 REQ-${r.number} ${r.title}`, replyTo: mid })))
  return r
}

/* ---------- 需求编辑与状态 ---------- */

export function updateRequirement(deps: Deps, userId: string, reqId: string, patch: { title?: string; description?: string; priority?: Priority; level?: Level; iteration?: string | null; featureId?: string | null; ownerId?: string | null }) {
  const req = mustReq(deps.db, reqId)
  if ('iteration' in patch) assertIteration(deps, req.projectId, patch.iteration)
  if (patch.level && patch.level !== req.level && !isEditable(req.status) && req.status !== 'backlog') throw new DomainError('INVALID_TRANSITION', '需求已交付，不能修改分级')
  deps.db.update(requirements).set({ ...patch, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
  const events: DomainEvent[] = []
  if (patch.level && patch.level !== req.level) {
    // 分级改变影响门禁
    const { recomputeGate } = require_gate()
    events.push(...recomputeGate(deps, reqId))
  }
  const dto = toReq(deps.db, mustReq(deps.db, reqId))
  events.push({ type: 'req.updated', topic: `project:${req.projectId}`, req: dto }, { type: 'req.updated', topic: `req:${reqId}`, req: dto })
  deps.bus.publishAll(events)
  return dto
}

import * as gateSvc from './gate.js'
const require_gate = () => gateSvc

export function changeStatus(deps: Deps, userId: string, reqId: string, ev: 'cancel' | 'reopen' | 'shelve' | 'force_done', reason: string) {
  return withLock(`req:${reqId}`, async () => {
    const req = mustReq(deps.db, reqId)
    const m = getMember(deps.db, req.projectId, userId)
    const act = MANUAL_ACTIONS.find((a) => a.ev === ev)!
    if (!m || m.perm === 'readonly' || (act.admin && m.perm !== 'admin')) throw new DomainError('FORBIDDEN', act.admin ? '只有管理员可以执行此操作' : '没有权限')
    const next = transition(req.status, ev)
    deps.db.update(requirements).set({ status: next, updatedAt: deps.clock() }).where(eq(requirements.id, reqId)).run()
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
    const ch = reqChannel(deps.db, reqId)
    const dto = toReq(deps.db, mustReq(deps.db, reqId))
    deps.bus.publishAll([
      ...(ch ? [messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${user.name} ${act.label}${reason ? `：${reason}` : ''}` }))] : []),
      { type: 'req.updated', topic: `project:${req.projectId}`, req: dto },
      { type: 'req.updated', topic: `req:${reqId}`, req: dto },
    ])
    return dto
  })
}

/* ---------- 参与者 ---------- */

export function participants(deps: Deps, reqId: string) {
  const req = mustReq(deps.db, reqId)
  const ch = reqChannel(deps.db, reqId)
  const msgs = ch ? deps.db.select({ k: messages.authorKind, a: messages.authorId, t: messages.createdAt }).from(messages).where(eq(messages.channelId, ch.id)).all() : []
  const signs = deps.db.select().from(signoffs).where(and(eq(signoffs.reqId, reqId), isNull(signoffs.revokedAt))).all()
  const props = deps.db.select({ a: proposals.agentId, s: proposals.status, d: proposals.decidedBy }).from(proposals).where(eq(proposals.reqId, reqId)).all()
  const runs = deps.db.select().from(agentRuns).where(eq(agentRuns.reqId, reqId)).orderBy(desc(agentRuns.createdAt)).all()
  const people = listMembers(deps.db, req.projectId).map((m) => {
    const mine = msgs.filter((x) => x.k === 'user' && x.a === m.userId)
    return {
      ...m,
      messages: mine.length,
      lastActiveAt: mine.length ? Math.max(...mine.map((x) => x.t)) : null,
      decided: props.filter((p) => p.d === m.userId).length,
      signed: signs.filter((s) => s.userId === m.userId).map((s) => s.artifact),
      isOwner: req.ownerId === m.userId,
      isCreator: req.createdBy === m.userId,
    }
  })
  const bots = projectAgents(deps.db, req.projectId).map((a) => {
    const rs = runs.filter((r) => r.agentId === a.id)
    const cur = rs.find((r) => r.status === 'running') ?? rs.find((r) => r.status === 'queued')
    return {
      id: a.id,
      name: a.name,
      role: a.role,
      color: a.color,
      enabled: a.enabled,
      status: cur?.status ?? 'idle',
      runs: rs.length,
      lastRunAt: rs[0]?.createdAt ?? null,
      lastError: rs[0]?.status === 'failed' ? rs[0].error : null,
      proposals: props.filter((p) => p.a === a.id).length,
      accepted: props.filter((p) => p.a === a.id && p.s === 'accepted').length,
    }
  })
  return { people, agents: bots }
}

/* ---------- 智能体运行（工作台） ---------- */

export function listRuns(deps: Deps, pid: string, opts: { status?: string; agentId?: string; limit: number }) {
  const rows = deps.db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.projectId, pid), opts.agentId ? eq(agentRuns.agentId, opts.agentId) : undefined, opts.status === 'active' ? inArray(agentRuns.status, ['queued', 'running']) : opts.status ? eq(agentRuns.status, opts.status as 'failed') : undefined))
    .orderBy(desc(agentRuns.createdAt))
    .limit(opts.limit)
    .all()
  const reqIds = [...new Set(rows.map((r) => r.reqId).filter((x): x is string => Boolean(x)))]
  const reqs = reqIds.length ? deps.db.select({ id: requirements.id, number: requirements.number, title: requirements.title }).from(requirements).where(inArray(requirements.id, reqIds)).all() : []
  const ags = projectAgents(deps.db, pid)
  const evs = rows.length ? deps.db.select().from(agentRunEvents).where(inArray(agentRunEvents.runId, rows.map((r) => r.id))).orderBy(asc(agentRunEvents.id)).all() : []
  return rows.map((r) => {
    const inp = r.input as { text?: string; channelName?: string; featureId?: string }
    return {
      id: r.id,
      agentId: r.agentId,
      agentName: ags.find((a) => a.id === r.agentId)?.name ?? '智能体',
      agentColor: ags.find((a) => a.id === r.agentId)?.color ?? '#5F6670',
      trigger: r.trigger,
      status: r.status,
      error: r.error,
      usage: r.usage,
      req: reqs.find((x) => x.id === r.reqId) ?? null,
      context: inp.channelName ? `#${inp.channelName}` : r.trigger === 'feature_split' ? '特性拆分' : null,
      input: (inp.text ?? '').slice(0, 200),
      proposals: ((r.output as { proposalIds?: string[] } | null)?.proposalIds ?? []).length,
      steps: evs.filter((e) => e.runId === r.id && e.type === 'tool.start').map((e) => ({ tool: (e.data as { tool: string }).tool, at: e.createdAt })),
      createdAt: r.createdAt,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
    }
  })
}

export function retryRun(deps: Deps, pid: string, runId: string) {
  const r = deps.db.select().from(agentRuns).where(and(eq(agentRuns.id, runId), eq(agentRuns.projectId, pid))).get()
  if (!r) throw new DomainError('NOT_FOUND', '运行记录不存在')
  if (r.status === 'queued' || r.status === 'running') throw new DomainError('CONFLICT', '任务还在执行')
  if (!deps.agentRuntime) throw new DomainError('LLM_ERROR', '智能体运行时未启动')
  return deps.agentRuntime.enqueue({ projectId: pid, reqId: r.reqId, agentId: r.agentId, trigger: r.trigger, input: r.input })
}

export function cancelRun(deps: Deps, pid: string, runId: string) {
  const r = deps.db.select().from(agentRuns).where(and(eq(agentRuns.id, runId), eq(agentRuns.projectId, pid))).get()
  if (!r) throw new DomainError('NOT_FOUND', '运行记录不存在')
  if (!deps.agentRuntime?.cancel(runId)) throw new DomainError('CONFLICT', '任务已结束')
}

/** 手动让智能体检查一次需求 */
export function runAgentManually(deps: Deps, userId: string, reqId: string, agentId: string, text: string) {
  const req = mustReq(deps.db, reqId)
  if (!isEditable(req.status)) throw new DomainError('INVALID_TRANSITION', '需求不在讨论阶段')
  const a = deps.db.select().from(agents).where(and(eq(agents.id, agentId), eq(agents.projectId, req.projectId))).get()
  if (!a?.enabled) throw new DomainError('VALIDATION', '智能体未启用')
  const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  return deps.agentRuntime!.enqueue({ projectId: req.projectId, reqId, agentId, trigger: 'manual', input: { text: text || '请检查当前产物，补全你负责的部分。', authorName: user.name } })
}
