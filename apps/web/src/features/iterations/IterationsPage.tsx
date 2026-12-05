import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarRange, Pencil, Play, Plus, Square, Trash2 } from 'lucide-react'
import { REQ_STATUS_LABEL, type IterationDTO, type RequirementDTO } from '@specgate/shared'
import { Button, cn, Field, Input, Modal, Pill, Select, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { usePool, useProject } from '../../lib/queries'
import { PageHeader } from '../common/Page'

const ST = { planned: ['计划中', 'gray'], active: ['进行中', 'blue'], closed: ['已结束', 'ok'] } as const
const GROUPS: [string, (s: RequirementDTO['status']) => boolean, string][] = [
  ['待规划', (s) => s === 'backlog', 'bg-tx3/35'],
  ['讨论中', (s) => ['drafting', 'discussing', 'ready'].includes(s), 'bg-warn'],
  ['实现中', (s) => s === 'implementing', 'bg-blue'],
  ['待验收', (s) => s === 'accepting', 'bg-ok/60'],
  ['已完成', (s) => s === 'done', 'bg-ok'],
]

/** 迭代：时间盒 + 目标；需求和特性只能选已有迭代，避免随意输入 */
export function IterationsPage() {
  const { pid = '' } = useParams()
  const proj = useProject(pid)
  const pool = usePool(pid)
  const [edit, setEdit] = useState<Partial<IterationDTO> | null>(null)
  const [del, setDel] = useState<IterationDTO | null>(null)
  const qc = useQueryClient()
  const canWrite = proj.data?.me.perm !== 'readonly'
  const isAdmin = proj.data?.me.perm === 'admin'
  const its = [...(proj.data?.iterations ?? [])].sort((a, b) => (a.status === 'active' ? -1 : b.status === 'active' ? 1 : (a.startDate ?? '9').localeCompare(b.startDate ?? '9')))
  const reqs = (pool.data?.requirements ?? []).filter((r) => r.status !== 'cancelled')
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['project', pid] }), qc.invalidateQueries({ queryKey: ['pool', pid] })])
  const setStatus = async (it: IterationDTO, status: IterationDTO['status']) => {
    await api(`/api/projects/${pid}/iterations/${it.id}`, { name: it.name, goal: it.goal, startDate: it.startDate, endDate: it.endDate, status }, 'PUT')
    await refresh()
  }
  const unplanned = reqs.filter((r) => !r.iteration).length
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="迭代" desc="迭代是带目标的时间盒。新建需求和特性时只能选择这里的迭代；同一时间只有一个进行中的迭代">
        {canWrite && <Button variant="primary" onClick={() => setEdit({})}><Plus size={13} />新建迭代</Button>}
      </PageHeader>
      <div className="scroll min-h-0 flex-1 overflow-auto px-7 py-5">
        <div className="grid max-w-[1100px] gap-3">
          {!its.length && <div className="rounded-[12px] border border-dashed border-frame py-14 text-center text-tx3"><CalendarRange className="mx-auto mb-2" size={22} />还没有迭代，先建一个时间盒</div>}
          {its.map((it) => {
            const rs = reqs.filter((r) => r.iteration === it.id)
            const fs = (pool.data?.features ?? []).filter((f) => f.iteration === it.id)
            const done = rs.filter((r) => r.status === 'done').length
            const days = it.endDate ? Math.ceil((new Date(it.endDate).getTime() - Date.now()) / 86400000) : null
            return (
              <div key={it.id} className={cn('rounded-[12px] border border-line p-4', it.status === 'active' && 'border-blue/40 shadow-[0_0_0_3px_var(--bluebg)]')}>
                <div className="flex items-center gap-2.5">
                  <span className="text-[15px] font-semibold">{it.name}</span>
                  <Pill tone={ST[it.status][1]}>{ST[it.status][0]}</Pill>
                  <span className="text-[12px] text-tx3">{it.startDate ?? '未定'} → {it.endDate ?? '未定'}{it.status === 'active' && days != null && (days >= 0 ? ` · 剩 ${days} 天` : ` · 已超期 ${-days} 天`)}</span>
                  <span className="flex-1" />
                  {canWrite && it.status === 'planned' && <Button size="sm" onClick={() => setStatus(it, 'active')}><Play size={12} />开始</Button>}
                  {canWrite && it.status === 'active' && <Button size="sm" onClick={() => confirm(`结束 ${it.name}？${rs.length - done ? `还有 ${rs.length - done} 个需求未完成，可以在需求菜单里移到下个迭代。` : ''}`) && setStatus(it, 'closed')}><Square size={11} />结束</Button>}
                  {canWrite && it.status === 'closed' && <Button size="sm" variant="ghost" onClick={() => setStatus(it, 'planned')}>重新打开</Button>}
                  {canWrite && <Button size="sm" variant="ghost" onClick={() => setEdit(it)}><Pencil size={12} /></Button>}
                  {isAdmin && <Button size="sm" variant="ghost" onClick={() => setDel(it)}><Trash2 size={12} /></Button>}
                </div>
                {it.goal && <div className="mt-1 text-[13px] text-tx2">{it.goal}</div>}
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-chip">
                    {GROUPS.map(([l, m, c]) => {
                      const k = rs.filter((r) => m(r.status)).length
                      return k ? <i key={l} title={`${l} ${k}`} className={c} style={{ width: `${(k / rs.length) * 100}%` }} /> : null
                    })}
                  </div>
                  <span className="w-[120px] text-right text-[12px] text-tx2">完成 {done} / {rs.length}</span>
                </div>
                <div className="mt-1.5 flex gap-3 text-[11.5px] text-tx3">
                  {GROUPS.map(([l, m, c]) => <span key={l} className="flex items-center gap-1"><i className={cn('size-2 rounded-sm', c)} />{l} {rs.filter((r) => m(r.status)).length}</span>)}
                  {fs.length > 0 && <span>· 特性 {fs.map((f) => f.name).join('、')}</span>}
                </div>
                {rs.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-x-6 border-t border-line2 pt-2">
                    {rs.map((r) => (
                      <Link key={r.id} to={r.status === 'backlog' ? `/p/${pid}/pool?highlight=${r.number}` : `/p/${pid}/r/${r.number}`} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[12.5px] hover:bg-soft">
                        <span className="font-mono text-[11px] text-tx3">REQ-{r.number}</span>
                        <span className={cn('min-w-0 flex-1 truncate', r.status === 'done' && 'text-tx3')}>{r.title}</span>
                        <span className="text-[11px] text-tx3">{REQ_STATUS_LABEL[r.status]}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {unplanned > 0 && <Link to={`/p/${pid}/pool?iter=none`} className="text-[12.5px] text-tx3 hover:text-tx">还有 {unplanned} 个需求未排期 ›</Link>}
        </div>
      </div>
      <IterationDialog pid={pid} it={edit} onClose={() => setEdit(null)} onSaved={refresh} />
      <Modal open={Boolean(del)} onOpenChange={(v) => !v && setDel(null)} title={`删除迭代 ${del?.name ?? ''}`}>
        <DeleteIteration pid={pid} it={del} others={its.filter((i) => i.id !== del?.id)} onDone={async () => { setDel(null); await refresh() }} />
      </Modal>
    </div>
  )
}

function DeleteIteration({ pid, it, others, onDone }: { pid: string; it: IterationDTO | null; others: IterationDTO[]; onDone: () => void }) {
  const [moveTo, setMoveTo] = useState('')
  if (!it) return null
  return (
    <>
      <div className="text-[13px]">迭代中的需求和特性要移到：</div>
      <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">未排期</option>{others.filter((o) => o.status !== 'closed').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
      <div className="flex justify-end"><Button variant="danger" onClick={async () => { await api(`/api/projects/${pid}/iterations/${it.id}`, { moveTo: moveTo || null }, 'DELETE'); onDone() }}>删除</Button></div>
    </>
  )
}

function IterationDialog({ pid, it, onClose, onSaved }: { pid: string; it: Partial<IterationDTO> | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<IterationDTO>>({})
  const [seen, setSeen] = useState<unknown>(null)
  const [err, setErr] = useState('')
  if (it !== seen) {
    setSeen(it)
    setF(it ?? {})
    setErr('')
  }
  const save = async () => {
    try {
      const body = { name: f.name, goal: f.goal ?? '', startDate: f.startDate || null, endDate: f.endDate || null, ...(f.status ? { status: f.status } : {}) }
      if (it?.id) await api(`/api/projects/${pid}/iterations/${it.id}`, body, 'PUT')
      else await api(`/api/projects/${pid}/iterations`, body)
      onSaved()
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={it != null} onOpenChange={(v) => !v && onClose()} title={it?.id ? `编辑 ${it.name}` : '新建迭代'} footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!f.name?.trim()} onClick={save}>保存</Button></>}>
      <Field label="名称" required hint="例如 v1.2、2026-S24"><Input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      <Field label="迭代目标"><Textarea rows={2} value={f.goal ?? ''} onChange={(e) => setF({ ...f, goal: e.target.value })} placeholder="这个迭代要交付什么" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="开始日期"><Input type="date" value={f.startDate ?? ''} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="结束日期"><Input type="date" value={f.endDate ?? ''} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
      </div>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
