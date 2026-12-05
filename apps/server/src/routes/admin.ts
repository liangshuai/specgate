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
import * as ws from '../services/workspace.js'
import * as repoSvc from '../services/repos.js'
import * as specSvc from '../services/specs.js'
import * as ov from '../services/overrides.js'

const pidOf = (c: { req: { param: (k: string) => string | undefined } }) => c.req.param('pid')!
const RoleZ = z.enum(['product', 'dev', 'test', 'design', 'biz', 'architect'])
const PermZ = z.enum(['admin', 'member', 'readonly'])
const SignZ = z.enum(['spec', 'tech', 'ac', 'ux', 'design']).nullable()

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
    roleKey: z.enum(['pm', 'dev', 'test', 'design', 'custom']),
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
    const Mode = z.enum(['required', 'suggested', 'none'])
    const Lv = z.record(z.string(), Mode)
    const body = z
      .object({
        matrix: z.object({ L1: Lv, L2: Lv, L3: Lv }),
        vagueWords: z.array(z.string().min(1)).max(100),
        autoRatio: z.object({ L1: z.number().min(0).max(1), L2: z.number().min(0).max(1), L3: z.number().min(0).max(1) }),
        customChecks: z
          .array(z.object({ id: z.string().min(1), gate: z.enum(['G0', 'G1', 'G2']), label: z.string().min(1).max(40), description: z.string().max(300).default(''), confirmBy: z.enum(['spec', 'tech', 'ac', 'ux', 'design', 'admin']), levels: z.object({ L1: Mode, L2: Mode, L3: Mode }) }))
          .max(30),
        allowWaiver: z.boolean(),
      })
      .parse(await c.req.json())
    settings.saveGateRules(deps, pidOf(c), body as never)
    return c.json(settings.getGateRules(deps, pidOf(c)))
  })
  r.post('/reqs/:num/gate/overrides', async (c) => {
    const body = z.object({ key: z.string().min(1), kind: z.enum(['waive', 'confirm']), reason: z.string().max(500).default('') }).parse(await c.req.json())
    await ov.setOverride(deps, c.get('user').id, reqOf(c).id, body)
    return c.json({ ok: true })
  })
  r.delete('/reqs/:num/gate/overrides/:key', async (c) => {
    await ov.revokeOverride(deps, c.get('user').id, reqOf(c).id, c.req.param('key'))
    return c.json({ ok: true })
  })

  /* 技能 */
  const SkillZ = z.object({ name: z.string().min(1).max(40), description: z.string().max(300).default(''), content: z.string().max(50_000).default('') })
  r.get('/skills', (c) => c.json({ skills: ws.listSkills(deps, pidOf(c)) }))
  r.post('/skills', async (c) => {
    requirePerm(c, 'project.admin')
    const ct = c.req.header('content-type') ?? ''
    if (ct.includes('multipart')) {
      const f = (await c.req.formData()).get('file')
      if (!(f instanceof File)) throw new DomainError('VALIDATION', '请选择 SKILL.md 文件')
      const parsed = ws.parseSkillMd(await f.text())
      return c.json({ skill: ws.saveSkill(deps, c.get('user').id, pidOf(c), { ...parsed, name: parsed.name || f.name.replace(/\.md$/i, '') }) }, 201)
    }
    return c.json({ skill: ws.saveSkill(deps, c.get('user').id, pidOf(c), SkillZ.parse(await c.req.json())) }, 201)
  })
  r.put('/skills/:sid', async (c) => {
    requirePerm(c, 'project.admin')
    return c.json({ skill: ws.saveSkill(deps, c.get('user').id, pidOf(c), { id: c.req.param('sid'), ...SkillZ.parse(await c.req.json()) }) })
  })
  r.delete('/skills/:sid', (c) => {
    requirePerm(c, 'project.admin')
    ws.deleteSkill(deps, pidOf(c), c.req.param('sid'))
    return c.json({ ok: true })
  })

  /* 迭代 */
  const IterZ = z.object({ name: z.string().min(1).max(30), goal: z.string().max(300).default(''), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null), status: z.enum(['planned', 'active', 'closed']).optional() })
  r.get('/iterations', (c) => c.json({ iterations: ws.listIterations(deps, pidOf(c)) }))
  r.post('/iterations', async (c) => {
    requirePerm(c, 'req.write')
    return c.json({ iteration: ws.saveIteration(deps, pidOf(c), IterZ.parse(await c.req.json())) }, 201)
  })
  r.put('/iterations/:iid', async (c) => {
    requirePerm(c, 'req.write')
    return c.json({ iteration: ws.saveIteration(deps, pidOf(c), { id: c.req.param('iid'), ...IterZ.parse(await c.req.json()) }) })
  })
  r.delete('/iterations/:iid', async (c) => {
    requirePerm(c, 'project.admin')
    const { moveTo } = z.object({ moveTo: z.string().nullable().default(null) }).parse(await c.req.json().catch(() => ({})))
    ws.deleteIteration(deps, pidOf(c), c.req.param('iid'), moveTo)
    return c.json({ ok: true })
  })

  /* 知识库分类 */
  r.get('/kb-categories', (c) => c.json({ categories: ws.listCategories(deps, pidOf(c)) }))
  r.post('/kb-categories', async (c) => {
    requirePerm(c, 'project.admin')
    ws.saveCategory(deps, pidOf(c), z.object({ name: z.string().min(1).max(20), description: z.string().max(200).default(''), sort: z.number().int().optional() }).parse(await c.req.json()))
    return c.json({ categories: ws.listCategories(deps, pidOf(c)) }, 201)
  })
  r.put('/kb-categories/:cid', async (c) => {
    requirePerm(c, 'project.admin')
    ws.saveCategory(deps, pidOf(c), { id: c.req.param('cid'), ...z.object({ name: z.string().min(1).max(20), description: z.string().max(200).optional(), sort: z.number().int().optional() }).parse(await c.req.json()) })
    return c.json({ categories: ws.listCategories(deps, pidOf(c)) })
  })
  r.delete('/kb-categories/:cid', async (c) => {
    requirePerm(c, 'project.admin')
    const { moveTo } = z.object({ moveTo: z.string().min(1).default('未分类') }).parse(await c.req.json().catch(() => ({})))
    ws.deleteCategory(deps, pidOf(c), c.req.param('cid'), moveTo)
    return c.json({ categories: ws.listCategories(deps, pidOf(c)) })
  })
  r.patch('/kb/:did', async (c) => {
    requirePerm(c, 'req.write')
    const body = z.object({ category: z.string().min(1).optional(), name: z.string().min(1).optional() }).parse(await c.req.json())
    kb.getKbDoc(deps, pidOf(c), c.req.param('did'))
    if (body.category) ws.ensureCategory(deps, pidOf(c), body.category)
    deps.db.$client.prepare(`UPDATE kb_docs SET ${Object.keys(body).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(body), c.req.param('did'))
    return c.json({ ok: true })
  })

  /* 频道 */
  r.get('/channels', (c) => c.json({ channels: ws.listChannels(deps, pidOf(c)) }))
  r.post('/channels', async (c) => {
    requirePerm(c, 'req.write')
    const body = z.object({ name: z.string().min(1), description: z.string().max(200).default('') }).parse(await c.req.json())
    return c.json({ channel: ws.createChannel(deps, c.get('user').id, pidOf(c), body) }, 201)
  })
  r.patch('/channels/:cid', async (c) => {
    const body = z.object({ name: z.string().optional(), description: z.string().max(200).optional(), archived: z.boolean().optional() }).parse(await c.req.json())
    return c.json({ channel: ws.updateChannel(deps, c.get('user').id, pidOf(c), c.req.param('cid'), body) })
  })
  r.delete('/channels/:cid', (c) => {
    ws.deleteChannel(deps, c.get('user').id, pidOf(c), c.req.param('cid'))
    return c.json({ ok: true })
  })
  r.post('/messages/:mid/to-requirement', async (c) => {
    requirePerm(c, 'req.write')
    const body = z.object({ title: z.string().min(1).max(120), featureId: z.string().nullable().optional(), priority: z.enum(['P0', 'P1', 'P2']).optional(), level: z.enum(['L1', 'L2', 'L3']).optional() }).parse(await c.req.json())
    return c.json({ requirement: ws.messageToRequirement(deps, c.get('user').id, pidOf(c), c.req.param('mid'), body) }, 201)
  })

  /* 需求编辑、状态、参与者、参考资料、手动运行智能体 */
  r.patch('/reqs/:num', async (c) => {
    requirePerm(c, 'req.write')
    const body = z
      .object({ title: z.string().min(1).max(120).optional(), description: z.string().max(10_000).optional(), priority: z.enum(['P0', 'P1', 'P2']).optional(), level: z.enum(['L1', 'L2', 'L3']).optional(), iteration: z.string().nullable().optional(), featureId: z.string().nullable().optional(), ownerId: z.string().nullable().optional() })
      .parse(await c.req.json())
    return c.json({ requirement: ws.updateRequirement(deps, c.get('user').id, reqOf(c).id, body) })
  })
  r.post('/reqs/:num/status', async (c) => {
    const body = z.object({ action: z.enum(['cancel', 'reopen', 'shelve', 'force_done']), reason: z.string().max(500).default('') }).parse(await c.req.json())
    return c.json({ requirement: await ws.changeStatus(deps, c.get('user').id, reqOf(c).id, body.action, body.reason) })
  })
  r.get('/reqs/:num/participants', (c) => c.json(ws.participants(deps, reqOf(c).id)))
  r.post('/reqs/:num/agents/:aid/run', async (c) => {
    requirePerm(c, 'req.write')
    const { text } = z.object({ text: z.string().max(2000).default('') }).parse(await c.req.json().catch(() => ({})))
    return c.json({ runId: ws.runAgentManually(deps, c.get('user').id, reqOf(c).id, c.req.param('aid'), text) }, 202)
  })
  r.get('/reqs/:num/refs', (c) => c.json({ refs: specSvc.listRefs(deps, reqOf(c).id) }))
  r.post('/reqs/:num/refs', async (c) => {
    requirePerm(c, 'req.write')
    const body = z.object({ kind: z.enum(['kb', 'spec', 'repo']), refId: z.string().min(1), note: z.string().max(200).default('') }).parse(await c.req.json())
    specSvc.addRef(deps, c.get('user').id, reqOf(c).id, body)
    return c.json({ refs: specSvc.listRefs(deps, reqOf(c).id) }, 201)
  })
  r.delete('/reqs/:num/refs/:kind/:refId', (c) => {
    requirePerm(c, 'req.write')
    specSvc.removeRef(deps, reqOf(c).id, c.req.param('kind') as 'kb', c.req.param('refId'))
    return c.json({ refs: specSvc.listRefs(deps, reqOf(c).id) })
  })

  /* 历史规约 */
  r.get('/specs', (c) => c.json({ specs: specSvc.listSpecs(deps, pidOf(c), c.req.query('q') ?? '') }))
  r.get('/specs/:num', (c) => c.json(specSvc.readSpec(deps, pidOf(c), Number(c.req.param('num')), c.req.query('v') ? Number(c.req.query('v')) : undefined)))

  /* 代码库 */
  const RepoZ = z.object({ name: z.string().min(1).max(40), url: z.string().min(1).max(400), branch: z.string().min(1).max(100).default('main'), description: z.string().max(300).default('') })
  r.get('/repos', (c) => c.json({ repos: repoSvc.listRepos(deps, pidOf(c)) }))
  r.post('/repos', async (c) => {
    requirePerm(c, 'project.admin')
    return c.json({ repo: repoSvc.addRepo(deps, pidOf(c), RepoZ.parse(await c.req.json())) }, 201)
  })
  r.patch('/repos/:rid', async (c) => {
    requirePerm(c, 'project.admin')
    return c.json({ repo: repoSvc.updateRepo(deps, pidOf(c), c.req.param('rid'), RepoZ.partial().parse(await c.req.json())) })
  })
  r.delete('/repos/:rid', (c) => {
    requirePerm(c, 'project.admin')
    repoSvc.deleteRepo(deps, pidOf(c), c.req.param('rid'))
    return c.json({ ok: true })
  })
  r.post('/repos/:rid/sync', (c) => {
    requirePerm(c, 'req.write')
    void repoSvc.syncRepo(deps, c.req.param('rid'))
    return c.json({ ok: true }, 202)
  })
  r.get('/repos/:rid/tree', (c) => c.json({ files: repoSvc.repoTree(deps, pidOf(c), c.req.param('rid')) }))
  r.get('/repos/:rid/file', (c) => c.json({ content: repoSvc.readRepoFile(deps, pidOf(c), c.req.param('rid'), c.req.query('path') ?? '') }))
  r.get('/code-search', (c) => c.json({ results: repoSvc.searchCode(deps, pidOf(c), c.req.query('q') ?? '', c.req.query('repo') ? [c.req.query('repo')!] : [], 40) }))

  /* 智能体运行 */
  r.get('/runs', (c) => c.json({ runs: ws.listRuns(deps, pidOf(c), { status: c.req.query('status'), agentId: c.req.query('agent'), limit: Math.min(200, Number(c.req.query('limit') ?? 80)) }) }))
  r.post('/runs/:rid/cancel', (c) => {
    requirePerm(c, 'req.write')
    ws.cancelRun(deps, pidOf(c), c.req.param('rid'))
    return c.json({ ok: true })
  })
  r.post('/runs/:rid/retry', (c) => {
    requirePerm(c, 'req.write')
    return c.json({ runId: ws.retryRun(deps, pidOf(c), c.req.param('rid')) }, 202)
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
