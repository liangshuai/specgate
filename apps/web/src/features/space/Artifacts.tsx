import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import type { WebsocketProvider } from 'y-websocket'
import { ArrowDown, ArrowUp, Copy, CopyPlus, GripVertical, History, Maximize2, MessageSquareQuote, Plus, Trash2 } from 'lucide-react'
import {
  acList,
  background,
  newAc,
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
import type { AcMethod, ArtifactsJSON, GateStateDTO, SignoffKey, TechKey } from '@specgate/shared'
import { Button, cn, IconButton, Pill } from '@specgate/ui'
import { CollabEditor, type EditorSelection } from './CollabEditor'
import { DesignView } from './Design'
import { RefsView } from './Refs'

export type Tab = 'spec' | 'design' | 'tech' | 'ac' | 'qs' | 'refs' | 'accept'

const findMap = (arr: Y.Array<Y.Map<unknown>>, id: string) => arr.toArray().find((m) => m.get('id') === id)
const findText = (arr: Y.Array<Y.Map<unknown>>, id: string, key: string) => findMap(arr, id)?.get(key) as Y.Text | undefined
const removeById = (arr: Y.Array<Y.Map<unknown>>, id: string) => {
  const i = arr.toArray().findIndex((m) => m.get('id') === id)
  if (i >= 0) arr.delete(i, 1)
}
/** 调整顺序：Y.Map 不能移动，克隆后删除再插入（编号不变） */
export function moveItem(arr: Y.Array<Y.Map<unknown>>, id: string, to: number) {
  const from = arr.toArray().findIndex((m) => m.get('id') === id)
  if (from < 0 || to < 0 || to >= arr.length || from === to) return
  arr.doc!.transact(() => {
    const c = arr.get(from).clone()
    arr.delete(from, 1)
    arr.insert(to, [c])
  }, 'local')
}
function duplicate(arr: Y.Array<Y.Map<unknown>>, id: string) {
  const i = arr.toArray().findIndex((m) => m.get('id') === id)
  if (i < 0) return
  const c = arr.get(i).clone()
  c.set('id', Math.random().toString(36).slice(2, 12))
  c.set('no', null)
  if (c.has('status')) c.set('status', 'draft')
  arr.insert(i + 1, [c])
}

export async function copyText(s: string) {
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

export function GateBar({ gate, onOpen, action }: { gate: GateStateDTO | null | undefined; onOpen: () => void; action?: React.ReactNode }) {
  if (!gate) return null
  const pct = gate.total ? gate.ready / gate.total : 0
  const blocking = gate.items.filter((i) => i.requirement === 'required' && !i.passed)
  const waived = gate.items.filter((i) => i.waived).length
  return (
    <div className={cn('mx-[22px] mt-3 flex shrink-0 items-center gap-2.5 rounded-[10px] border border-line px-3 py-2', gate.passed && 'border-ok')}>
      <button onClick={onOpen} title="查看门禁详情" className="flex min-w-0 items-center gap-2.5 text-left">
        <svg width="30" height="30" viewBox="0 0 36 36" className="shrink-0">
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--chip)" strokeWidth="4" />
          <circle cx="18" cy="18" r="14" fill="none" stroke={gate.passed ? 'var(--ok)' : 'var(--tx)'} strokeWidth="4" strokeDasharray="88" strokeDashoffset={88 * (1 - pct)} strokeLinecap="round" transform="rotate(-90 18 18)" style={{ transition: 'stroke-dashoffset .5s' }} />
        </svg>
        <div className="min-w-[150px] shrink-0">
          <div className="text-[12.5px] font-semibold leading-snug">{gate.passed ? '门禁全部通过，可以交给智能体实现' : `进入 AI 实现前还差 ${gate.blocking} 项`}</div>
          <div className="text-[11.5px] text-tx3 hover:text-tx2">必须项 {gate.ready}/{gate.total}{waived ? ` · 豁免 ${waived}` : ''} · 查看详情 ›</div>
        </div>
      </button>
      <div className="ml-auto flex flex-wrap justify-end gap-1.5">
        {blocking.slice(0, 4).map((i) => (
          <button key={i.key} onClick={onOpen} className="whitespace-nowrap rounded-md border border-dashed border-frame px-2 text-[11.5px] text-tx2 hover:border-tx3 hover:text-tx">
            {i.label}
          </button>
        ))}
        {blocking.length > 4 && <button onClick={onOpen} className="text-[11.5px] text-tx3 hover:text-tx">+{blocking.length - 4}</button>}
        {action}
      </div>
    </div>
  )
}

export interface PaneProps {
  pid: string
  n: number
  doc: Y.Doc
  a: ArtifactsJSON
  provider: WebsocketProvider | null
  readOnly: boolean
  userName: string
  focusMap: Map<string, { name: string; color: string }[]>
  refCounts: Map<string, number>
  signable: SignoffKey[]
  onQuote: (label: string, text: string) => void
  onShowRefs: (ref: string) => void
  onSelection: (label: string, s: EditorSelection | null) => void
  flashId: string | null
  toast: (s: string) => void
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

/** 条目块：编号、拖拽排序、悬浮操作 */
function Block({ id, label, flash, children, side, arr, index, readOnly }: { id: string; label: string; flash: boolean; children: React.ReactNode; side: React.ReactNode; arr?: Y.Array<Y.Map<unknown>>; index?: number; readOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!flash || !ref.current) return
    ref.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    ref.current.classList.remove('flash')
    void ref.current.offsetWidth
    ref.current.classList.add('flash')
  }, [flash])
  const dnd = arr && !readOnly && index != null
  return (
    <div
      ref={ref}
      data-block={id}
      data-label={label}
      onDragOver={dnd ? (e) => { if (e.dataTransfer.types.includes('sg/item')) { e.preventDefault(); setOver(true) } } : undefined}
      onDragLeave={() => setOver(false)}
      onDrop={dnd ? (e) => { setOver(false); const src = e.dataTransfer.getData('sg/item'); if (src) moveItem(arr, src, index) } : undefined}
      className={cn('group relative -mx-1.5 grid grid-cols-[34px_1fr_auto] items-start gap-2.5 rounded-lg py-2 pl-1.5 pr-2 hover:bg-soft [&+&]:shadow-[0_-1px_0_var(--line2)] hover:shadow-none', over && 'shadow-[0_-2px_0_var(--blue)]!')}
    >
      <span className="relative mt-px">
        <span className="block rounded-[5px] bg-chip text-center font-mono text-[11px] font-semibold leading-5 text-tx">{label}</span>
        {dnd && (
          <span draggable onDragStart={(e) => e.dataTransfer.setData('sg/item', id)} title="拖动排序" className="absolute -left-4 top-0.5 hidden cursor-grab text-tx3 group-hover:block">
            <GripVertical size={13} />
          </span>
        )}
      </span>
      <div className="min-w-0">{children}</div>
      <div className="flex items-center gap-1 pt-px">{side}</div>
    </div>
  )
}

function Actions({ onQuote, onCopy, onDelete, onUp, onDown, onDup, inline }: { onQuote: () => void; onCopy: () => void; onDelete?: (() => void) | undefined; onUp?: () => void; onDown?: () => void; onDup?: () => void; inline?: boolean }) {
  const b = 'grid h-[22px] w-6 place-items-center rounded-[5px] text-tx3 hover:bg-sel hover:text-tx'
  return (
    <span className={inline ? 'flex gap-px opacity-0 transition group-hover:opacity-100' : 'pointer-events-none absolute -top-3 right-2 z-10 flex gap-px rounded-[7px] border border-line bg-panel p-0.5 opacity-0 shadow-sm transition group-hover:pointer-events-auto group-hover:opacity-100'}>
      <button title="引用到讨论" className={b} onClick={onQuote}><MessageSquareQuote size={13} /></button>
      <button title="复制文本" className={b} onClick={onCopy}><Copy size={13} /></button>
      {onDup && <button title="复制一条" className={b} onClick={onDup}><CopyPlus size={13} /></button>}
      {onUp && <button title="上移" className={b} onClick={onUp}><ArrowUp size={13} /></button>}
      {onDown && <button title="下移" className={b} onClick={onDown}><ArrowDown size={13} /></button>}
      {onDelete && <button title="删除" className={b} onClick={() => confirm('删除这一条？') && onDelete()}><Trash2 size={13} /></button>}
    </span>
  )
}

const H2 = ({ children, note }: { children: React.ReactNode; note?: string }) => (
  <div className="mb-1.5 mt-5 flex items-baseline gap-2 text-[13.5px] font-semibold">
    {children}
    {note && <span className="text-[11.5px] font-normal text-tx3">{note}</span>}
  </div>
)

function SpecView({ doc, a, provider, readOnly, focusMap, refCounts, onQuote, onShowRefs, onSelection, flashId, signable }: PaneProps) {
  const canAgree = signable.includes('spec')
  return (
    <>
      <H2>背景与目标</H2>
      <CollabEditor ytext={background(doc)} provider={provider} focusKey="spec.background" readOnly={readOnly} rich placeholder="点击填写背景与目标，支持 Markdown" onSelection={(s) => onSelection('背景', s)} />
      <H2 note="在讨论中用 #R1 引用 · 拖动编号排序 · 每条都需要被验收标准覆盖">业务规则</H2>
      {a.spec.rules.map((r, i) => {
        const label = `R${r.no ?? '?'}`
        const n = refCounts.get(label) ?? 0
        const arr = rules(doc)
        return (
          <Block key={r.id} id={r.id} label={label} flash={flashId === r.id} arr={arr} index={i} readOnly={readOnly}
            side={<>
              <Editors users={focusMap.get(`rule:${r.id}`)} />
              <Actions
                onQuote={() => onQuote(`#${label}`, r.text)}
                onCopy={() => copyText(`${label} ${r.text}`)}
                onDelete={readOnly ? undefined : () => removeById(arr, r.id)}
                onUp={readOnly || i === 0 ? undefined : () => moveItem(arr, r.id, i - 1)}
                onDown={readOnly || i === a.spec.rules.length - 1 ? undefined : () => moveItem(arr, r.id, i + 1)}
                onDup={readOnly ? undefined : () => duplicate(arr, r.id)}
              />
              {n > 0 && <button onClick={() => onShowRefs(label)} className="rounded-[5px] px-1.5 text-[11.5px] leading-5 text-tx2 hover:bg-sel">💬 {n}</button>}
              <button
                disabled={readOnly || !canAgree}
                title={canAgree ? '点击切换共识状态' : '由需求规格签核人确认共识'}
                onClick={() => findMap(arr, r.id)?.set('status', r.status === 'agreed' ? 'draft' : 'agreed')}
              >
                <Pill tone={r.status === 'agreed' ? 'ok' : 'warn'}>{r.status === 'agreed' ? '已共识' : '草稿'}</Pill>
              </button>
            </>}>
            <CollabEditor ytext={findText(arr, r.id, 'text')} provider={provider} focusKey={`rule:${r.id}`} readOnly={readOnly} placeholder="描述一条可验证的业务规则" onSelection={(s) => onSelection(`#${label}`, s)} />
            {r.source && <div className="text-[11.5px] text-tx3">{r.source.startsWith('proposal:') ? '来自采纳的提案' : r.source}</div>}
          </Block>
        )
      })}
      {!a.spec.rules.length && <div className="mt-2 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">还没有规则 · 在左侧描述规则，Steve 会整理成提案；也可以直接添加</div>}
      {!readOnly && (
        <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => rules(doc).push([newRule('', '手动添加')])}><Plus size={12} />添加规则（草稿）</Button>
      )}
      <H2 note="明确不做，防止智能体自行扩展">范围外</H2>
      <CollabEditor ytext={outOfScope(doc)} provider={provider} focusKey="spec.outOfScope" readOnly={readOnly} rich placeholder="明确不做的内容" onSelection={(s) => onSelection('范围外', s)} />
    </>
  )
}

function TechView({ doc, a, provider, readOnly, focusMap, onQuote, onSelection, flashId }: PaneProps) {
  const missing = (Object.keys(TECH_TITLES) as TechKey[]).filter((k) => k === 'other' || !a.tech.sections.some((s) => s.key === k))
  const arr = techSections(doc)
  return (
    <>
      {!a.tech.sections.length && <div className="mt-3 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">技术方案未起草 · 在讨论中 @James 起草（会参考关联代码库），或直接添加章节</div>}
      {a.tech.sections.map((s, i) => (
        <div key={s.id} data-block={s.id} data-label={s.title} className={cn('group relative mt-5 rounded-lg', flashId === s.id && 'flash')}>
          <div className="mb-1.5 flex items-center gap-2">
            <input
              value={s.title}
              readOnly={readOnly}
              onChange={(e) => findMap(arr, s.id)?.set('title', e.target.value)}
              className="min-w-0 flex-1 rounded bg-transparent px-1 -mx-1 text-[13.5px] font-semibold outline-none focus:bg-soft"
            />
            <Editors users={focusMap.get(`tech:${s.id}`)} />
            <Actions
              inline
              onQuote={() => onQuote(s.title, s.body)}
              onCopy={() => copyText(`## ${s.title}\n\n${s.body}`)}
              onDelete={readOnly ? undefined : () => removeById(arr, s.id)}
              onUp={readOnly || i === 0 ? undefined : () => moveItem(arr, s.id, i - 1)}
              onDown={readOnly || i === a.tech.sections.length - 1 ? undefined : () => moveItem(arr, s.id, i + 1)}
            />
          </div>
          <CollabEditor ytext={findText(arr, s.id, 'body')} provider={provider} focusKey={`tech:${s.id}`} readOnly={readOnly} rich placeholder="支持 Markdown：列表、表格、代码块" onSelection={(sel) => onSelection(s.title, sel)} />
        </div>
      ))}
      {!readOnly && missing.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {missing.map((k) => <Button key={k} size="sm" variant="ghost" onClick={() => arr.push([newTechSection(k, k === 'other' ? '新章节' : TECH_TITLES[k], '')])}><Plus size={12} />{k === 'other' ? '自定义章节' : TECH_TITLES[k]}</Button>)}
        </div>
      )}
    </>
  )
}

const METHODS: AcMethod[] = ['api', 'e2e', 'unit', 'manual']

function AcView({ doc, a, provider, readOnly, onQuote, onSelection, flashId }: PaneProps) {
  const ruleNo = new Map(a.spec.rules.map((r) => [r.id, `R${r.no ?? '?'}`]))
  const covered = new Set(a.ac.flatMap((x) => x.ruleIds))
  const uncovered = a.spec.rules.filter((r) => !covered.has(r.id))
  const arr = acList(doc)
  const [picking, setPicking] = useState<string | null>(null)
  const toggleRule = (acId: string, ruleId: string) => {
    const m = findMap(arr, acId)
    const ids = m?.get('ruleIds') as Y.Array<string> | undefined
    if (!ids) return
    const i = ids.toArray().indexOf(ruleId)
    if (i >= 0) ids.delete(i, 1)
    else ids.push([ruleId])
  }
  return (
    <>
      <H2 note={`覆盖 ${a.spec.rules.length - uncovered.length} / ${a.spec.rules.length} 条规则`}>验收标准</H2>
      {a.ac.map((x, i) => {
        const label = `AC${x.no ?? '?'}`
        return (
          <Block key={x.id} id={x.id} label={label} flash={flashId === x.id} arr={arr} index={i} readOnly={readOnly}
            side={<>
              <Actions
                onQuote={() => onQuote(`#${label}`, `Given ${x.given} When ${x.when} Then ${x.then}`)}
                onCopy={() => copyText(`${label}\nGiven ${x.given}\nWhen ${x.when}\nThen ${x.then}`)}
                onDelete={readOnly ? undefined : () => removeById(arr, x.id)}
                onUp={readOnly || i === 0 ? undefined : () => moveItem(arr, x.id, i - 1)}
                onDown={readOnly || i === a.ac.length - 1 ? undefined : () => moveItem(arr, x.id, i + 1)}
                onDup={readOnly ? undefined : () => duplicate(arr, x.id)}
              />
              <select disabled={readOnly} value={x.method} onChange={(e) => findMap(arr, x.id)?.set('method', e.target.value)} title="验证方式" className="h-5 rounded-[5px] bg-chip px-1 font-mono text-[10.5px] font-semibold text-tx2 outline-none">
                {METHODS.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
              </select>
            </>}>
            {(['given', 'when', 'then'] as const).map((k) => (
              <div key={k} className="grid grid-cols-[46px_1fr] gap-2">
                <span className={cn('pt-1 font-mono text-[10px] font-bold', k === 'then' ? 'text-tx' : 'text-tx3')}>{k.toUpperCase()}</span>
                <CollabEditor ytext={findText(arr, x.id, k)} provider={provider} focusKey={`ac:${x.id}:${k}`} readOnly={readOnly} className="text-[13px]" onSelection={(s) => onSelection(`#${label}`, s)} />
              </div>
            ))}
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-tx3">覆盖</span>
              {x.ruleIds.map((id) => <span key={id} className="rounded-[5px] bg-chip px-1.5 font-mono text-[11px] text-tx2">{ruleNo.get(id) ?? '已删除'}</span>)}
              {!readOnly && (picking === x.id ? (
                <span className="flex flex-wrap gap-1">
                  {a.spec.rules.map((r) => (
                    <button key={r.id} onClick={() => toggleRule(x.id, r.id)} className={cn('rounded-[5px] border px-1.5 font-mono text-[11px]', x.ruleIds.includes(r.id) ? 'border-tx bg-inv text-invtx' : 'border-line text-tx2 hover:border-tx3')}>R{r.no ?? '?'}</button>
                  ))}
                  <button onClick={() => setPicking(null)} className="px-1 text-[11px] text-tx2 hover:text-tx">完成</button>
                </span>
              ) : (
                <button onClick={() => setPicking(x.id)} className="rounded-[5px] px-1 text-[11px] text-tx3 hover:bg-sel hover:text-tx">编辑覆盖</button>
              ))}
            </div>
          </Block>
        )
      })}
      {uncovered.map((r) => (
        <div key={r.id} className="mt-2 flex items-center gap-2.5 rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">
          <span className="rounded-[5px] bg-chip px-1.5 font-mono text-[11px] font-semibold text-tx">R{r.no ?? '?'}</span>暂无验收标准 · 规则被采纳后 Kent 会自动补充
          {!readOnly && <button onClick={() => arr.push([newAc({ ruleIds: [r.id], given: '', when: '', then: '', method: 'api' })])} className="ml-auto text-tx2 hover:text-tx">手动添加</button>}
        </div>
      ))}
      {!readOnly && <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => arr.push([newAc({ ruleIds: [], given: '', when: '', then: '', method: 'api' })])}><Plus size={12} />添加验收标准</Button>}
      <H2 note="主观体验类内容放这里，不写进 AC">体验抽查清单</H2>
      {a.uxChecks.map((u) => (
        <div key={u.id} className="group flex items-start gap-2">
          <span className="pt-1 text-tx3">☐</span>
          <div className="min-w-0 flex-1"><CollabEditor ytext={findText(uxChecks(doc), u.id, 'text')} provider={provider} focusKey={`ux:${u.id}`} readOnly={readOnly} placeholder="一项需要人工体验的检查" /></div>
          {!readOnly && <button onClick={() => removeById(uxChecks(doc), u.id)} className="pt-1 text-tx3 opacity-0 hover:text-err group-hover:opacity-100"><Trash2 size={13} /></button>}
        </div>
      ))}
      {!readOnly && <Button variant="ghost" size="sm" className="mt-1" onClick={() => uxChecks(doc).push([newUx('')])}><Plus size={12} />添加抽查项</Button>}
    </>
  )
}

function QuestionsView({ doc, a, provider, readOnly, onQuote, onSelection, flashId }: PaneProps) {
  const [closing, setClosing] = useState<string | null>(null)
  const [conclusion, setConclusion] = useState('')
  const arr = questions(doc)
  return (
    <>
      <H2 note="纪要和讨论中没有结论的事项，全部关闭后才能通过门禁">待确认</H2>
      {!a.questions.length && <div className="rounded-lg border border-dashed border-frame px-3 py-2 text-[12px] text-tx3">没有待确认项</div>}
      {a.questions.map((q) => {
        const label = `Q${q.no ?? '?'}`
        return (
          <Block key={q.id} id={q.id} label={label} flash={flashId === q.id}
            side={<>
              <Actions onQuote={() => onQuote(`#${label}`, q.text)} onCopy={() => copyText(`${label} ${q.text}`)} onDelete={readOnly ? undefined : () => removeById(arr, q.id)} />
              <Pill tone={q.status === 'open' ? 'warn' : 'ok'}>{q.status === 'open' ? '待讨论' : '已关闭'}</Pill>
            </>}>
            <CollabEditor ytext={findText(arr, q.id, 'text')} provider={provider} focusKey={`q:${q.id}`} readOnly={readOnly} placeholder="需要拍板的问题" onSelection={(s) => onSelection(`#${label}`, s)} />
            {q.status === 'closed' && (
              <div className="flex items-center gap-2 text-[12.5px] text-tx2">
                结论：{q.conclusion}
                {!readOnly && <button className="text-[11.5px] text-tx3 hover:text-tx" onClick={() => findMap(arr, q.id)?.set('status', 'open')}>重新打开</button>}
              </div>
            )}
            {q.status === 'open' && !readOnly && (closing === q.id ? (
              <div className="mt-1 flex gap-1.5">
                <input autoFocus value={conclusion} onChange={(e) => setConclusion(e.target.value)} placeholder="填写结论" className="h-7 flex-1 rounded-md border border-line bg-panel px-2 text-[12.5px] outline-none focus:border-tx3" />
                <Button size="sm" variant="primary" onClick={() => {
                  const m = findMap(arr, q.id)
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
      {!readOnly && <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => arr.push([newQuestion('')])}><Plus size={12} />添加待确认项</Button>}
    </>
  )
}

const SIGN_OF: Partial<Record<Tab, SignoffKey>> = { spec: 'spec', tech: 'tech', ac: 'ac', design: 'design' }
const TITLE: Record<Tab, string> = { spec: '', design: '设计稿', tech: '技术方案', ac: '验收标准', qs: '待确认', refs: '参考资料', accept: '验收证据' }

export function ArtifactPane(props: PaneProps & {
  tab: Tab
  setTab: (t: Tab) => void
  gate: GateStateDTO | null | undefined
  onGate: () => void
  status: string
  synced: boolean
  onSign: (a: SignoffKey) => void
  onFull: () => void
  full: boolean
  gateAction?: React.ReactNode
  topBar?: React.ReactNode
  acceptance: React.ReactNode
  showAccept: boolean
  showDesign: boolean
  refCount: number
  onHistory: () => void
}) {
  const { a, tab, setTab } = props
  const openQ = a.questions.filter((q) => q.status === 'open').length
  const covered = new Set(a.ac.flatMap((x) => x.ruleIds))
  const missingAc = a.spec.rules.filter((r) => !covered.has(r.id)).length
  const openPins = a.designs.reduce((n, d) => n + d.pins.filter((p) => !p.resolved).length, 0)
  const tabs: [Tab, string, number?, boolean?][] = [
    ['spec', '需求规格'],
    ...(props.showDesign || a.designs.length ? [['design', '设计稿', openPins] as [Tab, string, number]] : []),
    ['tech', '技术方案'],
    ['ac', '验收标准', missingAc],
    ['qs', '待确认', openQ],
    ['refs', '参考', props.refCount, true],
    ...(props.showAccept ? [['accept', '验收'] as [Tab, string]] : []),
  ]
  const mdKey = tab === 'qs' ? 'questions' : tab === 'design' ? 'design' : tab === 'spec' || tab === 'tech' || tab === 'ac' ? tab : null
  const signKey = SIGN_OF[tab] ?? null
  const signedItem = props.gate?.items.find((i) => i.key === `${signKey}_signed`)
  const docRef = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<{ x: number; y: number; text: string; label: string } | null>(null)

  // 编辑器内的选区由 CollabEditor 回调；预览 / 只读文本用浏览器选区
  const onEditorSel = (label: string, s: EditorSelection | null) => {
    const el = docRef.current
    if (!s || !el) return setSel((cur) => (cur && document.activeElement?.closest('.cm-editor') ? null : cur))
    const d = el.getBoundingClientRect()
    setSel({ x: s.rect.left - d.left + s.rect.width / 2 - 44, y: s.rect.top - d.top + el.scrollTop - 34, text: s.text, label })
  }
  const onMouseUp = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.cm-editor')) return
    setTimeout(() => {
      const s = window.getSelection()
      const text = s?.toString().trim() ?? ''
      const el = docRef.current
      if (!s || !el || text.length < 2 || !s.anchorNode || !el.contains(s.anchorNode)) return
      const r = s.getRangeAt(0).getBoundingClientRect()
      const d = el.getBoundingClientRect()
      const block = (s.anchorNode.parentElement as HTMLElement | null)?.closest('[data-label]') as HTMLElement | null
      const lb = block?.dataset.label ?? '引用'
      setSel({ x: r.left - d.left + r.width / 2 - 44, y: r.top - d.top + el.scrollTop - 34, text, label: /^(R|AC|Q|D)\d/.test(lb) ? `#${lb}` : lb })
    }, 10)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line pl-3.5 pr-3.5">
        {tabs.map(([k, l, n, neutral]) => (
          <button key={k} onClick={() => { setTab(k); setSel(null) }} className={cn('flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[13px] text-tx2 hover:bg-hover hover:text-tx', tab === k && 'bg-sel font-semibold text-tx')}>
            {l}{n ? <span className={cn('text-[10.5px] font-medium', neutral ? 'text-tx3' : 'text-err')}>{k === 'ac' ? `缺 ${n}` : n}</span> : null}
          </button>
        ))}
        <span className="flex-1" />
        <span className={cn('mr-1.5 flex shrink-0 items-center gap-1 text-[11.5px]', props.synced ? 'text-tx3' : 'text-warn')} title="协同连接状态">
          <span className={cn('size-1.5 rounded-full', props.synced ? 'bg-ok' : 'bg-warn')} />{props.synced ? (props.readOnly ? '只读' : '已同步') : '连接中'}
        </span>
        <IconButton title="版本历史" onClick={props.onHistory}><History size={15} /></IconButton>
        <IconButton title={props.full ? '退出全屏' : '全屏'} active={props.full} onClick={props.onFull}><Maximize2 size={15} /></IconButton>
      </header>
      {props.topBar ?? <GateBar gate={props.gate} onOpen={props.onGate} action={props.gateAction} />}
      <div ref={docRef} onMouseUp={onMouseUp} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('[data-quote-btn]')) setSel(null) }} className="scroll relative min-h-0 flex-1 overflow-y-auto px-[22px] pb-10 pt-1">
        {sel && (
          <button data-quote-btn onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onQuote(sel.label, sel.text); setSel(null) }} className="absolute z-30 inline-flex h-[26px] items-center gap-1 rounded-[7px] bg-inv px-2.5 text-[12px] text-invtx shadow-pop" style={{ left: Math.max(8, sel.x), top: Math.max(4, sel.y) }}>
            <MessageSquareQuote size={12} />引用到讨论
          </button>
        )}
        <div className="flex items-center gap-2 pb-0.5 pt-3 text-[11.5px] text-tx3">
          <span>{props.status}</span>
          <span className="flex-1" />
          {signKey && (signedItem?.passed && !signedItem.waived ? (
            <Pill tone="ok">已签核</Pill>
          ) : props.signable.includes(signKey) ? (
            <Button size="sm" onClick={() => props.onSign(signKey)}>签核当前版本</Button>
          ) : null)}
          {mdKey && <Button size="sm" onClick={async () => { await copyText(toMarkdownJSON(a, mdKey)); props.toast('已复制为 Markdown') }}><Copy size={12} />复制 Markdown</Button>}
        </div>
        <div className="mb-0.5 mt-2 text-[20px] font-bold tracking-tight">{tab === 'spec' ? a.title : TITLE[tab]}</div>
        {tab === 'spec' && <SpecView {...props} onSelection={onEditorSel} />}
        {tab === 'design' && <DesignView {...props} onSelection={onEditorSel} />}
        {tab === 'tech' && <TechView {...props} onSelection={onEditorSel} />}
        {tab === 'ac' && <AcView {...props} onSelection={onEditorSel} />}
        {tab === 'qs' && <QuestionsView {...props} onSelection={onEditorSel} />}
        {tab === 'refs' && <RefsView pid={props.pid} n={props.n} readOnly={props.readOnly} />}
        {tab === 'accept' && props.acceptance}
      </div>
    </div>
  )
}
