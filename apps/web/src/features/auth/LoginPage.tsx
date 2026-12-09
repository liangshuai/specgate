import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { Spinner } from '@specgate/ui'
import type { ProviderInfo } from '@specgate/shared'
import { api, ApiError } from '../../lib/api'
import { useAuthConfig, useSession } from '../../lib/queries'
import { AuthField, AuthLayout, authBtn, authBtnGhost, authInput, authLink, FormError, nextParam, Notice } from './AuthLayout'

export const oauthHref = (provider: string, next?: string | null, intent: 'login' | 'link' = 'login') =>
  `/api/auth/oauth/${encodeURIComponent(provider)}/start?intent=${intent}${next ? `&next=${encodeURIComponent(next)}` : ''}`

export function ProviderButtons({ providers, next }: { providers: ProviderInfo[]; next: string | null }) {
  if (!providers.length) return null
  const sorted = [...providers].sort((a, b) => ['social', 'enterprise', 'dev'].indexOf(a.kind) - ['social', 'enterprise', 'dev'].indexOf(b.kind))
  return (
    <div className={sorted.length > 1 ? 'grid grid-cols-2 gap-2' : ''}>
      {sorted.map((p) => (
        <a key={p.id} href={oauthHref(p.id, next)} className={authBtnGhost + (sorted.length % 2 === 1 && p === sorted[sorted.length - 1] && sorted.length > 1 ? ' col-span-2' : '')}>
          <ProviderGlyph id={p.id} />
          {p.name}
        </a>
      ))}
    </div>
  )
}

/** 提供方标识：用中性字形，不复制第三方商标 */
export function ProviderGlyph({ id }: { id: string }) {
  const map: Record<string, [string, string]> = {
    github: ['GH', '#24292f'],
    gitlab: ['GL', '#e2432a'],
    google: ['G', '#4b5563'],
    microsoft: ['M', '#4b5563'],
    feishu: ['飞', '#3370ff'],
    dingtalk: ['钉', '#1677ff'],
    wecom: ['企', '#2b7fe0'],
    oidc: ['ID', '#4b5563'],
    dev: ['D', '#8a9099'],
  }
  const [t, c] = map[id] ?? (id.startsWith('sso:') ? ['SSO', '#4b5563'] : ['·', '#8a9099'])
  return <span className="grid h-[18px] min-w-[18px] place-items-center rounded-[5px] px-1 text-[9.5px] font-bold text-white" style={{ background: c }}>{t}</span>
}

export function Divider({ text }: { text: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[11.5px] text-[#a8adb5]">
      <span className="h-px flex-1 bg-[#ebedf0]" />
      {text}
      <span className="h-px flex-1 bg-[#ebedf0]" />
    </div>
  )
}

export function LoginPage() {
  const [sp] = useSearchParams()
  const next = nextParam(sp)
  const s = useSession()
  const cfg = useAuthConfig()
  const [mode, setMode] = useState<'password' | 'sso'>('password')
  const [email, setEmail] = useState(sp.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState(sp.get('message') ?? '')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()

  if (s.data?.user) return <Navigate to={next ?? '/app'} replace />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      if (mode === 'sso') {
        const r = await api<{ sso: { provider: string; orgName: string } | null }>('/api/auth/sso/lookup', { email })
        if (!r.sso) throw new Error('该邮箱域名未配置企业 SSO，请使用密码或其他方式登录')
        window.location.href = oauthHref(r.sso.provider, next)
        return
      }
      const r = await api<{ mfa?: { challenge: string } }>('/api/auth/login', { email, password, ...(next ? { next } : {}) })
      if (r.mfa) return nav(`/login/mfa?challenge=${encodeURIComponent(r.mfa.challenge)}${next ? `&next=${encodeURIComponent(next)}` : ''}`)
      await qc.invalidateQueries({ queryKey: ['session'] })
      nav(next ?? '/app', { replace: true })
    } catch (e) {
      const ae = e as ApiError
      if (ae.details?.reason === 'sso_required') {
        setMode('sso')
        setErr(`${ae.message}，请点击「继续」跳转`)
      } else setErr(ae.message)
    } finally {
      setBusy(false)
    }
  }

  const providers = cfg.data?.providers ?? []
  return (
    <AuthLayout
      title="登录 SpecGate"
      sub={cfg.data?.allowSignup ? <>还没有账号？<Link to={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`} className={authLink}>免费注册</Link></> : '使用公司账号或管理员邀请的邮箱登录'}
      foot={cfg.data?.devTools && <span>开发环境：种子账号 huangqing@example.com / specgate123</span>}
    >
      {sp.get('error') === 'account_exists' && <Notice>{sp.get('message')}</Notice>}
      <FormError msg={sp.get('error') === 'account_exists' ? '' : err} />
      {cfg.isLoading ? <Spinner /> : <ProviderButtons providers={providers} next={next} />}
      {providers.length > 0 && <Divider text={mode === 'sso' ? '或使用企业 SSO' : '或使用邮箱'} />}
      <form onSubmit={submit}>
        <AuthField label={mode === 'sso' ? '工作邮箱' : '邮箱'}>
          <input className={authInput} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="name@company.com" required autoFocus />
        </AuthField>
        {mode === 'password' && (
          <AuthField label="密码" right={<Link to={`/forgot${email ? `?email=${encodeURIComponent(email)}` : ''}`} className="text-[12px] text-[#6b7079] hover:text-[#16181d]">忘记密码？</Link>}>
            <input className={authInput} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </AuthField>
        )}
        <button className={authBtn} disabled={busy}>{busy ? <Spinner /> : mode === 'sso' ? '继续' : '登录'}</button>
      </form>
      <button type="button" onClick={() => { setMode(mode === 'sso' ? 'password' : 'sso'); setErr('') }} className="mt-4 flex w-full items-center justify-center gap-1.5 text-[12.5px] text-[#6b7079] hover:text-[#16181d]">
        <KeyRound size={13} />
        {mode === 'sso' ? '使用密码登录' : '使用企业 SSO 登录'}
      </button>
    </AuthLayout>
  )
}

export function MfaPage() {
  const [sp] = useSearchParams()
  const challenge = sp.get('challenge') ?? ''
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ next: string | null }>('/api/auth/login/mfa', { challenge, code })
      await qc.invalidateQueries({ queryKey: ['session'] })
      nav(nextParam(sp) ?? r.next ?? '/app', { replace: true })
    } catch (e) {
      const ae = e as ApiError
      if (ae.details?.reason === 'expired') return nav('/login?message=' + encodeURIComponent('验证已过期，请重新登录'), { replace: true })
      setErr(ae.message)
      setCode('')
    } finally {
      setBusy(false)
    }
  }
  if (!challenge) return <Navigate to="/login" replace />
  return (
    <AuthLayout title="两步验证" sub={recovery ? '输入一个未使用过的恢复码（形如 a1b2c-3d4e5）。每个恢复码只能用一次。' : '打开身份验证器应用，输入 SpecGate 的 6 位验证码。'} foot={<Link to="/login" className="hover:text-[#16181d]">返回登录</Link>}>
      <FormError msg={err} />
      <form onSubmit={submit}>
        <AuthField label={recovery ? '恢复码' : '验证码'}>
          {recovery ? (
            <input className={authInput + ' font-mono'} value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder="xxxxx-xxxxx" autoFocus required />
          ) : (
            <input
              className={authInput + ' text-center font-mono text-[18px] tracking-[0.4em]'}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              autoFocus
              required
            />
          )}
        </AuthField>
        <button className={authBtn} disabled={busy || (!recovery && code.length !== 6)}>{busy ? <Spinner /> : '验证'}</button>
      </form>
      <button type="button" onClick={() => { setRecovery(!recovery); setCode(''); setErr('') }} className="mt-4 w-full text-center text-[12.5px] text-[#6b7079] hover:text-[#16181d]">
        {recovery ? '使用验证器应用' : '手机不在身边？使用恢复码'}
      </button>
    </AuthLayout>
  )
}
