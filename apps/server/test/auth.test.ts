import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getRequestListener } from '@hono/node-server'
import { baseEnvSchema } from '@specgate/config'
import { desc, outbox, openTestDb, users, eq } from '@specgate/db'
import { createApp } from '../src/app.js'
import { Bus } from '../src/realtime/bus.js'
import type { Deps } from '../src/deps.js'
import { totpCode } from '../src/auth/crypto.js'
import { resetLoginFailures } from '../src/auth/accounts.js'

let base = ''
let D: Deps
let server: Server

type Res = { status: number; json: any; res: Response }
const call = async (path: string, opts: { body?: unknown; cookie?: string; method?: string; bearer?: string; redirect?: 'manual' } = {}): Promise<Res> => {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'vitest-agent/1.0' }
  if (opts.cookie) headers.cookie = opts.cookie
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`
  const res = await fetch(base + path, { method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: opts.redirect ?? 'follow' })
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
  return { status: res.status, json, res }
}
const cookieOf = (r: Res, name = 'sg_session') => r.res.headers.getSetCookie().find((c) => c.startsWith(name + '='))?.split(';')[0] ?? ''
const lastMail = (to: string) => D.db.select().from(outbox).orderBy(desc(outbox.id)).all().find((m) => m.to === to)!
const linkIn = (text: string, re: RegExp) => decodeURIComponent(text.match(re)![1]!)

beforeAll(async () => {
  const db = openTestDb()
  let app: ReturnType<typeof createApp> | null = null
  server = createServer((req, res) => getRequestListener(app!.fetch)(req, res))
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const env = baseEnvSchema.parse({ NODE_ENV: 'test', LLM_FAUX: '1', AUTH_DEV_TOOLS: '1', DOMAIN_VERIFY_BYPASS: '1', PUBLIC_URL: base, APP_SECRET: 'test-app-secret-test-app-secret' })
  D = { env, db, bus: new Bus(), collab: { kick: async () => {} } as unknown as Deps['collab'], clock: Date.now, log: { info() {}, warn() {}, error: console.error } }
  app = createApp(D)
})
afterAll(() => server.close())

let alice = ''
let aliceOrg = ''

describe('注册、邮箱验证、密码登录', () => {
  it('弱密码被拒绝，注册后需验证邮箱', async () => {
    expect((await call('/api/auth/register', { body: { name: 'Alice', email: 'alice@acme.io', password: 'short' } })).status).toBe(400)
    const r = await call('/api/auth/register', { body: { name: 'Alice', email: 'Alice@Acme.io', password: 'secret123' } })
    expect(r.status).toBe(201)
    expect(r.json.needsEmailVerification).toBe(true)
    alice = cookieOf(r)
    const blocked = await call('/api/orgs', { cookie: alice })
    expect(blocked.status).toBe(403)
    expect(blocked.json.error.details.reason).toBe('email_unverified')
    const token = linkIn(lastMail('alice@acme.io').text, /token=([\w-]+)/)
    const v = await call('/api/auth/verify-email', { body: { token } })
    expect(v.json.user.emailVerified).toBe(true)
    expect((await call('/api/auth/verify-email', { body: { token } })).status).toBe(400)
    expect((await call('/api/orgs', { cookie: alice })).status).toBe(200)
  })

  it('重复注册冲突；错误密码 10 次后锁定', async () => {
    expect((await call('/api/auth/register', { body: { name: 'A', email: 'alice@acme.io', password: 'secret123' } })).status).toBe(409)
    for (let i = 0; i < 10; i++) expect((await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'wrong-pass1' } })).status).toBe(401)
    const locked = await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'secret123' } })
    expect(locked.status).toBe(429)
    resetLoginFailures()
    expect((await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'secret123' } })).status).toBe(200)
  })

  it('会话可列出与注销，注销后 cookie 失效', async () => {
    const second = cookieOf(await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'secret123' } }))
    const list = await call('/api/account/sessions', { cookie: alice })
    expect(list.json.sessions.length).toBeGreaterThanOrEqual(2)
    const other = list.json.sessions.find((s: { current: boolean }) => !s.current)
    expect((await call(`/api/account/sessions/${other.id}`, { cookie: alice, method: 'DELETE' })).status).toBe(200)
    await call('/api/account/sessions/revoke-others', { cookie: alice, body: {} })
    expect((await call('/api/me', { cookie: second })).status).toBe(401)
    expect((await call('/api/me', { cookie: alice })).json.user.email).toBe('alice@acme.io')
  })

  it('找回密码：不暴露账号是否存在，重置后旧会话全部失效', async () => {
    expect((await call('/api/auth/forgot', { body: { email: 'nobody@acme.io' } })).json.ok).toBe(true)
    await call('/api/auth/forgot', { body: { email: 'alice@acme.io' } })
    const token = linkIn(lastMail('alice@acme.io').text, /token=([\w-]+)/)
    expect((await call(`/api/auth/reset/${token}`)).json.valid).toBe(true)
    expect((await call('/api/auth/reset', { body: { token, password: 'newpass123' } })).status).toBe(200)
    expect((await call('/api/me', { cookie: alice })).status).toBe(401)
    alice = cookieOf(await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'newpass123' } }))
    expect(alice).not.toBe('')
  })
})

describe('两步验证', () => {
  let secret = ''
  let recovery: string[] = []
  it('开启 TOTP 后登录需要验证码，恢复码只能用一次', async () => {
    const s = await call('/api/account/mfa/setup', { cookie: alice, body: {} })
    secret = s.json.secret
    expect(s.json.qr).toContain('<svg')
    expect((await call('/api/account/mfa/confirm', { cookie: alice, body: { code: '000000' } })).status).toBe(400)
    const ok = await call('/api/account/mfa/confirm', { cookie: alice, body: { code: totpCode(secret, Math.floor(Date.now() / 30_000)) } })
    recovery = ok.json.recoveryCodes
    expect(recovery).toHaveLength(10)

    const step1 = await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'newpass123' } })
    expect(step1.json.mfa.challenge).toBeTruthy()
    expect(cookieOf(step1)).toBe('')
    expect((await call('/api/auth/login/mfa', { body: { challenge: step1.json.mfa.challenge, code: '123456' } })).status).toBe(400)
    const step2 = await call('/api/auth/login/mfa', { body: { challenge: step1.json.mfa.challenge, code: recovery[0] } })
    expect(step2.status).toBe(200)
    const again = await call('/api/auth/login', { body: { email: 'alice@acme.io', password: 'newpass123' } })
    expect((await call('/api/auth/login/mfa', { body: { challenge: again.json.mfa.challenge, code: recovery[0] } })).status).toBe(400)
    expect((await call('/api/account/security', { cookie: alice })).json.mfa.recoveryLeft).toBe(9)
  })
})

describe('第三方登录（模拟 IdP + PKCE）', () => {
  const oauthLogin = async (email: string, name: string, verified: boolean, cookie?: string, intent = 'login') => {
    const start = await call(`/api/auth/oauth/dev/start?intent=${intent}&next=/app/welcome`, { redirect: 'manual', ...(cookie ? { cookie } : {}) })
    expect(start.status).toBe(302)
    const stateCookie = cookieOf(start, 'sg_oauth')
    const authUrl = new URL(start.res.headers.get('location')!)
    const form = new URLSearchParams({ state: authUrl.searchParams.get('state')!, redirect_uri: authUrl.searchParams.get('redirect_uri')!, code_challenge: authUrl.searchParams.get('code_challenge')!, email, name, ...(verified ? { verified: 'on' } : {}) })
    const grant = await fetch(base + '/api/dev/idp/authorize', { method: 'POST', body: form, redirect: 'manual' })
    const cb = await fetch(grant.headers.get('location')!, { redirect: 'manual', headers: { cookie: [stateCookie, cookie].filter(Boolean).join('; '), 'user-agent': 'vitest-agent/1.0' } })
    return { location: cb.headers.get('location')!, cookie: cb.headers.getSetCookie().find((c) => c.startsWith('sg_session='))?.split(';')[0] ?? '' }
  }

  it('新用户（邮箱已验证）直接注册并登录，跳回 next', async () => {
    const r = await oauthLogin('bob@acme.io', 'Bob', true)
    expect(r.location).toBe('/app/welcome')
    const me = await call('/api/me', { cookie: r.cookie })
    expect(me.json.user).toMatchObject({ email: 'bob@acme.io', emailVerified: true, hasPassword: false })
  })

  it('state 不匹配被拒绝', async () => {
    const start = await call('/api/auth/oauth/dev/start', { redirect: 'manual' })
    const cb = await fetch(`${base}/api/auth/oauth/dev/callback?code=x&state=forged`, { redirect: 'manual', headers: { cookie: cookieOf(start, 'sg_oauth') } })
    expect(cb.headers.get('location')).toContain('error=state')
  })

  it('邮箱未验证时不会自动关联已有账号', async () => {
    const r = await oauthLogin('alice@acme.io', 'Fake Alice', false)
    expect(r.location).toContain('error=account_exists')
  })

  it('已开启两步验证的账号经第三方登录也要验证码；可在设置中绑定和解绑', async () => {
    const r = await oauthLogin('alice@acme.io', 'Alice', true)
    expect(r.location).toMatch(/^\/login\/mfa\?challenge=/)
    // 上一步已按已验证邮箱自动关联；同一提供方只能绑定一个
    expect((await oauthLogin('alice-gh@acme.io', 'Alice', true, alice, 'link')).location).toContain('error=provider_linked')
    const ids = (await call('/api/account/security', { cookie: alice })).json.identities
    expect(ids).toHaveLength(1)
    expect((await call(`/api/account/identities/${ids[0].id}`, { cookie: alice, method: 'DELETE' })).status).toBe(200)
    expect((await oauthLogin('alice-gh@acme.io', 'Alice', true, alice, 'link')).location).toBe('/settings/security?linked=dev')
    // 他人已绑定的第三方账号不能再绑定
    expect((await oauthLogin('bob@acme.io', 'Bob', true, alice, 'link')).location).toContain('error=identity_taken')
  })

  it('纯第三方账号不能解绑唯一的登录方式', async () => {
    const r = await oauthLogin('carol@acme.io', 'Carol', true)
    const sec = await call('/api/account/security', { cookie: r.cookie })
    expect((await call(`/api/account/identities/${sec.json.identities[0].id}`, { cookie: r.cookie, method: 'DELETE' })).status).toBe(400)
  })
})

describe('组织、邀请、域名与权限', () => {
  let bob = ''
  it('创建组织并邀请成员，邀请邮箱必须一致', async () => {
    const o = await call('/api/orgs', { cookie: alice, body: { name: 'Acme 研发', slug: 'acme' } })
    expect(o.status).toBe(201)
    aliceOrg = o.json.org.id
    expect((await call('/api/orgs', { cookie: alice, body: { name: 'dup', slug: 'acme' } })).status).toBe(409)
    await call(`/api/orgs/${aliceOrg}/invites`, { cookie: alice, body: { emails: ['dave@other.io'], role: 'member' } })
    const raw = linkIn(lastMail('dave@other.io').text, /join\/([\w-]+)/)
    const info = await call(`/api/auth/org-invite/${raw}`)
    expect(info.json).toMatchObject({ email: 'dave@other.io', role: 'member', hasAccount: false })
    // 用邀请注册：邮箱视为已验证
    const reg = await call('/api/auth/register', { body: { name: 'Dave', email: 'dave@other.io', password: 'davepass1', inviteToken: raw } })
    expect(reg.json.needsEmailVerification).toBe(false)
    const dave = cookieOf(reg)
    expect((await call(`/api/org-invites/${raw}/accept`, { cookie: dave, body: {} })).status).toBe(200)
    const members = await call(`/api/orgs/${aliceOrg}/members`, { cookie: alice })
    expect(members.json.members.map((m: { email: string }) => m.email)).toContain('dave@other.io')
    // 成员不能管理邀请
    expect((await call(`/api/orgs/${aliceOrg}/invites`, { cookie: dave })).status).toBe(403)
  })

  it('验证域名并开启自动加入后，同域已验证用户可加入', async () => {
    const d = await call(`/api/orgs/${aliceOrg}/domains`, { cookie: alice, body: { domain: 'acme.io' } })
    expect(d.status).toBe(201)
    expect((await call(`/api/orgs/${aliceOrg}/domains`, { cookie: alice, body: { domain: 'gmail.com' } })).status).toBe(400)
    const did = d.json.domains[0].id
    await call(`/api/orgs/${aliceOrg}/domains/${did}/verify`, { cookie: alice, body: {} })
    await call(`/api/orgs/${aliceOrg}/domains/${did}`, { cookie: alice, method: 'PATCH', body: { autoJoin: true } })
    // bob 已在 OAuth 测试中注册（bob@acme.io，已验证）
    D.db.update(users).set({ passwordHash: (await import('@specgate/db')).hashPassword('bobpass12') }).where(eq(users.email, 'bob@acme.io')).run()
    bob = cookieOf(await call('/api/auth/login', { body: { email: 'bob@acme.io', password: 'bobpass12' } }))
    const disc = await call('/api/orgs/discover', { cookie: bob })
    expect(disc.json.orgs[0].id).toBe(aliceOrg)
    expect((await call(`/api/orgs/${aliceOrg}/join`, { cookie: bob, body: {} })).status).toBe(200)
    expect((await call('/api/me', { cookie: bob })).json.currentOrgId).toBe(aliceOrg)
  })

  it('项目可见性：公开项目可加入，私有项目不可见；组织管理员隐式可进', async () => {
    const pub = await call('/api/projects', { cookie: alice, body: { name: '公开项目', withDefaultAgents: false } })
    const priv = await call('/api/projects', { cookie: alice, body: { name: '私有项目', withDefaultAgents: false, visibility: 'private' } })
    const list = await call('/api/projects', { cookie: bob })
    expect(list.json.projects).toHaveLength(0)
    expect(list.json.joinable.map((p: { name: string }) => p.name)).toEqual(['公开项目'])
    expect((await call(`/api/projects/${priv.json.project.id}`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/projects/${priv.json.project.id}/join`, { cookie: bob, body: {} })).status).toBe(403)
    expect((await call(`/api/projects/${pub.json.project.id}/join`, { cookie: bob, body: {} })).status).toBe(200)
    expect((await call(`/api/projects/${pub.json.project.id}`, { cookie: bob })).status).toBe(200)
    // 提升为管理员后可进入私有项目
    await call(`/api/orgs/${aliceOrg}/members/${(await call('/api/me', { cookie: bob })).json.user.id}`, { cookie: alice, method: 'PATCH', body: { role: 'admin' } })
    const p = await call(`/api/projects/${priv.json.project.id}`, { cookie: bob })
    expect(p.status).toBe(200)
    expect(p.json.me.implicit).toBe(true)
  })

  it('所有者不能被管理员降级；唯一所有者不能退出', async () => {
    const aliceId = (await call('/api/me', { cookie: alice })).json.user.id
    expect((await call(`/api/orgs/${aliceOrg}/members/${aliceId}`, { cookie: bob, method: 'PATCH', body: { role: 'member' } })).status).toBe(403)
    expect((await call(`/api/orgs/${aliceOrg}/leave`, { cookie: alice, body: {} })).status).toBe(400)
  })

  it('审计日志记录组织操作并可导出 CSV', async () => {
    const a = await call(`/api/orgs/${aliceOrg}/audit`, { cookie: alice })
    const actions = a.json.items.map((x: { action: string }) => x.action)
    expect(actions).toEqual(expect.arrayContaining(['org.created', 'invite.created', 'member.joined', 'domain.verified', 'project.created', 'member.role_changed']))
    const csv = await call(`/api/orgs/${aliceOrg}/audit.csv`, { cookie: alice })
    expect(String(csv.json)).toContain('创建组织')
  })

  it('强制两步验证：未开启的成员无法进入项目', async () => {
    await call(`/api/orgs/${aliceOrg}`, { cookie: alice, method: 'PATCH', body: { requireMfa: true } })
    const list = await call('/api/projects', { cookie: bob })
    const pid = list.json.projects[0].id
    const r = await call(`/api/projects/${pid}`, { cookie: bob })
    expect(r.status).toBe(403)
    expect(r.json.error.details.reason).toBe('mfa_required')
    expect((await call('/api/me', { cookie: bob })).json.mfaRequired).toBe(true)
    await call(`/api/orgs/${aliceOrg}`, { cookie: alice, method: 'PATCH', body: { requireMfa: false } })
  })
})

describe('访问令牌与通知', () => {
  it('只读令牌不能写入，令牌不能访问账号设置，吊销后失效', async () => {
    const t = await call('/api/account/tokens', { cookie: alice, body: { name: 'CI', scopes: ['read'], expiresInDays: 30 } })
    expect(t.json.token).toMatch(/^sgp_/)
    const token = t.json.token
    expect((await call('/api/projects', { bearer: token })).status).toBe(200)
    expect((await call('/api/projects', { bearer: token, body: { name: 'x' } })).status).toBe(403)
    expect((await call('/api/account/tokens', { bearer: token })).status).toBe(403)
    await call(`/api/account/tokens/${t.json.item.id}`, { cookie: alice, method: 'DELETE' })
    expect((await call('/api/projects', { bearer: token })).status).toBe(401)
  })

  it('安全事件产生站内通知，可按类型关闭邮件', async () => {
    const n = await call('/api/notifications', { cookie: alice })
    expect(n.json.items.some((x: { type: string }) => x.type === 'security')).toBe(true)
    expect(n.json.unread).toBeGreaterThan(0)
    expect((await call('/api/notifications/read', { cookie: alice, body: { all: true } })).json.unread).toBe(0)
    const p = await call('/api/account/notification-prefs/mention', { cookie: alice, method: 'PUT', body: { email: false } })
    expect(p.json.prefs.find((x: { type: string }) => x.type === 'mention').email).toBe(false)
  })

  it('个人安全日志可查', async () => {
    const a = await call('/api/account/activity', { cookie: alice })
    expect(a.json.items.map((x: { action: string }) => x.action)).toEqual(expect.arrayContaining(['auth.login', 'user.mfa_enabled', 'user.password_reset', 'token.created']))
  })
})
