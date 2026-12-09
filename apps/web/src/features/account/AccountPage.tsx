import { useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Copy, FolderKanban, KeyRound, Laptop, Palette, ShieldCheck, User } from 'lucide-react'
import { Avatar, Button, cn, Field, Input, Modal, Pill, Select, Spinner } from '@specgate/ui'
import { AUDIT_ACTION_LABEL, type ApiTokenDTO, type AuditEntryDTO, type DeviceSessionDTO, type IdentityDTO, type NotificationType, type ProviderInfo, type TokenScope } from '@specgate/shared'
import { api, ApiError } from '../../lib/api'
import { useProjects, useSession, type ProjectRow } from '../../lib/queries'
import { applyTheme, useUI, type Theme } from '../../stores/ui'
import { PERM_LABEL, ROLE_LABEL, Switch } from '../common/Page'
import { Block, fmtDate, Msg, Row, SettingsLayout, SettingsPage } from '../common/SettingsLayout'
import { RequireApp } from '../shell/Gate'
import { oauthHref, ProviderGlyph } from '../auth/LoginPage'
import { PasswordHint, passwordOk } from '../auth/AuthLayout'
import { timeAgo } from '../common/Popover'

interface Sys { llm: { mode: 'faux' | 'live'; baseUrl: string | null; defaultModel: string; models: string[] }; agent: { concurrency: number; maxTurns: number }; impl: { webhook: boolean }; auth: { signup: boolean; emailVerification: boolean; smtp: boolean }; version: string }

const TABS = ['profile', 'security', 'tokens', 'notifications', 'appearance', 'projects'] as const
type Tab = (typeof TABS)[number]

/** 账号设置：资料、安全、访问令牌、通知、外观、项目 */
export function AccountPage() {
  return (
    <RequireApp allowNoOrg>
      <AccountInner />
    </RequireApp>
  )
}

function AccountInner() {
  const { tab = 'profile' } = useParams()
  const u = useSession().data!.user!
  if (!TABS.includes(tab as Tab)) return <Navigate to="/settings/profile" replace />
  const I = (C: typeof User) => <C size={15} />
  return (
    <SettingsLayout
      head={
        <div className="flex items-center gap-2.5">
          <Avatar text={u.initials} size={30} />
          <div className="min-w-0"><div className="truncate text-[13.5px] font-semibold">{u.name}</div><div className="truncate text-[11.5px] text-tx3">{u.email}</div></div>
        </div>
      }
      nav={[
        { title: '账号', items: [{ to: '/settings/profile', label: '个人资料', icon: I(User) }, { to: '/settings/security', label: '安全与登录', icon: I(ShieldCheck) }, { to: '/settings/tokens', label: '访问令牌', icon: I(KeyRound) }] },
        { title: '偏好', items: [{ to: '/settings/notifications', label: '通知', icon: I(Bell) }, { to: '/settings/appearance', label: '外观与系统', icon: I(Palette) }] },
        { title: '工作', items: [{ to: '/settings/projects', label: '我的项目', icon: I(FolderKanban) }] },
      ]}
    >
      {tab === 'profile' && <Profile />}
      {tab === 'security' && <Security />}
      {tab === 'tokens' && <Tokens />}
      {tab === 'notifications' && <Notifications />}
      {tab === 'appearance' && <Appearance />}
      {tab === 'projects' && <Projects />}
    </SettingsLayout>
  )
}

/* ---------------- 个人资料 ---------------- */

const TIMEZONES = ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'UTC']

function Profile() {
  const s = useSession().data!
  const u = s.user!
  const [name, setName] = useState(u.name)
  const [tz, setTz] = useState(u.timezone)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [emailOpen, setEmailOpen] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const save = async () => {
    try {
      await api('/api/account/profile', { name, timezone: tz }, 'PATCH')
      await qc.invalidateQueries({ queryKey: ['session'] })
      setMsg(['已保存', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <SettingsPage title="个人资料" desc="姓名与头像会显示在讨论、签核和审计记录中">
      <Block title="基本信息">
        <div className="flex items-center gap-4 border-b border-line2 py-4">
          <Avatar text={u.initials} size={48} />
          <div className="text-[12px] text-tx3">头像使用姓名缩写；通过第三方登录时会同步对方头像。</div>
        </div>
        <div className="grid grid-cols-2 gap-x-4 pt-4">
          <Field label="姓名"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} /></Field>
          <Field label="时区" hint="用于通知邮件与日期显示">
            <Select value={tz} onChange={(e) => setTz(e.target.value)}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</Select>
          </Field>
        </div>
        <div className="flex items-center gap-2 pb-4"><Button variant="primary" disabled={!name.trim() || (name === u.name && tz === u.timezone)} onClick={save}>保存</Button><Msg m={msg} /></div>
      </Block>
      <Block title="登录邮箱">
        <Row title={u.email} desc={u.emailVerified ? '已验证 · 用于登录、找回密码与通知' : '尚未验证'} last>
          {u.emailVerified ? <Pill tone="ok">已验证</Pill> : <Pill tone="warn">未验证</Pill>}
          <Button size="sm" onClick={() => setEmailOpen(true)}>更换邮箱</Button>
        </Row>
      </Block>
      <Block title="组织" desc="你所在的组织与角色">
        {s.orgs.map((o, i) => (
          <Row key={o.id} title={o.name} desc={`@${o.slug}`} last={i === s.orgs.length - 1}>
            <Pill>{({ owner: '所有者', admin: '管理员', member: '成员', guest: '访客' } as const)[o.role]}</Pill>
            <Button size="sm" variant="ghost" onClick={() => nav(`/org/${o.id}/${o.role === 'owner' || o.role === 'admin' ? 'general' : 'members'}`)}>查看</Button>
          </Row>
        ))}
        {!s.orgs.length && <Row title="还没有加入组织" last><Button size="sm" onClick={() => nav('/onboarding')}>创建或加入</Button></Row>}
      </Block>
      <DeleteAccount />
      <EmailChangeDialog open={emailOpen} onOpenChange={setEmailOpen} />
    </SettingsPage>
  )
}

/** 敏感操作的确认字段：有密码填密码，否则（开了两步验证）填验证码 */
function ProofFields({ proof, setProof }: { proof: { password?: string; code?: string }; setProof: (p: { password?: string; code?: string }) => void }) {
  const u = useSession().data!.user!
  if (u.hasPassword) return <Field label="当前密码"><Input type="password" value={proof.password ?? ''} onChange={(e) => setProof({ password: e.target.value })} autoComplete="current-password" /></Field>
  if (u.mfaEnabled) return <Field label="两步验证码"><Input value={proof.code ?? ''} onChange={(e) => setProof({ code: e.target.value.replace(/\D/g, '').slice(0, 6) })} inputMode="numeric" /></Field>
  return <div className="mb-3 text-[12px] text-tx3">你的账号仅使用第三方登录；如提示需重新登录，请退出后重新登录再操作。</div>
}

function EmailChangeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [email, setEmail] = useState('')
  const [proof, setProof] = useState<{ password?: string; code?: string }>({})
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const submit = async () => {
    try {
      await api('/api/account/email', { email, ...proof })
      setMsg([`确认邮件已发送至 ${email}，点击邮件中的链接完成更换`, true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <Modal open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) { setMsg(null); setEmail(''); setProof({}) } }} title="更换登录邮箱" footer={<><Button onClick={() => onOpenChange(false)}>关闭</Button><Button variant="primary" disabled={!email} onClick={submit}>发送确认邮件</Button></>}>
      <Field label="新邮箱" hint="新邮箱验证通过后才会生效；原邮箱会收到提醒"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
      <ProofFields proof={proof} setProof={setProof} />
      <Msg m={msg} />
    </Modal>
  )
}

function DeleteAccount() {
  const u = useSession().data!.user!
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [proof, setProof] = useState<{ password?: string; code?: string }>({})
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const del = async () => {
    try {
      await api('/api/account/delete', { confirm, ...proof })
      qc.clear()
      nav('/', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <>
      <Block title="注销账号" danger>
        <Row title="永久注销此账号" desc="账号停用并匿名化，退出所有组织，吊销全部令牌。已提交的讨论和签核记录保留为「已注销用户」。" last>
          <Button variant="danger" size="sm" onClick={() => setOpen(true)}>注销账号</Button>
        </Row>
      </Block>
      <Modal open={open} onOpenChange={setOpen} title="注销账号" footer={<><Button onClick={() => setOpen(false)}>取消</Button><Button variant="danger" disabled={confirm !== u.email} onClick={del}>永久注销</Button></>}>
        <div className="mb-3 text-[12.5px] leading-relaxed text-tx2">此操作不可撤销。如果你是某个组织唯一的所有者，需要先转让所有权或删除组织。</div>
        <Field label={`输入 ${u.email} 确认`}><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <ProofFields proof={proof} setProof={setProof} />
        {err && <div className="text-[12px] text-err">{err}</div>}
      </Modal>
    </>
  )
}

/* ---------------- 安全与登录 ---------------- */

interface SecurityInfo { hasPassword: boolean; mfa: { enabled: boolean; enabledAt: number | null; recoveryLeft: number }; identities: IdentityDTO[]; providers: ProviderInfo[]; lastLoginAt: number | null }

function Security() {
  const q = useQuery({ queryKey: ['security'], queryFn: () => api<SecurityInfo>('/api/account/security') })
  const [sp, setSp] = useSearchParams()
  const s = useSession().data!
  if (!q.data) return <div className="grid h-full place-items-center"><Spinner /></div>
  const d = q.data
  const banner = sp.get('linked') ? ['已绑定新的登录方式', true] : sp.get('error') ? [sp.get('message') ?? '操作失败', false] : null
  return (
    <SettingsPage title="安全与登录" desc="管理登录方式、两步验证与已登录的设备">
      {banner && (
        <div className={cn('mb-5 flex items-center rounded-[10px] px-3.5 py-2.5 text-[12.5px]', banner[1] ? 'bg-okbg text-ok' : 'bg-errbg text-err')}>
          {banner[0] as string}
          <button className="ml-auto text-[12px] opacity-70 hover:opacity-100" onClick={() => setSp({})}>知道了</button>
        </div>
      )}
      {s.mfaRequired && <div className="mb-5 rounded-[10px] bg-brandbg px-3.5 py-2.5 text-[12.5px] text-brandtx">当前组织要求成员开启两步验证，开启后才能访问组织内的项目。</div>}
      <PasswordBlock has={d.hasPassword} />
      <MfaBlock info={d.mfa} />
      <IdentitiesBlock d={d} />
      <SessionsBlock />
      <ActivityBlock />
    </SettingsPage>
  )
}

function PasswordBlock({ has }: { has: boolean }) {
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  const save = async () => {
    try {
      await api('/api/account/password', { ...(has ? { current: cur } : {}), next })
      setOpen(false)
      setCur('')
      setNext('')
      setMsg([has ? '密码已更新，其他设备已退出登录' : '已设置密码', true])
      await qc.invalidateQueries({ queryKey: ['security'] })
      await qc.invalidateQueries({ queryKey: ['session'] })
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <Block title="密码">
      <Row title={has ? '登录密码' : '尚未设置密码'} desc={has ? '修改后，除当前设备外的所有会话都会退出' : '设置密码后，可在第三方登录不可用时用邮箱登录'} last={!open}>
        {!open && <><Msg m={msg} /><Button size="sm" onClick={() => { setOpen(true); setMsg(null) }}>{has ? '修改密码' : '设置密码'}</Button></>}
      </Row>
      {open && (
        <div className="pb-4">
          <div className="grid grid-cols-2 gap-x-4">
            {has && <Field label="当前密码"><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></Field>}
            <Field label="新密码"><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /><PasswordHint value={next} /></Field>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" disabled={(has && !cur) || !passwordOk(next)} onClick={save}>保存</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>取消</Button>
            <Msg m={msg} />
          </div>
        </div>
      )}
    </Block>
  )
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')
  return (
    <div>
      <div className="mb-2 text-[12.5px] leading-relaxed text-tx2">请把恢复码保存在安全的地方。手机丢失时，每个恢复码可代替验证码登录一次。<b>此后不会再显示。</b></div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-[10px] bg-soft px-4 py-3 font-mono text-[13px]">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }}><Copy size={12} />{copied ? '已复制' : '复制'}</Button>
        <Button size="sm" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`SpecGate 恢复码\n\n${text}\n`], { type: 'text/plain' })); a.download = 'specgate-recovery-codes.txt'; a.click() }}>下载 .txt</Button>
      </div>
    </div>
  )
}

function MfaBlock({ info }: { info: SecurityInfo['mfa'] }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [confirmOff, setConfirmOff] = useState<'disable' | 'regen' | null>(null)
  const [proof, setProof] = useState<{ password?: string; code?: string }>({})
  const qc = useQueryClient()
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['security'] })
    await qc.invalidateQueries({ queryKey: ['session'] })
  }
  const start = async () => {
    setMsg(null)
    try {
      setSetup(await api<{ secret: string; qr: string }>('/api/account/mfa/setup', {}))
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  const confirm = async () => {
    try {
      const r = await api<{ recoveryCodes: string[] }>('/api/account/mfa/confirm', { code })
      setCodes(r.recoveryCodes)
      setSetup(null)
      setCode('')
      await refresh()
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  const sensitive = async () => {
    try {
      if (confirmOff === 'disable') {
        await api('/api/account/mfa/disable', proof)
        setMsg(['已关闭两步验证', true])
      } else {
        const r = await api<{ recoveryCodes: string[] }>('/api/account/mfa/recovery-codes', proof)
        setCodes(r.recoveryCodes)
      }
      setConfirmOff(null)
      setProof({})
      await refresh()
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <Block title="两步验证" desc="登录时除了密码或第三方账号，还需要验证器应用（Google Authenticator、1Password、腾讯身份验证器等）生成的验证码">
      {codes ? (
        <div className="py-4">
          <RecoveryCodes codes={codes} />
          <Button className="mt-3" variant="primary" size="sm" onClick={() => setCodes(null)}>我已保存</Button>
        </div>
      ) : setup ? (
        <div className="flex gap-6 py-4">
          <div className="size-[148px] shrink-0 rounded-[10px] border border-line bg-white p-2.5 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: setup.qr }} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] leading-relaxed text-tx2">1. 用验证器应用扫描二维码；无法扫描时手动输入密钥：</div>
            <div className="my-1.5 break-all rounded-md bg-soft px-2.5 py-1.5 font-mono text-[12px]">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</div>
            <div className="mb-1.5 mt-3 text-[12.5px] text-tx2">2. 输入应用显示的 6 位验证码</div>
            <div className="flex gap-2">
              <Input className="w-[140px] text-center font-mono tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" autoFocus />
              <Button variant="primary" disabled={code.length !== 6} onClick={confirm}>验证并开启</Button>
              <Button variant="ghost" onClick={() => setSetup(null)}>取消</Button>
            </div>
            <div className="mt-2"><Msg m={msg} /></div>
          </div>
        </div>
      ) : info.enabled ? (
        <>
          <Row title={<span className="flex items-center gap-2">验证器应用 <Pill tone="ok">已开启</Pill></span>} desc={`开启于 ${fmtDate(info.enabledAt)}`}>
            <Button size="sm" variant="danger" onClick={() => setConfirmOff('disable')}>关闭</Button>
          </Row>
          <Row title="恢复码" desc={`剩余 ${info.recoveryLeft} 个可用${info.recoveryLeft <= 3 ? '，建议重新生成' : ''}`} last>
            <Msg m={msg} />
            <Button size="sm" onClick={() => setConfirmOff('regen')}>重新生成</Button>
          </Row>
        </>
      ) : (
        <Row title={<span className="flex items-center gap-2">验证器应用 <Pill>未开启</Pill></span>} desc="强烈建议开启，尤其是组织管理员" last>
          <Msg m={msg} />
          <Button size="sm" variant="primary" onClick={start}>开启两步验证</Button>
        </Row>
      )}
      <Modal open={Boolean(confirmOff)} onOpenChange={(v) => !v && setConfirmOff(null)} title={confirmOff === 'disable' ? '关闭两步验证' : '重新生成恢复码'} footer={<><Button onClick={() => setConfirmOff(null)}>取消</Button><Button variant={confirmOff === 'disable' ? 'danger' : 'primary'} onClick={sensitive}>确认</Button></>}>
        <div className="mb-3 text-[12.5px] text-tx2">{confirmOff === 'disable' ? '关闭后，仅凭密码即可登录你的账号。' : '旧的恢复码将全部失效。'}</div>
        <ProofFields proof={proof} setProof={setProof} />
        <Msg m={msg} />
      </Modal>
    </Block>
  )
}

function IdentitiesBlock({ d }: { d: SecurityInfo }) {
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const unlink = async (id: string) => {
    setErr('')
    try {
      await api(`/api/account/identities/${id}`, undefined, 'DELETE')
      await qc.invalidateQueries({ queryKey: ['security'] })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const linked = new Set(d.identities.map((i) => i.provider))
  const rows = [
    ...d.identities.map((i) => ({ key: i.id, provider: i.provider, name: i.providerName, identity: i })),
    ...d.providers.filter((p) => !linked.has(p.id)).map((p) => ({ key: p.id, provider: p.id, name: p.name, identity: null as IdentityDTO | null })),
  ]
  return (
    <Block title="第三方登录" desc="绑定后可直接用这些账号登录。至少保留一种登录方式。">
      {rows.length === 0 && <Row title="管理员尚未配置第三方登录" last />}
      {rows.map((r, i) => (
        <Row key={r.key} last={i === rows.length - 1} title={<span className="flex items-center gap-2"><ProviderGlyph id={r.provider} />{r.name}</span>} desc={r.identity ? `${r.identity.email ?? r.identity.name ?? ''} · 绑定于 ${fmtDate(r.identity.createdAt)}${r.identity.lastUsedAt ? ` · 最近使用 ${timeAgo(r.identity.lastUsedAt)}` : ''}` : '未绑定'}>
          {r.identity ? <Button size="sm" variant="ghost" onClick={() => unlink(r.identity!.id)}>解绑</Button> : <a href={oauthHref(r.provider, null, 'link')}><Button size="sm">绑定</Button></a>}
        </Row>
      ))}
      {err && <div className="pb-3 text-[12px] text-err">{err}</div>}
    </Block>
  )
}

function SessionsBlock() {
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api<{ sessions: DeviceSessionDTO[] }>('/api/account/sessions').then((r) => r.sessions) })
  const qc = useQueryClient()
  const revoke = async (id: string) => {
    await api(`/api/account/sessions/${id}`, undefined, 'DELETE')
    await qc.invalidateQueries({ queryKey: ['sessions'] })
  }
  const others = async () => {
    await api('/api/account/sessions/revoke-others', {})
    await qc.invalidateQueries({ queryKey: ['sessions'] })
  }
  const list = q.data ?? []
  return (
    <Block title="设备与会话" desc="不认识的设备请立即注销并修改密码" right={list.length > 1 && <Button size="sm" variant="ghost" onClick={others}>注销其他所有设备</Button>}>
      {list.map((s, i) => (
        <Row key={s.id} last={i === list.length - 1} title={<span className="flex items-center gap-2"><Laptop size={14} className="text-tx3" />{s.userAgent}{s.current && <Pill tone="ok">本机</Pill>}</span>} desc={`${s.ip || '未知 IP'} · ${s.method}登录 · ${fmtDate(s.createdAt)} 登录 · ${timeAgo(s.lastSeenAt)}活跃`}>
          {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke(s.id)}>注销</Button>}
        </Row>
      ))}
    </Block>
  )
}

function ActivityBlock() {
  const q = useQuery({ queryKey: ['account-activity'], queryFn: () => api<{ items: AuditEntryDTO[] }>('/api/account/activity').then((r) => r.items) })
  const [all, setAll] = useState(false)
  const items = (q.data ?? []).slice(0, all ? 50 : 8)
  return (
    <Block title="安全日志" desc="最近 50 条与账号安全相关的操作" right={(q.data?.length ?? 0) > 8 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? '收起' : '查看全部'}</Button>}>
      {items.map((a, i) => (
        <div key={a.id} className={cn('flex items-center gap-3 py-2 text-[12.5px]', i < items.length - 1 && 'border-b border-line2')}>
          <span className={cn('w-[110px] shrink-0', a.action.includes('failed') || a.action === 'auth.locked' ? 'text-err' : '')}>{AUDIT_ACTION_LABEL[a.action] ?? a.action}</span>
          <span className="min-w-0 flex-1 truncate text-tx3">{[a.userAgent, a.ip].filter(Boolean).join(' · ')}</span>
          <span className="shrink-0 text-[11.5px] text-tx3">{fmtDate(a.createdAt)}</span>
        </div>
      ))}
      {!items.length && <Row title="暂无记录" last />}
    </Block>
  )
}

/* ---------------- 访问令牌 ---------------- */

function Tokens() {
  const q = useQuery({ queryKey: ['tokens'], queryFn: () => api<{ tokens: ApiTokenDTO[] }>('/api/account/tokens').then((r) => r.tokens) })
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<TokenScope[]>(['read'])
  const [days, setDays] = useState('90')
  const [created, setCreated] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const create = async () => {
    setErr('')
    try {
      const r = await api<{ token: string }>('/api/account/tokens', { name, scopes, expiresInDays: days === 'never' ? null : Number(days) })
      setCreated(r.token)
      setName('')
      await qc.invalidateQueries({ queryKey: ['tokens'] })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const revoke = async (id: string) => {
    await api(`/api/account/tokens/${id}`, undefined, 'DELETE')
    await qc.invalidateQueries({ queryKey: ['tokens'] })
  }
  const list = q.data ?? []
  return (
    <SettingsPage title="访问令牌" desc="用于脚本、CI 或 CLI 调用 SpecGate API。令牌拥有你在项目中的权限，请像密码一样保管。" actions={<Button variant="primary" onClick={() => { setOpen(true); setCreated(null) }}>新建令牌</Button>}>
      <Block title="使用方式">
        <div className="py-3 font-mono text-[12px] text-tx2">curl -H "Authorization: Bearer sgp_…" {location.origin}/api/projects</div>
      </Block>
      <Block title={`我的令牌（${list.length}）`}>
        {list.map((t, i) => (
          <Row key={t.id} last={i === list.length - 1} title={<span className="flex items-center gap-2">{t.name}<span className="font-mono text-[11.5px] font-normal text-tx3">{t.prefix}…</span>{t.scopes.map((s) => <Pill key={s} tone={s === 'write' ? 'warn' : 'gray'}>{s === 'write' ? '读写' : '只读'}</Pill>)}</span>} desc={`创建于 ${fmtDate(t.createdAt)} · ${t.expiresAt ? (t.expiresAt < Date.now() ? '已过期' : `${fmtDate(t.expiresAt)} 过期`) : '永不过期'} · ${t.lastUsedAt ? `最近使用 ${timeAgo(t.lastUsedAt)}（${t.lastUsedIp}）` : '从未使用'}`}>
            <Button size="sm" variant="danger" onClick={() => revoke(t.id)}>吊销</Button>
          </Row>
        ))}
        {!list.length && <Row title="还没有令牌" desc="令牌不能用于修改账号设置（密码、两步验证、令牌本身）" last />}
      </Block>
      <Modal open={open} onOpenChange={setOpen} title={created ? '令牌已创建' : '新建访问令牌'} footer={created ? <Button variant="primary" onClick={() => setOpen(false)}>完成</Button> : <><Button onClick={() => setOpen(false)}>取消</Button><Button variant="primary" disabled={!name.trim() || !scopes.length} onClick={create}>创建</Button></>}>
        {created ? (
          <>
            <div className="mb-2 text-[12.5px] text-tx2">请立即复制保存，关闭后将无法再次查看。</div>
            <div className="flex gap-2"><Input readOnly value={created} className="font-mono text-[12px]" onFocus={(e) => e.target.select()} /><Button onClick={() => navigator.clipboard.writeText(created)}><Copy size={12} />复制</Button></div>
          </>
        ) : (
          <>
            <Field label="名称" hint="例如：GitLab CI、本地脚本"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus /></Field>
            <Field label="权限">
              <div className="grid grid-cols-2 gap-2">
                {([['read', '只读', '只能读取项目、需求与规约'], ['write', '读写', '可创建需求、发消息、提交提案']] as const).map(([k, t, dsc]) => (
                  <button key={k} type="button" onClick={() => setScopes(k === 'write' ? ['read', 'write'] : ['read'])} className={cn('rounded-[9px] border px-3 py-2 text-left', (k === 'write' ? scopes.includes('write') : !scopes.includes('write')) ? 'border-brand bg-brandbg/50' : 'border-line hover:border-tx3')}>
                    <div className="text-[12.5px] font-medium">{t}</div><div className="text-[11.5px] text-tx3">{dsc}</div>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="有效期"><Select value={days} onChange={(e) => setDays(e.target.value)}><option value="30">30 天</option><option value="90">90 天</option><option value="180">180 天</option><option value="366">1 年</option><option value="never">永不过期（不推荐）</option></Select></Field>
            {err && <div className="text-[12px] text-err">{err}</div>}
          </>
        )}
      </Modal>
    </SettingsPage>
  )
}

/* ---------------- 通知 ---------------- */

interface Pref { type: NotificationType; label: string; desc: string; inApp: boolean; email: boolean }

function Notifications() {
  const q = useQuery({ queryKey: ['notif-prefs'], queryFn: () => api<{ prefs: Pref[] }>('/api/account/notification-prefs').then((r) => r.prefs) })
  const u = useSession().data!.user!
  const qc = useQueryClient()
  const set = async (type: string, patch: { inApp?: boolean; email?: boolean }) => {
    const r = await api<{ prefs: Pref[] }>(`/api/account/notification-prefs/${type}`, patch, 'PUT')
    qc.setQueryData(['notif-prefs'], r.prefs)
  }
  return (
    <SettingsPage title="通知" desc={`站内通知显示在左下角铃铛；邮件发送到 ${u.email}${u.emailVerified ? '' : '（邮箱未验证，暂不发送）'}`}>
      <Block title="按类型设置">
        <div className="flex border-b border-line2 py-2 text-[11.5px] text-tx3"><span className="flex-1">类型</span><span className="w-16 text-center">站内</span><span className="w-16 text-center">邮件</span></div>
        {q.data?.map((p, i) => (
          <div key={p.type} className={cn('flex items-center py-3', i < q.data!.length - 1 && 'border-b border-line2')}>
            <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{p.label}</div><div className="text-[12px] text-tx3">{p.desc}</div></div>
            <span className="grid w-16 place-items-center"><Switch checked={p.inApp} disabled={p.type === 'security'} onChange={(v) => set(p.type, { inApp: v })} /></span>
            <span className="grid w-16 place-items-center"><Switch checked={p.email} onChange={(v) => set(p.type, { email: v })} /></span>
          </div>
        ))}
      </Block>
    </SettingsPage>
  )
}

/* ---------------- 外观与系统 ---------------- */

function Appearance() {
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const sys = useQuery({ queryKey: ['system'], queryFn: () => api<Sys>('/api/me/system') })
  const opts: [Theme, string][] = [['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']]
  const d = sys.data
  return (
    <SettingsPage title="外观与系统">
      <Block title="主题" desc="保存在当前浏览器">
        <Row title="界面主题" last>
          <div className="inline-flex gap-0.5 rounded-[8px] border border-line p-0.5">
            {opts.map(([k, l]) => <button key={k} onClick={() => { setTheme(k); applyTheme(k) }} className={cn('h-[26px] rounded-[6px] px-3 text-[12.5px] text-tx2', theme === k && 'bg-sel font-medium text-tx')}>{l}</button>)}
          </div>
        </Row>
      </Block>
      {d && (
        <Block title="系统信息" desc="由部署环境变量决定（.env），只读">
          <Row title="模型接入" desc={d.llm.mode === 'faux' ? 'LLM_FAUX=1，用于演示和测试' : `${d.llm.baseUrl}（Chat Completions）`}>{d.llm.mode === 'faux' && <Pill tone="warn">模拟模型</Pill>}</Row>
          <Row title="默认模型" desc={`可用：${d.llm.models.join('、')}`}><span className="text-[12.5px]">{d.llm.defaultModel}</span></Row>
          <Row title="智能体并发" desc={`单次最多 ${d.agent.maxTurns} 轮`}><span className="text-[12.5px]">{d.agent.concurrency} 个任务</span></Row>
          <Row title="交付实现"><span className="text-[12.5px]">{d.impl.webhook ? '外部编码智能体' : '内置模拟实现'}</span></Row>
          <Row title="账号注册" desc={d.auth.emailVerification ? '需要验证邮箱' : '无需验证邮箱'}><span className="text-[12.5px]">{d.auth.signup ? '开放注册' : '仅限邀请'}</span></Row>
          <Row title="邮件发送"><span className="text-[12.5px]">{d.auth.smtp ? 'SMTP' : '未配置（仅记录）'}</span></Row>
          <Row title="版本" last><span className="text-[12.5px]">{d.version}</span></Row>
        </Block>
      )}
    </SettingsPage>
  )
}

/* ---------------- 我的项目 ---------------- */

function Projects() {
  const active = useProjects()
  const archived = useQuery({ queryKey: ['projects', 'archived'], queryFn: () => api<{ projects: ProjectRow[] }>('/api/projects?archived=1').then((r) => r.projects) })
  const qc = useQueryClient()
  const nav = useNavigate()
  const restore = async (p: ProjectRow) => {
    try {
      await api(`/api/projects/${p.id}/unarchive`, {})
      await qc.invalidateQueries({ queryKey: ['projects'] })
    } catch (e) {
      alert((e as ApiError).message)
    }
  }
  const R = ({ p, a, last }: { p: ProjectRow; a?: boolean; last: boolean }) => (
    <Row last={last} title={<span className="flex items-center gap-2.5"><span className="grid size-6 place-items-center rounded-[7px] text-[10.5px] font-bold text-white" style={{ background: p.color }}>{p.abbr}</span>{p.name}{p.visibility === 'private' && <Pill>私有</Pill>}</span>} desc={p.description || undefined}>
      <Pill>{p.implicit ? '组织管理员' : `${ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role} · ${PERM_LABEL[p.perm]}`}</Pill>
      {a ? (p.perm === 'admin' ? <Button size="sm" onClick={() => restore(p)}>恢复</Button> : null) : <Button size="sm" variant="ghost" onClick={() => nav(`/p/${p.id}/pool`)}>打开</Button>}
    </Row>
  )
  const list = active.data?.projects ?? []
  return (
    <SettingsPage title="我的项目" desc="当前组织内你参与的项目；归档的项目不出现在左侧项目栏，管理员可以在这里恢复">
      <Block title="进行中">{list.map((p, i) => <R key={p.id} p={p} last={i === list.length - 1} />)}{!list.length && <Row title="暂无项目" last />}</Block>
      {Boolean(archived.data?.length) && <Block title="已归档">{archived.data!.map((p, i) => <R key={p.id} p={p} a last={i === archived.data!.length - 1} />)}</Block>}
    </SettingsPage>
  )
}
