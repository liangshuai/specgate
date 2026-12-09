import { createHash } from 'node:crypto'
import { eq, orgSso, organizations } from '@specgate/db'
import { DomainError, type ProviderInfo } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { decrypt, randomToken } from './crypto.js'

/** 第三方返回的统一资料 */
export interface OAuthProfile {
  subject: string
  email: string | null
  /** 只有提供方明确保证邮箱属于本人时才为 true，用于自动关联已有账号 */
  emailVerified: boolean
  name: string | null
  avatarUrl: string | null
  raw: Record<string, unknown>
}

export interface OAuthProvider extends ProviderInfo {
  /** 是否使用 PKCE（S256） */
  pkce: boolean
  authorizeUrl(p: { state: string; redirectUri: string; codeChallenge: string }): Promise<string>
  exchange(p: { code: string; redirectUri: string; codeVerifier: string }): Promise<OAuthProfile>
  /** 组织 SSO 绑定的组织 */
  orgId?: string
}

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')
export const newVerifier = () => randomToken(48)

const qs = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => e[1] !== undefined)).toString()

async function http<T>(url: string, init: RequestInit & { what: string }): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json', 'user-agent': 'SpecGate', ...(init.headers ?? {}) } })
  const text = await r.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = Object.fromEntries(new URLSearchParams(text))
  }
  if (!r.ok) throw new DomainError('VALIDATION', `${init.what}失败（HTTP ${r.status}）`, body)
  return body as T
}

/* ---------- 通用 OIDC：Google / Microsoft / Keycloak / 组织 SSO ---------- */

const discoveryCache = new Map<string, { at: number; doc: OidcDiscovery }>()
interface OidcDiscovery {
  authorization_endpoint: string
  token_endpoint: string
  userinfo_endpoint: string
  issuer: string
}
export async function discover(issuer: string): Promise<OidcDiscovery> {
  const key = issuer.replace(/\/$/, '')
  const hit = discoveryCache.get(key)
  if (hit && Date.now() - hit.at < 3600_000) return hit.doc
  const doc = await http<OidcDiscovery>(`${key}/.well-known/openid-configuration`, { what: '读取 OIDC 配置' })
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.userinfo_endpoint) throw new DomainError('VALIDATION', 'OIDC 配置缺少必要端点')
  discoveryCache.set(key, { at: Date.now(), doc })
  return doc
}

function oidc(info: ProviderInfo & { orgId?: string }, cfg: { issuer: string; clientId: string; clientSecret: string; scopes?: string; trustEmail: boolean }): OAuthProvider {
  return {
    ...info,
    pkce: true,
    async authorizeUrl({ state, redirectUri, codeChallenge }) {
      const d = await discover(cfg.issuer)
      return `${d.authorization_endpoint}?${qs({ response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri, scope: cfg.scopes ?? 'openid email profile', state, code_challenge: codeChallenge, code_challenge_method: 'S256' })}`
    },
    async exchange({ code, redirectUri, codeVerifier }) {
      const d = await discover(cfg.issuer)
      const tok = await http<{ access_token: string }>(d.token_endpoint, {
        what: '换取令牌',
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: qs({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: cfg.clientId, client_secret: cfg.clientSecret, code_verifier: codeVerifier }),
      })
      const u = await http<Record<string, unknown>>(d.userinfo_endpoint, { what: '读取用户信息', headers: { authorization: `Bearer ${tok.access_token}` } })
      const email = typeof u.email === 'string' ? u.email : null
      return {
        subject: String(u.sub),
        email: email?.toLowerCase() ?? null,
        // 微软等提供方的 email 声明不保证已验证，不能用于自动关联
        emailVerified: cfg.trustEmail && u.email_verified === true,
        name: (u.name as string) ?? null,
        avatarUrl: (u.picture as string) ?? null,
        raw: u,
      }
    },
    ...(info.orgId ? { orgId: info.orgId } : {}),
  }
}

/* ---------- 各家实现 ---------- */

function github(id: string, secret: string): OAuthProvider {
  return {
    id: 'github',
    name: 'GitHub',
    kind: 'social',
    pkce: true,
    async authorizeUrl({ state, redirectUri, codeChallenge }) {
      return `https://github.com/login/oauth/authorize?${qs({ client_id: id, redirect_uri: redirectUri, scope: 'read:user user:email', state, code_challenge: codeChallenge, code_challenge_method: 'S256', allow_signup: 'true' })}`
    },
    async exchange({ code, redirectUri, codeVerifier }) {
      const tok = await http<{ access_token?: string; error_description?: string }>('https://github.com/login/oauth/access_token', {
        what: '换取 GitHub 令牌',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: id, client_secret: secret, code, redirect_uri: redirectUri, code_verifier: codeVerifier }),
      })
      if (!tok.access_token) throw new DomainError('VALIDATION', tok.error_description ?? 'GitHub 授权失败')
      const h = { authorization: `Bearer ${tok.access_token}`, 'x-github-api-version': '2022-11-28' }
      const u = await http<{ id: number; login: string; name: string | null; avatar_url: string }>('https://api.github.com/user', { what: '读取 GitHub 用户', headers: h })
      const emails = await http<{ email: string; primary: boolean; verified: boolean }[]>('https://api.github.com/user/emails', { what: '读取 GitHub 邮箱', headers: h }).catch(() => [])
      const primary = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified)
      return { subject: String(u.id), email: primary?.email.toLowerCase() ?? null, emailVerified: Boolean(primary), name: u.name || u.login, avatarUrl: u.avatar_url, raw: { login: u.login } }
    },
  }
}

function gitlab(base: string, id: string, secret: string): OAuthProvider {
  const b = base.replace(/\/$/, '')
  return {
    id: 'gitlab',
    name: b === 'https://gitlab.com' ? 'GitLab' : '公司 GitLab',
    kind: 'social',
    pkce: true,
    async authorizeUrl({ state, redirectUri, codeChallenge }) {
      return `${b}/oauth/authorize?${qs({ client_id: id, redirect_uri: redirectUri, response_type: 'code', scope: 'read_user', state, code_challenge: codeChallenge, code_challenge_method: 'S256' })}`
    },
    async exchange({ code, redirectUri, codeVerifier }) {
      const tok = await http<{ access_token: string }>(`${b}/oauth/token`, {
        what: '换取 GitLab 令牌',
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: qs({ grant_type: 'authorization_code', client_id: id, client_secret: secret, code, redirect_uri: redirectUri, code_verifier: codeVerifier }),
      })
      const u = await http<{ id: number; username: string; name: string; email?: string; confirmed_at?: string | null; avatar_url?: string }>(`${b}/api/v4/user`, { what: '读取 GitLab 用户', headers: { authorization: `Bearer ${tok.access_token}` } })
      return { subject: String(u.id), email: u.email?.toLowerCase() ?? null, emailVerified: Boolean(u.email && u.confirmed_at), name: u.name || u.username, avatarUrl: u.avatar_url ?? null, raw: { username: u.username } }
    },
  }
}

function feishu(appId: string, secret: string): OAuthProvider {
  return {
    id: 'feishu',
    name: '飞书',
    kind: 'enterprise',
    pkce: true,
    async authorizeUrl({ state, redirectUri, codeChallenge }) {
      return `https://accounts.feishu.cn/open-apis/authen/v1/authorize?${qs({ client_id: appId, redirect_uri: redirectUri, state, code_challenge: codeChallenge, code_challenge_method: 'S256' })}`
    },
    async exchange({ code, redirectUri, codeVerifier }) {
      const tok = await http<{ code: number; access_token?: string; error_description?: string }>('https://open.feishu.cn/open-apis/authen/v2/oauth/token', {
        what: '换取飞书令牌',
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ grant_type: 'authorization_code', client_id: appId, client_secret: secret, code, redirect_uri: redirectUri, code_verifier: codeVerifier }),
      })
      if (tok.code !== 0 || !tok.access_token) throw new DomainError('VALIDATION', tok.error_description ?? '飞书授权失败')
      const r = await http<{ code: number; data: { union_id: string; open_id: string; name: string; avatar_url?: string; email?: string; enterprise_email?: string } }>('https://open.feishu.cn/open-apis/authen/v1/user_info', {
        what: '读取飞书用户',
        headers: { authorization: `Bearer ${tok.access_token}` },
      })
      const d = r.data
      // 企业邮箱由租户管理员分配，可视为已验证；个人邮箱不保证
      const email = d.enterprise_email || d.email || null
      return { subject: d.union_id, email: email?.toLowerCase() ?? null, emailVerified: Boolean(d.enterprise_email), name: d.name, avatarUrl: d.avatar_url ?? null, raw: { open_id: d.open_id } }
    },
  }
}

function dingtalk(id: string, secret: string): OAuthProvider {
  return {
    id: 'dingtalk',
    name: '钉钉',
    kind: 'enterprise',
    pkce: false,
    async authorizeUrl({ state, redirectUri }) {
      return `https://login.dingtalk.com/oauth2/auth?${qs({ redirect_uri: redirectUri, response_type: 'code', client_id: id, scope: 'openid', state, prompt: 'consent' })}`
    },
    async exchange({ code }) {
      const tok = await http<{ accessToken: string }>('https://api.dingtalk.com/v1.0/oauth2/userAccessToken', {
        what: '换取钉钉令牌',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: id, clientSecret: secret, code, grantType: 'authorization_code' }),
      })
      const u = await http<{ nick: string; unionId: string; openId: string; avatarUrl?: string; email?: string }>('https://api.dingtalk.com/v1.0/contact/users/me', {
        what: '读取钉钉用户',
        headers: { 'x-acs-dingtalk-access-token': tok.accessToken },
      })
      return { subject: u.unionId, email: u.email?.toLowerCase() ?? null, emailVerified: false, name: u.nick, avatarUrl: u.avatarUrl ?? null, raw: { openId: u.openId } }
    },
  }
}

function wecom(corpId: string, agentId: string, secret: string): OAuthProvider {
  let appToken: { v: string; exp: number } | null = null
  const getAppToken = async () => {
    if (appToken && appToken.exp > Date.now()) return appToken.v
    const r = await http<{ errcode: number; errmsg: string; access_token: string; expires_in: number }>(`https://qyapi.weixin.qq.com/cgi-bin/gettoken?${qs({ corpid: corpId, corpsecret: secret })}`, { what: '获取企业微信应用令牌' })
    if (r.errcode) throw new DomainError('VALIDATION', `企业微信：${r.errmsg}`)
    appToken = { v: r.access_token, exp: Date.now() + (r.expires_in - 300) * 1000 }
    return appToken.v
  }
  return {
    id: 'wecom',
    name: '企业微信',
    kind: 'enterprise',
    pkce: false,
    async authorizeUrl({ state, redirectUri }) {
      return `https://login.work.weixin.qq.com/wwlogin/sso/login?${qs({ login_type: 'CorpApp', appid: corpId, agentid: agentId, redirect_uri: redirectUri, state })}`
    },
    async exchange({ code }) {
      const at = await getAppToken()
      const who = await http<{ errcode: number; errmsg: string; userid?: string }>(`https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo?${qs({ access_token: at, code })}`, { what: '读取企业微信身份' })
      if (who.errcode || !who.userid) throw new DomainError('VALIDATION', `企业微信：${who.errmsg || '非企业成员'}`)
      const u = await http<{ errcode: number; name?: string; email?: string; biz_mail?: string; avatar?: string }>(`https://qyapi.weixin.qq.com/cgi-bin/user/get?${qs({ access_token: at, userid: who.userid })}`, { what: '读取企业微信成员' }).catch(() => ({ errcode: -1 }) as { errcode: number; name?: string; email?: string; biz_mail?: string; avatar?: string })
      const email = u.biz_mail || u.email || null
      return { subject: `${corpId}:${who.userid}`, email: email?.toLowerCase() ?? null, emailVerified: Boolean(u.biz_mail), name: u.name ?? who.userid, avatarUrl: u.avatar ?? null, raw: { userid: who.userid } }
    },
  }
}

/** 开发用模拟身份提供方：授权页由本服务渲染，便于本地体验与自动化测试 */
function devIdp(deps: Deps): OAuthProvider {
  const base = deps.env.PUBLIC_URL.replace(/\/$/, '')
  return {
    id: 'dev',
    name: '模拟登录（开发）',
    kind: 'dev',
    pkce: true,
    async authorizeUrl({ state, redirectUri, codeChallenge }) {
      return `${base}/api/dev/idp/authorize?${qs({ state, redirect_uri: redirectUri, code_challenge: codeChallenge })}`
    },
    async exchange({ code, codeVerifier }) {
      const grant = devGrants.get(code)
      devGrants.delete(code)
      if (!grant || grant.exp < Date.now()) throw new DomainError('VALIDATION', '授权码无效或已过期')
      if (grant.codeChallenge !== pkceChallenge(codeVerifier)) throw new DomainError('VALIDATION', 'PKCE 校验失败')
      return { subject: grant.email, email: grant.email, emailVerified: grant.verified, name: grant.name, avatarUrl: null, raw: {} }
    },
  }
}
export const devGrants = new Map<string, { email: string; name: string; verified: boolean; codeChallenge: string; exp: number }>()

/* ---------- 注册表 ---------- */

export function socialProviders(deps: Deps): OAuthProvider[] {
  const e = deps.env
  const list: OAuthProvider[] = []
  if (e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET) list.push(github(e.GITHUB_CLIENT_ID, e.GITHUB_CLIENT_SECRET))
  if (e.GITLAB_CLIENT_ID && e.GITLAB_CLIENT_SECRET) list.push(gitlab(e.GITLAB_URL, e.GITLAB_CLIENT_ID, e.GITLAB_CLIENT_SECRET))
  if (e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET)
    list.push(oidc({ id: 'google', name: 'Google', kind: 'social' }, { issuer: 'https://accounts.google.com', clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET, trustEmail: true }))
  if (e.MICROSOFT_CLIENT_ID && e.MICROSOFT_CLIENT_SECRET)
    list.push(oidc({ id: 'microsoft', name: 'Microsoft', kind: 'social' }, { issuer: `https://login.microsoftonline.com/${e.MICROSOFT_TENANT}/v2.0`, clientId: e.MICROSOFT_CLIENT_ID, clientSecret: e.MICROSOFT_CLIENT_SECRET, trustEmail: false }))
  if (e.FEISHU_APP_ID && e.FEISHU_APP_SECRET) list.push(feishu(e.FEISHU_APP_ID, e.FEISHU_APP_SECRET))
  if (e.DINGTALK_CLIENT_ID && e.DINGTALK_CLIENT_SECRET) list.push(dingtalk(e.DINGTALK_CLIENT_ID, e.DINGTALK_CLIENT_SECRET))
  if (e.WECOM_CORP_ID && e.WECOM_AGENT_ID && e.WECOM_SECRET) list.push(wecom(e.WECOM_CORP_ID, e.WECOM_AGENT_ID, e.WECOM_SECRET))
  if (e.OIDC_ISSUER && e.OIDC_CLIENT_ID && e.OIDC_CLIENT_SECRET)
    list.push(oidc({ id: 'oidc', name: e.OIDC_NAME, kind: 'enterprise' }, { issuer: e.OIDC_ISSUER, clientId: e.OIDC_CLIENT_ID, clientSecret: e.OIDC_CLIENT_SECRET, trustEmail: true }))
  if (e.AUTH_DEV_TOOLS && e.NODE_ENV !== 'production') list.push(devIdp(deps))
  return list
}

/** 组织 SSO 的提供方 id 形如 sso:<orgId> */
export function getProvider(deps: Deps, id: string): OAuthProvider {
  if (id.startsWith('sso:')) {
    const orgId = id.slice(4)
    const cfg = deps.db.select().from(orgSso).where(eq(orgSso.orgId, orgId)).get()
    const org = deps.db.select().from(organizations).where(eq(organizations.id, orgId)).get()
    if (!cfg?.enabled || !org || org.deletedAt) throw new DomainError('NOT_FOUND', '该组织未启用 SSO')
    return oidc({ id, name: `${org.name} SSO`, kind: 'enterprise', orgId }, { issuer: cfg.issuer, clientId: cfg.clientId, clientSecret: decrypt(deps.env.APP_SECRET, cfg.clientSecret), scopes: cfg.scopes, trustEmail: true })
  }
  const p = socialProviders(deps).find((x) => x.id === id)
  if (!p) throw new DomainError('NOT_FOUND', '不支持的登录方式')
  return p
}

export function providerName(deps: Deps, id: string): string {
  if (id.startsWith('sso:')) return `${deps.db.select({ n: organizations.name }).from(organizations).where(eq(organizations.id, id.slice(4))).get()?.n ?? '组织'} SSO`
  const known: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', google: 'Google', microsoft: 'Microsoft', feishu: '飞书', dingtalk: '钉钉', wecom: '企业微信', oidc: deps.env.OIDC_NAME, dev: '模拟登录' }
  return known[id] ?? id
}
