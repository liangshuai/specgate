import { and, agentRuns, eq, features, requirements } from '@specgate/db'
import { DomainError, type Level, type Priority } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { projectAgents } from './core.js'
import { createRequirement } from './requirement.js'

export function updateFeature(deps: Deps, projectId: string, fid: string, patch: { name?: string; goal?: string; scope?: string; metric?: string; status?: 'planning' | 'active' | 'done'; iteration?: string | null }) {
  deps.db.update(features).set(patch).where(and(eq(features.id, fid), eq(features.projectId, projectId))).run()
  return deps.db.select().from(features).where(eq(features.id, fid)).get()
}

export function requestSplit(deps: Deps, projectId: string, fid: string): string {
  const f = deps.db.select().from(features).where(and(eq(features.id, fid), eq(features.projectId, projectId))).get()
  if (!f) throw new DomainError('NOT_FOUND', '特性不存在')
  const pm = projectAgents(deps.db, projectId).find((a) => a.roleKey === 'pm' && a.enabled)
  if (!pm) throw new DomainError('VALIDATION', '项目没有启用的产品经理智能体')
  if (!deps.agentRuntime) throw new DomainError('LLM_ERROR', '智能体运行时未启动')
  return deps.agentRuntime.enqueue({ projectId, reqId: null, agentId: pm.id, trigger: 'feature_split', input: { featureId: fid } })!
}

export function getSplit(deps: Deps, runId: string) {
  const r = deps.db.select().from(agentRuns).where(eq(agentRuns.id, runId)).get()
  if (!r) throw new DomainError('NOT_FOUND', '任务不存在')
  return { status: r.status, error: r.error, candidates: ((r.output as { candidates?: unknown[] } | null)?.candidates ?? []) as { title: string; description: string; level: Level; priority: Priority }[] }
}

export function applySplit(deps: Deps, userId: string, projectId: string, fid: string, runId: string, indexes: number[]) {
  const f = deps.db.select().from(features).where(eq(features.id, fid)).get()!
  const { candidates } = getSplit(deps, runId)
  const picked = indexes.map((i) => candidates[i]).filter((x): x is NonNullable<typeof x> => Boolean(x))
  const created = picked.map((c) =>
    createRequirement(deps, userId, projectId, { title: c.title, description: c.description, featureId: fid, priority: c.priority, level: c.level, iteration: f.iteration }),
  )
  for (const r of created) deps.db.update(requirements).set({ source: `F${f.number} AI 拆分` }).where(eq(requirements.id, r.id)).run()
  if (f.status === 'planning') deps.db.update(features).set({ status: 'active' }).where(eq(features.id, fid)).run()
  return created
}
