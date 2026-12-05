import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleDashed, ShieldOff, UserCheck } from 'lucide-react'
import { CHECK_CATALOG, type CheckKey } from '@specgate/domain'
import type { GateItem, GateStateDTO, MemberDTO } from '@specgate/shared'
import { Button, cn, Modal, Pill, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import type { Tab } from './Artifacts'

const STAGE = { G0: ['G0 需求规格', '规则清楚、无歧义、已确认'], G1: ['G1 设计与方案', '设计稿定稿、技术方案可实施'], G2: ['G2 验收标准', '每条规则都能被验证'] } as const
const SIGNER = { spec: '需求规格签核人', tech: '技术方案签核人', ac: '验收标准签核人', ux: '体验签核人', design: '设计签核人', admin: '管理员' } as const

/** 门禁详情：逐项说明计算方式、未通过原因，支持人工确认与豁免 */
export function GateDetail({ pid, n, gate, open, onOpenChange, me, editable, onTarget, toast }: {
  pid: string
  n: number
  gate: GateStateDTO | null | undefined
  open: boolean
  onOpenChange: (v: boolean) => void
  me: MemberDTO | undefined
  editable: boolean
  onTarget: (tab: Tab, id?: string) => void
  toast: (s: string) => void
}) {
  const qc = useQueryClient()
  const [acting, setActing] = useState<{ item: GateItem; kind: 'waive' | 'confirm' } | null>(null)
  const [reason, setReason] = useState('')
  if (!gate) return null
  const isAdmin = me?.perm === 'admin'
  const canConfirm = (i: GateItem) => i.kind === 'manual' && (isAdmin || (i.confirmBy !== 'admin' && me?.signoff === i.confirmBy))
  const refresh = () => qc.invalidateQueries({ queryKey: ['req', pid, n] })
  const submit = async () => {
    if (!acting) return
    try {
      await api(`/api/projects/${pid}/reqs/${n}/gate/overrides`, { key: acting.item.key, kind: acting.kind, reason })
      await refresh()
      setActing(null)
      setReason('')
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const revoke = async (i: GateItem) => {
    await api(`/api/projects/${pid}/reqs/${n}/gate/overrides/${encodeURIComponent(i.key)}`, undefined, 'DELETE')
    await refresh()
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="门禁详情" width={720}>
      <div className="flex items-center gap-3 rounded-[10px] bg-soft px-3 py-2.5">
        <div className={cn('text-[22px] font-bold', gate.passed ? 'text-ok' : 'text-tx')}>{gate.ready}/{gate.total}</div>
        <div className="text-[12.5px] leading-relaxed text-tx2">
          必须项全部通过才能交付智能体实现；建议项只提示不阻塞。检查项和分级要求在「项目设置 → 门禁规则」里配置。
          {gate.items.some((i) => i.waived) && <span className="text-warn"> 有豁免项，交付记录里会保留豁免原因。</span>}
        </div>
      </div>
      {(['G0', 'G1', 'G2'] as const).map((g) => {
        const items = gate.items.filter((i) => i.gate === g)
        if (!items.length) return null
        return (
          <div key={g}>
            <div className="mb-1 mt-2 flex items-baseline gap-2"><span className="text-[13px] font-semibold">{STAGE[g][0]}</span><span className="text-[11.5px] text-tx3">{STAGE[g][1]}</span></div>
            <div className="overflow-hidden rounded-[10px] border border-line">
              {items.map((i) => {
                const cat = CHECK_CATALOG[i.key as CheckKey]
                return (
                  <div key={i.key} className="flex items-start gap-2.5 border-b border-line2 px-3 py-2.5 last:border-0">
                    <span className="mt-0.5">{i.waived ? <ShieldOff size={15} className="text-warn" /> : i.passed ? <CheckCircle2 size={15} className="text-ok" /> : <CircleDashed size={15} className={i.requirement === 'required' ? 'text-err' : 'text-tx3'} />}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                        <span className="font-medium">{cat?.name ?? i.label}</span>
                        <Pill tone={i.requirement === 'required' ? 'gray' : 'blue'}>{i.requirement === 'required' ? '必须' : '建议'}</Pill>
                        {i.kind === 'manual' && <Pill tone="gray">人工确认 · {SIGNER[i.confirmBy ?? 'admin']}</Pill>}
                        {!i.passed && cat && <span className="text-[12px] text-err">{i.label}</span>}
                      </div>
                      {cat && <div className="text-[11.5px] leading-relaxed text-tx3">{cat.how}。{cat.why}。</div>}
                      {i.waived && <div className="text-[11.5px] text-warn">{i.waived.by} 豁免：{i.waived.reason}</div>}
                      {i.confirmed && <div className="text-[11.5px] text-ok">{i.confirmed.by} 已确认</div>}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {!i.passed && cat && <Button size="sm" variant="ghost" onClick={() => { onOpenChange(false); onTarget(i.target.tab as Tab, i.target.id) }}>去处理</Button>}
                      {editable && !i.passed && canConfirm(i) && <Button size="sm" onClick={() => setActing({ item: i, kind: 'confirm' })}><UserCheck size={12} />确认</Button>}
                      {editable && !i.passed && isAdmin && <Button size="sm" variant="ghost" onClick={() => setActing({ item: i, kind: 'waive' })}>豁免</Button>}
                      {editable && (i.waived || i.confirmed) && (isAdmin || canConfirm(i)) && <Button size="sm" variant="ghost" onClick={() => revoke(i)}>撤销</Button>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
      {acting && (
        <div className="rounded-[10px] border border-line p-3">
          <div className="mb-1.5 text-[12.5px] font-medium">{acting.kind === 'waive' ? `豁免「${CHECK_CATALOG[acting.item.key as CheckKey]?.name ?? acting.item.label}」` : `确认「${acting.item.label}」`}</div>
          <Textarea rows={2} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={acting.kind === 'waive' ? '必填：为什么这条需求可以不满足这项检查' : '可选：确认依据，例如评审会议纪要'} />
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="primary" disabled={acting.kind === 'waive' && reason.trim().length < 4} onClick={submit}>{acting.kind === 'waive' ? '确认豁免' : '确认通过'}</Button>
            <Button size="sm" onClick={() => setActing(null)}>取消</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
