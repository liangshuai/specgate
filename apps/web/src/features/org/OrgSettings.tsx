import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Download, FolderKanban, Globe, History, Mail, ShieldCheck, Users } from 'lucide-react'
import { Avatar, Button, cn, Field, Input, Modal, Pill, Select, Spinner, Textarea } from '@specgate/ui'
import { AUDIT_ACTION_LABEL, ORG_ROLE_DESC, ORG_ROLE_LABEL, type AuditEntryDTO, type OrgRole } from '@specgate/shared'
import { api } from '../../lib/api'
import { useSession } from '../../lib/queries'
import { Switch } from '../common/Page'
import { OrgMark } from '../common/Logo'
import { Block, fmtDate, Msg, Row, SettingsLayout, SettingsPage } from '../common/SettingsLayout'
import { RequireApp } from '../shell/Gate'
import { timeAgo } from '../common/Popover'

interface Org { id: string; slug: string; name: string; logoColor: string; description: string; defaultProjectVisibility: 'org' | 'private'; membersCanCreateProjects: boolean; requireMfa: boolean; createdAt: number }
interface OrgBundle { org: Org; role: OrgRole; counts: { members: number; projects: number } }
interface Member { userId: string; name: string; initials: string; email: string; role: OrgRole; title: string; joinedVia: string; joinedAt: number; suspended: boolean; mfa: boolean; lastLoginAt: number | null; projects: number }
interface Invite { id: string; email: string; role: OrgRole; projectIds: string[]; expiresAt: number; createdAt: number; expired: boolean }
interface Domain { id: string; domain: string; verifyToken: string; verifiedAt: number | null; autoJoin: boolean; autoJoinRole: 'member' | 'guest' }
interface Sso { issuer: string; clientId: string; hasSecret: boolean; scopes: string; enabled: boolean; enforced: boolean; jitProvisioning: boolean; updatedAt: number }
interface OrgProject { id: string; name: string; abbr: string; color: string; description: string; visibility: 'org' | 'private'; archivedAt: number | null; members: number; joined: boolean }

const TABS = ['general', 'members', 'invites', 'security', 'projects', 'audit'] as const
const isAdmin = (r?: OrgRole) => r === 'owner' || r === 'admin'
const ROLES: OrgRole[] = ['owner', 'admin', 'member', 'guest']
const JOIN_VIA: Record<string, string> = { create: '创建者', invite: '邀请', domain: '域名自动加入', sso: 'SSO', migration: '系统迁移' }
const LOGO_COLORS = ['#F05A23', '#1F2329', '#2F6FEB', '#1c835f', '#C2410C', '#0E7490', '#7C5C3B', '#D6453D']

export function OrgSettingsPage() {
  return (
    <RequireApp>
      <OrgInner />
    </RequireApp>
  )
}

function OrgInner() {
  const { oid = '', tab = 'general' } = useParams()
  const q = useQuery({ queryKey: ['org', oid], retry: false, queryFn: () => api<OrgBundle>(`/api/orgs/${oid}`) })
  if (q.isLoading) return <div className="grid h-full place-items-center"><Spinner /></div>
  if (!q.data) return <Navigate to="/app" replace />
  const { org, role } = q.data
  const admin = isAdmin(role)
  if (!TABS.includes(tab as (typeof TABS)[number]) || (!admin && !['members', 'projects'].includes(tab))) return <Navigate to={`/org/${oid}/members`} replace />
  const I = (C: typeof Users) => <C size={15} />
  return (
    <SettingsLayout
      head={
        <div className="flex items-center gap-2.5">
          <OrgMark name={org.name} color={org.logoColor} size={30} />
          <div className="min-w-0"><div className="truncate text-[13.5px] font-semibold">{org.name}</div><div className="truncate text-[11.5px] text-tx3">{ORG_ROLE_LABEL[role]} · {q.data.counts.members} 位成员</div></div>
        </div>
      }
      nav={[
        { title: '组织', items: [{ to: `/org/${oid}/general`, label: '概览与设置', icon: I(Building2), hidden: !admin }, { to: `/org/${oid}/members`, label: '成员', icon: I(Users) }, { to: `/org/${oid}/invites`, label: '邀请', icon: I(Mail), hidden: !admin }, { to: `/org/${oid}/projects`, label: '项目', icon: I(FolderKanban) }] },
        { title: '安全', items: [{ to: `/org/${oid}/security`, label: '域名与单点登录', icon: I(Globe), hidden: !admin }, { to: `/org/${oid}/audit`, label: '审计日志', icon: I(History), hidden: !admin }] },
      ]}
    >
      {tab === 'general' && <General b={q.data} />}
      {tab === 'members' && <Members b={q.data} />}
      {tab === 'invites' && <Invites b={q.data} />}
      {tab === 'security' && <Security b={q.data} />}
      {tab === 'projects' && <Projects b={q.data} />}
      {tab === 'audit' && <Audit b={q.data} />}
    </SettingsLayout>
  )
}

/* ---------------- 概览与设置 ---------------- */

function General({ b }: { b: OrgBundle }) {
  const { org, role } = b
  const [f, setF] = useState({ name: org.name, slug: org.slug, description: org.description, logoColor: org.logoColor })
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  const me = useSession().data!.user!
  const patch = async (body: Partial<Org>) => {
    try {
      await api(`/api/orgs/${org.id}`, body, 'PATCH')
      await qc.invalidateQueries({ queryKey: ['org', org.id] })
      await qc.invalidateQueries({ queryKey: ['session'] })
      setMsg(['已保存', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  const dirty = f.name !== org.name || f.slug !== org.slug || f.description !== org.description || f.logoColor !== org.logoColor
  return (
    <SettingsPage title="概览与设置" desc={`创建于 ${fmtDate(org.createdAt)} · ${b.counts.members} 位成员 · ${b.counts.projects} 个项目`}>
      <Block title="基本信息">
        <div className="grid grid-cols-2 gap-x-4 pt-4">
          <Field label="组织名称"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={40} /></Field>
          <Field label="组织标识" hint="修改后，已配置的 SSO 回调地址不受影响"><Input className="font-mono" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} /></Field>
        </div>
        <Field label="简介"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={200} /></Field>
        <Field label="标识颜色">
          <div className="flex gap-2">{LOGO_COLORS.map((c) => <button key={c} type="button" onClick={() => setF({ ...f, logoColor: c })} className={cn('size-6 rounded-[7px] ring-offset-2 ring-offset-panel', c === f.logoColor && 'ring-2 ring-tx')} style={{ background: c }} />)}</div>
        </Field>
        <div className="flex items-center gap-2 pb-4"><Button variant="primary" disabled={!dirty} onClick={() => patch(f)}>保存</Button><Msg m={msg} /></div>
      </Block>
      <Block title="项目">
        <Row title="新项目默认可见性" desc="组织内公开：成员可在组织项目列表中看到并自行加入；私有：仅受邀成员可见">
          <Select className="w-[150px]" value={org.defaultProjectVisibility} onChange={(e) => patch({ defaultProjectVisibility: e.target.value as Org['defaultProjectVisibility'] })}><option value="org">组织内公开</option><option value="private">私有</option></Select>
        </Row>
        <Row title="允许成员创建项目" desc="关闭后只有所有者和管理员可以创建项目" last><Switch checked={org.membersCanCreateProjects} onChange={(v) => patch({ membersCanCreateProjects: v })} /></Row>
      </Block>
      <Block title="安全策略">
        <Row title="要求成员开启两步验证" desc={role === 'owner' ? (me.mfaEnabled ? '开启后，未开启两步验证的成员无法进入组织内的项目' : '请先为自己开启两步验证') : '仅所有者可修改'} last>
          <Switch checked={org.requireMfa} disabled={role !== 'owner' || (!org.requireMfa && !me.mfaEnabled)} onChange={(v) => patch({ requireMfa: v })} />
        </Row>
      </Block>
      {role === 'owner' && <DangerZone org={org} />}
    </SettingsPage>
  )
}

function DangerZone({ org }: { org: Org }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const del = async () => {
    try {
      await api(`/api/orgs/${org.id}`, { confirm }, 'DELETE')
      await qc.invalidateQueries()
      nav('/app', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <>
      <Block title="危险操作" danger>
        <Row title="删除组织" desc="组织内所有项目会被归档，成员将无法访问。数据保留 30 天后清除。" last><Button size="sm" variant="danger" onClick={() => setOpen(true)}>删除组织</Button></Row>
      </Block>
      <Modal open={open} onOpenChange={setOpen} title={`删除 ${org.name}`} footer={<><Button onClick={() => setOpen(false)}>取消</Button><Button variant="danger" disabled={confirm !== org.slug} onClick={del}>删除</Button></>}>
        <Field label={`输入组织标识 ${org.slug} 确认`}><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} className="font-mono" /></Field>
        {err && <div className="text-[12px] text-err">{err}</div>}
      </Modal>
    </>
  )
}

/* ---------------- 成员 ---------------- */

function Members({ b }: { b: OrgBundle }) {
  const { org, role } = b
  const q = useQuery({ queryKey: ['org-members', org.id], queryFn: () => api<{ members: Member[] }>(`/api/orgs/${org.id}/members`).then((r) => r.members) })
  const me = useSession().data!.user!
  const [kw, setKw] = useState('')
  const [err, setErr] = useState('')
  const [transfer, setTransfer] = useState<Member | null>(null)
  const qc = useQueryClient()
  const nav = useNavigate()
  const admin = isAdmin(role)
  const set = (data: Member[]) => qc.setQueryData(['org-members', org.id], data)
  const act = async (fn: () => Promise<{ members: Member[] }>) => {
    setErr('')
    try {
      set((await fn()).members)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const leave = async () => {
    if (!confirm(`确定退出 ${org.name}？你将失去组织内所有项目的访问权限。`)) return
    try {
      await api(`/api/orgs/${org.id}/leave`, {})
      await qc.invalidateQueries()
      nav('/app', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const list = (q.data ?? []).filter((m) => !kw || m.name.includes(kw) || m.email.includes(kw.toLowerCase()))
  const roleCount = (r: OrgRole) => q.data?.filter((m) => m.role === r).length ?? 0
  return (
    <SettingsPage wide title="成员" desc={ROLES.map((r) => `${ORG_ROLE_LABEL[r]} ${roleCount(r)}`).join(' · ')} actions={<><Input className="w-[200px]" placeholder="搜索姓名或邮箱" value={kw} onChange={(e) => setKw(e.target.value)} />{admin && <Button variant="primary" onClick={() => nav(`/org/${org.id}/invites`)}>邀请成员</Button>}</>}>
      {err && <div className="mb-3 rounded-lg bg-errbg px-3 py-2 text-[12.5px] text-err">{err}</div>}
      <div className="overflow-hidden rounded-[12px] border border-line">
        <div className="grid grid-cols-[minmax(0,1fr)_130px_90px_120px_130px] gap-3 border-b border-line bg-soft px-4 py-2 text-[11.5px] text-tx3">
          <span>成员</span><span>角色</span><span>两步验证</span><span>最近登录</span><span />
        </div>
        {list.map((m) => {
          const self = m.userId === me.id
          const canEdit = admin && !self && (role === 'owner' || m.role !== 'owner')
          return (
            <div key={m.userId} className={cn('grid grid-cols-[minmax(0,1fr)_130px_90px_120px_130px] items-center gap-3 border-b border-line2 px-4 py-2.5 last:border-0', m.suspended && 'opacity-55')}>
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar text={m.initials} size={28} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium">{m.name}{self && <span className="text-[11px] font-normal text-tx3">（你）</span>}{m.suspended && <Pill tone="err">已停用</Pill>}</div>
                  <div className="truncate text-[11.5px] text-tx3">{m.email} · {JOIN_VIA[m.joinedVia] ?? m.joinedVia} · {m.projects} 个项目</div>
                </div>
              </div>
              {canEdit ? (
                <Select className="h-7 text-[12.5px]" value={m.role} onChange={(e) => act(() => api(`/api/orgs/${org.id}/members/${m.userId}`, { role: e.target.value }, 'PATCH'))}>
                  {ROLES.filter((r) => r !== 'owner' || role === 'owner').map((r) => <option key={r} value={r}>{ORG_ROLE_LABEL[r]}</option>)}
                </Select>
              ) : <span className="text-[12.5px]" title={ORG_ROLE_DESC[m.role]}>{ORG_ROLE_LABEL[m.role]}</span>}
              <span>{m.mfa ? <Pill tone="ok">已开启</Pill> : <Pill tone={b.org.requireMfa ? 'warn' : 'gray'}>未开启</Pill>}</span>
              <span className="text-[12px] text-tx3">{m.lastLoginAt ? timeAgo(m.lastLoginAt) : '从未'}</span>
              <span className="flex justify-end gap-1">
                {canEdit && <Button size="sm" variant="ghost" onClick={() => act(() => api(`/api/orgs/${org.id}/members/${m.userId}`, { suspended: !m.suspended }, 'PATCH'))}>{m.suspended ? '恢复' : '停用'}</Button>}
                {canEdit && <Button size="sm" variant="ghost" className="text-err" onClick={() => confirm(`将 ${m.name} 移出组织？其在组织内所有项目的成员资格也会移除。`) && act(() => api(`/api/orgs/${org.id}/members/${m.userId}`, undefined, 'DELETE'))}>移出</Button>}
                {role === 'owner' && !self && m.role !== 'owner' && !m.suspended && <Button size="sm" variant="ghost" onClick={() => setTransfer(m)}>转让</Button>}
                {self && !(m.role === 'owner' && roleCount('owner') === 1) && <Button size="sm" variant="ghost" onClick={leave}>退出组织</Button>}
              </span>
            </div>
          )
        })}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {ROLES.map((r) => <div key={r} className="rounded-[10px] bg-soft px-3 py-2.5"><div className="text-[12.5px] font-medium">{ORG_ROLE_LABEL[r]}</div><div className="mt-0.5 text-[11.5px] leading-relaxed text-tx3">{ORG_ROLE_DESC[r]}</div></div>)}
      </div>
      <Modal open={Boolean(transfer)} onOpenChange={(v) => !v && setTransfer(null)} title="转让所有权" footer={<><Button onClick={() => setTransfer(null)}>取消</Button><Button variant="primary" onClick={async () => { await act(() => api(`/api/orgs/${org.id}/transfer`, { userId: transfer!.userId })); setTransfer(null); await qc.invalidateQueries({ queryKey: ['org', org.id] }) }}>确认转让</Button></>}>
        <div className="text-[12.5px] leading-relaxed text-tx2">{transfer?.name} 将成为所有者，你的角色变为管理员。</div>
      </Modal>
    </SettingsPage>
  )
}

/* ---------------- 邀请 ---------------- */

function Invites({ b }: { b: OrgBundle }) {
  const { org } = b
  const q = useQuery({ queryKey: ['org-invites', org.id], queryFn: () => api<{ invites: Invite[] }>(`/api/orgs/${org.id}/invites`).then((r) => r.invites) })
  const ps = useQuery({ queryKey: ['org-projects', org.id], queryFn: () => api<{ projects: OrgProject[] }>(`/api/orgs/${org.id}/projects`).then((r) => r.projects.filter((p) => !p.archivedAt)) })
  const [emails, setEmails] = useState('')
  const [role, setRole] = useState<OrgRole>('member')
  const [pids, setPids] = useState<string[]>([])
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  const list = emails.split(/[\s,;，；]+/).map((x) => x.trim()).filter(Boolean)
  const send = async () => {
    try {
      const r = await api<{ invites: Invite[]; skipped: string[] }>(`/api/orgs/${org.id}/invites`, { emails: list, role, projectIds: pids })
      qc.setQueryData(['org-invites', org.id], r.invites)
      setEmails('')
      setMsg([`已发送 ${list.length - r.skipped.length} 封邀请${r.skipped.length ? `，${r.skipped.join('、')} 已是成员` : ''}`, true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  const act = async (path: string, method?: string) => {
    const r = await api<{ invites: Invite[] }>(path, method ? undefined : {}, method)
    qc.setQueryData(['org-invites', org.id], r.invites)
  }
  return (
    <SettingsPage title="邀请" desc="邀请链接 7 天内有效，只能由受邀邮箱接受。验证域名后，同域同事也可以自动加入（见「域名与单点登录」）。">
      <Block title="发送邀请">
        <div className="pt-4">
          <Field label="邮箱" hint="多个邮箱用逗号、空格或换行分隔，最多 50 个"><Textarea rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="zhangsan@company.com, lisi@company.com" /></Field>
          <Field label="角色">
            <div className="grid grid-cols-3 gap-2">
              {(['admin', 'member', 'guest'] as const).map((r) => (
                <button key={r} type="button" onClick={() => setRole(r)} className={cn('rounded-[9px] border px-3 py-2 text-left', role === r ? 'border-brand bg-brandbg/50' : 'border-line hover:border-tx3')}>
                  <div className="text-[12.5px] font-medium">{ORG_ROLE_LABEL[r]}</div><div className="text-[11.5px] leading-snug text-tx3">{ORG_ROLE_DESC[r]}</div>
                </button>
              ))}
            </div>
          </Field>
          {Boolean(ps.data?.length) && (
            <Field label="同时加入项目（可选）">
              <div className="flex flex-wrap gap-1.5">
                {ps.data!.map((p) => (
                  <button key={p.id} type="button" onClick={() => setPids((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} className={cn('flex h-7 items-center gap-1.5 rounded-[7px] border px-2 text-[12px]', pids.includes(p.id) ? 'border-brand bg-brandbg/50' : 'border-line hover:border-tx3')}>
                    <span className="size-3 rounded-[4px]" style={{ background: p.color }} />{p.name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <div className="flex items-center gap-2 pb-4"><Button variant="primary" disabled={!list.length} onClick={send}>发送 {list.length || ''} 封邀请</Button><Msg m={msg} /></div>
        </div>
      </Block>
      <Block title={`待接受（${q.data?.length ?? 0}）`}>
        {q.data?.map((i, n) => (
          <Row key={i.id} last={n === q.data!.length - 1} title={<span className="flex items-center gap-2">{i.email}<Pill>{ORG_ROLE_LABEL[i.role]}</Pill>{i.expired && <Pill tone="warn">已过期</Pill>}</span>} desc={`${fmtDate(i.createdAt)} 发出 · ${i.expired ? '已过期' : `${fmtDate(i.expiresAt)} 过期`}${i.projectIds.length ? ` · 含 ${i.projectIds.length} 个项目` : ''}`}>
            <Button size="sm" variant="ghost" onClick={() => act(`/api/orgs/${org.id}/invites/${i.id}/resend`)}>重新发送</Button>
            <Button size="sm" variant="ghost" className="text-err" onClick={() => act(`/api/orgs/${org.id}/invites/${i.id}`, 'DELETE')}>撤销</Button>
          </Row>
        ))}
        {!q.data?.length && <Row title="没有待接受的邀请" last />}
      </Block>
    </SettingsPage>
  )
}

/* ---------------- 域名与 SSO ---------------- */

function Security({ b }: { b: OrgBundle }) {
  const { org, role } = b
  const dq = useQuery({ queryKey: ['org-domains', org.id], queryFn: () => api<{ domains: Domain[] }>(`/api/orgs/${org.id}/domains`).then((r) => r.domains) })
  const sq = useQuery({ queryKey: ['org-sso', org.id], queryFn: () => api<{ sso: Sso | null; callbackUrl: string }>(`/api/orgs/${org.id}/sso`) })
  const [domain, setDomain] = useState('')
  const [dmsg, setDmsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  const dAct = async (fn: () => Promise<{ domains: Domain[] }>) => {
    setDmsg(null)
    try {
      qc.setQueryData(['org-domains', org.id], (await fn()).domains)
    } catch (e) {
      setDmsg([(e as Error).message, false])
    }
  }
  const verified = dq.data?.some((d) => d.verifiedAt)
  return (
    <SettingsPage wide title="域名与单点登录" desc="验证公司邮箱域名后，可以让同域同事自动加入，并要求他们通过公司身份提供方（OIDC）登录">
      <Block title="已认领的域名" desc="在 DNS 中添加 TXT 记录证明域名归属">
        {dq.data?.map((d) => (
          <div key={d.id} className="border-b border-line2 py-3.5 last:border-0">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium">{d.domain}</span>
              {d.verifiedAt ? <Pill tone="ok">已验证</Pill> : <Pill tone="warn">待验证</Pill>}
              <span className="flex-1" />
              {!d.verifiedAt && <Button size="sm" onClick={() => dAct(() => api(`/api/orgs/${org.id}/domains/${d.id}/verify`, {}))}>验证</Button>}
              <Button size="sm" variant="ghost" className="text-err" onClick={() => confirm(`移除 ${d.domain}？`) && dAct(() => api(`/api/orgs/${org.id}/domains/${d.id}`, undefined, 'DELETE'))}>移除</Button>
            </div>
            {!d.verifiedAt ? (
              <div className="mt-2 grid grid-cols-[80px_1fr] gap-y-1 rounded-lg bg-soft px-3 py-2.5 font-mono text-[12px]">
                <span className="text-tx3">类型</span><span>TXT</span>
                <span className="text-tx3">主机记录</span><span>_specgate.{d.domain}</span>
                <span className="text-tx3">记录值</span><span className="select-all break-all">{d.verifyToken}</span>
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-3 text-[12.5px]">
                <Switch checked={d.autoJoin} onChange={(v) => dAct(() => api(`/api/orgs/${org.id}/domains/${d.id}`, { autoJoin: v }, 'PATCH'))} />
                <span className="text-tx2">@{d.domain} 邮箱验证后自动加入，角色</span>
                <Select className="h-7 w-[100px] text-[12.5px]" value={d.autoJoinRole} onChange={(e) => dAct(() => api(`/api/orgs/${org.id}/domains/${d.id}`, { autoJoinRole: e.target.value }, 'PATCH'))}>
                  <option value="member">成员</option><option value="guest">访客</option>
                </Select>
              </div>
            )}
          </div>
        ))}
        <div className="flex items-center gap-2 py-3.5">
          <Input className="w-[260px]" placeholder="company.com" value={domain} onChange={(e) => setDomain(e.target.value.trim().toLowerCase())} />
          <Button disabled={!domain} onClick={() => dAct(async () => { const r = await api<{ domains: Domain[] }>(`/api/orgs/${org.id}/domains`, { domain }); setDomain(''); return r })}>添加域名</Button>
          <Msg m={dmsg} />
        </div>
      </Block>
      {sq.data && <SsoBlock orgId={org.id} owner={role === 'owner'} data={sq.data} hasVerified={Boolean(verified)} />}
    </SettingsPage>
  )
}

function SsoBlock({ orgId, owner, data, hasVerified }: { orgId: string; owner: boolean; data: { sso: Sso | null; callbackUrl: string }; hasVerified: boolean }) {
  const s = data.sso
  const [f, setF] = useState({ issuer: s?.issuer ?? '', clientId: s?.clientId ?? '', clientSecret: '', scopes: s?.scopes ?? 'openid email profile', enabled: s?.enabled ?? false, enforced: s?.enforced ?? false, jitProvisioning: s?.jitProvisioning ?? true })
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  const save = async () => {
    try {
      await api(`/api/orgs/${orgId}/sso`, { ...f, clientSecret: f.clientSecret || undefined }, 'PUT')
      await qc.invalidateQueries({ queryKey: ['org-sso', orgId] })
      setF({ ...f, clientSecret: '' })
      setMsg(['已保存', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  const test = async () => {
    try {
      await api(`/api/orgs/${orgId}/sso/test`, { issuer: f.issuer })
      setMsg(['已读取 OIDC 配置，端点可用', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <Block title="单点登录（OIDC）" desc="支持 Keycloak、Authing、Okta、Azure AD 以及公司统一认证等标准 OIDC 身份提供方" right={s && <Pill tone={s.enabled ? 'ok' : 'gray'}>{s.enabled ? (s.enforced ? '已启用 · 强制' : '已启用') : '未启用'}</Pill>}>
      <div className="pt-4">
        <Field label="回调地址" hint="在身份提供方中登记为 Redirect URI"><Input readOnly className="font-mono text-[12px]" value={data.callbackUrl} onFocus={(e) => e.target.select()} /></Field>
        <div className="grid grid-cols-2 gap-x-4">
          <Field label="Issuer URL"><Input value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} placeholder="https://sso.company.com/realms/main" /></Field>
          <Field label="Scopes"><Input value={f.scopes} onChange={(e) => setF({ ...f, scopes: e.target.value })} /></Field>
          <Field label="Client ID"><Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} /></Field>
          <Field label="Client Secret" hint={s?.hasSecret ? '已保存（加密存储），留空表示不修改' : undefined}><Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} placeholder={s?.hasSecret ? '••••••••' : ''} /></Field>
        </div>
      </div>
      <Row title="启用 SSO" desc="登录页输入公司邮箱后跳转到身份提供方"><Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v, enforced: v && f.enforced })} /></Row>
      <Row title="首次登录自动加入组织" desc="通过 SSO 首次登录的用户以「成员」身份加入"><Switch checked={f.jitProvisioning} onChange={(v) => setF({ ...f, jitProvisioning: v })} /></Row>
      <Row title="强制 SSO" desc={!owner ? '仅所有者可修改' : !hasVerified ? '需要先验证至少一个域名' : '已验证域名的邮箱只能通过 SSO 登录（所有者除外，以防身份提供方故障时被锁在门外）'}>
        <Switch checked={f.enforced} disabled={!owner || !f.enabled || !hasVerified} onChange={(v) => setF({ ...f, enforced: v })} />
      </Row>
      <div className="flex items-center gap-2 py-4">
        <Button variant="primary" disabled={!f.issuer || !f.clientId || (!s?.hasSecret && !f.clientSecret)} onClick={save}>保存配置</Button>
        <Button disabled={!f.issuer} onClick={test}><ShieldCheck size={13} />测试连接</Button>
        <Msg m={msg} />
      </div>
    </Block>
  )
}

/* ---------------- 项目 ---------------- */

function Projects({ b }: { b: OrgBundle }) {
  const { org, role } = b
  const q = useQuery({ queryKey: ['org-projects', org.id], queryFn: () => api<{ projects: OrgProject[] }>(`/api/orgs/${org.id}/projects`).then((r) => r.projects) })
  const qc = useQueryClient()
  const nav = useNavigate()
  const join = async (id: string) => {
    await api(`/api/projects/${id}/join`, {})
    await qc.invalidateQueries({ queryKey: ['org-projects', org.id] })
    await qc.invalidateQueries({ queryKey: ['projects'] })
    nav(`/p/${id}/pool`)
  }
  const setVis = async (id: string, visibility: string) => {
    await api(`/api/projects/${id}/visibility`, { visibility }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['org-projects', org.id] })
  }
  const list = q.data ?? []
  return (
    <SettingsPage wide title="项目" desc={isAdmin(role) ? '组织管理员可以看到并进入组织内所有项目' : '你参与的项目，以及组织内公开、可自行加入的项目'}>
      <div className="overflow-hidden rounded-[12px] border border-line">
        {list.map((p) => (
          <div key={p.id} className="flex items-center gap-3 border-b border-line2 px-4 py-2.5 last:border-0">
            <span className="grid size-7 place-items-center rounded-[8px] text-[11px] font-bold text-white" style={{ background: p.color }}>{p.abbr}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[13px] font-medium">{p.name}{p.archivedAt && <Pill>已归档</Pill>}</div>
              <div className="truncate text-[11.5px] text-tx3">{p.members} 位成员{p.description ? ` · ${p.description}` : ''}</div>
            </div>
            {isAdmin(role) ? (
              <Select className="h-7 w-[120px] text-[12.5px]" value={p.visibility} onChange={(e) => setVis(p.id, e.target.value)}><option value="org">组织内公开</option><option value="private">私有</option></Select>
            ) : <Pill>{p.visibility === 'org' ? '组织内公开' : '私有'}</Pill>}
            {p.joined || isAdmin(role) ? <Button size="sm" variant="ghost" disabled={Boolean(p.archivedAt)} onClick={() => nav(`/p/${p.id}/pool`)}>打开</Button> : <Button size="sm" onClick={() => join(p.id)}>加入</Button>}
          </div>
        ))}
        {!list.length && <div className="px-4 py-8 text-center text-[12.5px] text-tx3">组织内还没有项目</div>}
      </div>
    </SettingsPage>
  )
}

/* ---------------- 审计日志 ---------------- */

const ACTION_GROUPS: [string, string[]][] = [
  ['成员与邀请', ['member.joined', 'member.role_changed', 'member.removed', 'member.left', 'invite.created', 'invite.revoked', 'invite.accepted']],
  ['组织设置', ['org.created', 'org.updated', 'org.ownership_transferred', 'domain.added', 'domain.verified', 'domain.updated', 'domain.removed', 'sso.updated']],
  ['项目', ['project.created', 'project.joined', 'project.visibility_changed']],
]

function Audit({ b }: { b: OrgBundle }) {
  const { org } = b
  const [action, setAction] = useState('')
  const [actor, setActor] = useState('')
  const members = useQuery({ queryKey: ['org-members', org.id], queryFn: () => api<{ members: Member[] }>(`/api/orgs/${org.id}/members`).then((r) => r.members) })
  const qs = (extra: string) => `?limit=50${action ? `&action=${action}` : ''}${actor ? `&actor=${actor}` : ''}${extra}`
  const q = useInfiniteQuery({
    queryKey: ['org-audit', org.id, action, actor],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api<{ items: AuditEntryDTO[]; next: number | null }>(`/api/orgs/${org.id}/audit${qs(pageParam ? `&before=${pageParam}` : '')}`),
    getNextPageParam: (l) => (l.items.length === 50 ? l.next : undefined),
  })
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const detail = (a: AuditEntryDTO) => {
    const d = a.data as Record<string, unknown> | null
    if (!d) return ''
    if (a.action === 'member.role_changed') return `${ORG_ROLE_LABEL[d.from as OrgRole]} → ${ORG_ROLE_LABEL[d.to as OrgRole]}`
    if (a.action === 'member.joined') return `${({ invite: '邀请', domain: '域名', sso: 'SSO', create: '创建' } as Record<string, string>)[d.via as string] ?? d.via} · ${ORG_ROLE_LABEL[d.role as OrgRole] ?? ''}`
    if (a.action === 'invite.created') return ORG_ROLE_LABEL[d.role as OrgRole] ?? ''
    return Object.entries(d).filter(([, v]) => typeof v !== 'object').map(([k, v]) => `${k}=${String(v)}`).join(' ')
  }
  return (
    <SettingsPage wide title="审计日志" desc="记录组织内成员、权限、安全配置与项目的变更；保留全部历史，可导出 CSV 用于合规审查" actions={<a href={`/api/orgs/${org.id}/audit.csv${qs('')}`}><Button><Download size={13} />导出 CSV</Button></a>}>
      <div className="mb-3 flex gap-2">
        <Select className="h-8 w-[180px]" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">全部操作</option>
          {ACTION_GROUPS.map(([g, acts]) => <optgroup key={g} label={g}>{acts.map((a) => <option key={a} value={a}>{AUDIT_ACTION_LABEL[a]}</option>)}</optgroup>)}
        </Select>
        <Select className="h-8 w-[160px]" value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="">全部成员</option>
          {members.data?.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
        </Select>
      </div>
      <div className="overflow-hidden rounded-[12px] border border-line">
        <div className="grid grid-cols-[140px_110px_120px_minmax(0,1fr)_120px] gap-3 border-b border-line bg-soft px-4 py-2 text-[11.5px] text-tx3"><span>时间</span><span>操作人</span><span>操作</span><span>对象与详情</span><span>IP</span></div>
        {items.map((a) => (
          <div key={a.id} className="grid grid-cols-[140px_110px_120px_minmax(0,1fr)_120px] items-center gap-3 border-b border-line2 px-4 py-2 text-[12.5px] last:border-0">
            <span className="text-tx3">{fmtDate(a.createdAt)}</span>
            <span className="truncate">{a.actor.name}</span>
            <span>{AUDIT_ACTION_LABEL[a.action] ?? a.action}</span>
            <span className="min-w-0 truncate text-tx2" title={JSON.stringify(a.data)}>{a.targetName ?? a.target ?? ''}{detail(a) && <span className="ml-2 text-tx3">{detail(a)}</span>}</span>
            <span className="truncate font-mono text-[11.5px] text-tx3">{a.ip ?? '—'}</span>
          </div>
        ))}
        {q.isLoading && <div className="grid place-items-center py-8"><Spinner /></div>}
        {!q.isLoading && !items.length && <div className="px-4 py-8 text-center text-[12.5px] text-tx3">没有符合条件的记录</div>}
      </div>
      {q.hasNextPage && <div className="mt-3 text-center"><Button size="sm" variant="ghost" onClick={() => q.fetchNextPage()}>{q.isFetchingNextPage ? '加载中…' : '加载更多'}</Button></div>}
    </SettingsPage>
  )
}
