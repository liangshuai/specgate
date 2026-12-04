import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AtSign, Check, Pencil, Send, X } from 'lucide-react'
import type { AgentConfigDTO, MemberDTO, MessageDTO, ProposalDTO, QuoteRef } from '@specgate/shared'
import { Avatar, BotAvatar, Button, cn, Pill } from '@specgate/ui'
import { useStreams } from '../../stores/ui'

const time = (t: number) => {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 正文渲染：@提及高亮、#R2 / #AC1 / #Q1 可点击定位 */
function RichText({ text, names, onRef }: { text: string; names: string[]; onRef: (ref: string) => void }) {
  const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(#(?:R|AC|Q)\\d+${esc.length ? '|@(?:' + esc.join('|') + ')' : ''})`, 'g')
  const parts = text.split(re)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('#') && /^#(R|AC|Q)\d+$/.test(p) ? (
          <button key={i} onClick={() => onRef(p.slice(1))} className="mx-px inline-flex h-[18px] items-center rounded-[5px] bg-chip px-1.5 align-[1px] font-mono text-[11.5px] font-medium text-tx hover:bg-sel">
            {p}
          </button>
        ) : p.startsWith('@') && names.includes(p.slice(1)) ? (
          <span key={i} className="rounded bg-bluebg px-1 font-medium text-blue">{p}</span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  )
}

export function ProposalCard({ p, canDecide, onAccept, onReject, busy }: { p: ProposalDTO; canDecide: boolean; onAccept: () => void; onReject: () => void; busy: boolean }) {
  const st = { pending: ['warn', '待确认'], accepted: ['ok', '已采纳'], rejected: ['gray', '已驳回'], superseded: ['gray', '已作废'], conflict: ['err', '内容已变化'] }[p.status] as ['warn' | 'ok' | 'gray' | 'err', string]
  const art = { spec: '需求规格', tech: '技术方案', ac: '验收标准', questions: '待确认' }[p.artifact]
  return (
    <div className="mt-1.5 max-w-[560px] overflow-hidden rounded-[10px] border border-line bg-panel">
      <div className="flex items-center gap-1.5 border-b border-line2 px-3 py-1.5 text-[12px] text-tx3">
        <Pencil size={12} />
        <b className="font-semibold text-tx">修改{art}</b>· {p.ops.length} 项操作 · 基于 v{p.baseVersionNo}
        <Pill tone={st[0]} className="ml-auto">{st[1]}</Pill>
      </div>
      <div className="space-y-1.5 px-3 py-2 text-[12.5px] leading-relaxed">
        {p.preview.map((x, i) => (
          <div key={i}>
            <div className="mb-0.5 text-[11.5px] font-medium text-tx2">{x.label}</div>
            {x.before != null && <div className="rounded-md bg-delbg px-2.5 py-1 text-deltx line-through">{x.before || '（空）'}</div>}
            {x.after != null && <div className={cn('rounded-md bg-insbg px-2.5 py-1 text-instx', x.before != null && 'mt-1')}>{x.after}</div>}
          </div>
        ))}
        {p.rationale && <div className="pt-0.5 text-[11.5px] text-tx3">理由：{p.rationale}</div>}
      </div>
      {p.status === 'pending' && (
        <div className="flex items-center gap-1.5 px-3 pb-2.5">
          {canDecide ? (
            <>
              <Button size="sm" variant="primary" onClick={onAccept} disabled={busy}><Check size={12} />采纳</Button>
              <Button size="sm" onClick={onReject} disabled={busy}><X size={12} />驳回</Button>
            </>
          ) : (
            <span className="text-[11.5px] text-tx3">等待该产物的签核人采纳</span>
          )}
        </div>
      )}
    </div>
  )
}

export function MessageList({ messages, reqId, members, agents, proposals, canDecide, onAccept, onReject, busyId, onRef, highlight }: {
  messages: MessageDTO[]
  reqId: string
  members: MemberDTO[]
  agents: AgentConfigDTO[]
  proposals: ProposalDTO[]
  canDecide: (p: ProposalDTO) => boolean
  onAccept: (id: string) => void
  onReject: (id: string) => void
  busyId: string | null
  onRef: (ref: string) => void
  highlight: string | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const streams = useStreams((s) => s.streams)
  const tools = useStreams((s) => s.tools)
  const live = Object.entries(streams).filter(([id, s]) => s.reqId === reqId && !messages.some((m) => m.id === id))
  const names = [...members.map((m) => m.name), ...agents.map((a) => a.name)]
  const stick = useRef(true)
  useLayoutEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight
  })
  useEffect(() => {
    if (!highlight || !box.current) return
    const ref = highlight.split('|')[0]
    const els = [...box.current.querySelectorAll<HTMLElement>(`[data-refs~="${ref}"]`)]
    els[0]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    els.forEach((e) => {
      e.classList.remove('flash')
      void e.offsetWidth
      e.classList.add('flash')
    })
  }, [highlight])
  const agentOf = (id: string | null) => agents.find((a) => a.id === id)
  return (
    <div ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }} className="scroll min-h-0 flex-1 overflow-y-auto pb-1.5 pt-3">
      {messages.map((m) =>
        m.authorKind === 'system' ? (
          <div key={m.id} className="flex py-1 pl-[65px] pr-[22px]">
            <span className="inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-0.5 text-[12px] text-tx2">
              {m.body}<time className="text-[11px] text-tx3">{time(m.createdAt)}</time>
            </span>
          </div>
        ) : (
          <div key={m.id} data-refs={m.refs.join(' ')} className="grid grid-cols-[32px_1fr] gap-[11px] px-[22px] py-1.5 hover:bg-soft">
            {m.authorKind === 'agent' ? <BotAvatar color={agentOf(m.authorId)?.color ?? '#5F6670'} /> : <Avatar text={members.find((x) => x.userId === m.authorId)?.initials ?? m.authorName} />}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 leading-5">
                <b className="text-[13.5px] font-semibold">{m.authorName}</b>
                {m.authorKind === 'agent' && <span className="rounded bg-chip px-1.5 text-[10.5px] font-medium leading-4 text-tx2">{agentOf(m.authorId)?.role}</span>}
                <time className="text-[11px] text-tx3">{time(m.createdAt)}</time>
              </div>
              {m.quotes.length > 0 && (
                <div className="my-0.5 border-l-2 border-line pl-2 text-[12.5px] text-tx3">
                  {m.quotes.map((q, i) => <div key={i}><b className="font-mono text-tx2">{q.label}</b> {q.text.slice(0, 120)}</div>)}
                </div>
              )}
              {m.body && <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.7] text-tx/90"><RichText text={m.body} names={names} onRef={onRef} /></div>}
              {m.proposalIds.map((pid) => {
                const p = proposals.find((x) => x.id === pid)
                return p ? <ProposalCard key={pid} p={p} canDecide={canDecide(p)} busy={busyId === pid} onAccept={() => onAccept(pid)} onReject={() => onReject(pid)} /> : null
              })}
            </div>
          </div>
        ),
      )}
      {live.map(([id, s]) => {
        const a = agentOf(s.agentId)
        return (
          <div key={id} className="grid grid-cols-[32px_1fr] gap-[11px] px-[22px] py-1.5">
            <BotAvatar color={a?.color ?? '#5F6670'} />
            <div>
              <div className="flex items-center gap-1.5 leading-5"><b className="text-[13.5px] font-semibold">{a?.name}</b><span className="text-[11px] text-tx3">正在输入…</span></div>
              <div className="whitespace-pre-wrap text-[13.5px] leading-[1.7] text-tx/90">{s.text}<span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-tx3 align-middle" /></div>
            </div>
          </div>
        )
      })}
      {agents.filter((a) => tools[a.id]).map((a) => (
        <div key={a.id} className="pl-[65px] text-[11.5px] text-tx3">{a.name} 正在调用 {tools[a.id]}…</div>
      ))}
    </div>
  )
}

export function Composer({ onSend, quotes, removeQuote, agents, disabled }: {
  onSend: (body: string) => Promise<void>
  quotes: QuoteRef[]
  removeQuote: (i: number) => void
  agents: AgentConfigDTO[]
  disabled?: boolean
}) {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [sending, setSending] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(220, el.scrollHeight) + 'px'
  }, [text, focus])
  useEffect(() => {
    if (quotes.length) ta.current?.focus()
  }, [quotes.length])
  const can = (text.trim() || quotes.length) && !sending && !disabled
  const send = async () => {
    if (!can) return
    setSending(true)
    try {
      await onSend(text.trim())
      setText('')
    } finally {
      setSending(false)
      ta.current?.focus()
    }
  }
  const expanded = focus || text || quotes.length
  return (
    <div className={cn('mx-4 mb-3.5 mt-1 shrink-0 rounded-xl border border-line bg-panel transition', expanded && 'border-tx3 shadow-[0_2px_10px_rgba(0,0,0,.04)]')}>
      {quotes.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-2.5 pt-2">
          {quotes.map((q, i) => (
            <span key={i} className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-chip py-0.5 pl-2 pr-1.5 text-[12px] text-tx2">
              <b className="font-mono text-[11.5px] font-semibold text-tx">{q.label}</b>
              <span className="max-w-[240px] truncate">{q.text}</span>
              <button onClick={() => removeQuote(i)} className="text-tx3 hover:text-tx">×</button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={ta}
        rows={1}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }}
        placeholder={disabled ? '需求进入实现后讨论区只读' : '描述规则或提出问题，Steve 会整理成提案 · @智能体 · #R1 引用条目'}
        className={cn('block max-h-[220px] w-full resize-none bg-transparent px-3 pb-0.5 pt-2.5 text-[13.5px] leading-relaxed text-tx outline-none placeholder:text-tx3', expanded ? 'min-h-[66px]' : 'min-h-[34px]')}
      />
      <div className="flex items-center gap-0.5 px-1.5 pb-1.5 pt-0.5">
        <div className="flex items-center gap-0.5">
          {agents.map((a) => (
            <button key={a.id} title={`@${a.name}`} onClick={() => setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@${a.name} `)} className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] text-tx2 hover:bg-hover">
              <AtSign size={12} />{a.name}
            </button>
          ))}
        </div>
        <span className={cn('ml-1.5 text-[11px] text-tx3 transition', expanded ? 'opacity-100' : 'opacity-0')}>Enter 发送 · Shift + Enter 换行</span>
        <span className="flex-1" />
        <button onClick={send} disabled={!can} className={cn('grid size-7 place-items-center rounded-full transition', can ? 'bg-inv text-invtx' : 'bg-chip text-tx3')}>
          <Send size={13} />
        </button>
      </div>
    </div>
  )
}
