import { Hono } from 'hono'
import { agents, and, eq, features, projectMembers, projects, requirements, asc } from '@specgate/db'
import { z } from 'zod'
import { CreateFeatureZ, CreateProjectZ, CreateReqZ, DomainError } from '@specgate/shared'
import { listModelIds } from '@specgate/agent'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { projectMember, requirePerm } from '../middleware.js'
import { getMember, listMembers, toAgent, toProject, toReq } from '../services/core.js'
import { currentOrgId, isOrgAdmin, orgMembership, orgProjects, requireOrgRole } from '../services/orgs.js'
import { audit, reqMeta } from '../auth/audit.js'
import { createProject } from '../services/project.js'
import { createFeature, createRequirement, startDiscussion } from '../services/requirement.js'
import { inboxCount } from '../services/inbox.js'
import { generalChannel } from '../services/message.js'
import { listChannels, listIterations } from '../services/workspace.js'

export function projectRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()

  /** 当前组织下：我参与的项目（组织管理员可见全部）+ 可加入的组织公开项目 */
  r.get('/', (c) => {
    const u = c.get('user')
    const orgId = currentOrgId(deps, u)
    if (!orgId) return c.json({ projects: [], joinable: [], orgId: null, inbox: inboxCount(deps, u.id) })
    const { mine, joinable } = orgProjects(deps, orgId, u.id, Boolean(c.req.query('archived')))
    return c.json({
      orgId,
      projects: mine.sort((a, b) => a.p.createdAt - b.p.createdAt).map((x) => ({ ...toProject(x.p), visibility: x.p.visibility, archivedAt: x.p.archivedAt, role: x.m?.role ?? 'product', perm: x.m?.perm ?? 'admin', implicit: !x.m })),
      joinable: joinable.map((p) => ({ ...toProject(p), visibility: p.visibility })),
      inbox: inboxCount(deps, u.id),
    })
  })

  r.post('/', async (c) => {
    const body = CreateProjectZ.extend({ visibility: z.enum(['org', 'private']).optional() }).parse(await c.req.json())
    const u = c.get('user')
    const orgId = currentOrgId(deps, u)
    if (!orgId) throw new DomainError('VALIDATION', '请先创建或加入一个组织')
    const { org, member } = requireOrgRole(deps, orgId, u.id, 'member')
    if (!isOrgAdmin(member.role) && !org.membersCanCreateProjects) throw new DomainError('FORBIDDEN', '组织设置为仅管理员可创建项目')
    const project = createProject(deps, u.id, { ...body, orgId, visibility: body.visibility ?? org.defaultProjectVisibility })
    audit(deps, { action: 'project.created', actorId: u.id, orgId, projectId: project.id, target: project.id, targetName: project.name, meta: reqMeta(c) })
    return c.json({ project }, 201)
  })

  /** 加入组织公开项目（访客不可） */
  r.post('/:pid/join', (c) => {
    const u = c.get('user')
    const p = deps.db.select().from(projects).where(eq(projects.id, c.req.param('pid'))).get()
    const om = p?.orgId ? orgMembership(deps, p.orgId, u.id) : undefined
    if (!p || !om || om.suspendedAt || p.archivedAt) throw new DomainError('NOT_FOUND', '项目不存在')
    if (p.visibility !== 'org' || om.role === 'guest') throw new DomainError('FORBIDDEN', '这是私有项目，请联系项目管理员邀请')
    const exists = deps.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, p.id), eq(projectMembers.userId, u.id))).get()
    if (!exists) deps.db.insert(projectMembers).values({ projectId: p.id, userId: u.id, role: 'dev', perm: 'member', signoff: null, joinedAt: deps.clock() }).run()
    audit(deps, { action: 'project.joined', actorId: u.id, orgId: p.orgId, projectId: p.id, target: u.id, targetName: u.name, data: { via: 'self' }, meta: reqMeta(c) })
    return c.json({ ok: true })
  })

  r.post('/:pid/unarchive', (c) => {
    const pid = c.req.param('pid')
    const m = getMember(deps.db, pid, c.get('user').id)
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
      project: { ...toProject(p), visibility: p.visibility, orgId: p.orgId },
      me: c.get('member'),
      members: listMembers(deps.db, pid),
      agents: deps.db.select().from(agents).where(eq(agents.projectId, pid)).all().map(toAgent),
      models: listModelIds(deps.env),
      generalChannelId: generalChannel(deps, pid)?.id ?? null,
      channels: listChannels(deps, pid),
      iterations: listIterations(deps, pid),
    })
  })

  r.patch('/:pid/visibility', async (c) => {
    requirePerm(c, 'project.admin')
    const { visibility } = z.object({ visibility: z.enum(['org', 'private']) }).parse(await c.req.json())
    const pid = c.req.param('pid')
    deps.db.update(projects).set({ visibility }).where(eq(projects.id, pid)).run()
    const orgId = deps.db.select({ o: projects.orgId }).from(projects).where(eq(projects.id, pid)).get()?.o ?? null
    audit(deps, { action: 'project.visibility_changed', actorId: c.get('user').id, orgId, projectId: pid, target: pid, data: { visibility }, meta: reqMeta(c) })
    return c.json({ visibility })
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
