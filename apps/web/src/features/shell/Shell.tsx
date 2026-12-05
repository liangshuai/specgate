import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Activity, UserCog, BookOpen, CalendarRange, FileClock, GitBranch, Inbox, LayoutGrid, LogOut, Moon, Plus, Settings, Sun, Users } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { NewChannelDialog } from '../channel/ChannelPage'
import { REQ_STATUS_LABEL, type DomainEvent, type MessageDTO, type ProposalDTO } from '@specgate/shared'
import { Avatar, Button, cn, Field, Input, Modal, Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { usePool, useProject, useProjects, useSession, useAppendMessage } from '../../lib/queries'
import { realtime, useRealtimeEvent, useTopic } from '../../lib/realtime'
import type { ReqDetail } from '../../lib/types'
import { applyTheme, useStreams, useUI } from '../../stores/ui'

export function HomeRedirect() {
  const s = useSession()
  const ps = useProjects()
  if (s.isLoading) return <Center><Spinner /></Center>
  if (!s.data?.user) return <Navigate to="/login" replace />
  if (ps.isLoading) return <Center><Spinner /></Center>
  const first = ps.data?.projects[0]
  return first ? <Navigate to={`/p/${first.id}/pool`} replace /> : <NoProject />
}

const Center = ({ children }: { children: React.ReactNode }) => <div className="grid h-full place-items-center">{children}</div>

function NoProject() {
  const [open, setOpen] = useState(true)
  return (
    <Center>
      <Button variant="primary" onClick={() => setOpen(true)}>新建项目</Button>
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </Center>
  )
}

const COLORS = ['#1F2329', '#E0662E', '#2C8C6A', '#2F6FEB', '#C2410C', '#7C5C3B', '#D6453D', '#0E7490']

function NewProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [color, setColor] = useState(COLORS[3]!)
  const qc = useQueryClient()
  const nav = useNavigate()
  const create = async () => {
    if (!name.trim()) return
    const r = await api<{ project: { id: string } }>('/api/projects', { name, description: desc, color, withDefaultAgents: true })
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
      <div className="text-[12px] text-tx3">会自动添加默认智能体：Steve（产品）、James（开发）、Kent（测试）。</div>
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
  const { pid = '' } = useParams()
  const s = useSession()
  const nav = useNavigate()
  useEffect(() => {
    const h = () => nav('/login')
    window.addEventListener('sg:unauthorized', h)
    return () => window.removeEventListener('sg:unauthorized', h)
  }, [nav])
  if (s.isLoading) return <Center><Spinner /></Center>
  if (!s.data?.user) return <Navigate to="/login" replace />
  return (
    <div className="grid h-full grid-cols-[58px_232px_1fr]">
      <RealtimeBridge pid={pid} userId={s.data.user.id} />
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
  const [open, setOpen] = useState(false)
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const dark = document.documentElement.classList.contains('dark')
  return (
    <nav className="flex flex-col items-center gap-2 bg-rail py-3">
      {ps.data?.projects.map((p) => (
        <NavLink key={p.id} to={`/p/${p.id}/pool`} title={p.name} className={cn('relative grid size-9 place-items-center rounded-[10px] text-[13px] font-bold text-white transition-[border-radius] hover:rounded-[13px]', p.id === pid && 'before:absolute before:-left-[11px] before:inset-y-2 before:w-[3px] before:rounded-r before:bg-tx')} style={{ background: p.color }}>
          {p.abbr}
        </NavLink>
      ))}
      <button title="新建项目" onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-[10px] border border-dashed border-tx3 text-tx3 opacity-70 hover:text-tx hover:opacity-100">
        <Plus size={14} />
      </button>
      <span className="flex-1" />
      {pid && (
        <NavLink to={`/p/${pid}/settings`} title="项目设置" className={({ isActive }) => cn('grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx', isActive && 'bg-side-sel text-tx')}>
          <Settings size={16} />
        </NavLink>
      )}
      <NavLink to="/settings" title="个人与全局设置" className={({ isActive }) => cn('grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx', isActive && 'bg-side-sel text-tx')}>
        <UserCog size={16} />
      </NavLink>
      <button title="切换主题" onClick={() => { const t = dark ? 'light' : 'dark'; setTheme(t); applyTheme(t) }} className="grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx">
        {dark ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <span className="hidden">{theme}</span>
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </nav>
  )
}

const ACTIVE = new Set(['drafting', 'discussing', 'ready', 'implementing', 'accepting'])
const dotColor: Record<string, string> = { discussing: 'bg-[#E39A2D]', drafting: 'bg-tx3', ready: 'bg-ok', implementing: 'bg-blue', accepting: 'bg-ok' }

function Sidebar({ pid }: { pid: string }) {
  const p = useProject(pid)
  const pool = usePool(pid)
  const ps = useProjects()
  const s = useSession()
  const qc = useQueryClient()
  const nav = useNavigate()
  const active = pool.data?.requirements.filter((r) => ACTIVE.has(r.status)) ?? []
  const [newCh, setNewCh] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const chans = p.data?.channels ?? []
  const activeIt = p.data?.iterations.find((i) => i.status === 'active')
  const runs = useQuery({ queryKey: ['runs', pid, 'active-count'], queryFn: () => api<{ runs: unknown[] }>(`/api/projects/${pid}/runs?status=active`).then((r) => r.runs.length), refetchInterval: 15_000 })
  const item = 'flex h-[31px] items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-tx2 hover:bg-side-hover hover:text-tx'
  const on = ({ isActive }: { isActive: boolean }) => cn(item, isActive && 'bg-side-sel font-medium text-tx')
  const logout = async () => {
    await api('/api/auth/logout', {})
    realtime.stop()
    qc.clear()
    nav('/login')
  }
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
      <div className="mt-auto flex items-center gap-2.5 rounded-[10px] px-2.5 py-2">
        <NavLink to="/settings" title="个人与全局设置"><Avatar text={s.data?.user?.initials ?? ''} online /></NavLink>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-tight">{s.data?.user?.name}</div>
          <div className="truncate text-[11.5px] text-tx3">{s.data?.user?.email}</div>
        </div>
        <NavLink to="/settings" title="设置" className="grid size-7 place-items-center rounded-md text-tx3 hover:bg-side-hover hover:text-tx"><Settings size={14} /></NavLink>
        <button title="退出登录" onClick={logout} className="grid size-7 place-items-center rounded-md text-tx3 hover:bg-side-hover hover:text-tx">
          <LogOut size={14} />
        </button>
      </div>
    </aside>
  )
}
