import { Hono } from 'hono'
import { agents, and, eq, features, projectMembers, projects, requirements, isNull, asc } from '@specgate/db'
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

export function projectRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()

  r.get('/', (c) => {
    const rows = deps.db
      .select({ p: projects })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(and(eq(projectMembers.userId, c.get('user').id), isNull(projects.archivedAt)))
      .orderBy(asc(projects.createdAt))
      .all()
    return c.json({ projects: rows.map((x) => toProject(x.p)), inbox: inboxCount(deps, c.get('user').id) })
  })

  r.post('/', async (c) => {
    const body = CreateProjectZ.parse(await c.req.json())
    return c.json({ project: createProject(deps, c.get('user').id, body) }, 201)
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

  r.patch('/:pid/members/:uid', async (c) => {
    requirePerm(c, 'project.admin')
    const body = (await c.req.json()) as { role?: 'product' | 'dev' | 'test' | 'biz' | 'architect'; perm?: 'admin' | 'member' | 'readonly'; signoff?: 'spec' | 'tech' | 'ac' | 'ux' | null }
    deps.db.update(projectMembers).set(body).where(and(eq(projectMembers.projectId, c.req.param('pid')), eq(projectMembers.userId, c.req.param('uid')))).run()
    return c.json({ members: listMembers(deps.db, c.req.param('pid')) })
  })

  return r
}
