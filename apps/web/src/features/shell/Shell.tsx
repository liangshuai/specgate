import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Activity, UserCog, BookOpen, Building2, CalendarRange, FileClock, GitBranch, Inbox, KeyRound, LayoutGrid, LogOut, Moon, Plus, Settings, ShieldCheck, Sun, Users } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { NewChannelDialog } from '../channel/ChannelPage'
import { ORG_ROLE_LABEL, REQ_STATUS_LABEL, type DomainEvent, type MessageDTO, type ProposalDTO } from '@specgate/shared'
import { Avatar, Button, cn, Field, Input, Modal, Spinner } from '@specgate/ui'
import { api, ApiError } from '../../lib/api'
import { RequireApp } from './Gate'
import { NotificationBell } from '../notifications/NotificationBell'
import { OrgMark } from '../common/Logo'
import { Popover } from '../common/Popover'
import { useCurrentOrg, usePool, useProject, useProjects, useSession, useAppendMessage } from '../../lib/queries'
import { realtime, useRealtimeEvent, useTopic } from '../../lib/realtime'
import type { ReqDetail } from '../../lib/types'
import { applyTheme, useStreams, useUI } from '../../stores/ui'

export function HomeRedirect() {
  return (
    <RequireApp>
      <HomeInner />
    </RequireApp>
  )
}

function HomeInner() {
  const ps = useProjects()
  if (ps.isLoading) return <Center><Spinner /></Center>
  const first = ps.data?.projects[0]
  return first ? <Navigate to={`/p/${first.id}/pool`} replace /> : <OrgHome />
}

const Center = ({ children }: { children: React.ReactNode }) => <div className="grid h-full place-items-center">{children}</div>

/** 当前组织下还没有参与的项目：可新建，或加入组织公开项目 */
function OrgHome() {
  const [open, setOpen] = useState(false)
  const ps = useProjects()
  const org = useCurrentOrg()
  const qc = useQueryClient()
  const nav = useNavigate()
  const join = async (id: string) => {
    await api(`/api/projects/${id}/join`, {})
    await qc.invalidateQueries({ queryKey: ['projects'] })
    nav(`/p/${id}/pool`)
  }
  return (
    <div className="grid h-full grid-cols-[58px_1fr]">
      <Rail pid="" />
      <main className="m-2 grid min-h-0 place-items-center overflow-auto rounded-[14px] border border-frame bg-panel shadow-panel">
        <div className="w-[440px] py-10">
          <div className="text-[18px] font-semibold">{org?.name ?? '组织'} 还没有你参与的项目</div>
          <div className="mt-1 text-[12.5px] text-tx3">项目是一组需求、规约资产与智能体的协作空间。</div>
          <div className="mt-5 flex gap-2">
            {org?.role !== 'guest' && <Button variant="primary" onClick={() => setOpen(true)}><Plus size={13} />新建项目</Button>}
            {(org?.role === 'owner' || org?.role === 'admin') && <Button onClick={() => nav(`/org/${org.id}/invites`)}>邀请同事</Button>}
          </div>
          {org?.role === 'guest' && <div className="mt-5 rounded-lg bg-soft px-3 py-2.5 text-[12.5px] text-tx2">你是该组织的访客，只能访问被邀请加入的项目。</div>}
          {Boolean(ps.data?.joinable.length) && (
            <div className="mt-8">
              <div className="mb-2 text-[12px] font-medium text-tx3">组织内公开的项目</div>
              <div className="overflow-hidden rounded-[10px] border border-line">
                {ps.data!.joinable.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 border-b border-line2 px-3 py-2.5 last:border-0">
                    <span className="grid size-7 place-items-center rounded-[8px] text-[11px] font-bold text-white" style={{ background: p.color }}>{p.abbr}</span>
                    <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{p.name}</div><div className="truncate text-[11.5px] text-tx3">{p.description || '—'}</div></div>
                    <Button size="sm" onClick={() => join(p.id)}>加入</Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </div>
  )
}

const COLORS = ['#1F2329', '#E0662E', '#2C8C6A', '#2F6FEB', '#C2410C', '#7C5C3B', '#D6453D', '#0E7490']

function NewProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [color, setColor] = useState(COLORS[3]!)
  const [visibility, setVisibility] = useState<'org' | 'private'>('org')
  const [err, setErr] = useState('')
  const org = useCurrentOrg()
  const qc = useQueryClient()
  const nav = useNavigate()
  const create = async () => {
    if (!name.trim()) return
    setErr('')
    const r = await api<{ project: { id: string } }>('/api/projects', { name, description: desc, color, visibility, withDefaultAgents: true }).catch((e: Error) => (setErr(e.message), null))
    if (!r) return
    await qc.invalidateQueries({ queryKey: ['projects'] })
    onOpenChange(false)
    nav(`/p/${r.project.id}/pool`)
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="新建项目" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" onClick={create}>创建项目</Button></>}>
      <Field label="项目名称" required><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：招聘小程序" autoFocus /></Field>
      <Field label="简介"><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <Field label="颜色">
        <div className="flex gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} className={cn('size-6 rounded-[7px] ring-offset-2 ring-offset-panel', c === color && 'ring-2 ring-tx')} style={{ background: c }} />
          ))}
        </div>
      </Field>
      <Field label="可见性">
        <div className="grid grid-cols-2 gap-2">
          {([['org', '组织内公开', `${org?.name ?? '组织'}成员可以查看并加入`], ['private', '私有', '仅受邀成员可见']] as const).map(([k, t, d]) => (
            <button key={k} type="button" onClick={() => setVisibility(k)} className={cn('rounded-[9px] border px-3 py-2 text-left', visibility === k ? 'border-brand bg-brandbg/50' : 'border-line hover:border-tx3')}>
              <div className="text-[12.5px] font-medium">{t}</div>
              <div className="text-[11.5px] text-tx3">{d}</div>
            </button>
          ))}
        </div>
      </Field>
      <div className="text-[12px] text-tx3">会自动添加默认智能体：Steve（产品）、James（开发）、Kent（测试）。</div>
      {err && <div className="mt-2 text-[12px] text-err">{err}</div>}
    </Modal>
  )
}

/** 把 /ws 事件映射到 Query 缓存 */
function RealtimeBridge({ pid, userId }: { pid: string; userId: string }) {
  const qc = useQueryClient()
  const append = useAppendMessage()
  const streams = useStreams()
  useTopic(`project:${pid}`)
  useTopic(`user:${userId}`)
  useEffect(() => {
    realtime.start()
    return realtime.onResync(() => void qc.invalidateQueries())
  }, [qc])

  const patchReq = (reqId: string, fn: (d: ReqDetail) => ReqDetail) =>
    qc.setQueriesData<ReqDetail>({ queryKey: ['req', pid] }, (old) => (old && old.requirement.id === reqId ? fn(old) : old))
  const upsertProposal = (p: ProposalDTO) =>
    patchReq(p.reqId, (d) => ({ ...d, proposals: d.proposals.some((x) => x.id === p.id) ? d.proposals.map((x) => (x.id === p.id ? p : x)) : [...d.proposals, p] }))

  useRealtimeEvent(
    (e: DomainEvent) => {
      switch (e.type) {
        case 'req.updated':
          void qc.invalidateQueries({ queryKey: ['pool', pid] })
          patchReq(e.req.id, (d) => ({ ...d, requirement: e.req }))
          break
        case 'gate.updated':
          patchReq(e.reqId, (d) => ({ ...d, requirement: { ...d.requirement, gate: e.gate } }))
          break
        case 'message.created': {
          const m: MessageDTO = e.message
          append(m.reqId ? ['msgs', m.reqId] : ['chan', m.channelId], m)
          if (m.authorKind === 'agent') streams.done(m.id)
          break
        }
        case 'proposal.created':
        case 'proposal.updated':
          upsertProposal(e.proposal)
          break
        case 'agent.delta':
          streams.push(e.topic, e.messageId, e.agentId, e.delta)
          break
        case 'agent.tool':
          if (!e.topic.startsWith('project:')) streams.setTool(e.agentId, e.phase === 'start' ? { topic: e.topic, tool: e.tool } : null)
          void qc.invalidateQueries({ queryKey: ['runs', pid] })
          break
        case 'agent.run.started':
          void qc.invalidateQueries({ queryKey: ['runs', pid] })
          break
        case 'agent.run.finished':
          streams.setTool(e.run.agentId, null)
          void qc.invalidateQueries({ queryKey: ['runs', pid] })
          break
        case 'channels.changed':
          void qc.invalidateQueries({ queryKey: ['project', pid] })
          break
        case 'repos.changed':
          void qc.invalidateQueries({ queryKey: ['repos', pid] })
          break
        case 'inbox.changed':
          qc.setQueryData<{ projects: unknown[]; inbox: number }>(['projects'], (o) => (o ? { ...o, inbox: e.count } : o))
          void qc.invalidateQueries({ queryKey: ['inbox', pid] })
          break
      }
    },
    [pid],
  )
  return null
}

export function Shell() {
  return (
    <RequireApp>
      <ShellInner />
    </RequireApp>
  )
}

function ShellInner() {
  const { pid = '' } = useParams()
  const s = useSession()
  const p = useProject(pid)
  const blocked = p.error instanceof ApiError ? p.error : null
  if (blocked && (blocked.status === 404 || blocked.details?.reason === 'mfa_required'))
    return (
      <div className="grid h-full grid-cols-[58px_1fr]">
        <Rail pid="" />
        <main className="m-2 grid place-items-center rounded-[14px] border border-frame bg-panel shadow-panel">
          <div className="max-w-[380px] text-center">
            <div className="text-[15px] font-semibold">{blocked.status === 404 ? '项目不存在或你没有访问权限' : '需要开启两步验证'}</div>
            <div className="mt-1.5 text-[12.5px] leading-relaxed text-tx3">{blocked.status === 404 ? '项目可能已被删除、设为私有，或你已被移出。' : blocked.message}</div>
            <div className="mt-4 flex justify-center gap-2">
              {blocked.status !== 404 && <NavLink to="/settings/security"><Button variant="primary">去开启</Button></NavLink>}
              <NavLink to="/app"><Button>返回</Button></NavLink>
            </div>
          </div>
        </main>
      </div>
    )
  return (
    <div className="grid h-full grid-cols-[58px_232px_1fr]">
      <RealtimeBridge pid={pid} userId={s.data!.user!.id} />
      <Rail pid={pid} />
      <Sidebar pid={pid} />
      <main className="relative m-2 ml-0 min-h-0 min-w-0 overflow-hidden rounded-[14px] border border-frame bg-panel shadow-panel">
        <Outlet />
      </main>
    </div>
  )
}

export function Rail({ pid }: { pid: string }) {
  const ps = useProjects()
  const s = useSession()
  const [open, setOpen] = useState(false)
  const setTheme = useUI((x) => x.setTheme)
  const dark = document.documentElement.classList.contains('dark')
  useEffect(() => realtime.start(), [])
  useTopic(s.data?.user ? `user:${s.data.user.id}` : null)
  const org = useCurrentOrg()
  const canCreate = org && org.role !== 'guest'
  return (
    <nav className="flex flex-col items-center gap-2 bg-rail py-3">
      <OrgSwitcher />
      <span className="mb-0.5 h-px w-6 bg-frame" />
      {ps.data?.projects.map((p) => (
        <NavLink key={p.id} to={`/p/${p.id}/pool`} title={p.name} className={cn('relative grid size-9 place-items-center rounded-[10px] text-[13px] font-bold text-white transition-[border-radius] hover:rounded-[13px]', p.id === pid && 'before:absolute before:-left-[11px] before:inset-y-2 before:w-[3px] before:rounded-r before:bg-tx')} style={{ background: p.color }}>
          {p.abbr}
        </NavLink>
      ))}
      {canCreate && (
        <button title="新建项目" onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-[10px] border border-dashed border-tx3 text-tx3 opacity-70 hover:text-tx hover:opacity-100">
          <Plus size={14} />
        </button>
      )}
      <span className="flex-1" />
      <NotificationBell />
      {pid && (
        <NavLink to={`/p/${pid}/settings`} title="项目设置" className={({ isActive }) => cn('grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx', isActive && 'bg-side-sel text-tx')}>
          <Settings size={16} />
        </NavLink>
      )}
      <button title="切换主题" onClick={() => { const t = dark ? 'light' : 'dark'; setTheme(t); applyTheme(t) }} className="grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx">
        {dark ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <UserMenu />
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </nav>
  )
}

/** 组织切换：当前组织标识 → 浮层列出所有组织、组织设置、新建组织 */
function OrgSwitcher() {
  const s = useSession()
  const org = useCurrentOrg()
  const [open, setOpen] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  if (!org) return null
  const go = async (id: string) => {
    setOpen(false)
    if (id === org.id) return
    await api(`/api/orgs/${id}/switch`, {})
    await qc.invalidateQueries()
    nav('/app')
  }
  const admin = org.role === 'owner' || org.role === 'admin'
  return (
    <>
      <button data-popover-trigger title={org.name} onClick={() => setOpen((v) => !v)} className="rounded-[10px] ring-offset-2 ring-offset-rail hover:ring-2 hover:ring-frame">
        <OrgMark name={org.name} color={org.logoColor} size={36} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="left-[62px] top-3 w-[264px] p-1.5">
        <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] text-tx3">组织</div>
        {s.data?.orgs.map((o) => (
          <button key={o.id} onClick={() => go(o.id)} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-hover', o.id === org.id && 'bg-sel')}>
            <OrgMark name={o.name} color={o.logoColor} size={24} />
            <span className="min-w-0 flex-1 truncate text-[13px]">{o.name}</span>
            <span className="text-[11px] text-tx3">{ORG_ROLE_LABEL[o.role]}</span>
          </button>
        ))}
        <div className="my-1 h-px bg-line2" />
        <button onClick={() => { setOpen(false); nav(`/org/${org.id}/${admin ? 'general' : 'members'}`) }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-tx2 hover:bg-hover hover:text-tx"><Building2 size={14} />{admin ? '组织设置' : '组织成员'}</button>
        <button onClick={() => { setOpen(false); nav('/onboarding') }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-tx2 hover:bg-hover hover:text-tx"><Plus size={14} />新建组织</button>
      </Popover>
    </>
  )
}

function UserMenu() {
  const s = useSession()
  const [open, setOpen] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const u = s.data?.user
  if (!u) return null
  const logout = async () => {
    await api('/api/auth/logout', {})
    realtime.stop()
    nav('/login', { replace: true })
    qc.clear()
  }
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-tx2 hover:bg-hover hover:text-tx'
  return (
    <>
      <button data-popover-trigger title={u.name} onClick={() => setOpen((v) => !v)} className="mt-1 rounded-full ring-offset-2 ring-offset-rail hover:ring-2 hover:ring-frame">
        <Avatar text={u.initials} size={30} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="bottom-3 left-[62px] w-[248px] p-1.5">
        <div className="px-2.5 py-2">
          <div className="text-[13px] font-semibold">{u.name}</div>
          <div className="truncate text-[11.5px] text-tx3">{u.email}</div>
        </div>
        <div className="my-1 h-px bg-line2" />
        <button className={item} onClick={() => { setOpen(false); nav('/settings/profile') }}><UserCog size={14} />账号设置</button>
        <button className={item} onClick={() => { setOpen(false); nav('/settings/security') }}><ShieldCheck size={14} />安全与登录</button>
        <button className={item} onClick={() => { setOpen(false); nav('/settings/tokens') }}><KeyRound size={14} />访问令牌</button>
        <div className="my-1 h-px bg-line2" />
        <button className={item} onClick={logout}><LogOut size={14} />退出登录</button>
      </Popover>
    </>
  )
}

const ACTIVE = new Set(['drafting', 'discussing', 'ready', 'implementing', 'accepting'])
const dotColor: Record<string, string> = { discussing: 'bg-[#E39A2D]', drafting: 'bg-tx3', ready: 'bg-ok', implementing: 'bg-blue', accepting: 'bg-ok' }

function Sidebar({ pid }: { pid: string }) {
  const p = useProject(pid)
  const pool = usePool(pid)
  const ps = useProjects()
  const s = useSession()
  const active = pool.data?.requirements.filter((r) => ACTIVE.has(r.status)) ?? []
  const [newCh, setNewCh] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const chans = p.data?.channels ?? []
  const activeIt = p.data?.iterations.find((i) => i.status === 'active')
  const runs = useQuery({ queryKey: ['runs', pid, 'active-count'], queryFn: () => api<{ runs: unknown[] }>(`/api/projects/${pid}/runs?status=active`).then((r) => r.runs.length), refetchInterval: 15_000 })
  const item = 'flex h-[31px] items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-tx2 hover:bg-side-hover hover:text-tx'
  const on = ({ isActive }: { isActive: boolean }) => cn(item, isActive && 'bg-side-sel font-medium text-tx')
  return (
    <aside className="flex min-h-0 flex-col bg-app px-2.5 py-3">
      <div className="mb-1.5 px-2 py-1">
        <div className="text-[14px] font-semibold">{p.data?.project.name ?? '…'}</div>
        <div className="text-[11.5px] text-tx3">
          {p.data ? `${p.data.project.description || '项目'} · ${p.data.members.length} 位成员 · ${p.data.agents.length} 个智能体` : ''}
        </div>
      </div>
      <NavLink to={`/p/${pid}/pool`} className={on}>
        <LayoutGrid size={15} />需求池<span className="ml-auto text-[11.5px] text-tx3">{pool.data?.requirements.length ?? ''}</span>
      </NavLink>
      <NavLink to={`/p/${pid}/inbox`} className={on}>
        <Inbox size={15} />待我处理
        {(ps.data?.inbox ?? 0) > 0 && <span className="ml-auto rounded-lg bg-err px-1.5 text-[10.5px] font-semibold leading-4 text-white">{ps.data?.inbox}</span>}
      </NavLink>
      <NavLink to={`/p/${pid}/iterations`} className={on}>
        <CalendarRange size={15} />迭代
        {activeIt && <span className="ml-auto truncate text-[11.5px] text-tx3">{activeIt.name}</span>}
      </NavLink>
      <div className="px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-tx3">规约资产</div>
      <NavLink to={`/p/${pid}/kb`} className={on}>
        <BookOpen size={15} />知识库
      </NavLink>
      <NavLink to={`/p/${pid}/specs`} className={on}>
        <FileClock size={15} />历史规约
      </NavLink>
      <NavLink to={`/p/${pid}/repos`} className={on}>
        <GitBranch size={15} />代码库
      </NavLink>
      <div className="px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-tx3">协作</div>
      <NavLink to={`/p/${pid}/team`} className={on}>
        <Users size={15} />团队与智能体
      </NavLink>
      <NavLink to={`/p/${pid}/agents`} className={on}>
        <Activity size={15} />智能体动态
        {(runs.data ?? 0) > 0 && <span className="ml-auto flex items-center gap-1 text-[11.5px] text-ok"><i className="size-1.5 animate-pulse rounded-full bg-ok" />{runs.data}</span>}
      </NavLink>
      <div className="px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-tx3">进行中的需求</div>
      <div className="scroll min-h-[60px] shrink overflow-y-auto">
        {active.length === 0 && <div className="px-2.5 py-1 text-[12px] text-tx3">暂无，去需求池开启讨论</div>}
        {active.map((r) => (
          <NavLink key={r.id} to={`/p/${pid}/r/${r.number}`} className={({ isActive }) => cn('mb-px block rounded-lg px-2.5 py-1.5 hover:bg-side-hover', isActive && 'bg-side-sel')}>
            <div className="flex items-center gap-1.5 text-[13px]">
              <span className="text-tx3">#</span>
              <span className="truncate">REQ-{r.number} {r.title}</span>
            </div>
            <div className="flex items-center gap-1.5 pl-3.5 text-[11.5px] text-tx3">
              <span className={cn('size-1.5 rounded-full', dotColor[r.status] ?? 'bg-tx3')} />
              {REQ_STATUS_LABEL[r.status]}
              {r.gate && !r.gate.passed && r.status !== 'implementing' && ` · 还差 ${r.gate.blocking} 项`}
            </div>
          </NavLink>
        ))}
      </div>
      <div className="group/ch flex items-center px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-tx3">
        频道
        {p.data?.me.perm !== 'readonly' && <button title="新建频道" onClick={() => setNewCh(true)} className="ml-auto grid size-5 place-items-center rounded text-tx3 opacity-0 hover:bg-side-hover hover:text-tx group-hover/ch:opacity-100"><Plus size={13} /></button>}
      </div>
      <div className="shrink-0">
        {chans.filter((c) => !c.archivedAt).map((c) => (
          <NavLink key={c.id} to={c.name === 'general' ? `/p/${pid}/c/general` : `/p/${pid}/c/${c.id}`} className={on}>
            <span className="w-[15px] text-center text-tx3">#</span><span className="truncate">{c.name}</span>
          </NavLink>
        ))}
        {chans.some((c) => c.archivedAt) && (
          <button onClick={() => setShowArchived((v) => !v)} className="px-2.5 py-1 text-[11.5px] text-tx3 hover:text-tx2">{showArchived ? '收起' : `已归档 ${chans.filter((c) => c.archivedAt).length} 个`}</button>
        )}
        {showArchived && chans.filter((c) => c.archivedAt).map((c) => (
          <NavLink key={c.id} to={`/p/${pid}/c/${c.id}`} className={on}>
            <span className="w-[15px] text-center text-tx3">#</span><span className="truncate text-tx3">{c.name}</span>
          </NavLink>
        ))}
      </div>
      <NewChannelDialog pid={pid} open={newCh} onOpenChange={setNewCh} />
      {s.data?.mfaRequired && (
        <NavLink to="/settings/security" className="mt-auto rounded-[10px] bg-brandbg px-3 py-2 text-[12px] leading-snug text-brandtx">组织要求开启两步验证，点此设置</NavLink>
      )}
    </aside>
  )
}
