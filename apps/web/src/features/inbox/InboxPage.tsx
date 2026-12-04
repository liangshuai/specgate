import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AtSign, Check, Eye, Pencil, PenLine } from 'lucide-react'
import { Button, cn, Pill } from '@specgate/ui'
import { api } from '../../lib/api'
import { useInbox } from '../../lib/queries'

const ICON = { proposal: Pencil, signoff: PenLine, mention: AtSign, acceptance: Eye, question: AtSign }
const TABS = [
  ['all', '全部'],
  ['decide', '待决策'],
  ['mention', '@我'],
  ['done', '已处理'],
] as const

export function InboxPage() {
  const { pid = '' } = useParams()
  const inbox = useInbox(pid)
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('all')
  const nav = useNavigate()
  const qc = useQueryClient()
  const items = (inbox.data ?? []).filter((i) =>
    tab === 'done' ? i.doneAt : !i.doneAt && (tab === 'all' || (tab === 'decide' ? ['proposal', 'signoff', 'acceptance'].includes(i.type) : i.type === 'mention')),
  )
  const done = async (id: string) => {
    await api(`/api/projects/${pid}/inbox/${id}/done`, {})
    await qc.invalidateQueries({ queryKey: ['inbox', pid] })
  }
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line px-[22px]">
        <div className="text-[15px] font-semibold">待我处理</div>
        <div className="text-[12px] text-tx3">需要你采纳的提案、签核、验收，以及提到你的消息</div>
      </header>
      <div className="flex shrink-0 gap-1.5 border-b border-line2 px-[22px] py-2.5">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cn('h-[26px] rounded-[7px] px-2.5 text-[12.5px] text-tx2 hover:bg-hover', tab === k && 'bg-sel font-medium text-tx')}>{l}</button>
        ))}
      </div>
      <div className="scroll min-h-0 flex-1 overflow-auto px-7 py-5">
        <div className="max-w-[860px] overflow-hidden rounded-[10px] border border-line">
          {!items.length && <div className="py-14 text-center text-tx3">{tab === 'done' ? '还没有已处理的事项' : '都处理完了'}</div>}
          {items.map((i) => {
            const Ic = ICON[i.type]
            return (
              <div key={i.id} onClick={() => i.reqNumber && nav(`/p/${pid}/r/${i.reqNumber}`)} className={cn('flex cursor-pointer items-start gap-3 border-b border-line2 px-3.5 py-3 last:border-0 hover:bg-soft', i.doneAt && 'opacity-55')}>
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-chip text-tx2"><Ic size={14} /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">{i.title}</div>
                  <div className="truncate text-[12px] text-tx3">{i.reqNumber && <span className="font-mono">REQ-{i.reqNumber} · </span>}{i.body}</div>
                </div>
                <span className="whitespace-nowrap text-[11.5px] text-tx3">{new Date(i.createdAt).toLocaleString()}</span>
                {i.doneAt ? <Pill>已处理</Pill> : <Button size="sm" variant="ghost" title="标记已处理" onClick={(e) => { e.stopPropagation(); void done(i.id) }}><Check size={12} /></Button>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
