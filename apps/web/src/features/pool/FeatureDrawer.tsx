import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { REQ_STATUS_LABEL, type FeatureDTO, type RequirementDTO } from '@specgate/shared'
import { Button, cn, Field, Input, Modal, Pill, Select, Spinner, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'

interface Candidate { title: string; description: string; level: 'L1' | 'L2' | 'L3'; priority: 'P0' | 'P1' | 'P2' }
type SplitState = { runId: string; status: string; error: string | null; candidates: Candidate[] } | null

export function FeatureDrawer({ pid, feature, reqs, canWrite, onClose }: { pid: string; feature: FeatureDTO | null; reqs: RequirementDTO[]; canWrite: boolean; onClose: () => void }) {
  const [f, setF] = useState<FeatureDTO | null>(feature)
  const [split, setSplit] = useState<SplitState>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const proj = useProject(pid)
  useEffect(() => {
    setF(feature)
    if (feature?.id !== f?.id) {
      setSplit(null)
      setErr('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feature])

  // 拆分任务轮询
  useEffect(() => {
    if (!split || !feature || split.status === 'succeeded' || split.status === 'failed') return
    const t = setInterval(async () => {
      const r = await api<Omit<NonNullable<SplitState>, 'runId'>>(`/api/projects/${pid}/features/${feature.id}/split/${split.runId}`)
      setSplit({ ...r, runId: split.runId })
      if (r.status === 'succeeded') setPicked(new Set(r.candidates.map((_, i) => i)))
    }, 700)
    return () => clearInterval(t)
  }, [split, feature, pid])

  if (!feature || !f) return <Modal open={false} onOpenChange={onClose} title=""><span /></Modal>
  const children = reqs.filter((r) => r.featureId === feature.id)
  const dirty = (['name', 'goal', 'scope', 'metric', 'status', 'iteration'] as const).some((k) => (f[k] ?? '') !== (feature[k] ?? ''))
  const save = async () => {
    await api(`/api/projects/${pid}/features/${feature.id}`, { name: f.name, goal: f.goal, scope: f.scope, metric: f.metric, status: f.status, iteration: f.iteration || null }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['pool', pid] })
  }
  const startSplit = async () => {
    setErr('')
    try {
      if (dirty) await save()
      const { runId } = await api<{ runId: string }>(`/api/projects/${pid}/features/${feature.id}/split`, {})
      setSplit({ runId, status: 'queued', error: null, candidates: [] })
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const apply = async () => {
    await api(`/api/projects/${pid}/features/${feature.id}/split/${split!.runId}/apply`, { indexes: [...picked] })
    await qc.invalidateQueries({ queryKey: ['pool', pid] })
    setSplit(null)
  }
  const bind = (k: 'name' | 'goal' | 'metric') => ({ value: f[k] ?? '', disabled: !canWrite, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })
  const running = split && (split.status === 'queued' || split.status === 'running')
  return (
    <Modal open onOpenChange={(v) => !v && onClose()} title={`F${feature.number} ${feature.name}`} width={680}>
      <div className="grid grid-cols-[1fr_120px_110px] gap-3">
        <Field label="名称"><Input {...bind('name')} /></Field>
        <Field label="迭代">
          <Select disabled={!canWrite} value={f.iteration ?? ''} onChange={(e) => setF({ ...f, iteration: e.target.value || null })}>
            <option value="">未排期</option>
            {(proj.data?.iterations ?? []).filter((i) => i.status !== 'closed' || i.id === f.iteration).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </Field>
        <Field label="状态">
          <Select disabled={!canWrite} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as FeatureDTO['status'] })}>
            <option value="planning">规划中</option><option value="active">进行中</option><option value="done">已完成</option><option value="closed">已关闭</option>
          </Select>
        </Field>
      </div>
      <Field label="目标"><Input {...bind('goal')} /></Field>
      <Field label="范围" hint="AI 拆分以范围为主要依据，用顿号或逗号列出能力点"><Textarea rows={2} disabled={!canWrite} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })} /></Field>
      <Field label="成功指标"><Input {...bind('metric')} /></Field>
      {canWrite && dirty && <div><Button size="sm" onClick={save}>保存修改</Button></div>}

      <div className="mt-1 border-t border-line2 pt-3">
        <div className="mb-2 flex items-center gap-2">
          <div className="text-[13px] font-semibold">需求 · {children.length}</div>
          <span className="flex-1" />
          {canWrite && <Button size="sm" variant="primary" disabled={Boolean(running)} onClick={startSplit}>{running ? <Spinner size={12} /> : <Sparkles size={12} />}AI 拆分需求</Button>}
        </div>
        {err && <div className="mb-2 text-[12.5px] text-err">{err}</div>}
        {split && (
          <div className="mb-3 rounded-[10px] border border-blue/30 bg-bluebg/40 p-2.5">
            {running && <div className="flex items-center gap-2 text-[12.5px] text-tx2"><Spinner size={12} />Steve 正在根据特性目标和范围拆分需求…</div>}
            {split.status === 'failed' && <div className="text-[12.5px] text-err">拆分失败：{split.error}</div>}
            {split.status === 'succeeded' && (
              <>
                <div className="mb-1.5 text-[12px] text-tx2">Steve 建议拆成 {split.candidates.length} 个需求，勾选后加入需求池（状态为待规划）</div>
                {split.candidates.map((c, i) => (
                  <label key={i} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-panel">
                    <input type="checkbox" className="mt-1" checked={picked.has(i)} onChange={(e) => setPicked((s) => { const n = new Set(s); e.target.checked ? n.add(i) : n.delete(i); return n })} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium">{c.title}<Pill>{c.level}</Pill><span className={cn('text-[11.5px] font-semibold', c.priority === 'P0' ? 'text-err' : c.priority === 'P1' ? 'text-warn' : 'text-tx3')}>{c.priority}</span></div>
                      <div className="text-[12px] text-tx3">{c.description}</div>
                    </div>
                  </label>
                ))}
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="primary" disabled={!picked.size} onClick={apply}>创建 {picked.size} 个需求</Button>
                  <Button size="sm" variant="ghost" onClick={() => setSplit(null)}>放弃</Button>
                </div>
              </>
            )}
          </div>
        )}
        <div className="overflow-hidden rounded-[10px] border border-line">
          {!children.length && <div className="py-6 text-center text-[12.5px] text-tx3">还没有需求，可以用 AI 拆分</div>}
          {children.map((r) => (
            <button key={r.id} onClick={() => r.status !== 'backlog' && nav(`/p/${pid}/r/${r.number}`)} className="flex w-full items-center gap-2.5 border-b border-line2 px-3 py-2 text-left text-[13px] last:border-0 hover:bg-soft">
              <span className="font-mono text-[11px] text-tx3">REQ-{r.number}</span>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <Pill>{REQ_STATUS_LABEL[r.status]}</Pill>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}
