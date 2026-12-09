import { agents, channels, projectMembers, projects, eq } from '@specgate/db'
import { initials, type ProjectDTO } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, toProject } from './core.js'
import { ensureDefaultCategories } from './workspace.js'

export const DEFAULT_AGENTS = [
  { name: 'Steve', role: '产品经理', roleKey: 'pm' as const, color: '#3D7BF7', owns: ['spec', 'questions'] as ('spec' | 'questions')[], skills: ['纪要结构化', '歧义检测', '需求拆分'] },
  { name: 'James', role: '开发', roleKey: 'dev' as const, color: '#12A37F', owns: ['tech'] as 'tech'[], skills: ['仓库检索', '方案起草'] },
  { name: 'Kent', role: '测试', roleKey: 'test' as const, color: '#E5484D', owns: ['ac'] as 'ac'[], skills: ['AC 生成', '证据采集'] },
]

export function createProject(
  deps: Deps,
  userId: string,
  input: { name: string; description: string; color: string; abbr?: string | undefined; withDefaultAgents: boolean; orgId?: string | null; visibility?: 'org' | 'private' },
): ProjectDTO {
  const now = deps.clock()
  const pid = id()
  deps.db.transaction((tx) => {
    tx.insert(projects)
      .values({ id: pid, name: input.name, description: input.description, color: input.color, abbr: input.abbr || initials(input.name).slice(0, 2), orgId: input.orgId ?? null, visibility: input.visibility ?? 'org', createdBy: userId, createdAt: now })
      .run()
    tx.insert(projectMembers).values({ projectId: pid, userId, role: 'product', perm: 'admin', signoff: 'spec', joinedAt: now }).run()
    tx.insert(channels).values({ id: id(), projectId: pid, kind: 'channel', reqId: null, name: 'general', description: '项目公共频道：公告、跨需求讨论、@智能体问答', createdBy: userId, createdAt: now }).run()
    if (input.withDefaultAgents)
      for (const a of DEFAULT_AGENTS)
        tx.insert(agents)
          .values({ id: id(), projectId: pid, ...a, modelId: deps.env.LLM_DEFAULT_MODEL, writeMode: 'propose', promptExtra: '', escalationRules: '', enabled: true, createdAt: now })
          .run()
  })
  ensureDefaultCategories(deps, pid)
  return toProject(deps.db.select().from(projects).where(eq(projects.id, pid)).get()!)
}
