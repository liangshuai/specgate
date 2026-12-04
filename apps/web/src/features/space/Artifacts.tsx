import { useEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import type { WebsocketProvider } from 'y-websocket'
import { Copy, History, Maximize2, MessageSquareQuote, Plus, Trash2 } from 'lucide-react'
import {
  acList,
  background,
  newQuestion,
  newRule,
  newTechSection,
  newUx,
  outOfScope,
  questions,
  rules,
  techSections,
  toMarkdownJSON,
  uxChecks,
  TECH_TITLES,
} from '@specgate/collab-core'
import type { ArtifactsJSON, GateStateDTO, TechKey } from '@specgate/shared'
import { Button, cn, IconButton, Pill } from '@specgate/ui'
import { YTextField } from './YTextField'

export type Tab = 'spec' | 'tech' | 'ac' | 'qs' | 'accept'

const findText = (arr: Y.Array<Y.Map<unknown>>, id: string, key: string) => arr.toArray().find((m) => m.get('id') === id)?.get(key) as Y.Text | undefined
const removeById = (arr: Y.Array<Y.Map<unknown>>, id: string) => {
  const i = arr.toArray().findIndex((m) => m.get('id') === id)
  if (i >= 0) arr.delete(i, 1)
}

async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = s
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

export function GateBar({ gate, onTarget, action }: { gate: GateStateDTO | null | undefined; onTarget: (tab: Tab, id?: string) => void; action?: React.ReactNode }) {
  if (!gate) return null
  const pct = gate.total ? gate.ready / gate.total : 0
  const blocking = gate.items.filter((i) => i.requirement === 'required' && !i.passed)
  return (
    <div className={cn('mx-[22px] mt-3 flex shrink-0 items-center gap-2.5 rounded-[10px] border border-line px-3 py-2', gate.passed && 'border-ok')}>
      <svg width="30" height="30" viewBox="0 0 36 36" className="shrink-0">
        <circle cx="18" cy="18" r="14" fill="none" stroke="var(--chip)" strokeWidth="4" />
        <circle cx="18" cy="18" r="14" fill="none" stroke={gate.passed ? 'var(--ok)' : 'var(--tx)'} strokeWidth="4" strokeDasharray="88" strokeDashoffset={88 * (1 - pct)} strokeLinecap="round" transform="rotate(-90 18 18)" style={{ transition: 'stroke-dashoffset .5s' }} />
      </svg>
      <div className="min-w-[150px] shrink-0">
        <div className="text-[12.5px] font-semibold leading-snug">{gate.passed ? '门禁全部通过，可以交给智能体实现' : `进入 AI 实现前还差 ${gate.blocking} 项`}</div>
        <div className="text-[11.5px] text-tx3">三方签核后交给智能体实现</div>
      </div>
      <div className="ml-auto flex flex-wrap justify-end gap-1.5">
        {blocking.slice(0, 5).map((i) => (
          <button key={i.key} onClick={() => onTarget(i.target.tab, i.target.id)} className="whitespace-nowrap rounded-md border border-dashed border-frame px-2 text-[11.5px] text-tx2 hover:border-tx3 hover:text-tx">
            {i.label}
          </button>
        ))}
        {blocking.length > 5 && <span className="text-[11.5px] text-tx3">+{blocking.length - 5}</span>}
        {action}
      </div>
    </div>
  )
}

interface PaneProps {
  doc: Y.Doc
  a: ArtifactsJSON
  provider: WebsocketProvider | null
  readOnly: boolean
  focusMap: Map<string, { name: string; color: string }[]>
  refCounts: Map<string, number>
  onQuote: (label: string, text: string) => void
  onShowRefs: (ref: string) => void
  flashId: string | null
}

function Editors({ users }: { users?: { name: string; color: string }[] }) {
  if (!users?.length) return null
  return (
    <span className="flex">
      {users.slice(0, 3).map((u, i) => (
        <span key={i} title={`${u.name} 正在编辑`} className="-ml-1 grid size-[18px] place-items-center rounded-full text-[8px] font-semibold text-white ring-2 ring-panel first:ml-0" style={{ background: u.color }}>{u.name.slice(-1)}</span>
      ))}
    </span>
  )
}

function Block({ id, label, flash, children, side }: { id: string; label: string; flash: boolean; children: React.ReactNode; side: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!flash || !ref.current) return
    ref.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    ref.current.classList.remove('flash')
    void ref.current.offsetWidth
    ref.current.classList.add('flash')
  }, [flash])
  return (
    <div ref={ref} data-block={id} className="group relative -mx-1.5 grid grid-cols-[34px_1fr_auto] items-start gap-2.5 rounded-lg py-2 pl-1.5 pr-2 hover:bg-soft [&+&]:shadow-[0_-1px_0_var(--line2)] hover:shadow-none">
      <span className="mt-px rounded-[5px] bg-chip text-center font-mono text-[11px] font-semibold leading-5 text-tx">{label}</span>
      <div className="min-w-0">{children}</div>
      <div className="flex items-center gap-1 pt-px">{side}</div>
    </div>
  )
}

function Actions({ onQuote, onCopy, onDelete }: { onQuote: () => void; onCopy: () => void; onDelete?: (() => void) | undefined }) {
  const b = 'grid h-[22px] w-6 place-items-center rounded-[5px] text-tx3 hover:bg-sel hover:text-tx'
  return (
    <span className="flex gap-px opacity-0 transition group-hover:opacity-100">
      <button title="引用到讨论" className={b} onClick={onQuote}><MessageSquareQuote size={13} /></button>
      <button title="复制" className={b} onClick={onCopy}><Copy size={13} /></button>
      {onDelete && <button title="删除" className={b} onClick={onDelete}><Trash2 size={13} /></button>}
    </span>
  )
}

const H2 = ({ children, note }: { children: React.ReactNode; note?: string }) => (
  <div className="mb-1.5 mt-5 flex items-baseline gap-2 text-[13.5px] font-semibold">
    {children}
    {note && <span className="text-[11.5px] font-normal text-tx3">{note}</span>}
  </div>
)

function SpecView({ doc, a, provider, readOnly, focusMap, refCounts, onQuote, onShowRefs, flashId }: PaneProps) {
  return (
    <>
      <H2>背景与目标</H2>
      <YTextField ytext={background(doc)} provider={provider} focusKey="spec.background" readOnly={readOnly} placeholder="点击填写背景与目标" />
      <H2 note="在讨论中用 #R1 引用 · 每条都需要被验收标准覆盖">业务规则</H2>
      {a.spec.rules.map((r) => {
        const label = `R${r.no ?? '?'}`
        const n = refCounts.get(label) ?? 0
        return (
          <Block key={r.id} id={r.id} label={label} flash={flashId === r.id}
            side={<>
              <Editors users={focusMap.get(`rule:${r.id}`)} />
              <Actions onQuote={() => onQuote(`#${label}`, r.text)} onCopy={() => copyText(`${label} ${r.text}`)} onDelete={readOnly ? undefined : () => removeById(rules(doc), r.id)} />
              {n > 0 && <button onClick={() => onShowRefs(label)} className="rounded-[5px] px-1.5 text-[11.5px] leading-5 text-tx2 hover:bg-sel">💬 {n}</button>}
              <Pill tone={r.status === 'agreed' ? 'ok' : 'warn'}>{r.status === 'agreed' ? '已共识' : '草稿'}</Pill>
            </>}>
            <YTextField ytext={findText(rules(doc), r.id, 'text')} provider={provider} focusKey={`rule:${r.id}`} readOnly={readOnly} />
            {r.source && <div className="text-[11.5px] text-tx3">{r.source.startsWith('proposal:') ? '来自采纳的提案' : r.source}</div>}
          </Block>
        )
      })}
      {!a.spec.rules.length && <div className="mt-2 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">还没有规则 · 在左侧描述规则，Steve 会整理成提案；也可以直接添加</div>}
      {!readOnly && (
        <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => rules(doc).push([newRule('', '手动添加')])}><Plus size={12} />添加规则（草稿）</Button>
      )}
      <H2 note="明确不做，防止智能体自行扩展">范围外</H2>
      <YTextField ytext={outOfScope(doc)} provider={provider} focusKey="spec.outOfScope" readOnly={readOnly} placeholder="明确不做的内容" />
    </>
  )
}

function TechView({ doc, a, provider, readOnly, focusMap }: PaneProps) {
  const missing = (Object.keys(TECH_TITLES) as TechKey[]).filter((k) => !a.tech.sections.some((s) => s.key === k))
  return (
    <>
      {!a.tech.sections.length && <div className="mt-3 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">技术方案未起草 · 在讨论中 @James 起草，或直接添加章节</div>}
      {a.tech.sections.map((s) => (
        <div key={s.id} className="group">
          <H2>
            {s.title}
            <Editors users={focusMap.get(`tech:${s.id}`)} />
            {!readOnly && <button onClick={() => removeById(techSections(doc), s.id)} className="ml-auto text-tx3 opacity-0 hover:text-err group-hover:opacity-100"><Trash2 size={13} /></button>}
          </H2>
          <YTextField ytext={findText(techSections(doc), s.id, 'body')} provider={provider} focusKey={`tech:${s.id}`} readOnly={readOnly} placeholder="填写内容" />
        </div>
      ))}
      {!readOnly && missing.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {missing.map((k) => <Button key={k} size="sm" variant="ghost" onClick={() => techSections(doc).push([newTechSection(k, TECH_TITLES[k], '')])}><Plus size={12} />{TECH_TITLES[k]}</Button>)}
        </div>
      )}
    </>
  )
}

function AcView({ doc, a, provider, readOnly, onQuote, flashId }: PaneProps) {
  const ruleNo = new Map(a.spec.rules.map((r) => [r.id, `R${r.no ?? '?'}`]))
  const covered = new Set(a.ac.flatMap((x) => x.ruleIds))
  const uncovered = a.spec.rules.filter((r) => !covered.has(r.id))
  return (
    <>
      <H2 note={`覆盖 ${a.spec.rules.length - uncovered.length} / ${a.spec.rules.length} 条规则`}>验收标准</H2>
      {a.ac.map((x) => {
        const label = `AC${x.no ?? '?'}`
        return (
          <Block key={x.id} id={x.id} label={label} flash={flashId === x.id}
            side={<>
              <Actions onQuote={() => onQuote(`#${label}`, `Given ${x.given} When ${x.when} Then ${x.then}`)} onCopy={() => copyText(`${label}\nGiven ${x.given}\nWhen ${x.when}\nThen ${x.then}`)} onDelete={readOnly ? undefined : () => removeById(acList(doc), x.id)} />
              <Pill tone="gray">{x.method.toUpperCase()}</Pill>
            </>}>
            {(['given', 'when', 'then'] as const).map((k) => (
              <div key={k} className="grid grid-cols-[46px_1fr] gap-2">
                <span className={cn('pt-1 font-mono text-[10px] font-bold', k === 'then' ? 'text-tx' : 'text-tx3')}>{k.toUpperCase()}</span>
                <YTextField ytext={findText(acList(doc), x.id, k)} provider={provider} focusKey={`ac:${x.id}:${k}`} readOnly={readOnly} className="text-[13px]" />
              </div>
            ))}
            <div className="mt-1 flex gap-1">{x.ruleIds.map((id) => <span key={id} className="rounded-[5px] bg-chip px-1.5 font-mono text-[11px] text-tx2">{ruleNo.get(id) ?? '已删除'}</span>)}</div>
          </Block>
        )
      })}
      {uncovered.map((r) => (
        <div key={r.id} className="mt-2 flex items-center gap-2.5 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">
          <span className="rounded-[5px] bg-chip px-1.5 font-mono text-[11px] font-semibold text-tx">R{r.no ?? '?'}</span>暂无验收标准 · 规则被采纳后 Kent 会自动补充
        </div>
      ))}
      <H2 note="主观体验类内容放这里，不写进 AC">体验抽查清单</H2>
      {a.uxChecks.map((u) => (
        <div key={u.id} className="group flex items-start gap-2">
          <span className="pt-1 text-tx3">☐</span>
          <YTextField ytext={findText(uxChecks(doc), u.id, 'text')} provider={provider} focusKey={`ux:${u.id}`} readOnly={readOnly} />
          {!readOnly && <button onClick={() => removeById(uxChecks(doc), u.id)} className="pt-1 text-tx3 opacity-0 hover:text-err group-hover:opacity-100"><Trash2 size={13} /></button>}
        </div>
      ))}
      {!readOnly && <Button variant="ghost" size="sm" className="mt-1" onClick={() => uxChecks(doc).push([newUx('')])}><Plus size={12} />添加抽查项</Button>}
    </>
  )
}

function QuestionsView({ doc, a, provider, readOnly, onQuote, flashId }: PaneProps) {
  const [closing, setClosing] = useState<string | null>(null)
  const [conclusion, setConclusion] = useState('')
  return (
    <>
      <H2 note="纪要和讨论中没有结论的事项，全部关闭后才能通过门禁">待确认</H2>
      {!a.questions.length && <div className="rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">没有待确认项</div>}
      {a.questions.map((q) => {
        const label = `Q${q.no ?? '?'}`
        return (
          <Block key={q.id} id={q.id} label={label} flash={flashId === q.id}
            side={<>
              <Actions onQuote={() => onQuote(`#${label}`, q.text)} onCopy={() => copyText(`${label} ${q.text}`)} />
              <Pill tone={q.status === 'open' ? 'warn' : 'ok'}>{q.status === 'open' ? '待讨论' : '已关闭'}</Pill>
            </>}>
            <YTextField ytext={findText(questions(doc), q.id, 'text')} provider={provider} focusKey={`q:${q.id}`} readOnly={readOnly} />
            {q.status === 'closed' && <div className="text-[12.5px] text-tx2">结论：{q.conclusion}</div>}
            {q.status === 'open' && !readOnly && (closing === q.id ? (
              <div className="mt-1 flex gap-1.5">
                <input autoFocus value={conclusion} onChange={(e) => setConclusion(e.target.value)} placeholder="填写结论" className="h-7 flex-1 rounded-md border border-line bg-panel px-2 text-[12.5px] outline-none focus:border-tx3" />
                <Button size="sm" variant="primary" onClick={() => {
                  const m = questions(doc).toArray().find((x) => x.get('id') === q.id)
                  if (m && conclusion.trim()) {
                    doc.transact(() => {
                      m.set('status', 'closed')
                      const t = m.get('conclusion') as Y.Text
                      t.delete(0, t.length)
                      t.insert(0, conclusion.trim())
                    }, 'local')
                  }
                  setClosing(null)
                  setConclusion('')
                }}>关闭</Button>
                <Button size="sm" onClick={() => setClosing(null)}>取消</Button>
              </div>
            ) : (
              <button onClick={() => setClosing(q.id)} className="mt-0.5 text-[12px] text-tx2 underline-offset-2 hover:text-tx hover:underline">填写结论并关闭</button>
            ))}
          </Block>
        )
      })}
      {!readOnly && <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => questions(doc).push([newQuestion('')])}><Plus size={12} />添加待确认项</Button>}
    </>
  )
}

export function ArtifactPane(props: PaneProps & {
  tab: Tab
  setTab: (t: Tab) => void
  gate: GateStateDTO | null | undefined
  onTarget: (tab: Tab, id?: string) => void
  status: string
  synced: boolean
  signable: ('spec' | 'tech' | 'ac')[]
  onSign: (a: 'spec' | 'tech' | 'ac') => void
  onFull: () => void
  full: boolean
  toast: (s: string) => void
  gateAction?: React.ReactNode
  topBar?: React.ReactNode
  acceptance: React.ReactNode
  showAccept: boolean
  onHistory: () => void
}) {
  const { a, tab, setTab } = props
  const openQ = a.questions.filter((q) => q.status === 'open').length
  const covered = new Set(a.ac.flatMap((x) => x.ruleIds))
  const missingAc = a.spec.rules.filter((r) => !covered.has(r.id)).length
  const tabs: [Tab, string, number?][] = [['spec', '需求规格'], ['tech', '技术方案'], ['ac', '验收标准', missingAc], ['qs', '待确认', openQ], ...(props.showAccept ? [['accept', '验收'] as [Tab, string]] : [])]
  const artifactKey = tab === 'qs' ? 'questions' : tab === 'accept' ? 'ac' : tab
  const signKey = tab === 'qs' || tab === 'accept' ? null : tab
  const signedItem = props.gate?.items.find((i) => i.key === `${signKey}_signed`)
  const docRef = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<{ x: number; y: number; text: string; label: string } | null>(null)

  const onMouseUp = () => {
    setTimeout(() => {
      const s = window.getSelection()
      const text = s?.toString().trim() ?? ''
      const el = docRef.current
      if (!s || !el || text.length < 2 || !s.anchorNode || !el.contains(s.anchorNode)) return setSel(null)
      const r = s.getRangeAt(0).getBoundingClientRect()
      const d = el.getBoundingClientRect()
      const block = (s.anchorNode.parentElement as HTMLElement | null)?.closest('[data-block]')
      const label = block?.querySelector('span')?.textContent ?? '引用'
      setSel({ x: r.left - d.left + r.width / 2 - 44, y: r.top - d.top + el.scrollTop - 34, text, label: label.startsWith('R') || label.startsWith('AC') || label.startsWith('Q') ? `#${label}` : '引用' })
    }, 10)
  }
  // textarea 内的选区：用 selectionStart/End 读取
  const onSelectTextarea = (e: React.SyntheticEvent) => {
    const t = e.target as HTMLTextAreaElement
    if (t.tagName !== 'TEXTAREA') return
    const text = t.value.slice(t.selectionStart, t.selectionEnd).trim()
    const el = docRef.current
    if (!el || text.length < 2) return
    const r = t.getBoundingClientRect()
    const d = el.getBoundingClientRect()
    const block = t.closest('[data-block]')
    const label = block?.querySelector('span')?.textContent ?? '引用'
    setSel({ x: Math.max(8, r.left - d.left + 40), y: r.top - d.top + el.scrollTop - 34, text, label: /^(R|AC|Q)/.test(label) ? `#${label}` : '引用' })
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-0.5 border-b border-line pl-3.5 pr-3.5">
        {tabs.map(([k, l, n]) => (
          <button key={k} onClick={() => setTab(k)} className={cn('flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[13px] text-tx2 hover:bg-hover hover:text-tx', tab === k && 'bg-sel font-semibold text-tx')}>
            {l}{n ? <span className="text-[10.5px] font-medium text-err">{k === 'ac' ? `缺 ${n}` : n}</span> : null}
          </button>
        ))}
        <span className="flex-1" />
        <span className={cn('mr-1.5 flex items-center gap-1 text-[11.5px]', props.synced ? 'text-tx3' : 'text-warn')} title="协同连接状态">
          <span className={cn('size-1.5 rounded-full', props.synced ? 'bg-ok' : 'bg-warn')} />{props.synced ? (props.readOnly ? '只读' : '已同步') : '连接中'}
        </span>
        <IconButton title="版本历史" onClick={props.onHistory}><History size={15} /></IconButton>
        <IconButton title={props.full ? '退出全屏' : '全屏'} active={props.full} onClick={props.onFull}><Maximize2 size={15} /></IconButton>
      </header>
      {props.topBar ?? <GateBar gate={props.gate} onTarget={props.onTarget} action={props.gateAction} />}
      <div ref={docRef} onMouseUp={onMouseUp} onSelect={onSelectTextarea} onMouseDown={() => setSel(null)} className="scroll relative min-h-0 flex-1 overflow-y-auto px-[22px] pb-10 pt-1">
        {sel && (
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onQuote(sel.label, sel.text); setSel(null) }} className="absolute z-30 inline-flex h-[26px] items-center gap-1 rounded-[7px] bg-inv px-2.5 text-[12px] text-invtx shadow-pop" style={{ left: Math.max(8, sel.x), top: sel.y }}>
            <MessageSquareQuote size={12} />引用到讨论
          </button>
        )}
        <div className="flex items-center gap-2 pb-0.5 pt-3 text-[11.5px] text-tx3">
          <span>{props.status}</span>
          <span className="flex-1" />
          {signKey && (signedItem?.passed ? (
            <Pill tone="ok">已签核</Pill>
          ) : props.signable.includes(signKey) ? (
            <Button size="sm" onClick={() => props.onSign(signKey)}>签核当前版本</Button>
          ) : null)}
          {tab !== 'accept' && <Button size="sm" onClick={async () => { await copyText(toMarkdownJSON(a, artifactKey)); props.toast('已复制为 Markdown') }}><Copy size={12} />复制 Markdown</Button>}
        </div>
        <div className="mb-0.5 mt-2 text-[20px] font-bold tracking-tight">{tab === 'spec' ? a.title : { tech: '技术方案', ac: '验收标准', qs: '待确认', accept: '验收证据' }[tab]}</div>
        {tab === 'spec' && <SpecView {...props} />}
        {tab === 'tech' && <TechView {...props} />}
        {tab === 'ac' && <AcView {...props} />}
        {tab === 'qs' && <QuestionsView {...props} />}
        {tab === 'accept' && props.acceptance}
      </div>
    </div>
  )
}
