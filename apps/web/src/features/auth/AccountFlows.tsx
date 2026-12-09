import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MailCheck } from 'lucide-react'
import { Spinner } from '@specgate/ui'
import { ORG_ROLE_LABEL, type OrgRole } from '@specgate/shared'
import { api, ApiError } from '../../lib/api'
import { useAuthConfig, useSession } from '../../lib/queries'
import { OrgMark } from '../common/Logo'
import { AuthField, AuthLayout, authBtn, authBtnGhost, authInput, authLink, FormError, nextParam, Notice, PasswordHint, passwordOk } from './AuthLayout'
import { Divider, ProviderButtons } from './LoginPage'

/* ---------------- 注册 ---------------- */

export function RegisterPage() {
  const [sp] = useSearchParams()
  const invite = sp.get('invite')
  const next = nextParam(sp)
  const cfg = useAuthConfig()
  const s = useSession()
  const [name, setName] = useState('')
  const [email, setEmail] = useState(sp.get('email') ?? '')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()
  if (s.data?.user) return <Navigate to={next ?? '/app'} replace />
  const closed = cfg.data && !cfg.data.allowSignup && !invite
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ needsEmailVerification: boolean }>('/api/auth/register', { name, email, password: pw, ...(invite ? { inviteToken: invite } : {}) })
      await qc.invalidateQueries({ queryKey: ['session'] })
      nav(r.needsEmailVerification ? `/verify-email${next ? `?next=${encodeURIComponent(next)}` : ''}` : (next ?? '/app'), { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthLayout title={invite ? '创建账号并接受邀请' : '创建 SpecGate 账号'} sub={<>已有账号？<Link to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className={authLink}>直接登录</Link></>}>
      {closed ? (
        <Notice>当前未开放自助注册。请联系组织管理员发送邀请，或使用公司账号登录。</Notice>
      ) : (
        <>
          <FormError msg={err} />
          {!invite && <ProviderButtons providers={cfg.data?.providers ?? []} next={next} />}
          {!invite && Boolean(cfg.data?.providers.length) && <Divider text="或使用邮箱注册" />}
          <form onSubmit={submit}>
            <AuthField label="姓名">
              <input className={authInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="name" required autoFocus />
            </AuthField>
            <AuthField label="工作邮箱">
              <input className={authInput} type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={Boolean(invite && sp.get('email'))} autoComplete="email" placeholder="name@company.com" required />
            </AuthField>
            <AuthField label="密码">
              <input className={authInput} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required />
              <PasswordHint value={pw} />
            </AuthField>
            <button className={authBtn} disabled={busy || !passwordOk(pw)}>{busy ? <Spinner /> : '创建账号'}</button>
          </form>
          <div className="mt-4 text-center text-[11.5px] leading-relaxed text-[#8a9099]">注册即表示你同意服务条款与隐私政策。</div>
        </>
      )}
    </AuthLayout>
  )
}

/* ---------------- 找回 / 重置密码 ---------------- */

export function ForgotPage() {
  const [sp] = useSearchParams()
  const [email, setEmail] = useState(sp.get('email') ?? '')
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await api('/api/auth/forgot', { email })
      setSent(true)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthLayout title="找回密码" sub={sent ? undefined : '输入注册邮箱，我们会发送一封重置密码的邮件。'} foot={<Link to="/login" className="hover:text-[#16181d]">返回登录</Link>}>
      {sent ? (
        <SentNotice email={email} text="如果该邮箱已注册，你会在几分钟内收到重置链接（30 分钟内有效）。没收到请检查垃圾邮件。" />
      ) : (
        <form onSubmit={submit}>
          <FormError msg={err} />
          <AuthField label="邮箱"><input className={authInput} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></AuthField>
          <button className={authBtn} disabled={busy}>{busy ? <Spinner /> : '发送重置邮件'}</button>
        </form>
      )}
    </AuthLayout>
  )
}

function SentNotice({ email, text }: { email: string; text: string }) {
  return (
    <div className="rounded-[12px] bg-[#F6F7F8] px-5 py-5 text-center">
      <MailCheck size={22} className="mx-auto text-[#F05A23]" />
      <div className="mt-2.5 text-[13.5px] font-semibold">邮件已发送至 {email}</div>
      <div className="mt-1 text-[12.5px] leading-relaxed text-[#6b7079]">{text}</div>
    </div>
  )
}

export function ResetPage() {
  const [sp] = useSearchParams()
  const token = sp.get('token') ?? ''
  const check = useQuery({ queryKey: ['reset', token], enabled: Boolean(token), retry: false, queryFn: () => api<{ valid: boolean }>(`/api/auth/reset/${token}`) })
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ email: string }>('/api/auth/reset', { token, password: pw })
      setDone(r.email)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (done) return <AuthLayout title="密码已重置" sub="所有设备都已退出登录，请用新密码登录。"><Link to={`/login?email=${encodeURIComponent(done)}`} className={authBtn}>去登录</Link></AuthLayout>
  if (check.isLoading) return <AuthLayout title="设置新密码"><Spinner /></AuthLayout>
  if (!token || !check.data?.valid) return <AuthLayout title="链接已失效" sub="重置链接 30 分钟内有效且只能使用一次。"><Link to="/forgot" className={authBtn}>重新发送</Link></AuthLayout>
  return (
    <AuthLayout title="设置新密码" sub="重置后，所有已登录的设备都会退出。">
      <FormError msg={err} />
      <form onSubmit={submit}>
        <AuthField label="新密码"><input className={authInput} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus required /><PasswordHint value={pw} /></AuthField>
        <AuthField label="再输一次" hint={again && again !== pw ? '两次输入不一致' : undefined}><input className={authInput} type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required /></AuthField>
        <button className={authBtn} disabled={busy || !passwordOk(pw) || pw !== again}>{busy ? <Spinner /> : '保存新密码'}</button>
      </form>
    </AuthLayout>
  )
}

/* ---------------- 邮箱验证 ---------------- */

export function VerifyEmailPage() {
  const [sp] = useSearchParams()
  const token = sp.get('token')
  const change = sp.get('change') === '1'
  const next = nextParam(sp)
  const s = useSession()
  const qc = useQueryClient()
  const nav = useNavigate()
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle')
  const [err, setErr] = useState('')
  const [resent, setResent] = useState(false)
  const ran = useRef(false)
  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    api(change ? '/api/auth/email-change/confirm' : '/api/auth/verify-email', { token })
      .then(async () => {
        setState('ok')
        await qc.invalidateQueries({ queryKey: ['session'] })
      })
      .catch((e: Error) => {
        setState('error')
        setErr(e.message)
      })
  }, [token, change, qc])

  if (token) {
    if (state === 'idle') return <AuthLayout title="正在验证…"><Spinner /></AuthLayout>
    if (state === 'error') return <AuthLayout title="验证失败" sub={err}><Link to={s.data?.user ? '/verify-email' : '/login'} className={authBtn}>{s.data?.user ? '重新发送验证邮件' : '去登录'}</Link></AuthLayout>
    return (
      <AuthLayout title={change ? '登录邮箱已更换' : '邮箱已验证'} sub={change ? '以后请使用新邮箱登录。' : '现在可以开始使用 SpecGate 了。'}>
        <button className={authBtn} onClick={() => nav(s.data?.user ? (next ?? '/app') : '/login', { replace: true })}>{s.data?.user ? '继续' : '去登录'}</button>
      </AuthLayout>
    )
  }
  if (s.isLoading) return <AuthLayout title="验证邮箱"><Spinner /></AuthLayout>
  if (!s.data?.user) return <Navigate to="/login" replace />
  if (s.data.user.emailVerified) return <Navigate to={next ?? '/app'} replace />
  const resend = async () => {
    setErr('')
    try {
      await api('/api/account/resend-verification', {})
      setResent(true)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const logout = async () => {
    await api('/api/auth/logout', {})
    qc.clear()
    nav('/login')
  }
  return (
    <AuthLayout title="验证你的邮箱" foot={<button onClick={logout} className="hover:text-[#16181d]">换个账号登录</button>}>
      <SentNotice email={s.data.user.email} text="点击邮件中的链接完成验证（48 小时内有效）。验证后即可创建或加入组织。" />
      <FormError msg={err} />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className={authBtnGhost} onClick={resend} disabled={resent}>{resent ? '已重新发送' : '重新发送'}</button>
        <button className={authBtnGhost} onClick={() => qc.invalidateQueries({ queryKey: ['session'] })}>我已验证</button>
      </div>
      <DevMailHint to={s.data.user.email} />
    </AuthLayout>
  )
}

/** 开发环境：没有 SMTP 时给出 /api/dev/mail 的入口 */
function DevMailHint({ to }: { to?: string }) {
  const cfg = useAuthConfig()
  const mails = useQuery({ queryKey: ['dev-mail', to], enabled: Boolean(cfg.data?.devTools), refetchInterval: 3000, queryFn: () => api<{ mails: { id: number; to: string; subject: string; text: string }[] }>('/api/dev/mail').then((r) => r.mails.filter((m) => !to || m.to === to.toLowerCase()).slice(0, 3)) })
  if (!cfg.data?.devTools || !mails.data?.length) return null
  const link = (t: string) => t.match(/https?:\/\/\S+/)?.[0]
  return (
    <div className="mt-6 rounded-[10px] border border-dashed border-[#e3e5e8] p-3 text-[11.5px] text-[#6b7079]">
      <div className="mb-1.5 font-medium text-[#3d424a]">开发邮箱（未配置 SMTP）</div>
      {mails.data.map((m) => (
        <div key={m.id} className="flex gap-2 py-0.5">
          <span className="truncate">{m.to} · {m.subject}</span>
          {link(m.text) && <a className={authLink + ' ml-auto shrink-0'} href={link(m.text)!.replace(/^https?:\/\/[^/]+/, '')}>打开链接</a>}
        </div>
      ))}
    </div>
  )
}

/* ---------------- 第三方登录补全邮箱 ---------------- */

export function SignupCompletePage() {
  const [sp] = useSearchParams()
  const token = sp.get('token')
  const confirm = sp.get('confirm')
  const info = useQuery({ queryKey: ['oauth-signup', token], enabled: Boolean(token), retry: false, queryFn: () => api<{ providerName: string; name: string | null; email: string | null }>(`/api/auth/oauth-signup/${token}`) })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const ran = useRef(false)
  useEffect(() => {
    if (info.data) {
      setName(info.data.name ?? '')
      setEmail(info.data.email ?? '')
    }
  }, [info.data])
  useEffect(() => {
    if (!confirm || ran.current) return
    ran.current = true
    api('/api/auth/oauth-signup/confirm', { token: confirm })
      .then(async () => {
        await qc.invalidateQueries({ queryKey: ['session'] })
        nav('/app', { replace: true })
      })
      .catch((e: Error) => setErr(e.message))
  }, [confirm, qc, nav])
  if (confirm) return <AuthLayout title="完成注册">{err ? <><FormError msg={err} /><Link to="/login" className={authBtn}>返回登录</Link></> : <Spinner />}</AuthLayout>
  if (info.isLoading) return <AuthLayout title="完成注册"><Spinner /></AuthLayout>
  if (!info.data) return <AuthLayout title="注册已过期" sub="请重新使用第三方账号登录。"><Link to="/login" className={authBtn}>返回登录</Link></AuthLayout>
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await api('/api/auth/oauth-signup', { token, email, name })
      setSent(true)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthLayout title="完成注册" sub={`${info.data.providerName} 没有提供可验证的邮箱。填写工作邮箱，验证后即可完成注册。`}>
      {sent ? (
        <SentNotice email={email} text="点击邮件中的链接完成注册（30 分钟内有效）。" />
      ) : (
        <form onSubmit={submit}>
          <FormError msg={err} />
          <AuthField label="姓名"><input className={authInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required /></AuthField>
          <AuthField label="工作邮箱"><input className={authInput} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></AuthField>
          <button className={authBtn} disabled={busy}>{busy ? <Spinner /> : '发送验证邮件'}</button>
        </form>
      )}
      {sent && <DevMailHint to={email} />}
    </AuthLayout>
  )
}

/* ---------------- 组织邀请 ---------------- */

interface OrgInviteInfo { email: string; role: OrgRole; org: { id: string; name: string; logoColor: string }; inviter: string | null; projects: string[]; hasAccount: boolean }

export function JoinOrgPage() {
  const { token = '' } = useParams()
  const info = useQuery({ queryKey: ['org-invite', token], retry: false, queryFn: () => api<OrgInviteInfo>(`/api/auth/org-invite/${token}`) })
  const s = useSession()
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const here = `/join/${token}`
  if (info.isLoading || s.isLoading) return <AuthLayout title="组织邀请"><Spinner /></AuthLayout>
  if (!info.data) return <AuthLayout title="邀请已失效" sub="邀请不存在、已被使用或已过期，请联系组织管理员重新邀请。"><Link to="/app" className={authBtn}>返回</Link></AuthLayout>
  const d = info.data
  const me = s.data?.user
  const accept = async () => {
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ projectId: string | null }>(`/api/org-invites/${token}/accept`, {})
      await qc.invalidateQueries()
      nav(r.projectId ? `/p/${r.projectId}/pool` : '/app', { replace: true })
    } catch (e) {
      setErr((e as ApiError).message)
    } finally {
      setBusy(false)
    }
  }
  const logout = async () => {
    await api('/api/auth/logout', {})
    qc.clear()
    nav(`/login?email=${encodeURIComponent(d.email)}&next=${encodeURIComponent(here)}`)
  }
  return (
    <AuthLayout title={`加入 ${d.org.name}`} sub={`${d.inviter ?? '组织管理员'} 邀请你以「${ORG_ROLE_LABEL[d.role]}」身份加入。`}>
      <div className="mb-5 flex items-center gap-3 rounded-[12px] bg-[#F6F7F8] p-4">
        <OrgMark name={d.org.name} color={d.org.logoColor} size={36} />
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold">{d.org.name}</div>
          <div className="truncate text-[12px] text-[#6b7079]">邀请邮箱 {d.email}{d.projects.length ? ` · 加入后进入 ${d.projects.join('、')}` : ''}</div>
        </div>
      </div>
      <FormError msg={err} />
      {me ? (
        me.email === d.email ? (
          <button className={authBtn} onClick={accept} disabled={busy}>{busy ? <Spinner /> : '接受邀请'}</button>
        ) : (
          <>
            <Notice>你当前登录的是 {me.email}，该邀请发给 {d.email}。</Notice>
            <button className={authBtnGhost} onClick={logout}>切换到 {d.email}</button>
          </>
        )
      ) : d.hasAccount ? (
        <Link className={authBtn} to={`/login?email=${encodeURIComponent(d.email)}&next=${encodeURIComponent(here)}`}>登录后接受</Link>
      ) : (
        <Link className={authBtn} to={`/register?invite=${token}&email=${encodeURIComponent(d.email)}&next=${encodeURIComponent(here)}`}>创建账号并接受</Link>
      )}
    </AuthLayout>
  )
}

/* ---------------- 首次进入：创建或加入组织 ---------------- */

export function OnboardingPage() {
  const s = useSession()
  const discover = useQuery({ queryKey: ['org-discover'], enabled: Boolean(s.data?.user), queryFn: () => api<{ orgs: { id: string; name: string; logoColor: string; domain: string; role: OrgRole }[] }>('/api/orgs/discover').then((r) => r.orgs) })
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  if (s.isLoading) return <AuthLayout title="创建组织"><Spinner /></AuthLayout>
  if (!s.data?.user) return <Navigate to="/login" replace />
  if (s.data.needsEmailVerification) return <Navigate to="/verify-email" replace />
  const done = async () => {
    await qc.invalidateQueries()
    nav('/app', { replace: true })
  }
  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await api('/api/orgs', { name, ...(slug ? { slug } : {}) })
      await done()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const join = async (id: string) => {
    try {
      await api(`/api/orgs/${id}/join`, {})
      await done()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const hasOrgs = s.data.orgs.length > 0
  return (
    <AuthLayout title={hasOrgs ? '新建组织' : `欢迎，${s.data.user.name}`} sub="组织是团队的工作空间：成员、项目、单点登录与审计都在组织下管理。" foot={hasOrgs ? <Link to="/app" className="hover:text-[#16181d]">返回工作台</Link> : undefined}>
      <FormError msg={err} />
      {Boolean(discover.data?.length) && (
        <>
          {discover.data!.map((o) => (
            <div key={o.id} className="mb-2 flex items-center gap-3 rounded-[12px] border border-[#ebedf0] p-3.5">
              <OrgMark name={o.name} color={o.logoColor} size={32} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold">{o.name}</div>
                <div className="text-[11.5px] text-[#8a9099]">@{o.domain} 的同事都在这里</div>
              </div>
              <button className={authBtnGhost + ' !w-auto px-3.5'} onClick={() => join(o.id)}>加入</button>
            </div>
          ))}
          <Divider text="或新建一个组织" />
        </>
      )}
      <form onSubmit={create}>
        <AuthField label="组织名称"><input className={authInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="例如：平安科技研发平台部" required autoFocus /></AuthField>
        <AuthField label="组织标识" hint="用于链接与 SSO 回调，可留空自动生成"><input className={authInput + ' font-mono'} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={40} placeholder="acme" /></AuthField>
        <button className={authBtn} disabled={busy || !name.trim()}>{busy ? <Spinner /> : '创建组织'}</button>
      </form>
      {!hasOrgs && <div className="mt-4 text-center text-[12px] text-[#8a9099]">等待同事邀请？邀请邮件到达后点击链接即可加入。</div>}
    </AuthLayout>
  )
}
