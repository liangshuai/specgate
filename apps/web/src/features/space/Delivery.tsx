import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleDashed, History, Rocket, XCircle } from 'lucide-react'
import type { ArtifactsJSON, RequirementDTO } from '@specgate/shared'
import { Button, cn, Field, Modal, Pill, Select, Spinner, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useRealtimeEvent } from '../../lib/realtime'

interface Evidence { id: string; acId: string | null; title: string; status: 'passed' | 'failed' | 'info'; summary: string; artifactUrl: string | null; reportedBy: string; createdAt: number }
const fmt = (t: number) => new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

/** 门禁通过后交付实现 */
export function HandoffButton({ pid, n, toast }: { pid: string; n: number; toast: (s: string) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const go = async () => {
    setBusy(true)
    try {
      await api(`/api/projects/${pid}/reqs/${n}/handoff`, {})
      await qc.invalidateQueries({ queryKey: ['req', pid, n] })
      setOpen(false)
      toast('已交付，产物冻结，等待实现回传证据')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button size="sm" variant="primary" onClick={() => setOpen(true)}><Rocket size={12} />交付 AI 实现</Button>
      <Modal open={open} onOpenChange={setOpen} title="交付 AI 实现" footer={<><Button onClick={() => setOpen(false)}>取消</Button><Button variant="primary" disabled={busy} onClick={go}>确认交付</Button></>}>
        <div className="text-[13px] leading-loose">
          · 生成规约版本快照，作为实现与验收的唯一依据<br />
          · 产物和讨论区冻结为只读<br />
          · 规约包（需求规格、技术方案、验收标准）发送给编码智能体<br />
          · 实现完成后按验收标准逐条回传证据，进入验收
        </div>
      </Modal>
    </>
  )
}

export function DeliveryBar({ req }: { req: RequirementDTO }) {
  const map = {
    implementing: ['智能体实现中', '产物已冻结。实现完成后会按验收标准逐条回传证据', 'border-blue/40'],
    accepting: ['等待验收', '查看证据，在测试环境实际体验后决定通过或打回', 'border-ok'],
    done: ['已验收通过', '需求关闭，规约与证据已归档', 'border-ok'],
  } as const
  const m = map[req.status as keyof typeof map]
  if (!m) return null
  return (
    <div className={cn('mx-[22px] mt-3 flex shrink-0 items-center gap-2.5 rounded-[10px] border px-3 py-2', m[2])}>
      {req.status === 'implementing' ? <Spinner size={16} /> : <CheckCircle2 size={18} className="text-ok" />}
      <div>
        <div className="text-[12.5px] font-semibold leading-snug">{m[0]}</div>
        <div className="text-[11.5px] text-tx3">{m[1]}</div>
      </div>
    </div>
  )
}

const CAUSES = [['impl', '实现偏差'], ['spec', '需求没写清'], ['tech', '方案偏差'], ['ac', '验收标准遗漏']] as const

export function AcceptanceView({ pid, n, req, a, canDecide, toast }: { pid: string; n: number; req: RequirementDTO; a: ArtifactsJSON; canDecide: boolean; toast: (s: string) => void }) {
  const qc = useQueryClient()
  const ev = useQuery({ queryKey: ['evidence', req.id], queryFn: () => api<{ evidence: Evidence[] }>(`/api/projects/${pid}/reqs/${n}/evidence`).then((r) => r.evidence) })
  useRealtimeEvent((e) => { if (e.type === 'req.updated' && e.req.id === req.id) void qc.invalidateQueries({ queryKey: ['evidence', req.id] }) }, [req.id])
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [cause, setCause] = useState<(typeof CAUSES)[number][0]>('impl')
  const [busy, setBusy] = useState(false)
  const decide = async (decision: 'accept' | 'reject') => {
    setBusy(true)
    try {
      await api(`/api/projects/${pid}/reqs/${n}/acceptance`, decision === 'accept' ? { decision } : { decision, reason, cause })
      await Promise.all([qc.invalidateQueries({ queryKey: ['req', pid, n] }), qc.invalidateQueries({ queryKey: ['pool', pid] })])
      setRejecting(false)
      setReason('')
      toast(decision === 'accept' ? '验收通过，需求关闭' : '已打回，偏差已记入知识库')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!['implementing', 'accepting', 'done'].includes(req.status))
    return <div className="py-16 text-center text-[13px] text-tx3">门禁通过并交付实现后，实现方回传的验收证据会显示在这里</div>
  const list = ev.data ?? []
  const latest = (acId: string) => list.find((e) => e.acId === acId)
  const other = list.filter((e) => !e.acId)
  const passed = a.ac.filter((x) => latest(x.id)?.status === 'passed').length
  const Icon = ({ s }: { s?: Evidence['status'] }) => (s === 'passed' ? <CheckCircle2 size={15} className="text-ok" /> : s === 'failed' ? <XCircle size={15} className="text-err" /> : <CircleDashed size={15} className="text-tx3" />)
  return (
    <div className="mt-2">
      <div className="mb-3 flex items-center gap-2 text-[12.5px] text-tx2">
        验收标准 {passed} / {a.ac.length} 有通过证据
        <div className="h-1 w-[100px] overflow-hidden rounded bg-chip"><i className="block h-full bg-ok" style={{ width: `${(passed / Math.max(1, a.ac.length)) * 100}%` }} /></div>
      </div>
      <div className="overflow-hidden rounded-[10px] border border-line">
        {a.ac.map((x) => {
          const e = latest(x.id)
          return (
            <div key={x.id} className="flex items-start gap-2.5 border-b border-line2 px-3 py-2.5 last:border-0">
              <span className="mt-0.5"><Icon s={e?.status} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px]"><b className="mr-1.5 font-mono text-[12px]">AC{x.no}</b>{x.then}</div>
                <div className="text-[12px] text-tx3">{e ? <>{e.summary} · {e.reportedBy} · {fmt(e.createdAt)}{e.artifactUrl && <> · <a className="text-blue hover:underline" href={e.artifactUrl} target="_blank" rel="noreferrer">报告</a></>}</> : '等待证据'}</div>
              </div>
              <Pill>{x.method.toUpperCase()}</Pill>
            </div>
          )
        })}
        {other.map((e) => (
          <div key={e.id} className="flex items-start gap-2.5 border-b border-line2 bg-soft px-3 py-2.5 last:border-0">
            <span className="mt-0.5"><Icon s={e.status} /></span>
            <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{e.title}</div><div className="text-[12px] text-tx3">{e.summary} · {e.reportedBy}</div></div>
          </div>
        ))}
      </div>
      {a.uxChecks.length > 0 && (
        <>
          <div className="mb-1.5 mt-4 text-[12px] font-medium text-tx3">人工体验抽查</div>
          {a.uxChecks.map((u) => <label key={u.id} className="flex items-center gap-2 py-1 text-[13px]"><input type="checkbox" />{u.text}</label>)}
        </>
      )}
      {req.status === 'accepting' && canDecide && (
        <div className="mt-4 rounded-[10px] border border-line p-3">
          {rejecting ? (
            <>
              <div className="grid grid-cols-[150px_1fr] gap-3">
                <Field label="偏差归因"><Select value={cause} onChange={(e) => setCause(e.target.value as typeof cause)}>{CAUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="偏差描述" hint="会记入知识库「偏差记录」，供后续需求讨论时检索"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
              </div>
              <div className="flex gap-2"><Button variant="danger" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>打回修改</Button><Button onClick={() => setRejecting(false)}>取消</Button></div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex-1 text-[12.5px] text-tx2">在测试环境体验一遍，确认与规约一致</div>
              <Button onClick={() => setRejecting(true)}>打回</Button>
              <Button variant="primary" disabled={busy} onClick={() => decide('accept')}>验收通过</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const REASON: Record<string, string> = { init: '开启讨论', handoff: '交付实现' }
const reasonLabel = (r: string) => REASON[r] ?? (r.startsWith('restore:') ? `回滚到 ${r.slice(8)}` : r.startsWith('proposal') ? '采纳提案' : r.startsWith('signoff') ? '签核' : r)

export function VersionsDialog({ pid, n, open, onOpenChange, canRestore, toast }: { pid: string; n: number; open: boolean; onOpenChange: (v: boolean) => void; canRestore: boolean; toast: (s: string) => void }) {
  const list = useQuery({ queryKey: ['versions', pid, n], enabled: open, queryFn: () => api<{ versions: { versionNo: number; reason: string; createdAt: number }[] }>(`/api/projects/${pid}/reqs/${n}/versions`).then((r) => r.versions) })
  const [sel, setSel] = useState<number | null>(null)
  const cur = sel ?? list.data?.[0]?.versionNo ?? null
  const v = useQuery({ queryKey: ['version', pid, n, cur], enabled: open && cur != null, queryFn: () => api<{ markdown: string }>(`/api/projects/${pid}/reqs/${n}/versions/${cur}`) })
  const qc = useQueryClient()
  const restore = async () => {
    if (cur == null || !confirm(`把产物回滚到 v${cur}？会生成一个新版本，已有签核会失效。`)) return
    try {
      const r = await api<{ versionNo: number }>(`/api/projects/${pid}/reqs/${n}/versions/${cur}/restore`, {})
      await Promise.all([qc.invalidateQueries({ queryKey: ['versions', pid, n] }), qc.invalidateQueries({ queryKey: ['req', pid, n] })])
      setSel(null)
      toast(`已回滚，生成 v${r.versionNo}`)
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="版本历史" width={860}>
      <div className="grid h-[480px] grid-cols-[200px_1fr] overflow-hidden rounded-lg border border-line">
        <div className="scroll overflow-auto border-r border-line2 p-1.5">
          {list.data?.map((x, i) => (
            <button key={x.versionNo} onClick={() => setSel(x.versionNo)} className={cn('mb-px block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-hover', cur === x.versionNo && 'bg-sel')}>
              <div className="flex items-center gap-1.5 text-[13px] font-medium">v{x.versionNo}{i === 0 && <Pill tone="ok">当前</Pill>}</div>
              <div className="text-[11.5px] text-tx3">{reasonLabel(x.reason)} · {fmt(x.createdAt)}</div>
            </button>
          ))}
        </div>
        <div className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 border-b border-line2 px-3.5 py-2">
            <History size={13} className="text-tx3" /><span className="text-[12.5px] font-medium">v{cur}</span>
            <span className="flex-1" />
            {canRestore && cur !== list.data?.[0]?.versionNo && <Button size="sm" onClick={restore}>回滚到此版本</Button>}
          </div>
          <pre className="scroll min-h-0 flex-1 overflow-auto whitespace-pre-wrap px-4 py-3 font-sans text-[12.5px] leading-relaxed">{v.data?.markdown ?? ''}</pre>
        </div>
      </div>
    </Modal>
  )
}
