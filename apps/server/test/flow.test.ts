import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getRequestListener } from '@hono/node-server'
import WS from 'ws'
import { baseEnvSchema } from '@specgate/config'
import { hashPassword, openTestDb, projectMembers, users } from '@specgate/db'
import type { DomainEvent } from '@specgate/shared'
import { createCollab } from '@specgate/collab/src/app.js'
import { createApp } from '../src/app.js'
import { httpCollabClient } from '../src/collab-client.js'
import { Bus } from '../src/realtime/bus.js'
import { attachGateway } from '../src/realtime/gateway.js'
import { startAgentRuntime } from '../src/services/agentsvc.js'
import { createProject } from '../src/services/project.js'
import type { Deps } from '../src/deps.js'
import { setImplementationAdapter, simulatedAdapter } from '../src/services/delivery.js'
import { gateStates, requirements, eq } from '@specgate/db'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(fn: () => T | undefined | false | Promise<T | undefined | false>, ms = 8000): Promise<T> {
  const t = Date.now()
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() - t > ms) throw new Error('timeout')
    await wait(30)
  }
}

let base = ''
let cookie = ''
let pid = ''
let wsEvents: DomainEvent[] = []
let D: Deps
const closers: (() => void)[] = []

const api = async (path: string, body?: unknown, ck = cookie, method?: string) => {
  const res = await fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json', cookie: ck }, body: body === undefined ? undefined : JSON.stringify(body) })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  return { status: res.status, json, res }
}

beforeAll(async () => {
  const db = openTestDb()
  const env = baseEnvSchema.parse({ LLM_FAUX: '1', JWT_SECRET: 'test-secret-test-secret', INTERNAL_TOKEN: 'internal-token' })
  // collab 与 server 共用内存库，摘要回调直接走 server 的内部路由
  let serverPort = 0
  const collab = createCollab({ env: { ...env, SERVER_INTERNAL_URL: '' }, db, timings: { unloadMs: 60_000, flushMs: 10, summaryMs: 30 }, log: () => {}, notify: (docName, summary) => void fetch(`http://127.0.0.1:${serverPort}/internal/summary-changed`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer internal-token' }, body: JSON.stringify({ docName, summary }) }) })
  const cs = await collab.listen(0)
  const deps: Deps = { env, db, bus: new Bus(), collab: httpCollabClient(`http://127.0.0.1:${(cs.address() as AddressInfo).port}`, 'internal-token'), clock: Date.now, log: { info() {}, warn() {}, error: console.error } }
  D = deps
  setImplementationAdapter(simulatedAdapter(deps, 50))
  const sched = startAgentRuntime(deps, { intervalMs: 50 })
  const server: Server = createServer(getRequestListener(createApp(deps).fetch))
  const gw = attachGateway(server, deps)
  await new Promise<void>((r) => server.listen(0, r))
  serverPort = (server.address() as AddressInfo).port
  base = `http://127.0.0.1:${serverPort}`
  closers.push(() => sched.stop(), () => gw.close(), () => server.close(), () => collab.close(), () => cs.close())

  db.insert(users).values({ id: 'u1', email: 'hq@example.com', name: '黄晴', initials: '黄晴', passwordHash: hashPassword('pw'), createdAt: 1 }).run()
  db.insert(users).values({ id: 'u2', email: 'wh@example.com', name: '吴昊', initials: '吴昊', passwordHash: hashPassword('pw'), createdAt: 1 }).run()
  pid = createProject(deps, 'u1', { name: 'ai-interview', description: '', color: '#000', withDefaultAgents: true }).id
  db.insert(projectMembers).values({ projectId: pid, userId: 'u2', role: 'test', perm: 'member', signoff: 'ac', joinedAt: 1 }).run()
})
afterAll(() => closers.forEach((f) => f()))

describe('端到端：讨论 → 提案 → 采纳 → 文档 → 门禁', () => {
  it('未登录 401，登录拿到 cookie', async () => {
    expect((await api('/api/projects', undefined, '')).status).toBe(401)
    const r = await api('/api/auth/login', { email: 'hq@example.com', password: 'pw' }, '')
    expect(r.status).toBe(200)
    cookie = r.res.headers.get('set-cookie')!.split(';')[0]!
    const ps = await api('/api/projects')
    expect(ps.json.projects).toHaveLength(1)
  })

  it('WS 订阅需要成员资格', async () => {
    const ws = new WS(base.replace('http', 'ws') + '/ws', { headers: { cookie } })
    await new Promise((r) => ws.on('open', r))
    ws.on('message', (d) => {
      const m = JSON.parse(String(d))
      if (m.op === 'event') wsEvents.push(m.event)
    })
    ws.send(JSON.stringify({ op: 'sub', topics: [`project:${pid}`, 'project:other'] }))
    const err = await new Promise<{ op: string; topic: string }>((r) => ws.once('message', (d) => r(JSON.parse(String(d)))))
    expect(err).toMatchObject({ op: 'error', topic: 'project:other' })
    closers.push(() => ws.close())
  })

  it('新建需求并开启讨论，Steve 提交提案，采纳后写入文档并触发 Kent', async () => {
    const created = await api(`/api/projects/${pid}/reqs`, { title: '简历初筛评分', description: '支持上传 PDF、Word 格式简历，单个文件不超过 10 MB。', level: 'L2', startDiscussion: true })
    expect(created.status).toBe(201)
    const n = created.json.requirement.number
    expect(created.json.requirement.status).toBe('drafting')
    expect(wsEvents.some((e) => e.type === 'req.updated')).toBe(true)

    const detail = await until(async () => {
      const d = await api(`/api/projects/${pid}/reqs/${n}`)
      return d.json.proposals.length ? d.json : false
    })
    const p = detail.proposals[0]
    expect(p.artifact).toBe('spec')
    expect(p.preview[0].after).toBe('支持上传 PDF、Word 格式简历，单个文件不超过 10 MB')

    const msgs = await until(async () => {
      const m = await api(`/api/projects/${pid}/reqs/${n}/messages`)
      return m.json.messages.some((x: { authorKind: string }) => x.authorKind === 'agent') ? m.json.messages : false
    })
    expect(msgs.find((x: { authorKind: string }) => x.authorKind === 'agent').proposalIds).toEqual([p.id])

    // 测试签核人不能采纳规格提案
    const tester = (await api('/api/auth/login', { email: 'wh@example.com', password: 'pw' }, '')).res.headers.get('set-cookie')!.split(';')[0]!
    expect((await api(`/api/projects/${pid}/proposals/${p.id}/accept`, {}, tester)).status).toBe(403)

    const acc = await api(`/api/projects/${pid}/proposals/${p.id}/accept`, {})
    expect(acc.status).toBe(200)
    expect(acc.json.proposal.status).toBe('accepted')
    expect((await api(`/api/projects/${pid}/proposals/${p.id}/accept`, {})).status).toBe(409)

    const md = await api(`/api/projects/${pid}/reqs/${n}/export.md?artifact=spec`)
    expect(md.json).toContain('- **R1** 支持上传 PDF、Word 格式简历，单个文件不超过 10 MB')

    const after = await api(`/api/projects/${pid}/reqs/${n}`)
    expect(after.json.requirement.status).toBe('discussing')
    expect(after.json.requirement.gate.items.find((i: { key: string }) => i.key === 'ac_coverage').passed).toBe(false)

    // Kent 自动为 R1 补验收标准提案
    const acProp = await until(async () => {
      const d = await api(`/api/projects/${pid}/reqs/${n}`)
      return d.json.proposals.find((x: { artifact: string }) => x.artifact === 'ac')
    })
    expect(acProp.preview[0].label).toBe('新增验收标准（覆盖 R1）')
    const accAc = await api(`/api/projects/${pid}/proposals/${acProp.id}/accept`, {}, tester)
    expect(accAc.status).toBe(200)
    const gate = await until(async () => {
      const d = await api(`/api/projects/${pid}/reqs/${n}`)
      const g = d.json.requirement.gate
      return g.items.find((i: { key: string }) => i.key === 'ac_coverage').passed ? g : false
    })
    expect(gate.passed).toBe(false) // 仍需签核等
  })

  it('讨论中提问 → 待确认提案；签核后内容变化自动失效', async () => {
    const n = 1
    await api(`/api/projects/${pid}/reqs/${n}/messages`, { body: '阈值是否按岗位配置？' })
    const q = await until(async () => {
      const d = await api(`/api/projects/${pid}/reqs/${n}`)
      return d.json.proposals.find((x: { artifact: string; status: string }) => x.artifact === 'questions' && x.status === 'pending')
    })
    expect(q.ops[0]).toEqual({ op: 'add_question', text: '阈值是否按岗位配置？' })

    const s = await api(`/api/projects/${pid}/reqs/${n}/signoffs`, { artifact: 'spec' })
    expect(s.status).toBe(200)
    expect(s.json.requirement.gate.items.find((i: { key: string }) => i.key === 'spec_signed').passed).toBe(true)
    await api(`/api/projects/${pid}/proposals/${q.id}/accept`, {}) // questions 变化不影响 spec 哈希
    await api(`/api/projects/${pid}/reqs/${n}/messages`, { body: '单次最多上传 200 份简历' })
    const ruleProp = await until(async () => {
      const d = await api(`/api/projects/${pid}/reqs/${n}`)
      return d.json.proposals.find((x: { artifact: string; status: string }) => x.artifact === 'spec' && x.status === 'pending')
    })
    await api(`/api/projects/${pid}/proposals/${ruleProp.id}/accept`, {})
    const d = await api(`/api/projects/${pid}/reqs/${n}`)
    expect(d.json.requirement.gate.items.find((i: { key: string }) => i.key === 'spec_signed').passed).toBe(false)
  })

  it('协同票据：成员拿到可写票据', async () => {
    const t = await api(`/api/projects/${pid}/collab/ticket`, { reqNumber: 1 })
    expect(t.json.perm).toBe('write')
  })
})

describe('成员、知识库、附件、拆分、版本、交付验收', () => {
  it('邀请新成员 → 接受邀请自动登录并加入项目', async () => {
    const inv = await api(`/api/projects/${pid}/invites`, { emails: ['new@example.com', 'wh@example.com'], role: 'dev', perm: 'member', signoff: 'tech' })
    expect(inv.status).toBe(201)
    expect(inv.json.invites).toHaveLength(1)
    const token = inv.json.invites[0].token
    const info = await api(`/api/auth/invite/${token}`, undefined, '')
    expect(info.json).toMatchObject({ email: 'new@example.com', needsPassword: true })
    expect((await api('/api/auth/accept-invite', { token, name: '叶杰', password: 'short' }, '')).status).toBe(400)
    const ok = await api('/api/auth/accept-invite', { token, name: '叶杰', password: 'password123' }, '')
    expect(ok.json.projectId).toBe(pid)
    const ck = ok.res.headers.get('set-cookie')!.split(';')[0]!
    expect((await api(`/api/projects/${pid}`, undefined, ck)).status).toBe(200)
    expect((await api(`/api/auth/invite/${token}`, undefined, '')).status).toBe(404)
    // 不能移除最后一位管理员
    expect((await api(`/api/projects/${pid}/members/u1`, undefined, cookie, 'DELETE')).status).toBe(400)
  })

  it('知识库上传、全文检索（含短词）', async () => {
    const fd = new FormData()
    fd.append('category', '业务规范')
    fd.append('file', new File(['# 招聘规范\n简历初筛需要在 24 小时内完成，评分阈值由招聘经理配置。'], '招聘规范.md', { type: 'text/markdown' }))
    const up = await fetch(`${base}/api/projects/${pid}/kb`, { method: 'POST', headers: { cookie }, body: fd })
    expect(up.status).toBe(201)
    const r = await api(`/api/projects/${pid}/kb?q=${encodeURIComponent('评分阈值')}`)
    expect(r.json.results[0].name).toBe('招聘规范.md')
    expect(r.json.results[0].snippet).toContain('【评分阈值】')
    const short = await api(`/api/projects/${pid}/kb?q=${encodeURIComponent('阈值')}`)
    expect(short.json.results).toHaveLength(1)
  })

  it('讨论附件上传与下载', async () => {
    const fd = new FormData()
    fd.append('file', new File(['岗位JD：Java 后端'], 'jd.txt', { type: 'text/plain' }))
    const up: any = await (await fetch(`${base}/api/projects/${pid}/uploads`, { method: "POST", headers: { cookie }, body: fd })).json()
    const m = await api(`/api/projects/${pid}/reqs/1/messages`, { body: '见附件', attachmentIds: [up.attachment.id] })
    expect(m.status).toBe(201)
    const dl = await fetch(`${base}/api/projects/${pid}/uploads/${up.attachment.id}`, { headers: { cookie } })
    expect(await dl.text()).toBe('岗位JD：Java 后端')
  })

  it('特性 AI 拆分 → 选择候选创建需求', async () => {
    const f = await api(`/api/projects/${pid}/features`, { name: '智能筛选', goal: '提升初筛效率', scope: '简历解析、岗位匹配评分、筛选结果导出' })
    const fid = f.json.feature.id
    const { runId } = (await api(`/api/projects/${pid}/features/${fid}/split`, {})).json
    const res = await until(async () => {
      const r = await api(`/api/projects/${pid}/features/${fid}/split/${runId}`)
      return r.json.status === 'succeeded' && r.json
    })
    expect(res.candidates.length).toBe(3)
    const ap = await api(`/api/projects/${pid}/features/${fid}/split/${runId}/apply`, { indexes: [0, 2] })
    expect(ap.json.requirements.map((r: { featureId: string }) => r.featureId)).toEqual([fid, fid])
  })

  it('版本历史与回滚', async () => {
    const vs = (await api(`/api/projects/${pid}/reqs/1/versions`)).json.versions
    expect(vs.length).toBeGreaterThan(1)
    const first = vs[vs.length - 1].versionNo
    const v = await api(`/api/projects/${pid}/reqs/1/versions/${first}`)
    expect(typeof v.json.markdown).toBe('string')
    const rs = await api(`/api/projects/${pid}/reqs/1/versions/${first}/restore`, {})
    expect(rs.json.versionNo).toBe(vs[0].versionNo + 1)
    const after = (await api(`/api/projects/${pid}/reqs/1/versions`)).json.versions
    expect(after[0].reason).toBe(`restore:v${first}`)
  })

  it('门禁未过不能交付；交付后模拟实现登记证据 → 验收打回写入偏差记录', async () => {
    expect((await api(`/api/projects/${pid}/reqs/1/handoff`, {})).status).toBe(409)
    const req = D.db.select().from(requirements).where(eq(requirements.number, 1)).get()!
    D.db.update(requirements).set({ status: 'ready' }).where(eq(requirements.id, req.id)).run()
    D.db.update(gateStates).set({ passed: true, blocking: 0 }).where(eq(gateStates.reqId, req.id)).run()
    const h = await api(`/api/projects/${pid}/reqs/1/handoff`, {})
    expect(h.json.requirement.status).toBe('implementing')
    await until(async () => (await api(`/api/projects/${pid}/reqs/1`)).json.requirement.status === 'accepting')
    const ev = (await api(`/api/projects/${pid}/reqs/1/evidence`)).json.evidence
    expect(ev.some((e: { title: string }) => e.title === '质量门禁')).toBe(true)
    expect((await api(`/api/projects/${pid}/reqs/1/acceptance`, { decision: 'reject' })).status).toBe(400)
    const rj = await api(`/api/projects/${pid}/reqs/1/acceptance`, { decision: 'reject', reason: '评分结果没有展示扣分原因', cause: 'ac' })
    expect(rj.json.requirement.status).toBe('implementing')
    const kb = await api(`/api/projects/${pid}/kb?q=${encodeURIComponent('扣分原因')}`)
    expect(kb.json.results[0].category).toBe('偏差记录')
    await until(async () => (await api(`/api/projects/${pid}/reqs/1`)).json.requirement.status === 'accepting')
    const ac = await api(`/api/projects/${pid}/reqs/1/acceptance`, { decision: 'accept' })
    expect(ac.json.requirement.status).toBe('done')
    // 回调接口需要令牌
    expect((await api(`/hooks/impl/${req.id}/done`, {}, '')).status).toBe(401)
  })
})
