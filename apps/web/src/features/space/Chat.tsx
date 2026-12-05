import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AtSign, BookOpen, Check, CornerUpLeft, Copy, FileText, Hash, ListPlus, Paperclip, Pencil, Search, Send, X } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { AttachmentDTO } from '@specgate/shared'
import type { AgentConfigDTO, MemberDTO, MessageDTO, ProposalDTO, QuoteRef } from '@specgate/shared'
import { Avatar, BotAvatar, Button, cn, Pill, Spinner } from '@specgate/ui'
import { useStreams } from '../../stores/ui'

const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

function AttachmentChip({ a, onRemove }: { a: AttachmentDTO; onRemove?: () => void }) {
  const { pid = '' } = useParams()
  const inner = (
    <>
      <FileText size={13} className="shrink-0 text-tx3" />
      <span className="max-w-[200px] truncate">{a.name}</span>
      <span className="text-[11px] text-tx3">{fmtSize(a.size)}</span>
    </>
  )
  const cls = 'inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-[12px] text-tx2'
  return onRemove ? (
    <span className={cls}>{inner}<button onClick={onRemove} className="text-tx3 hover:text-tx">×</button></span>
  ) : (
    <a href={`/api/projects/${pid}/uploads/${a.id}`} className={cn(cls, 'hover:border-tx3 hover:text-tx')} download>{inner}</a>
  )
}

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

export interface MessageActions {
  onReply?: (m: MessageDTO) => void
  onToRequirement?: (m: MessageDTO) => void
}

export function MessageList({ messages, reqId, channelId, members, agents, proposals, canDecide, onAccept, onReject, busyId, onRef, highlight, onReply, onToRequirement }: {
  messages: MessageDTO[]
  reqId?: string
  channelId?: string
  members: MemberDTO[]
  agents: AgentConfigDTO[]
  proposals: ProposalDTO[]
  canDecide: (p: ProposalDTO) => boolean
  onAccept: (id: string) => void
  onReject: (id: string) => void
  busyId: string | null
  onRef: (ref: string) => void
  highlight: string | null
} & MessageActions) {
  const { pid = '' } = useParams()
  const box = useRef<HTMLDivElement>(null)
  const streams = useStreams((s) => s.streams)
  const tools = useStreams((s) => s.tools)
  const topic = reqId ? `req:${reqId}` : `channel:${channelId}`
  const live = Object.entries(streams).filter(([id, s]) => s.topic === topic && !messages.some((m) => m.id === id))
  const names = [...members.map((m) => m.name), ...agents.map((a) => a.name)]
  const stick = useRef(true)
  useLayoutEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight
  })
  const flashEls = (els: HTMLElement[]) => {
    els[0]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    els.forEach((e) => {
      e.classList.remove('flash')
      void e.offsetWidth
      e.classList.add('flash')
    })
  }
  useEffect(() => {
    if (!highlight || !box.current) return
    const ref = highlight.split('|')[0]
    flashEls([...box.current.querySelectorAll<HTMLElement>(`[data-refs~="${ref}"]`)])
  }, [highlight])
  const jumpTo = (mid: string) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-mid="${mid}"]`)
    if (el) flashEls([el])
  }
  const agentOf = (id: string | null) => agents.find((a) => a.id === id)
  const act = 'grid size-6 place-items-center rounded-[5px] text-tx3 hover:bg-sel hover:text-tx'
  return (
    <div ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }} className="scroll min-h-0 flex-1 overflow-y-auto pb-1.5 pt-3">
      {messages.map((m) =>
        m.authorKind === 'system' ? (
          <div key={m.id} data-mid={m.id} className="flex py-1 pl-[65px] pr-[22px]">
            <span className="inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-0.5 text-[12px] text-tx2">
              {m.replyTo && <button onClick={() => jumpTo(m.replyTo!.id)} className="text-tx3 hover:text-tx"><CornerUpLeft size={11} /></button>}
              {m.body}<time className="text-[11px] text-tx3">{time(m.createdAt)}</time>
            </span>
          </div>
        ) : (
          <div key={m.id} data-mid={m.id} data-refs={m.refs.join(' ')} className="group/msg relative grid grid-cols-[32px_1fr] gap-[11px] px-[22px] py-1.5 hover:bg-soft">
            {m.authorKind === 'agent' ? <BotAvatar color={agentOf(m.authorId)?.color ?? '#5F6670'} /> : <Avatar text={members.find((x) => x.userId === m.authorId)?.initials ?? m.authorName} />}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 leading-5">
                <b className="text-[13.5px] font-semibold">{m.authorName}</b>
                {m.authorKind === 'agent' && <span className="rounded bg-chip px-1.5 text-[10.5px] font-medium leading-4 text-tx2">{agentOf(m.authorId)?.role}</span>}
                <time className="text-[11px] text-tx3">{time(m.createdAt)}</time>
              </div>
              {m.replyTo && (
                <button onClick={() => jumpTo(m.replyTo!.id)} className="my-0.5 flex max-w-full items-center gap-1.5 rounded-md border-l-2 border-tx3/50 bg-chip/60 px-2 py-0.5 text-left text-[12px] text-tx3 hover:text-tx2">
                  <CornerUpLeft size={11} className="shrink-0" /><b className="shrink-0 font-medium text-tx2">{m.replyTo.authorName}</b><span className="truncate">{m.replyTo.excerpt}</span>
                </button>
              )}
              {m.quotes.length > 0 && (
                <div className="my-0.5 border-l-2 border-line pl-2 text-[12.5px] text-tx3">
                  {m.quotes.map((q, i) => <div key={i}><b className="font-mono text-tx2">{q.label}</b> {q.text.slice(0, 120)}</div>)}
                </div>
              )}
              {m.body && <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.7] text-tx/90"><RichText text={m.body} names={names} onRef={onRef} /></div>}
              {m.kbRefs.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {m.kbRefs.map((k) => (
                    <Link key={k.id} to={`/p/${pid}/kb?doc=${k.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-[12px] text-tx2 hover:border-tx3 hover:text-tx">
                      <BookOpen size={12} className="text-blue" />{k.name}<span className="text-[11px] text-tx3">{k.category}</span>
                    </Link>
                  ))}
                </div>
              )}
              {m.attachments.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{m.attachments.map((a) => <AttachmentChip key={a.id} a={a} />)}</div>}
              {m.proposalIds.map((pid) => {
                const p = proposals.find((x) => x.id === pid)
                return p ? <ProposalCard key={pid} p={p} canDecide={canDecide(p)} busy={busyId === pid} onAccept={() => onAccept(pid)} onReject={() => onReject(pid)} /> : null
              })}
            </div>
            <div className="absolute right-4 top-0.5 hidden gap-px rounded-[7px] border border-line bg-panel p-0.5 shadow-sm group-hover/msg:flex">
              {onReply && <button title="回复" className={act} onClick={() => onReply(m)}><CornerUpLeft size={13} /></button>}
              <button title="复制文本" className={act} onClick={() => navigator.clipboard.writeText(m.body)}><Copy size={13} /></button>
              {onToRequirement && m.body && <button title="转为需求" className={act} onClick={() => onToRequirement(m)}><ListPlus size={13} /></button>}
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
      {agents.filter((a) => tools[a.id]?.topic === topic).map((a) => (
        <div key={a.id} className="pl-[65px] text-[11.5px] text-tx3">{a.name} 正在{TOOL_LABEL[tools[a.id]!.tool] ?? `调用 ${tools[a.id]!.tool}`}…</div>
      ))}
    </div>
  )
}

const TOOL_LABEL: Record<string, string> = { read_artifacts: '读取产物', read_messages: '读取讨论', search_kb: '检索知识库', read_kb_doc: '阅读知识库文档', propose_change: '提交提案', search_code: '检索代码', read_code: '阅读代码', list_code_files: '浏览代码目录', search_specs: '检索历史规约', read_spec: '阅读历史规约', use_skill: '加载技能', submit_split: '提交拆分' }

type KbRef = { id: string; name: string; category: string }
type Suggest = { kind: '@' | '#'; q: string; start: number; items: { key: string; label: string; sub: string; insert: string; bot?: string }[] }

export function Composer({ onSend, quotes, removeQuote, agents, members, refOptions = [], disabled, placeholder, replyTo, clearReply }: {
  onSend: (body: string, attachmentIds: string[], kbRefs: string[]) => Promise<void>
  quotes: QuoteRef[]
  removeQuote: (i: number) => void
  agents: AgentConfigDTO[]
  members: MemberDTO[]
  /** # 引用候选：R1 / AC1 / Q1 */
  refOptions?: { label: string; text: string }[]
  disabled?: boolean
  placeholder?: string
  replyTo?: MessageDTO | null
  clearReply?: () => void
}) {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [sending, setSending] = useState(false)
  const [files, setFiles] = useState<AttachmentDTO[]>([])
  const [docs, setDocs] = useState<KbRef[]>([])
  const [uploading, setUploading] = useState(0)
  const [upErr, setUpErr] = useState('')
  const [sug, setSug] = useState<Suggest | null>(null)
  const [sugIdx, setSugIdx] = useState(0)
  const [kbOpen, setKbOpen] = useState(false)
  const fileIn = useRef<HTMLInputElement>(null)
  const { pid = '' } = useParams()
  const ta = useRef<HTMLTextAreaElement>(null)
  const upload = async (list: FileList | File[]) => {
    setUpErr('')
    for (const f of list) {
      if (f.size > 20 * 1024 * 1024) {
        setUpErr(`${f.name} 超过 20 MB`)
        continue
      }
      setUploading((n) => n + 1)
      try {
        const fd = new FormData()
        fd.append('file', f)
        const res = await fetch(`/api/projects/${pid}/uploads`, { method: 'POST', body: fd, credentials: 'include' })
        const j = await res.json()
        if (!res.ok) setUpErr(j.error?.message ?? '上传失败')
        else setFiles((x) => [...x, j.attachment])
      } finally {
        setUploading((n) => n - 1)
      }
    }
    if (fileIn.current) fileIn.current.value = ''
  }
  const composing = useRef(false)
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(220, el.scrollHeight) + 'px'
  }, [text, focus])
  useEffect(() => {
    if (quotes.length || replyTo) ta.current?.focus()
  }, [quotes.length, replyTo])

  const people = useMemo(
    () => [
      ...agents.map((a) => ({ key: a.id, label: a.name, sub: a.role, insert: `@${a.name} `, bot: a.color })),
      ...members.map((m) => ({ key: m.userId, label: m.name, sub: m.email, insert: `@${m.name} ` })),
    ],
    [agents, members],
  )
  /** 根据光标前的文本判断是否在输入 @ 或 # */
  const detect = (value: string, caret: number) => {
    const before = value.slice(0, caret)
    const m = before.match(/(^|\s)([@#])([^\s@#]*)$/)
    if (!m) return setSug(null)
    const kind = m[2] as '@' | '#'
    const q = m[3]!.toLowerCase()
    const items =
      kind === '@'
        ? people.filter((p) => p.label.toLowerCase().includes(q))
        : refOptions.filter((r) => r.label.toLowerCase().includes(q)).map((r) => ({ key: r.label, label: r.label, sub: r.text, insert: `#${r.label} ` }))
    if (!items.length) return setSug(null)
    setSug({ kind, q, start: caret - m[3]!.length - 1, items: items.slice(0, 8) })
    setSugIdx(0)
  }
  const pick = (it: Suggest['items'][number]) => {
    const el = ta.current
    if (!el || !sug) return
    const caret = el.selectionStart
    const next = text.slice(0, sug.start) + it.insert + text.slice(caret)
    setText(next)
    setSug(null)
    requestAnimationFrame(() => {
      el.focus()
      const pos = sug.start + it.insert.length
      el.setSelectionRange(pos, pos)
    })
  }
  const triggerAt = () => {
    const el = ta.current
    if (!el) return
    const caret = el.selectionStart ?? text.length
    const pre = text.slice(0, caret)
    const ins = (pre && !pre.endsWith(' ') ? ' ' : '') + '@'
    const next = pre + ins + text.slice(caret)
    setText(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret + ins.length, caret + ins.length)
      detect(next, caret + ins.length)
    })
  }

  const can = (text.trim() || quotes.length || files.length || docs.length) && !sending && !disabled && !uploading
  const send = async () => {
    if (!can) return
    setSending(true)
    try {
      await onSend(text.trim(), files.map((f) => f.id), docs.map((d) => d.id))
      setText('')
      setFiles([])
      setDocs([])
      clearReply?.()
    } finally {
      setSending(false)
      ta.current?.focus()
    }
  }
  const expanded = focus || text || quotes.length || files.length || docs.length || replyTo
  return (
    <div
      onDragOver={(e) => { if (!disabled && e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={(e) => { if (disabled || !e.dataTransfer.files.length) return; e.preventDefault(); void upload(e.dataTransfer.files) }}
      className={cn('relative mx-4 mb-3.5 mt-1 shrink-0 rounded-xl border border-line bg-panel transition', expanded && 'border-tx3 shadow-[0_2px_10px_rgba(0,0,0,.04)]')}
    >
      {sug && (
        <div className="absolute bottom-full left-2 z-40 mb-1.5 w-[300px] overflow-hidden rounded-[10px] border border-line bg-panel py-1 shadow-pop">
          <div className="px-2.5 pb-1 text-[11px] text-tx3">{sug.kind === '@' ? '提及成员或智能体' : '引用条目'} · ↑↓ 选择 · Enter 确认</div>
          {sug.items.map((it, i) => (
            <button key={it.key} onMouseDown={(e) => { e.preventDefault(); pick(it) }} onMouseEnter={() => setSugIdx(i)} className={cn('flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12.5px]', i === sugIdx && 'bg-sel')}>
              {sug.kind === '@' ? (it.bot ? <BotAvatar color={it.bot} size={18} /> : <Avatar text={it.label} size={18} />) : <Hash size={13} className="text-tx3" />}
              <span className="font-medium">{it.label}</span>
              <span className="min-w-0 flex-1 truncate text-[11.5px] text-tx3">{it.sub}</span>
            </button>
          ))}
        </div>
      )}
      {kbOpen && <KbPicker pid={pid} onPick={(d) => { setDocs((x) => (x.some((y) => y.id === d.id) ? x : [...x, d])); setKbOpen(false); ta.current?.focus() }} onClose={() => setKbOpen(false)} />}
      {replyTo && (
        <div className="flex items-center gap-1.5 border-b border-line2 px-3 py-1.5 text-[12px] text-tx3">
          <CornerUpLeft size={12} />回复 <b className="font-medium text-tx2">{replyTo.authorName}</b><span className="min-w-0 flex-1 truncate">{replyTo.body || '（附件）'}</span>
          <button onClick={clearReply} className="text-tx3 hover:text-tx"><X size={13} /></button>
        </div>
      )}
      {(files.length > 0 || docs.length > 0 || uploading > 0 || upErr) && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 pt-2">
          {docs.map((d) => (
            <span key={d.id} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-[12px] text-tx2">
              <BookOpen size={12} className="text-blue" />{d.name}<button onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))} className="text-tx3 hover:text-tx">×</button>
            </span>
          ))}
          {files.map((f) => <AttachmentChip key={f.id} a={f} onRemove={() => setFiles((x) => x.filter((y) => y.id !== f.id))} />)}
          {uploading > 0 && <span className="inline-flex items-center gap-1.5 text-[12px] text-tx3"><Spinner size={12} />上传中</span>}
          {upErr && <span className="text-[12px] text-err">{upErr}</span>}
        </div>
      )}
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
        onChange={(e) => { setText(e.target.value); detect(e.target.value, e.target.selectionStart) }}
        onClick={(e) => detect(text, e.currentTarget.selectionStart)}
        onFocus={() => setFocus(true)}
        onBlur={() => { setFocus(false); setTimeout(() => setSug(null), 100) }}
        onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); void upload(fs) } }}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
        onKeyDown={(e) => {
          if (sug) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSugIdx((i) => (i + 1) % sug.items.length); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSugIdx((i) => (i - 1 + sug.items.length) % sug.items.length); return }
            if ((e.key === 'Enter' || e.key === 'Tab') && !composing.current) { e.preventDefault(); pick(sug.items[sugIdx]!); return }
            if (e.key === 'Escape') { setSug(null); return }
          }
          if (e.key === 'Escape' && replyTo) clearReply?.()
          if (e.key === 'Enter' && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }}
        placeholder={disabled ? '需求进入实现后讨论区只读' : (placeholder ?? '描述规则或提出问题，Steve 会整理成提案 · 输入 @ 提及 · 输入 # 引用条目')}
        className={cn('block max-h-[220px] w-full resize-none bg-transparent px-3 pb-0.5 pt-2.5 text-[13.5px] leading-relaxed text-tx outline-none placeholder:text-tx3', expanded ? 'min-h-[66px]' : 'min-h-[34px]')}
      />
      <div className="flex items-center gap-0.5 px-1.5 pb-1.5 pt-0.5">
        <button title="上传附件（20 MB 以内，文档会提取文本供智能体阅读）" disabled={disabled} onClick={() => fileIn.current?.click()} className="grid size-7 place-items-center rounded-md text-tx2 hover:bg-hover disabled:opacity-40">
          <Paperclip size={14} />
        </button>
        <input ref={fileIn} type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
        <button title="提及成员或智能体" disabled={disabled} onClick={triggerAt} className="grid size-7 place-items-center rounded-md text-tx2 hover:bg-hover disabled:opacity-40">
          <AtSign size={14} />
        </button>
        <button title="引用知识库文档（智能体会读取全文）" disabled={disabled} onClick={() => setKbOpen((v) => !v)} className={cn('grid size-7 place-items-center rounded-md text-tx2 hover:bg-hover disabled:opacity-40', kbOpen && 'bg-sel text-tx')}>
          <BookOpen size={14} />
        </button>
        <span className={cn('ml-1.5 text-[11px] text-tx3 transition', expanded ? 'opacity-100' : 'opacity-0')}>Enter 发送 · Shift + Enter 换行</span>
        <span className="flex-1" />
        <button onClick={send} disabled={!can} className={cn('grid size-7 place-items-center rounded-full transition', can ? 'bg-inv text-invtx' : 'bg-chip text-tx3')}>
          <Send size={13} />
        </button>
      </div>
    </div>
  )
}

function KbPicker({ pid, onPick, onClose }: { pid: string; onPick: (d: KbRef) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const list = useQuery({
    queryKey: ['kb-pick', pid, q],
    queryFn: async () =>
      q.trim()
        ? (await api<{ results: { id: string; name: string; category: string; snippet: string }[] }>(`/api/projects/${pid}/kb?q=${encodeURIComponent(q.trim())}`)).results
        : (await api<{ docs: { id: string; name: string; category: string }[] }>(`/api/projects/${pid}/kb`)).docs.map((d) => ({ ...d, snippet: '' })),
  })
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="absolute bottom-full left-2 z-40 mb-1.5 w-[360px] overflow-hidden rounded-[10px] border border-line bg-panel shadow-pop">
      <label className="flex h-9 items-center gap-1.5 border-b border-line2 px-2.5 text-tx3">
        <Search size={13} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索知识库，选择后智能体会读取全文" className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
        <button onClick={onClose}><X size={13} /></button>
      </label>
      <div className="scroll max-h-[260px] overflow-auto py-1">
        {!list.data?.length && <div className="py-6 text-center text-[12px] text-tx3">没有文档</div>}
        {list.data?.map((d) => (
          <button key={d.id} onClick={() => onPick({ id: d.id, name: d.name, category: d.category })} className="block w-full px-2.5 py-1.5 text-left hover:bg-soft">
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium"><BookOpen size={12} className="text-tx3" />{d.name}<span className="ml-auto text-[11px] font-normal text-tx3">{d.category}</span></div>
            {d.snippet && <div className="truncate text-[11.5px] text-tx3">{d.snippet.replace(/[【】]/g, '')}</div>}
          </button>
        ))}
      </div>
    </div>
  )
}
