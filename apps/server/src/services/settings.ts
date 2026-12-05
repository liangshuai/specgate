import { agents, agentRuns, eq, gateRules, projects, requirements, desc, and } from '@specgate/db'
import { AUTO_RATIO, DEFAULT_GATE_RULES, DEFAULT_VAGUE_WORDS, type CustomCheck, type GateRuleMatrix } from '@specgate/domain'
import { DomainError, type AgentConfigDTO, type ArtifactKey } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, toAgent, toProject } from './core.js'
import { recomputeGate } from './gate.js'

export function updateProject(deps: Deps, projectId: string, patch: { name?: string; description?: string; color?: string; abbr?: string }) {
  deps.db.update(projects).set(patch).where(eq(projects.id, projectId)).run()
  return toProject(deps.db.select().from(projects).where(eq(projects.id, projectId)).get()!)
}

export function archiveProject(deps: Deps, projectId: string) {
  deps.db.update(projects).set({ archivedAt: deps.clock() }).where(eq(projects.id, projectId)).run()
}

export function deleteProject(deps: Deps, projectId: string, confirmName: string) {
  const p = deps.db.select().from(projects).where(eq(projects.id, projectId)).get()!
  if (p.name !== confirmName) throw new DomainError('VALIDATION', '项目名称不匹配')
  // 关联表均为 ON DELETE CASCADE；文档增量按 doc_name 清理
  const docs = deps.db.select({ d: requirements.docName }).from(requirements).where(eq(requirements.projectId, projectId)).all()
  const c = deps.db.$client
  const delUpd = c.prepare('DELETE FROM yjs_updates WHERE doc_name = ?')
  const delSnap = c.prepare('DELETE FROM yjs_snapshots WHERE doc_name = ?')
  c.transaction(() => {
    for (const { d } of docs) {
      delUpd.run(d)
      delSnap.run(d)
    }
    c.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  })()
}

export interface GatePolicy {
  matrix: GateRuleMatrix
  vagueWords: string[]
  autoRatio: Record<'L1' | 'L2' | 'L3', number>
  customChecks: CustomCheck[]
  allowWaiver: boolean
}

export function getGateRules(deps: Deps, projectId: string): GatePolicy {
  const r = deps.db.select().from(gateRules).where(eq(gateRules.projectId, projectId)).get()
  const m = (r?.matrix as GateRuleMatrix | undefined) ?? DEFAULT_GATE_RULES
  // 补齐新增检查项的默认值
  const matrix = Object.fromEntries((['L1', 'L2', 'L3'] as const).map((l) => [l, { ...DEFAULT_GATE_RULES[l], ...m[l] }])) as GateRuleMatrix
  return {
    matrix,
    vagueWords: r?.vagueWords ?? DEFAULT_VAGUE_WORDS,
    autoRatio: { ...AUTO_RATIO, ...((r?.autoRatio as Record<string, number> | null) ?? {}) },
    customChecks: (r?.customChecks as CustomCheck[] | null) ?? [],
    allowWaiver: r?.allowWaiver ?? true,
  }
}

export function saveGateRules(deps: Deps, projectId: string, input: GatePolicy) {
  const now = deps.clock()
  const v = { matrix: input.matrix, vagueWords: input.vagueWords, autoRatio: input.autoRatio, customChecks: input.customChecks, allowWaiver: input.allowWaiver, updatedAt: now }
  deps.db.insert(gateRules).values({ projectId, ...v }).onConflictDoUpdate({ target: gateRules.projectId, set: v }).run()
  // 规则变化后重算所有进行中需求的门禁
  const active = deps.db.select({ id: requirements.id, s: requirements.status }).from(requirements).where(eq(requirements.projectId, projectId)).all()
  for (const r of active) if (['drafting', 'discussing', 'ready'].includes(r.s)) deps.bus.publishAll(recomputeGate(deps, r.id))
}

/* ---------- 智能体管理 ---------- */

const ROLE_KEYS = ['pm', 'dev', 'test', 'design', 'custom'] as const
export function createAgent(deps: Deps, projectId: string, input: Partial<AgentConfigDTO> & { name: string; roleKey: (typeof ROLE_KEYS)[number] }) {
  const aid = id()
  deps.db
    .insert(agents)
    .values({
      id: aid,
      projectId,
      name: input.name,
      role: input.role ?? '自定义',
      roleKey: input.roleKey,
      color: input.color ?? '#5F6670',
      owns: (input.owns ?? []) as ArtifactKey[],
      modelId: input.modelId ?? deps.env.LLM_DEFAULT_MODEL,
      writeMode: input.writeMode ?? 'propose',
      skills: input.skills ?? [],
      promptExtra: input.promptExtra ?? '',
      escalationRules: input.escalationRules ?? '',
      enabled: input.enabled ?? true,
      createdAt: deps.clock(),
    })
    .run()
  return toAgent(deps.db.select().from(agents).where(eq(agents.id, aid)).get()!)
}

export function updateAgent(deps: Deps, projectId: string, agentId: string, patch: Partial<AgentConfigDTO>) {
  const a = deps.db.select().from(agents).where(and(eq(agents.id, agentId), eq(agents.projectId, projectId))).get()
  if (!a) throw new DomainError('NOT_FOUND', '智能体不存在')
  const { id: _i, projectId: _p, ...rest } = patch
  deps.db.update(agents).set(rest).where(eq(agents.id, agentId)).run()
  return toAgent(deps.db.select().from(agents).where(eq(agents.id, agentId)).get()!)
}

export function deleteAgent(deps: Deps, projectId: string, agentId: string) {
  deps.db.delete(agents).where(and(eq(agents.id, agentId), eq(agents.projectId, projectId))).run()
}

export function listAgentRuns(deps: Deps, agentId: string) {
  return deps.db.select().from(agentRuns).where(eq(agentRuns.agentId, agentId)).orderBy(desc(agentRuns.createdAt)).limit(50).all()
}
