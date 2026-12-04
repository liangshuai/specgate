import { Hono } from 'hono'
import { z } from 'zod'
import { getCookie } from 'hono/cookie'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { projectMember, requirePerm } from '../middleware.js'
import { listMembers, reqByNumber } from '../services/core.js'
import { DomainError } from '@specgate/shared'
import * as members from '../services/members.js'
import * as settings from '../services/settings.js'
import * as kb from '../services/kb.js'
import * as split from '../services/split.js'
import * as versions from '../services/versions.js'
import * as delivery from '../services/delivery.js'

const pidOf = (c: { req: { param: (k: string) => string | undefined } }) => c.req.param('pid')!
const RoleZ = z.enum(['product', 'dev', 'test', 'biz', 'architect'])
const PermZ = z.enum(['admin', 'member', 'readonly'])
const SignZ = z.enum(['spec', 'tech', 'ac', 'ux']).nullable()

/** 以 /api/projects/:pid 为前缀：成员、智能体、设置、知识库、附件、特性拆分、版本、交付验收 */
export function adminRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.use('*', projectMember(deps))
  const reqOf = (c: Parameters<typeof pidOf>[0]) => {
    const n = Number(c.req.param('num'))
    if (!Number.isInteger(n)) throw new DomainError('NOT_FOUND', '需求不存在')
    return reqByNumber(deps.db, pidOf(c), n)
  }

  /* 成员与邀请 */
  r.get('/members', (c) => c.json({ members: listMembers(deps.db, pidOf(c)), invites: members.listInvites(deps, pidOf(c)) }))
  r.post('/invites', async (c) => {
    requirePerm(c, 'project.admin')
    const body = z.object({ emails: z.array(z.string().email()).min(1).max(50), role: RoleZ, perm: PermZ, signoff: SignZ.default(null) }).parse(await c.req.json())
    members.inviteMembers(deps, c.get('user').id, pidOf(c), body)
    return c.json({ members: listMembers(deps.db, pidOf(c)), invites: members.listInvites(deps, pidOf(c)) }, 201)
  })
  r.post('/invites/:iid/resend', (c) => {
    requirePerm(c, 'project.admin')
    members.resendInvite(deps, pidOf(c), c.req.param('iid'))
    return c.json({ invites: members.listInvites(deps, pidOf(c)) })
  })
  r.delete('/invites/:iid', (c) => {
    requirePerm(c, 'project.admin')
    members.revokeInvite(deps, pidOf(c), c.req.param('iid'))
    return c.json({ invites: members.listInvites(deps, pidOf(c)) })
  })
  r.patch('/members/:uid', async (c) => {
    requirePerm(c, 'project.admin')
    const body = z.object({ role: RoleZ.optional(), perm: PermZ.optional(), signoff: SignZ.optional() }).parse(await c.req.json())
    return c.json({ members: members.updateMember(deps, pidOf(c), c.req.param('uid'), body) })
  })
  r.delete('/members/:uid', async (c) => {
    requirePerm(c, 'project.admin')
    await members.removeMember(deps, pidOf(c), c.req.param('uid'))
    return c.json({ members: listMembers(deps.db, pidOf(c)) })
  })

  /* 智能体 */
  const AgentZ = z.object({
    name: z.string().min(1).max(30),
    role: z.string().max(30).optional(),
    roleKey: z.enum(['pm', 'dev', 'test', 'custom']),
    color: z.string().optional(),
    owns: z.array(z.enum(['spec', 'tech', 'ac', 'questions'])).optional(),
    modelId: z.string().optional(),
    writeMode: z.enum(['propose', 'draft']).optional(),
    skills: z.array(z.string()).optional(),
    promptExtra: z.string().max(4000).optional(),
    escalationRules: z.string().max(2000).optional(),
    enabled: z.boolean().optional(),
  })
  r.post('/agents', async (c) => {
    requirePerm(c, 'project.admin')
    return c.json({ agent: settings.createAgent(deps, pidOf(c), AgentZ.parse(await c.req.json())) }, 201)
  })
  r.patch('/agents/:aid', async (c) => {
    requirePerm(c, 'project.admin')
    return c.json({ agent: settings.updateAgent(deps, pidOf(c), c.req.param('aid'), AgentZ.partial().parse(await c.req.json())) })
  })
  r.delete('/agents/:aid', (c) => {
    requirePerm(c, 'project.admin')
    settings.deleteAgent(deps, pidOf(c), c.req.param('aid'))
    return c.json({ ok: true })
  })
  r.get('/agents/:aid/runs', (c) => c.json({ runs: settings.listAgentRuns(deps, c.req.param('aid')) }))

  /* 项目设置与门禁规则 */
  r.patch('/settings', async (c) => {
    requirePerm(c, 'project.admin')
    const body = z.object({ name: z.string().min(1).max(40).optional(), description: z.string().max(400).optional(), color: z.string().optional(), abbr: z.string().max(2).optional() }).parse(await c.req.json())
    return c.json({ project: settings.updateProject(deps, pidOf(c), body) })
  })
  r.post('/archive', (c) => {
    requirePerm(c, 'project.admin')
    settings.archiveProject(deps, pidOf(c))
    return c.json({ ok: true })
  })
  r.delete('/', async (c) => {
    requirePerm(c, 'project.admin')
    const { confirmName } = z.object({ confirmName: z.string() }).parse(await c.req.json())
    settings.deleteProject(deps, pidOf(c), confirmName)
    return c.json({ ok: true })
  })
  r.get('/gate-rules', (c) => c.json(settings.getGateRules(deps, pidOf(c))))
  r.put('/gate-rules', async (c) => {
    requirePerm(c, 'project.admin')
    const Lv = z.record(z.string(), z.enum(['required', 'suggested', 'none']))
    const body = z.object({ matrix: z.object({ L1: Lv, L2: Lv, L3: Lv }), vagueWords: z.array(z.string().min(1)).max(100) }).parse(await c.req.json())
    settings.saveGateRules(deps, pidOf(c), body as never)
    return c.json(settings.getGateRules(deps, pidOf(c)))
  })

  /* 知识库 */
  r.get('/kb', (c) => {
    const q = c.req.query('q')
    return c.json(q ? { results: kb.searchKb(deps, pidOf(c), q, 20) } : { docs: kb.listKb(deps, pidOf(c)) })
  })
  r.get('/kb/:did', (c) => {
    const d = kb.getKbDoc(deps, pidOf(c), c.req.param('did'))
    return c.json({ doc: { id: d.id, name: d.name, category: d.category, mime: d.mime, size: d.size, status: d.status, createdAt: d.createdAt, contentText: d.contentText.slice(0, 200_000) } })
  })
  r.post('/kb', async (c) => {
    requirePerm(c, 'req.write')
    const ct = c.req.header('content-type') ?? ''
    if (ct.includes('application/json')) {
      const body = z.object({ name: z.string().min(1), category: z.string().min(1), text: z.string().min(1) }).parse(await c.req.json())
      return c.json({ doc: kb.addKbText(deps, c.get('user').id, pidOf(c), body) }, 201)
    }
    const form = await c.req.formData()
    const files = form.getAll('file').filter((f): f is File => f instanceof File)
    if (!files.length) throw new DomainError('VALIDATION', '请选择文件')
    const category = String(form.get('category') ?? '未分类')
    const docs = []
    for (const f of files) docs.push(await kb.uploadKbDoc(deps, c.get('user').id, pidOf(c), f, category))
    return c.json({ docs: docs.map(({ contentText: _, path: __, ...d }) => d) }, 201)
  })
  r.delete('/kb/:did', (c) => {
    requirePerm(c, 'req.write')
    kb.deleteKbDoc(deps, pidOf(c), c.req.param('did'))
    return c.json({ ok: true })
  })

  /* 讨论附件 */
  r.post('/uploads', async (c) => {
    requirePerm(c, 'req.write')
    const form = await c.req.formData()
    const f = form.get('file')
    if (!(f instanceof File)) throw new DomainError('VALIDATION', '请选择文件')
    return c.json({ attachment: await kb.uploadAttachment(deps, c.get('user').id, pidOf(c), f) }, 201)
  })
  r.get('/uploads/:aid', (c) => {
    const { meta, buf } = kb.readAttachment(deps, pidOf(c), c.req.param('aid'))
    return new Response(new Uint8Array(buf), { headers: { 'content-type': meta.mime, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}` } })
  })

  /* 特性与 AI 拆分 */
  r.patch('/features/:fid', async (c) => {
    requirePerm(c, 'req.write')
    const body = z.object({ name: z.string().min(1).optional(), goal: z.string().optional(), scope: z.string().optional(), metric: z.string().optional(), status: z.enum(['planning', 'active', 'done']).optional(), iteration: z.string().nullable().optional() }).parse(await c.req.json())
    return c.json({ feature: split.updateFeature(deps, pidOf(c), c.req.param('fid'), body) })
  })
  r.post('/features/:fid/split', (c) => {
    requirePerm(c, 'req.write')
    return c.json({ runId: split.requestSplit(deps, pidOf(c), c.req.param('fid')) }, 202)
  })
  r.get('/features/:fid/split/:runId', (c) => c.json(split.getSplit(deps, c.req.param('runId'))))
  r.post('/features/:fid/split/:runId/apply', async (c) => {
    requirePerm(c, 'req.write')
    const { indexes } = z.object({ indexes: z.array(z.number().int().min(0)).min(1) }).parse(await c.req.json())
    return c.json({ requirements: split.applySplit(deps, c.get('user').id, pidOf(c), c.req.param('fid'), c.req.param('runId'), indexes) }, 201)
  })

  /* 版本历史与回滚 */
  r.get('/reqs/:num/versions', (c) => c.json({ versions: versions.listVersions(deps, reqOf(c).id) }))
  r.get('/reqs/:num/versions/:no', (c) => {
    const v = versions.getVersion(deps, reqOf(c).id, Number(c.req.param('no')))
    return c.json({ versionNo: v.versionNo, reason: v.reason, createdAt: v.createdAt, markdown: v.markdown })
  })
  r.post('/reqs/:num/versions/:no/restore', async (c) => {
    requirePerm(c, 'req.write')
    return c.json({ versionNo: await versions.restoreVersion(deps, c.get('user').id, reqOf(c).id, Number(c.req.param('no'))) })
  })

  /* 交付实现与验收 */
  r.post('/reqs/:num/handoff', async (c) => c.json({ requirement: await delivery.handoff(deps, c.get('user').id, reqOf(c).id) }))
  r.get('/reqs/:num/evidence', (c) => c.json({ evidence: delivery.listEvidence(deps, reqOf(c).id) }))
  r.post('/reqs/:num/acceptance', async (c) => {
    const body = z.object({ decision: z.enum(['accept', 'reject']), reason: z.string().max(2000).optional(), cause: z.enum(['spec', 'tech', 'ac', 'impl']).optional() }).parse(await c.req.json())
    if (body.decision === 'reject' && !body.reason?.trim()) throw new DomainError('VALIDATION', '请填写打回原因')
    return c.json({ requirement: await delivery.decideAcceptance(deps, c.get('user').id, reqOf(c).id, body) })
  })
  return r
}

/** 外部编码 Agent 回调：Bearer IMPL_CALLBACK_TOKEN */
export function implHookRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.use('*', async (c, next) => {
    if (c.req.header('authorization') !== `Bearer ${deps.env.IMPL_CALLBACK_TOKEN}`) throw new DomainError('UNAUTHORIZED', '回调令牌无效')
    await next()
  })
  r.post('/:reqId/evidence', async (c) => {
    const body = z.object({ acId: z.string().nullable().default(null), title: z.string().min(1), status: z.enum(['passed', 'failed', 'info']), summary: z.string().default(''), artifactUrl: z.string().url().nullable().optional(), reportedBy: z.string().default('外部实现') }).parse(await c.req.json())
    return c.json({ id: delivery.recordEvidence(deps, c.req.param('reqId'), body) }, 201)
  })
  r.post('/:reqId/done', async (c) => {
    const { note } = z.object({ note: z.string().default('') }).parse(await c.req.json().catch(() => ({})))
    delivery.implementationDone(deps, c.req.param('reqId'), note)
    return c.json({ ok: true })
  })
  return r
}
