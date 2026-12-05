import { buildModels, runJob, Scheduler, type AgentHost, type AgentJob, type JobQueue, type RunResult, type Trigger } from '@specgate/agent'
import { agentRunEvents, agentRuns, and, channels, eq, features, inArray, messages, projects, proposals, desc, requirements, skills } from '@specgate/db'
import type { AgentRunDTO, DomainEvent } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, mustReq, reqChannel, toAgent, toMessages, toProposal, toReq } from './core.js'
import { createProposal } from './proposal.js'
import { agentById, insertMessage, messageEvent } from './message.js'
import { getKbDoc, searchKb } from './kb.js'
import { readRepoFile, repoTree, searchCode } from './repos.js'
import { listSpecs, readSpec, refsForAgent } from './specs.js'

function runDTO(deps: Deps, r: typeof agentRuns.$inferSelect): AgentRunDTO {
  return { id: r.id, reqId: r.reqId, agentId: r.agentId, agentName: agentById(deps, r.agentId)?.name ?? '智能体', trigger: r.trigger, status: r.status, error: r.error, createdAt: r.createdAt }
}

export function makeHost(deps: Deps): AgentHost {
  return {
    getAgent: async (aid) => toAgent(agentById(deps, aid)!),
    getRequirement: async (rid) => toReq(deps.db, mustReq(deps.db, rid)),
    readArtifacts: async (rid) => deps.collab.exportJson(mustReq(deps.db, rid).docName),
    listMessages: async (rid, limit) => {
      const ch = reqChannel(deps.db, rid)
      if (!ch) return []
      const rows = deps.db.select().from(messages).where(eq(messages.channelId, ch.id)).orderBy(desc(messages.createdAt)).limit(limit).all().reverse()
      return toMessages(deps.db, rows)
    },
    listPendingProposals: async (rid, aid) =>
      deps.db.select().from(proposals).where(and(eq(proposals.reqId, rid), eq(proposals.agentId, aid), eq(proposals.status, 'pending'))).all().map(toProposal),
    createProposal: (input) => createProposal(deps, input),
    postAgentMessage: async (m) => {
      const ch = reqChannel(deps.db, m.reqId)!
      const msg = insertMessage(deps, { id: m.messageId, channelId: ch.id, authorKind: 'agent', authorId: m.agentId, body: m.body, proposalIds: m.proposalIds, agentRunId: m.runId })
      deps.bus.publish(messageEvent(msg))
      return msg
    },
    emit: (e) => {
      deps.bus.publish(e)
      // 工具调用记为运行步骤，并广播到项目主题供「智能体动态」页使用
      if (e.type === 'agent.tool') {
        deps.db.insert(agentRunEvents).values({ runId: e.runId, type: `tool.${e.phase}`, data: { tool: e.tool }, createdAt: deps.clock() }).run()
        const run = deps.db.select({ p: agentRuns.projectId }).from(agentRuns).where(eq(agentRuns.id, e.runId)).get()
        if (run) deps.bus.publish({ ...e, topic: `project:${run.p}` })
      }
    },
    searchCode: async (pid, q, ids) => searchCode(deps, pid, q, ids),
    listCodeFiles: async (pid, rid, prefix) => repoTree(deps, pid, rid).map((f) => f.path).filter((p) => p.startsWith(prefix)).slice(0, 200),
    readCode: async (pid, rid, path) => readRepoFile(deps, pid, rid, path),
    searchSpecs: async (pid, q) => listSpecs(deps, pid, q, 8),
    readSpec: async (pid, n) => readSpec(deps, pid, n).markdown,
    getReqRefs: async (rid) => refsForAgent(deps, rid),
    listSkills: async (pid, ids) => (ids.length ? deps.db.select().from(skills).where(and(eq(skills.projectId, pid), inArray(skills.id, ids))).all() : []),
    listChannelMessages: async (cid, limit) => toMessages(deps.db, deps.db.select().from(messages).where(eq(messages.channelId, cid)).orderBy(desc(messages.createdAt)).limit(limit).all().reverse()),
    postChannelMessage: async (m) => {
      const ch = deps.db.select().from(channels).where(eq(channels.id, m.channelId)).get()!
      const msg = insertMessage(deps, { id: m.messageId, channelId: ch.id, authorKind: 'agent', authorId: m.agentId, body: m.body, agentRunId: m.runId })
      deps.bus.publish(messageEvent(msg))
      return msg
    },
    searchKb: async (pid, q) => searchKb(deps, pid, q).map(({ id, name, snippet }) => ({ id, name, snippet })),
    readKbDoc: async (pid, docId, offset) => getKbDoc(deps, pid, docId).contentText.slice(offset, offset + 4000),
    getFeature: async (fid) => {
      const f = deps.db.select().from(features).where(eq(features.id, fid)).get()!
      const reqs = deps.db.select({ n: requirements.number, t: requirements.title }).from(requirements).where(eq(requirements.featureId, fid)).all()
      return { ...f, requirements: reqs.map((r) => `REQ-${r.n} ${r.t}`) }
    },
    saveSplitCandidates: async (runId, items) => {
      deps.db.update(agentRuns).set({ output: { candidates: items } }).where(eq(agentRuns.id, runId)).run()
    },
  }
}

/** 基于 agent_runs 表的任务队列；同一需求同一时刻只运行一个任务 */
export function makeQueue(deps: Deps): JobQueue {
  const claimStmt = deps.db.$client.prepare(
    `UPDATE agent_runs SET status = 'running', started_at = ?
     WHERE id = (
       SELECT id FROM agent_runs
       WHERE status = 'queued'
         AND (req_id IS NULL OR req_id NOT IN (SELECT req_id FROM agent_runs WHERE status = 'running' AND req_id IS NOT NULL))
       ORDER BY created_at LIMIT 1)
     RETURNING id, project_id, req_id, agent_id, trigger, input`,
  )
  return {
    claim: () => {
      const r = claimStmt.get(deps.clock()) as { id: string; project_id: string; req_id: string | null; agent_id: string; trigger: string; input: string } | undefined
      if (!r) return null
      return { id: r.id, projectId: r.project_id, reqId: r.req_id ?? '', agentId: r.agent_id, trigger: r.trigger as Trigger, input: JSON.parse(r.input) }
    },
    started: (job) => {
      const row = deps.db.select().from(agentRuns).where(eq(agentRuns.id, job.id)).get()!
      const run = runDTO(deps, row)
      deps.bus.publishAll([{ type: 'agent.run.started', topic: `project:${job.projectId}`, run }, ...(job.reqId ? [{ type: 'agent.run.started' as const, topic: `req:${job.reqId}` as const, run }] : [])])
    },
    finish: (jobId, res: RunResult) => {
      const prev = deps.db.select().from(agentRuns).where(eq(agentRuns.id, jobId)).get()!
      deps.db
        .update(agentRuns)
        .set({ status: res.status, error: res.error ?? null, usage: res.usage, output: { ...((prev.output as object | null) ?? {}), messageId: res.messageId, proposalIds: res.proposalIds }, finishedAt: deps.clock() })
        .where(eq(agentRuns.id, jobId))
        .run()
      const row = deps.db.select().from(agentRuns).where(eq(agentRuns.id, jobId)).get()!
      const run = runDTO(deps, row)
      const events: DomainEvent[] = [{ type: 'agent.run.finished', topic: `project:${row.projectId}`, run }, ...(row.reqId ? [{ type: 'agent.run.finished' as const, topic: `req:${row.reqId}` as const, run }] : [])]
      if (res.status === 'failed' && row.reqId) {
        const ch = reqChannel(deps.db, row.reqId)
        const name = agentById(deps, row.agentId)?.name ?? '智能体'
        if (ch) events.push(messageEvent(insertMessage(deps, { channelId: ch.id, authorKind: 'system', authorId: null, body: `${name} 处理失败：${res.error ?? '未知错误'}` })))
        deps.log.warn(`agent run ${jobId} failed`, res.error)
      }
      deps.bus.publishAll(events)
    },
  }
}

export function startAgentRuntime(deps: Deps, opts: { intervalMs?: number } = {}) {
  const models = buildModels(deps.env)
  const host = makeHost(deps)
  const projectName = async (pid: string) => deps.db.select().from(projects).where(eq(projects.id, pid)).get()?.name ?? ''
  // 进程重启时遗留的 running 任务标记为中断
  deps.db.update(agentRuns).set({ status: 'failed', error: 'interrupted', finishedAt: deps.clock() }).where(eq(agentRuns.status, 'running')).run()
  const scheduler = new Scheduler(
    makeQueue(deps),
    (job: AgentJob, signal) =>
      runJob(job, host, { models, defaultModel: deps.env.LLM_DEFAULT_MODEL, apiKey: deps.env.LLM_API_KEY, faux: deps.env.LLM_FAUX, maxTurns: deps.env.AGENT_MAX_TURNS, timeoutMs: 5 * 60_000, projectName }, signal),
    { concurrency: deps.env.AGENT_CONCURRENCY, intervalMs: opts.intervalMs ?? 300 },
  )
  deps.agentRuntime = {
    enqueue: (j) => {
      // 同一需求同一智能体已有排队任务：合并触发文本，不重复入队
      const queued = j.reqId ? deps.db.select().from(agentRuns).where(and(eq(agentRuns.reqId, j.reqId), eq(agentRuns.agentId, j.agentId), eq(agentRuns.status, 'queued'))).get() : undefined
      if (queued) {
        const prev = queued.input as { text?: string }
        const next = j.input as { text?: string }
        deps.db.update(agentRuns).set({ input: { ...prev, ...next, text: [prev.text, next.text].filter(Boolean).join('\n') } }).where(eq(agentRuns.id, queued.id)).run()
        return queued.id
      }
      const rid = id()
      deps.db.insert(agentRuns).values({ id: rid, projectId: j.projectId, reqId: j.reqId, agentId: j.agentId, trigger: j.trigger, input: j.input, status: 'queued', createdAt: deps.clock() }).run()
      scheduler.tick()
      const row = deps.db.select().from(agentRuns).where(eq(agentRuns.id, rid)).get()
      if (row?.status === 'queued') deps.bus.publish({ type: 'agent.run.started', topic: `project:${j.projectId}`, run: runDTO(deps, row) })
      return rid
    },
    cancel: (runId) => {
      const r = deps.db.select().from(agentRuns).where(eq(agentRuns.id, runId)).get()
      if (r?.status === 'queued') {
        deps.db.update(agentRuns).set({ status: 'cancelled', finishedAt: deps.clock() }).where(eq(agentRuns.id, runId)).run()
        deps.bus.publish({ type: 'agent.run.finished', topic: `project:${r.projectId}`, run: runDTO(deps, deps.db.select().from(agentRuns).where(eq(agentRuns.id, runId)).get()!) })
        return true
      }
      return scheduler.cancel(runId)
    },
  }
  scheduler.start()
  return scheduler
}
