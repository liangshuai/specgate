import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Popover from '@radix-ui/react-popover'
import { Ban, CheckCheck, CircleSlash, MoreHorizontal, Play, RotateCcw, Settings2, Undo2 } from 'lucide-react'
import { REQ_STATUS_LABEL, type RequirementDTO } from '@specgate/shared'
import { Avatar, BotAvatar, Button, cn, Field, Input, Modal, Pill, Select, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject, usePool } from '../../lib/queries'
import { useRealtimeEvent } from '../../lib/realtime'
import { ROLE_LABEL, SIGN_LABEL, fmtTime } from '../common/Page'

interface Participants {
  people: { userId: string; name: string; initials: string; role: keyof typeof ROLE_LABEL; signoff: keyof typeof SIGN_LABEL | null; perm: string; messages: number; lastActiveAt: number | null; decided: number; signed: string[]; isOwner: boolean; isCreator: boolean }[]
  agents: { id: string; name: string; role: string; color: string; enabled: boolean; status: 'idle' | 'queued' | 'running'; runs: number; lastRunAt: number | null; lastError: string | null; proposals: number; accepted: number }[]
}

/** 头部参与者：点击展开成员与智能体的参与情况，可以让智能体检查一次 */
export function ParticipantsButton({ pid, n, editable }: { pid: string; n: number; editable: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['participants', pid, n], queryFn: () => api<Participants>(`/api/projects/${pid}/reqs/${n}/participants`) })
  useRealtimeEvent((e) => { if (e.type.startsWith('agent.run') || e.type === 'message.created') void qc.invalidateQueries({ queryKey: ['participants', pid, n] }) }, [pid, n])
  const active = (q.data?.people ?? []).filter((p) => p.messages || p.decided || p.signed.length || p.isOwner || p.isCreator)
  const others = (q.data?.people ?? []).filter((p) => !active.includes(p))
  const ags = (q.data?.agents ?? []).filter((a) => a.enabled || a.runs)
  const run = async (aid: string) => {
    await api(`/api/projects/${pid}/reqs/${n}/agents/${aid}/run`, {})
    await qc.invalidateQueries({ queryKey: ['participants', pid, n] })
  }
  const Person = ({ p }: { p: Participants['people'][number] }) => (
    <div className="flex items-center gap-2.5 px-3 py-1.5">
      <Avatar text={p.initials} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[13px] font-medium">
          {p.name}
          {p.isOwner && <Pill tone="blue">负责人</Pill>}
          {p.isCreator && !p.isOwner && <Pill>提出人</Pill>}
        </div>
        <div className="truncate text-[11.5px] text-tx3">
          {ROLE_LABEL[p.role]}{p.signoff ? ` · ${SIGN_LABEL[p.signoff]}签核人` : ''}
          {p.messages ? ` · ${p.messages} 条发言` : ''}{p.decided ? ` · 处理 ${p.decided} 个提案` : ''}
          {p.lastActiveAt ? ` · ${fmtTime(p.lastActiveAt)}` : ''}
        </div>
      </div>
      {p.signed.map((s) => <Pill key={s} tone="ok">已签{SIGN_LABEL[s as keyof typeof SIGN_LABEL] ?? s}</Pill>)}
    </div>
  )
  const total = active.length + ags.filter((a) => a.runs).length
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="flex items-center gap-1.5 rounded-[7px] px-1.5 py-1 text-[12px] text-tx2 hover:bg-hover" title="参与者">
          <span className="flex">
            {ags.slice(0, 3).map((a) => <span key={a.id} className="relative -ml-1 first:ml-0"><BotAvatar color={a.color} size={18} className="rounded-[5px] ring-2 ring-panel" />{a.status !== 'idle' && <i className="absolute -right-0.5 -top-0.5 size-2 animate-pulse rounded-full bg-ok ring-1 ring-panel" />}</span>)}
            {active.slice(0, 3).map((m) => <Avatar key={m.userId} text={m.initials} size={18} className="-ml-1 ring-2 ring-panel" />)}
          </span>
          {total || (q.data ? 0 : '')}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-50 w-[380px] overflow-hidden rounded-[12px] border border-line bg-panel py-2 shadow-pop">
          <div className="px-3 pb-1 text-[11.5px] font-medium text-tx3">智能体</div>
          {ags.map((a) => (
            <div key={a.id} className="flex items-center gap-2.5 px-3 py-1.5">
              <BotAvatar color={a.color} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[13px] font-medium">
                  {a.name}<span className="text-[11.5px] font-normal text-tx3">{a.role}</span>
                  {a.status === 'running' && <Pill tone="ok">工作中</Pill>}
                  {a.status === 'queued' && <Pill tone="blue">排队中</Pill>}
                  {!a.enabled && <Pill>已停用</Pill>}
                </div>
                <div className="truncate text-[11.5px] text-tx3">
                  {a.runs ? `运行 ${a.runs} 次 · 提案 ${a.proposals}（采纳 ${a.accepted}）${a.lastRunAt ? ` · ${fmtTime(a.lastRunAt)}` : ''}` : '尚未参与'}
                  {a.lastError && <span className="text-err"> · 上次失败</span>}
                </div>
              </div>
              {editable && a.enabled && a.status === 'idle' && <Button size="sm" variant="ghost" title="让它检查一次当前产物" onClick={() => run(a.id)}><Play size={11} />检查</Button>}
            </div>
          ))}
          <div className="mt-1 border-t border-line2 px-3 pb-1 pt-2 text-[11.5px] font-medium text-tx3">参与讨论的成员 · {active.length}</div>
          {active.map((p) => <Person key={p.userId} p={p} />)}
          {!active.length && <div className="px-3 py-1 text-[12px] text-tx3">还没有成员参与</div>}
          {others.length > 0 && (
            <>
              <div className="mt-1 border-t border-line2 px-3 pb-1 pt-2 text-[11.5px] font-medium text-tx3">其他项目成员 · {others.length}</div>
              {others.map((p) => <Person key={p.userId} p={p} />)}
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

const ACTIONS: Record<string, { ev: 'cancel' | 'reopen' | 'shelve' | 'force_done'; label: string; icon: typeof Ban; admin?: boolean; danger?: boolean; desc: string }[]> = {
  backlog: [{ ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '不再做，保留记录，可以重新打开' }],
  drafting: [{ ev: 'shelve', label: '退回需求池', icon: Undo2, desc: '暂停讨论，产物保留' }, { ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '不再做，保留记录' }],
  discussing: [{ ev: 'shelve', label: '退回需求池', icon: Undo2, desc: '暂停讨论，产物保留' }, { ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '不再做，保留记录' }],
  ready: [{ ev: 'shelve', label: '退回需求池', icon: Undo2, desc: '暂停讨论，产物保留' }, { ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '不再做，保留记录' }],
  implementing: [{ ev: 'force_done', label: '直接完成', icon: CheckCheck, admin: true, desc: '跳过实现与验收，直接标记完成' }, { ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '终止实现' }],
  accepting: [{ ev: 'force_done', label: '直接完成', icon: CheckCheck, admin: true, desc: '跳过验收，直接标记完成' }, { ev: 'cancel', label: '关闭需求', icon: Ban, danger: true, desc: '终止' }],
  cancelled: [{ ev: 'reopen', label: '重新打开', icon: RotateCcw, desc: '回到需求池，状态为待规划' }],
  done: [],
}

/** 需求菜单：编辑信息、修改状态 */
export function ReqMenu({ pid, req, isAdmin, canWrite, onChanged }: { pid: string; req: RequirementDTO; isAdmin: boolean; canWrite: boolean; onChanged?: () => void }) {
  const [edit, setEdit] = useState(false)
  const [confirmEv, setConfirmEv] = useState<(typeof ACTIONS)[string][number] | null>(null)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const acts = (ACTIONS[req.status] ?? []).filter((a) => !a.admin || isAdmin)
  const doStatus = async () => {
    if (!confirmEv) return
    try {
      await api(`/api/projects/${pid}/reqs/${req.number}/status`, { action: confirmEv.ev, reason })
      await Promise.all([qc.invalidateQueries({ queryKey: ['req', pid, req.number] }), qc.invalidateQueries({ queryKey: ['pool', pid] })])
      setConfirmEv(null)
      setReason('')
      onChanged?.()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  if (!canWrite) return null
  return (
    <>
      <Popover.Root>
        <Popover.Trigger asChild>
          <button title="需求操作" className="grid size-7 place-items-center rounded-[7px] text-tx2 hover:bg-hover"><MoreHorizontal size={16} /></button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={6} className="z-50 w-[240px] rounded-[10px] border border-line bg-panel p-1 shadow-pop">
            <Popover.Close asChild>
              <button onClick={() => setEdit(true)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-hover"><Settings2 size={13} />编辑需求信息</button>
            </Popover.Close>
            {acts.length > 0 && <div className="my-1 h-px bg-line2" />}
            {acts.map((a) => (
              <Popover.Close asChild key={a.ev}>
                <button onClick={() => { setConfirmEv(a); setErr('') }} className={cn('flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-hover', a.danger && 'text-err')}>
                  <a.icon size={13} className="mt-0.5" /><span><span className="block">{a.label}</span><span className="block text-[11px] text-tx3">{a.desc}</span></span>
                </button>
              </Popover.Close>
            ))}
            <div className="px-2.5 pb-1 pt-1.5 text-[11px] text-tx3">当前状态：{REQ_STATUS_LABEL[req.status]}</div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <ReqEditDialog pid={pid} req={req} open={edit} onOpenChange={setEdit} />
      <Modal open={Boolean(confirmEv)} onOpenChange={(v) => !v && setConfirmEv(null)} title={confirmEv?.label ?? ''} footer={<><Button onClick={() => setConfirmEv(null)}>取消</Button><Button variant={confirmEv?.danger ? 'danger' : 'primary'} onClick={doStatus}>{confirmEv?.label}</Button></>}>
        <div className="text-[13px]">REQ-{req.number} {req.title}：{confirmEv?.desc}</div>
        <Field label="原因（会记录在讨论区）"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
        {err && <div className="text-[12.5px] text-err"><CircleSlash size={12} className="mr-1 inline" />{err}</div>}
      </Modal>
    </>
  )
}

export function ReqEditDialog({ pid, req, open, onOpenChange }: { pid: string; req: RequirementDTO; open: boolean; onOpenChange: (v: boolean) => void }) {
  const proj = useProject(pid)
  const pool = usePool(pid)
  const [f, setF] = useState(req)
  const [seen, setSeen] = useState(false)
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  if (open && !seen) {
    setSeen(true)
    setF(req)
  }
  if (!open && seen) setSeen(false)
  const save = async () => {
    try {
      await api(`/api/projects/${pid}/reqs/${req.number}`, { title: f.title, description: f.description, priority: f.priority, level: f.level, iteration: f.iteration || null, featureId: f.featureId || null, ownerId: f.ownerId || null }, 'PATCH')
      await Promise.all([qc.invalidateQueries({ queryKey: ['req', pid, req.number] }), qc.invalidateQueries({ queryKey: ['pool', pid] })])
      onOpenChange(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const its = (proj.data?.iterations ?? []).filter((i) => i.status !== 'closed' || i.id === req.iteration)
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`编辑 REQ-${req.number}`} width={600} footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" disabled={!f.title.trim()} onClick={save}>保存</Button></>}>
      <Field label="标题" required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label="描述"><Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="优先级"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as RequirementDTO['priority'] })}><option>P0</option><option>P1</option><option>P2</option></Select></Field>
        <Field label="分级" hint="影响门禁要求"><Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as RequirementDTO['level'] })}><option value="L1">L1 全自动</option><option value="L2">L2 规约驱动</option><option value="L3">L3 人工主导</option></Select></Field>
        <Field label="负责人"><Select value={f.ownerId ?? ''} onChange={(e) => setF({ ...f, ownerId: e.target.value || null })}><option value="">未指定</option>{proj.data?.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="迭代"><Select value={f.iteration ?? ''} onChange={(e) => setF({ ...f, iteration: e.target.value || null })}><option value="">未排期</option>{its.map((i) => <option key={i.id} value={i.id}>{i.name}{i.status === 'active' ? '（进行中）' : ''}</option>)}</Select></Field>
        <Field label="所属特性"><Select value={f.featureId ?? ''} onChange={(e) => setF({ ...f, featureId: e.target.value || null })}><option value="">无</option>{pool.data?.features.map((x) => <option key={x.id} value={x.id}>F{x.number} {x.name}</option>)}</Select></Field>
      </div>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
