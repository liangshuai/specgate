import { Hono } from 'hono'
import { agents, and, eq, features, projectMembers, projects, requirements, isNull, isNotNull, asc } from '@specgate/db'
import { CreateFeatureZ, CreateProjectZ, CreateReqZ } from '@specgate/shared'
import { listModelIds } from '@specgate/agent'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { projectMember, requirePerm } from '../middleware.js'
import { listMembers, toAgent, toProject, toReq } from '../services/core.js'
import { createProject } from '../services/project.js'
import { createFeature, createRequirement, startDiscussion } from '../services/requirement.js'
import { inboxCount } from '../services/inbox.js'
import { generalChannel } from '../services/message.js'
import { listChannels, listIterations } from '../services/workspace.js'

export function projectRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()

  r.get('/', (c) => {
    const rows = deps.db
      .select({ p: projects, m: projectMembers })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(and(eq(projectMembers.userId, c.get('user').id), c.req.query('archived') ? isNotNull(projects.archivedAt) : isNull(projects.archivedAt)))
      .orderBy(asc(projects.createdAt))
      .all()
    return c.json({ projects: rows.map((x) => ({ ...toProject(x.p), archivedAt: x.p.archivedAt, role: x.m.role, perm: x.m.perm })), inbox: inboxCount(deps, c.get('user').id) })
  })

  r.post('/', async (c) => {
    const body = CreateProjectZ.parse(await c.req.json())
    return c.json({ project: createProject(deps, c.get('user').id, body) }, 201)
  })

  r.post('/:pid/unarchive', (c) => {
    const pid = c.req.param('pid')
    const m = deps.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, pid), eq(projectMembers.userId, c.get('user').id))).get()
    if (m?.perm !== 'admin') return c.json({ error: { code: 'FORBIDDEN', message: '只有管理员可以恢复项目' } }, 403)
    deps.db.update(projects).set({ archivedAt: null }).where(eq(projects.id, pid)).run()
    return c.json({ ok: true })
  })

  r.use('/:pid/*', projectMember(deps))
  r.use('/:pid', projectMember(deps))

  r.get('/:pid', (c) => {
    const pid = c.req.param('pid')
    const p = deps.db.select().from(projects).where(eq(projects.id, pid)).get()!
    return c.json({
      project: toProject(p),
      me: c.get('member'),
      members: listMembers(deps.db, pid),
      agents: deps.db.select().from(agents).where(eq(agents.projectId, pid)).all().map(toAgent),
      models: listModelIds(deps.env),
      generalChannelId: generalChannel(deps, pid)?.id ?? null,
      channels: listChannels(deps, pid),
      iterations: listIterations(deps, pid),
    })
  })

  r.get('/:pid/pool', (c) => {
    const pid = c.req.param('pid')
    const reqs = deps.db.select().from(requirements).where(eq(requirements.projectId, pid)).orderBy(asc(requirements.number)).all()
    const fs = deps.db.select().from(features).where(eq(features.projectId, pid)).orderBy(asc(features.number)).all()
    return c.json({ features: fs, requirements: reqs.map((x) => toReq(deps.db, x)) })
  })

  r.post('/:pid/features', async (c) => {
    requirePerm(c, 'req.write')
    const body = CreateFeatureZ.parse(await c.req.json())
    return c.json({ feature: createFeature(deps, c.req.param('pid'), body) }, 201)
  })

  r.post('/:pid/reqs', async (c) => {
    requirePerm(c, 'req.write')
    const body = CreateReqZ.parse(await c.req.json())
    const { startDiscussion: start, ...input } = body
    let req = createRequirement(deps, c.get('user').id, c.req.param('pid'), input)
    if (start) req = await startDiscussion(deps, c.get('user').id, req.id)
    return c.json({ requirement: req }, 201)
  })

  return r
}
