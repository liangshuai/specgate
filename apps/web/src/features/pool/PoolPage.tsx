import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Plus, Search, Sparkles } from 'lucide-react'
import { FeatureDrawer } from './FeatureDrawer'
import { REQ_STATUS_LABEL, type FeatureDTO, type Level, type Priority, type RequirementDTO } from '@specgate/shared'
import { Avatar, Button, cn, Field, Input, Modal, Pill, Select, Textarea, type PillTone } from '@specgate/ui'
import { api } from '../../lib/api'
import { usePool, useProject } from '../../lib/queries'
import { ReqMenu } from '../space/ReqPanels'
import type { IterationDTO } from '@specgate/shared'

const SEGS: { key: string; label: string; match: (s: RequirementDTO['status']) => boolean }[] = [
  { key: 'all', label: '全部', match: () => true },
  { key: 'backlog', label: '待规划', match: (s) => s === 'backlog' },
  { key: 'discussing', label: '讨论中', match: (s) => s === 'drafting' || s === 'discussing' || s === 'ready' },
  { key: 'implementing', label: 'AI 实现中', match: (s) => s === 'implementing' },
  { key: 'accepting', label: '待验收', match: (s) => s === 'accepting' },
  { key: 'done', label: '已完成', match: (s) => s === 'done' },
  { key: 'cancelled', label: '已关闭', match: (s) => s === 'cancelled' },
]

const TONES: Record<string, PillTone> = { discussing: 'warn', drafting: 'gray', ready: 'ok', implementing: 'blue', accepting: 'ok' }
export const statusTone = (s: RequirementDTO['status']): PillTone => TONES[s] ?? 'gray'

export function PoolPage() {
  const { pid = '' } = useParams()
  const pool = usePool(pid)
  const proj = useProject(pid)
  const [sp, setSp] = useSearchParams()
  const seg = sp.get('status') ?? 'all'
  const group = sp.get('group') ?? 'feature'
  const q = sp.get('q') ?? ''
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [newReq, setNewReq] = useState<{ open: boolean; featureId: string | null }>({ open: false, featureId: null })
  const [newFeat, setNewFeat] = useState(false)
  const [starting, setStarting] = useState<RequirementDTO | null>(null)
  const [featOpen, setFeatOpen] = useState<string | null>(null)
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp)
    if (v && v !== 'all' && !(k === 'group' && v === 'feature')) n.set(k, v)
    else n.delete(k)
    setSp(n, { replace: true })
  }
  const reqs = pool.data?.requirements ?? []
  const features = pool.data?.features ?? []
  const segDef = SEGS.find((s) => s.key === seg) ?? SEGS[0]!
  const iter = sp.get('iter') ?? ''
  const its = proj.data?.iterations ?? []
  const itName = (id: string | null) => its.find((i) => i.id === id)?.name ?? null
  const list = reqs.filter((r) => (seg === 'all' ? r.status !== 'cancelled' : segDef.match(r.status)) && (!iter || (iter === 'none' ? !r.iteration : r.iteration === iter)) && (!q || `REQ-${r.number} ${r.title}`.toLowerCase().includes(q.toLowerCase())))
  const canWrite = proj.data?.me.perm !== 'readonly'
  const hl = Number(sp.get('highlight') ?? 0)

  const groups = useMemo(() => {
    if (group === 'iter') {
      const gs = its.map((it) => ({ key: it.id, feature: null as FeatureDTO | null, iteration: it as IterationDTO | null, title: it.name, rows: list.filter((r) => r.iteration === it.id) }))
      const loose = list.filter((r) => !r.iteration || !its.some((i) => i.id === r.iteration))
      gs.push({ key: 'none', feature: null, iteration: null, title: '未排期', rows: loose })
      return gs.filter((g) => g.rows.length || g.iteration?.status === 'active')
    }
    const gs = features.filter((f) => f.status !== 'closed' || seg !== 'all').map((f) => ({ key: f.id, feature: f as FeatureDTO | null, iteration: null as IterationDTO | null, title: f.name, rows: list.filter((r) => r.featureId === f.id) }))
    const loose = list.filter((r) => !r.featureId)
    if (loose.length) gs.push({ key: 'none', feature: null, iteration: null, title: '未归属特性', rows: loose })
    return q || seg !== 'all' ? gs.filter((g) => g.rows.length) : gs
  }, [list, features, group, q, seg, its])

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line pl-[22px] pr-3.5">
        <div className="text-[15px] font-semibold">需求池</div>
        <div className="min-w-0 flex-1 truncate text-[12px] text-tx3">特性 → 需求。开启讨论后进入需求空间，三方签核后交给智能体实现。</div>
        {canWrite && (
          <>
            <Button onClick={() => setNewFeat(true)}><Plus size={13} />新建特性</Button>
            <Button variant="primary" onClick={() => setNewReq({ open: true, featureId: null })}><Plus size={13} />新建需求</Button>
          </>
        )}
      </header>
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line2 px-[22px] py-2.5">
        {SEGS.map((s) => (
          <button key={s.key} onClick={() => set('status', s.key)} className={cn('inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] text-tx2 hover:bg-hover', seg === s.key && 'bg-sel font-medium text-tx')}>
            {s.label} <i className="not-italic text-[11px] text-tx3">{reqs.filter((r) => s.match(r.status)).length}</i>
          </button>
        ))}
        <span className="flex-1" />
        <select value={iter} onChange={(e) => set('iter', e.target.value)} className="h-7 rounded-[7px] border border-line bg-panel px-2 text-[12.5px] text-tx2 outline-none">
          <option value="">全部迭代</option>
          {its.map((i) => <option key={i.id} value={i.id}>{i.name}{i.status === 'active' ? '（进行中）' : i.status === 'closed' ? '（已结束）' : ''}</option>)}
          <option value="none">未排期</option>
        </select>
        <div className="inline-flex gap-0.5 rounded-[7px] border border-line p-0.5">
          {[['feature', '按特性'], ['iter', '按迭代']].map(([k, l]) => (
            <button key={k} onClick={() => set('group', k!)} className={cn('h-[22px] rounded-[5px] px-2.5 text-[12px] text-tx2', group === k && 'bg-sel font-medium text-tx')}>{l}</button>
          ))}
        </div>
        <label className="flex h-7 w-[190px] items-center gap-1.5 rounded-[7px] border border-line px-2.5 text-tx3">
          <Search size={13} />
          <input value={q} onChange={(e) => set('q', e.target.value)} placeholder="搜索标题或编号" className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
        </label>
      </div>
      <div className="scroll min-h-0 flex-1 overflow-auto px-2.5 pb-5">
        {!reqs.length && !features.length ? (
          <div className="py-20 text-center text-tx3">
            <div className="mb-1 text-[15px] font-medium text-tx">需求池还是空的</div>
            先建一个特性，或者直接新建需求
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-[1] [&>th]:border-b [&>th]:border-line [&>th]:bg-panel [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:text-[11.5px] [&>th]:font-medium [&>th]:text-tx3">
                <th className="w-[38%]">需求</th><th>优先级</th><th>分级</th><th>状态</th><th>负责人</th><th>规约就绪</th><th>迭代</th><th />
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g.key} g={g} pid={pid} itName={itName} hl={hl} isAdmin={proj.data?.me.perm === 'admin'} canWrite={canWrite} closed={closed.has(g.key)} toggle={() => setClosed((s) => { const n = new Set(s); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n })} members={proj.data?.members ?? []} onStart={setStarting} onOpenFeature={setFeatOpen} onAdd={canWrite ? (fid) => setNewReq({ open: true, featureId: fid }) : undefined} />
              ))}
            </tbody>
          </table>
        )}
      </div>
      <NewReqDialog pid={pid} features={features} iterations={its} state={newReq} onClose={() => setNewReq({ open: false, featureId: null })} />
      <NewFeatureDialog pid={pid} iterations={its} open={newFeat} onOpenChange={setNewFeat} />
      <StartDialog pid={pid} req={starting} onClose={() => setStarting(null)} />
      <FeatureDrawer pid={pid} feature={features.find((f) => f.id === featOpen) ?? null} reqs={reqs} canWrite={canWrite} onClose={() => setFeatOpen(null)} />
    </div>
  )
}

const FEAT_STATUS = { planning: '规划中', active: '进行中', done: '已完成', closed: '已关闭' } as const

function GroupRows({ g, pid, closed, toggle, members, onStart, onAdd, onOpenFeature, itName, hl, isAdmin, canWrite }: {
  g: { key: string; feature: FeatureDTO | null; iteration: IterationDTO | null; title: string; rows: RequirementDTO[] }
  pid: string
  itName: (id: string | null) => string | null
  hl: number
  isAdmin: boolean
  canWrite: boolean
  closed: boolean
  toggle: () => void
  members: { userId: string; initials: string; name: string }[]
  onStart: (r: RequirementDTO) => void
  onAdd?: ((featureId: string | null) => void) | undefined
  onOpenFeature: (fid: string) => void
}) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const setFeatStatus = async (status: string) => {
    await api(`/api/projects/${pid}/features/${g.feature!.id}`, { status }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['pool', pid] })
  }
  const done = g.rows.filter((r) => r.status === 'done').length
  return (
    <>
      <tr>
        <td colSpan={8} className="border-b border-line bg-soft px-3 py-1.5">
          <div className="flex items-center gap-2">
            <button onClick={toggle} className={cn('grid size-[18px] place-items-center rounded text-tx3 transition', closed && '-rotate-90')}><ChevronDown size={12} /></button>
            {g.feature && <span className="font-mono text-[11px] text-tx3">F{g.feature.number}</span>}
            {g.feature ? <button onClick={() => onOpenFeature(g.feature!.id)} className="text-[13px] font-semibold hover:underline">{g.title}</button> : <span className="text-[13px] font-semibold">{g.title}</span>}
            {g.feature && (
              <select disabled={!canWrite} value={g.feature.status} onClick={(e) => e.stopPropagation()} onChange={(e) => setFeatStatus(e.target.value)} className={cn('h-5 rounded-[5px] px-1 text-[11px] font-medium outline-none', g.feature.status === 'active' ? 'bg-bluebg text-blue' : g.feature.status === 'done' ? 'bg-okbg text-ok' : 'bg-chip text-tx2')}>
                {Object.entries(FEAT_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            )}
            {g.iteration && <span className="text-[11.5px] text-tx3">{g.iteration.startDate ? `${g.iteration.startDate} → ${g.iteration.endDate ?? '?'}` : ''}{g.iteration.status === 'active' && ' · 进行中'}</span>}
            {g.feature && <span className="truncate text-[11.5px] text-tx3">{g.feature.goal}</span>}
            <span className="shrink-0 text-[11.5px] text-tx3">· {g.rows.length} 个需求{done ? `，完成 ${done}` : ''}</span>
            {g.feature && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onOpenFeature(g.feature!.id)}><Sparkles size={12} />详情与 AI 拆分</Button>}
            {onAdd && g.key !== 'none' && g.feature && (
              <Button variant="ghost" size="sm" onClick={() => onAdd(g.feature!.id)}><Plus size={12} />需求</Button>
            )}
          </div>
        </td>
      </tr>
      {!closed &&
        g.rows.map((r) => {
          const owner = members.find((m) => m.userId === r.ownerId)
          const open = () => (r.status === 'backlog' ? onStart(r) : nav(`/p/${pid}/r/${r.number}`))
          return (
            <tr key={r.id} onClick={open} data-hl={hl === r.number ? '' : undefined} className="cursor-pointer data-[hl]:[&>td]:bg-hl [&>td]:border-b [&>td]:border-line2 [&>td]:px-3 [&>td]:py-2 [&>td]:text-[13px] hover:[&>td]:bg-soft">
              <td className="!pl-[34px]">
                <div className="font-mono text-[11px] text-tx3">REQ-{r.number}</div>
                <div className={cn('font-medium', r.status === 'done' && 'text-tx2', r.status === 'cancelled' && 'text-tx3 line-through')}>{r.title}</div>
                {r.source && <div className="text-[11px] text-tx3">来源 {r.source}</div>}
              </td>
              <td><span className={cn('text-[12px] font-semibold', r.priority === 'P0' ? 'text-err' : r.priority === 'P1' ? 'text-warn' : 'text-tx3')}>{r.priority}</span></td>
              <td><span className={cn('inline-grid h-[18px] w-[22px] place-items-center rounded-[5px] text-[10.5px] font-bold', r.level === 'L3' ? 'bg-inv text-invtx' : 'bg-chip text-tx2')}>{r.level}</span></td>
              <td><Pill tone={statusTone(r.status)}>{REQ_STATUS_LABEL[r.status]}</Pill></td>
              <td>{owner ? <Avatar text={owner.initials} size={20} /> : <span className="text-tx3">—</span>}</td>
              <td>
                {r.gate ? (
                  <div className="flex items-center gap-2 text-[11.5px] text-tx3">
                    <div className="h-1 w-[60px] overflow-hidden rounded bg-chip"><i className={cn('block h-full rounded', r.gate.passed ? 'bg-ok' : 'bg-tx2')} style={{ width: `${(r.gate.ready / Math.max(1, r.gate.total)) * 100}%` }} /></div>
                    {r.gate.ready} / {r.gate.total}
                  </div>
                ) : (
                  <span className="text-[11.5px] text-tx3">未开始</span>
                )}
              </td>
              <td>{itName(r.iteration) ?? <span className="text-tx3">—</span>}</td>
              <td className="text-right" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-end gap-1">
                  {r.status !== 'cancelled' && <Button size="sm" onClick={open}>{r.status === 'backlog' ? '开启讨论' : '进入空间'}</Button>}
                  <ReqMenu pid={pid} req={r} isAdmin={isAdmin} canWrite={canWrite} />
                </div>
              </td>
            </tr>
          )
        })}
    </>
  )
}

function StartDialog({ pid, req, onClose }: { pid: string; req: RequirementDTO | null; onClose: () => void }) {
  const nav = useNavigate()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async () => {
    if (!req) return
    setBusy(true)
    try {
      await api(`/api/projects/${pid}/reqs/${req.number}/start`, {})
      await qc.invalidateQueries({ queryKey: ['pool', pid] })
      onClose()
      nav(`/p/${pid}/r/${req.number}`)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={Boolean(req)} onOpenChange={(v) => !v && onClose()} title="开启讨论" footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={go} disabled={busy}>开启讨论</Button></>}>
      <div className="text-[13px] leading-loose">
        将为 <b>REQ-{req?.number} {req?.title}</b> 创建需求空间：<br />· 邀请 Steve 按规约模板起草需求规格<br />· 状态从“待规划”变为“起草中”
      </div>
      {err && <div className="mt-2 text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}

function NewReqDialog({ pid, features, iterations, state, onClose }: { pid: string; features: FeatureDTO[]; iterations: IterationDTO[]; state: { open: boolean; featureId: string | null }; onClose: () => void }) {
  const [iteration, setIteration] = useState<string | null>(null)
  const itv = iteration ?? iterations.find((i) => i.status === 'active')?.id ?? ''
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [featureId, setFeatureId] = useState<string>('')
  const [priority, setPriority] = useState<Priority>('P1')
  const [level, setLevel] = useState<Level>('L2')
  const [start, setStart] = useState(true)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const fid = featureId || state.featureId || ''
  const submit = async () => {
    if (!title.trim()) return
    setBusy(true)
    try {
      const r = await api<{ requirement: RequirementDTO }>(`/api/projects/${pid}/reqs`, { title, description: desc, featureId: fid || null, priority, level, iteration: itv || null, startDiscussion: start })
      await qc.invalidateQueries({ queryKey: ['pool', pid] })
      onClose()
      setTitle('')
      setDesc('')
      if (start) nav(`/p/${pid}/r/${r.requirement.number}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={state.open} onOpenChange={(v) => !v && onClose()} title="新建需求" footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" onClick={submit} disabled={busy || !title.trim()}>创建</Button></>}>
      <Field label="标题" required><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="一句话说明要做什么" autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="所属特性">
          <Select value={fid} onChange={(e) => setFeatureId(e.target.value)}>
            <option value="">不归属特性</option>
            {features.map((f) => <option key={f.id} value={f.id}>F{f.number} {f.name}</option>)}
          </Select>
        </Field>
        <Field label="优先级">
          <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}><option>P0</option><option>P1</option><option>P2</option></Select>
        </Field>
      </div>
      <Field label="描述" hint="开启讨论后，Steve 会根据描述起草需求规格；每句话会被整理为一条候选规则">
        <Textarea rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="背景、目标用户、已知约束。可以粘贴会议纪要片段" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="分级" hint="决定门禁要求">
          <Select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
            <option value="L1">L1 全自动</option><option value="L2">L2 规约驱动</option><option value="L3">L3 人工主导</option>
          </Select>
        </Field>
        <Field label="迭代" hint="在「迭代」页维护">
          <Select value={itv} onChange={(e) => setIteration(e.target.value)}>
            <option value="">未排期</option>
            {iterations.filter((i) => i.status !== 'closed').map((i) => <option key={i.id} value={i.id}>{i.name}{i.status === 'active' ? '（进行中）' : ''}</option>)}
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-[12.5px] text-tx2"><input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} />创建后立即开启讨论</label>
    </Modal>
  )
}

function NewFeatureDialog({ pid, iterations, open, onOpenChange }: { pid: string; iterations: IterationDTO[]; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [f, setF] = useState({ name: '', goal: '', scope: '', metric: '', iteration: '' })
  const qc = useQueryClient()
  const submit = async () => {
    if (!f.name.trim()) return
    await api(`/api/projects/${pid}/features`, { ...f, iteration: f.iteration || null })
    await qc.invalidateQueries({ queryKey: ['pool', pid] })
    setF({ name: '', goal: '', scope: '', metric: '', iteration: '' })
    onOpenChange(false)
  }
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="新建特性" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" onClick={submit}>创建</Button></>}>
      <Field label="名称" required><Input {...bind('name')} placeholder="例如：AI 二面辅助" autoFocus /></Field>
      <Field label="目标"><Input {...bind('goal')} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="范围"><Input {...bind('scope')} /></Field>
        <Field label="迭代">
          <Select value={f.iteration} onChange={(e) => setF({ ...f, iteration: e.target.value })}>
            <option value="">未排期</option>
            {iterations.filter((i) => i.status !== 'closed').map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="成功指标" hint="特性级验收依据"><Input {...bind('metric')} /></Field>
    </Modal>
  )
}
