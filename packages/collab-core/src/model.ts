import * as Y from 'yjs'
import diff from 'fast-diff'
import { nanoid } from 'nanoid'
import {
  shortHash,
  type AcMethod,
  type ArtifactKey,
  type ArtifactsJSON,
  type ArtifactSummary,
  type ProposalOp,
  type TechKey,
  type DesignJSON,
  type DesignKind,
} from '@specgate/shared'

/**
 * 产物文档结构（每个需求一个 Y.Doc，名称 req:<reqId>）。
 * 全部使用顶层共享类型，避免多端并发初始化嵌套结构时互相覆盖。
 */
export const KEYS = {
  meta: 'meta', // Y.Map { schemaVersion, reqId, title, ruleSeq, acSeq, qSeq }
  background: 'background', // Y.Text
  outOfScope: 'outOfScope', // Y.Text
  rules: 'rules', // Y.Array<Y.Map{ id, no, text: Y.Text, status, source, updatedBy }>
  tech: 'techSections', // Y.Array<Y.Map{ id, key, title, body: Y.Text }>
  ac: 'ac', // Y.Array<Y.Map{ id, no, ruleIds: Y.Array<string>, given, when, then: Y.Text, method, status }>
  ux: 'uxChecks', // Y.Array<Y.Map{ id, text: Y.Text }>
  questions: 'questions', // Y.Array<Y.Map{ id, no, text: Y.Text, status, conclusion: Y.Text, ruleIds }>
  // Y.Array<Y.Map{ id, no, title: Y.Text, kind, status, ruleIds: Y.Array, link, notes: Y.Text,
  //   versions: Y.Array<Y.Map{ id, attId, name, w, h, by, at, note }>, pins: Y.Array<Y.Map{ id, no, versionId, x, y, text: Y.Text, by, resolved, at }> }>
  designs: 'designs',
} as const

export const SCHEMA_VERSION = 1
export const TECH_TITLES: Record<TechKey, string> = {
  scope: '影响范围',
  contract: '接口契约',
  data: '数据变更',
  boundary: 'AI 实现边界',
  other: '其他',
}

export const meta = (d: Y.Doc) => d.getMap<unknown>(KEYS.meta)
export const background = (d: Y.Doc) => d.getText(KEYS.background)
export const outOfScope = (d: Y.Doc) => d.getText(KEYS.outOfScope)
export const rules = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.rules)
export const techSections = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.tech)
export const acList = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.ac)
export const uxChecks = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.ux)
export const questions = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.questions)
export const designs = (d: Y.Doc) => d.getArray<Y.Map<unknown>>(KEYS.designs)

const str = (m: Y.Map<unknown>, k: string) => {
  const v = m.get(k)
  return v instanceof Y.Text ? v.toString() : typeof v === 'string' ? v : ''
}
const num = (m: Y.Map<unknown>, k: string) => {
  const v = m.get(k)
  return typeof v === 'number' ? v : null
}
const strArr = (m: Y.Map<unknown>, k: string): string[] => {
  const v = m.get(k)
  return v instanceof Y.Array ? (v.toArray() as string[]) : Array.isArray(v) ? (v as string[]) : []
}

export const newId = () => nanoid(10)

export function makeText(s: string): Y.Text {
  const t = new Y.Text()
  if (s) t.insert(0, s)
  return t
}

/** 用最小差异把 Y.Text 改成目标文本，避免整段重写打乱他人光标 */
export function setTextDiff(t: Y.Text, next: string): void {
  const prev = t.toString()
  if (prev === next) return
  let pos = 0
  for (const [kind, s] of diff(prev, next)) {
    if (kind === diff.EQUAL) pos += s.length
    else if (kind === diff.DELETE) t.delete(pos, s.length)
    else {
      t.insert(pos, s)
      pos += s.length
    }
  }
}

export function newRule(text: string, source = '', by = ''): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('no', null)
  m.set('text', makeText(text))
  m.set('status', 'draft')
  m.set('source', source)
  m.set('updatedBy', by)
  return m
}

export function newQuestion(text: string, ruleIds: string[] = []): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('no', null)
  m.set('text', makeText(text))
  m.set('status', 'open')
  m.set('conclusion', makeText(''))
  m.set('ruleIds', Y.Array.from(ruleIds))
  return m
}

export function newAc(a: { ruleIds: string[]; given: string; when: string; then: string; method: AcMethod }): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('no', null)
  m.set('ruleIds', Y.Array.from(a.ruleIds))
  m.set('given', makeText(a.given))
  m.set('when', makeText(a.when))
  m.set('then', makeText(a.then))
  m.set('method', a.method)
  m.set('status', 'draft')
  return m
}

export function newUx(text: string): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('text', makeText(text))
  return m
}

export function newDesign(d: { title: string; kind: DesignKind; ruleIds?: string[]; link?: string }): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('no', null)
  m.set('title', makeText(d.title))
  m.set('kind', d.kind)
  m.set('status', 'draft')
  m.set('ruleIds', Y.Array.from(d.ruleIds ?? []))
  m.set('link', d.link ?? '')
  m.set('notes', makeText(''))
  m.set('versions', new Y.Array<Y.Map<unknown>>())
  m.set('pins', new Y.Array<Y.Map<unknown>>())
  return m
}

export function newDesignVersion(v: { attId: string; name: string; w: number; h: number; by: string; note?: string }): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  for (const [k, val] of Object.entries({ ...v, note: v.note ?? '', at: Date.now() })) m.set(k, val)
  return m
}

export function newPin(p: { no: number; versionId: string; x: number; y: number; text: string; by: string }): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('no', p.no)
  m.set('versionId', p.versionId)
  m.set('x', p.x)
  m.set('y', p.y)
  m.set('text', makeText(p.text))
  m.set('by', p.by)
  m.set('resolved', false)
  m.set('at', Date.now())
  return m
}

export function newTechSection(key: TechKey, title: string, body: string): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  m.set('id', newId())
  m.set('key', key)
  m.set('title', title || TECH_TITLES[key])
  m.set('body', makeText(body))
  return m
}

/** 幂等初始化：只在文档为空时写入 meta 和背景 */
export function initDoc(doc: Y.Doc, init: { reqId: string; title: string; background?: string }): boolean {
  const m = meta(doc)
  if (m.get('schemaVersion')) return false
  doc.transact(() => {
    m.set('schemaVersion', SCHEMA_VERSION)
    m.set('reqId', init.reqId)
    m.set('title', init.title)
    m.set('ruleSeq', 0)
    m.set('acSeq', 0)
    m.set('qSeq', 0)
    if (init.background && background(doc).length === 0) background(doc).insert(0, init.background)
  }, 'server')
  return true
}

/** 为没有编号的条目分配编号；只由 collab 服务端调用，保证编号唯一且只增不减 */
export function assignNumbers(doc: Y.Doc): boolean {
  const m = meta(doc)
  let changed = false
  const fill = (arr: Y.Array<Y.Map<unknown>>, seqKey: string) => {
    let seq = (m.get(seqKey) as number) ?? 0
    // 兼容：编号计数器小于已存在的最大编号时纠正
    for (const it of arr) seq = Math.max(seq, num(it, 'no') ?? 0)
    for (const it of arr) {
      if (num(it, 'no') == null) {
        seq += 1
        it.set('no', seq)
        changed = true
      }
    }
    if ((m.get(seqKey) as number) !== seq) {
      m.set(seqKey, seq)
      changed = true
    }
  }
  const needs = [rules(doc), acList(doc), questions(doc), designs(doc)].some((a) => a.toArray().some((it) => num(it, 'no') == null))
  if (!needs) return false
  doc.transact(() => {
    fill(rules(doc), 'ruleSeq')
    fill(acList(doc), 'acSeq')
    fill(questions(doc), 'qSeq')
    fill(designs(doc), 'designSeq')
  }, 'server')
  return changed
}

export function readArtifacts(doc: Y.Doc): ArtifactsJSON {
  return {
    title: String(meta(doc).get('title') ?? ''),
    spec: {
      background: background(doc).toString(),
      outOfScope: outOfScope(doc).toString(),
      rules: rules(doc).toArray().map((r) => {
        const text = str(r, 'text')
        return {
          id: str(r, 'id'),
          no: num(r, 'no'),
          text,
          status: (str(r, 'status') || 'draft') as 'draft' | 'agreed',
          source: str(r, 'source'),
          hash: shortHash(text),
        }
      }),
    },
    tech: {
      sections: techSections(doc).toArray().map((s) => {
        const body = str(s, 'body')
        return { id: str(s, 'id'), key: (str(s, 'key') || 'other') as TechKey, title: str(s, 'title'), body, hash: shortHash(body) }
      }),
    },
    ac: acList(doc).toArray().map((a) => {
      const given = str(a, 'given'), when = str(a, 'when'), then = str(a, 'then')
      return {
        id: str(a, 'id'),
        no: num(a, 'no'),
        ruleIds: strArr(a, 'ruleIds'),
        given,
        when,
        then,
        method: (str(a, 'method') || 'manual') as AcMethod,
        status: (str(a, 'status') || 'draft') as 'draft' | 'agreed',
        hash: shortHash(given + '\n' + when + '\n' + then),
      }
    }),
    uxChecks: uxChecks(doc).toArray().map((u) => ({ id: str(u, 'id'), text: str(u, 'text') })),
    questions: questions(doc).toArray().map((q) => ({
      id: str(q, 'id'),
      no: num(q, 'no'),
      text: str(q, 'text'),
      status: (str(q, 'status') || 'open') as 'open' | 'closed',
      conclusion: str(q, 'conclusion'),
      ruleIds: strArr(q, 'ruleIds'),
    })),
    designs: designs(doc).toArray().map(readDesign),
  }
}

const arrOf = (m: Y.Map<unknown>, k: string): Y.Map<unknown>[] => {
  const v = m.get(k)
  return v instanceof Y.Array ? (v.toArray() as Y.Map<unknown>[]) : []
}

function readDesign(m: Y.Map<unknown>): DesignJSON {
  return {
    id: str(m, 'id'),
    no: num(m, 'no'),
    title: str(m, 'title'),
    kind: (str(m, 'kind') || 'visual') as DesignKind,
    status: (str(m, 'status') || 'draft') as DesignJSON['status'],
    ruleIds: strArr(m, 'ruleIds'),
    link: str(m, 'link'),
    notes: str(m, 'notes'),
    versions: arrOf(m, 'versions').map((v) => ({ id: str(v, 'id'), attId: str(v, 'attId'), name: str(v, 'name'), w: num(v, 'w') ?? 0, h: num(v, 'h') ?? 0, by: str(v, 'by'), at: num(v, 'at') ?? 0, note: str(v, 'note') })),
    pins: arrOf(m, 'pins').map((p) => ({ id: str(p, 'id'), no: num(p, 'no') ?? 0, versionId: str(p, 'versionId'), x: num(p, 'x') ?? 0, y: num(p, 'y') ?? 0, text: str(p, 'text'), by: str(p, 'by'), resolved: p.get('resolved') === true, at: num(p, 'at') ?? 0 })),
  }
}

export function summarizeJSON(a: ArtifactsJSON): ArtifactSummary {
  const specStr = JSON.stringify([a.spec.background, a.spec.outOfScope, a.spec.rules.map((r) => [r.id, r.text, r.status])])
  return {
    rules: a.spec.rules.map((r) => ({ id: r.id, no: r.no, status: r.status, text: r.text })),
    openQuestions: a.questions.filter((q) => q.status === 'open').length,
    questions: a.questions.length,
    ac: a.ac.map((x) => ({ id: x.id, ruleIds: x.ruleIds, method: x.method })),
    uxChecks: a.uxChecks.filter((u) => u.text.trim()).length,
    techKeys: [...new Set(a.tech.sections.filter((s) => s.body.trim()).map((s) => s.key))],
    backgroundFilled: a.spec.background.trim().length > 0,
    outOfScopeFilled: a.spec.outOfScope.trim().length > 0,
    designs: (a.designs ?? []).map((d) => ({ id: d.id, status: d.status, ruleIds: d.ruleIds, versions: d.versions.length })),
    hashes: {
      design: shortHash(JSON.stringify((a.designs ?? []).map((d) => [d.id, d.title, d.kind, d.status, d.ruleIds, d.link, d.versions.map((v) => v.attId)]))),
      spec: shortHash(specStr),
      tech: shortHash(JSON.stringify(a.tech.sections.map((s) => [s.key, s.title, s.body]))),
      ac: shortHash(JSON.stringify([a.ac.map((x) => [x.ruleIds, x.given, x.when, x.then, x.method]), a.uxChecks.map((u) => u.text)])),
      questions: shortHash(JSON.stringify(a.questions.map((q) => [q.text, q.status, q.conclusion]))),
    },
  }
}

export function summarize(doc: Y.Doc): ArtifactSummary {
  return summarizeJSON(readArtifacts(doc))
}

const label = (prefix: string, no: number | null) => (no == null ? `${prefix}?` : `${prefix}${no}`)

export function toMarkdownJSON(a: ArtifactsJSON, artifact: ArtifactKey | 'design' | 'all' = 'all'): string {
  const out: string[] = []
  const ruleNo = new Map(a.spec.rules.map((r) => [r.id, label('R', r.no)]))
  if (artifact === 'all' || artifact === 'spec') {
    out.push(`# ${a.title || '需求规格'}`, '', '## 背景与目标', '', a.spec.background || '（未填写）', '', '## 业务规则', '')
    out.push(...(a.spec.rules.length ? a.spec.rules.map((r) => `- **${label('R', r.no)}** ${r.text}${r.status === 'agreed' ? '' : '（讨论中）'}`) : ['（暂无）']))
    out.push('', '## 范围外', '', a.spec.outOfScope || '（未填写）', '')
  }
  if (artifact === 'all' || artifact === 'tech') {
    out.push('# 技术方案', '')
    if (!a.tech.sections.length) out.push('（未起草）', '')
    for (const s of a.tech.sections) out.push(`## ${s.title}`, '', s.body, '')
  }
  if (artifact === 'all' || artifact === 'ac') {
    out.push('# 验收标准', '')
    if (!a.ac.length) out.push('（未起草）', '')
    for (const x of a.ac) {
      const cov = x.ruleIds.map((id) => ruleNo.get(id) ?? '?').join('、')
      out.push(`- **${label('AC', x.no)}**（覆盖 ${cov || '—'} · ${x.method}）`, `  - Given ${x.given}`, `  - When ${x.when}`, `  - Then ${x.then}`)
    }
    if (a.uxChecks.length) out.push('', '## 体验抽查清单', '', ...a.uxChecks.map((u) => `- [ ] ${u.text}`))
    out.push('')
  }
  if (artifact === 'all' || artifact === 'design') {
    const ds = a.designs ?? []
    if (ds.length || artifact === 'design') {
      out.push('# 设计稿', '')
      if (!ds.length) out.push('（暂无）', '')
      const KIND = { flow: '流程图', wireframe: '线框图', visual: '视觉稿', prototype: '交互原型' } as const
      const ST = { draft: '草稿', review: '评审中', final: '已定稿' } as const
      for (const d of ds) {
        const cov = d.ruleIds.map((id) => ruleNo.get(id) ?? '?').join('、')
        out.push(`## ${label('D', d.no)} ${d.title}（${KIND[d.kind]} · ${ST[d.status]}${cov ? ` · 对应 ${cov}` : ''}）`, '')
        if (d.link) out.push(`链接：${d.link}`, '')
        if (d.versions.length) out.push(`最新版本：v${d.versions.length} ${d.versions.at(-1)!.name}`, '')
        if (d.notes) out.push(d.notes, '')
        const open = d.pins.filter((p) => !p.resolved)
        if (open.length) out.push('未解决标注：', ...open.map((p) => `- #${p.no} ${p.text}`), '')
      }
    }
  }
  if (artifact === 'all' || artifact === 'questions') {
    out.push('# 待确认', '')
    if (!a.questions.length) out.push('（无）', '')
    for (const q of a.questions) out.push(`- [${q.status === 'closed' ? 'x' : ' '}] **${label('Q', q.no)}** ${q.text}${q.conclusion ? ` —— 结论：${q.conclusion}` : ''}`)
    out.push('')
  }
  return out.join('\n').trim() + '\n'
}

export function toMarkdown(doc: Y.Doc, artifact: ArtifactKey | 'design' | 'all' = 'all'): string {
  return toMarkdownJSON(readArtifacts(doc), artifact)
}

/* ---------------- 提案操作 ---------------- */

export interface ApplyResult {
  ok: boolean
  conflicts: { index: number; op: string; reason: string }[]
  created: { ruleIds: string[]; acIds: string[]; questionIds: string[] }
}

const findById = (arr: Y.Array<Y.Map<unknown>>, id: string) => {
  const items = arr.toArray()
  const i = items.findIndex((m) => m.get('id') === id)
  return i >= 0 ? { index: i, item: items[i]! } : null
}
const textOf = (m: Y.Map<unknown>, k: string) => m.get(k) as Y.Text

/** 先整体校验，再在一个事务里顺序执行；任何一条冲突则整批不执行 */
export function applyOps(doc: Y.Doc, ops: ProposalOp[], origin: string): ApplyResult {
  const conflicts: ApplyResult['conflicts'] = []
  ops.forEach((op, index) => {
    const fail = (reason: string) => conflicts.push({ index, op: op.op, reason })
    switch (op.op) {
      case 'update_rule':
      case 'remove_rule':
      case 'set_rule_status': {
        const r = findById(rules(doc), op.ruleId)
        if (!r) return fail('规则不存在')
        if (op.op === 'update_rule' && shortHash(textOf(r.item, 'text').toString()) !== op.expectHash) fail('规则内容已变化')
        return
      }
      case 'add_rule':
        if (op.after && !findById(rules(doc), op.after)) fail('插入位置的规则不存在')
        return
      case 'set_text': {
        const t = op.path === 'spec.background' ? background(doc) : outOfScope(doc)
        if (op.expectHash && shortHash(t.toString()) !== op.expectHash) fail('文本内容已变化')
        return
      }
      case 'upsert_tech_section': {
        const s = techSections(doc).toArray().find((x) => x.get('key') === op.key)
        if (s && op.expectHash && shortHash(textOf(s, 'body').toString()) !== op.expectHash) fail('方案章节已变化')
        return
      }
      case 'add_ac':
        for (const id of op.ruleIds) if (!findById(rules(doc), id)) fail(`覆盖的规则 ${id} 不存在`)
        return
      case 'update_ac':
      case 'remove_ac': {
        const a = findById(acList(doc), op.acId)
        if (!a) return fail('验收标准不存在')
        if (op.op === 'update_ac') {
          const cur = ['given', 'when', 'then'].map((k) => textOf(a.item, k).toString()).join('\n')
          if (shortHash(cur) !== op.expectHash) fail('验收标准已变化')
        }
        return
      }
      case 'close_question':
        if (!findById(questions(doc), op.questionId)) fail('待确认项不存在')
        return
      default:
        return
    }
  })
  const created: ApplyResult['created'] = { ruleIds: [], acIds: [], questionIds: [] }
  if (conflicts.length) return { ok: false, conflicts, created }

  doc.transact(() => {
    for (const op of ops) {
      switch (op.op) {
        case 'set_text':
          setTextDiff(op.path === 'spec.background' ? background(doc) : outOfScope(doc), op.text)
          break
        case 'add_rule': {
          const m = newRule(op.text, origin)
          m.set('status', 'agreed') // 被采纳即视为已共识
          const at = op.after ? findById(rules(doc), op.after)!.index + 1 : rules(doc).length
          rules(doc).insert(at, [m])
          created.ruleIds.push(m.get('id') as string)
          break
        }
        case 'update_rule': {
          const r = findById(rules(doc), op.ruleId)!.item
          setTextDiff(textOf(r, 'text'), op.text)
          r.set('status', 'agreed')
          r.set('source', origin)
          break
        }
        case 'remove_rule': {
          const r = findById(rules(doc), op.ruleId)!
          rules(doc).delete(r.index, 1)
          break
        }
        case 'set_rule_status':
          findById(rules(doc), op.ruleId)!.item.set('status', op.status)
          break
        case 'upsert_tech_section': {
          const s = techSections(doc).toArray().find((x) => x.get('key') === op.key)
          if (s) {
            s.set('title', op.title || TECH_TITLES[op.key])
            setTextDiff(textOf(s, 'body'), op.body)
          } else techSections(doc).push([newTechSection(op.key, op.title, op.body)])
          break
        }
        case 'add_ac': {
          const m = newAc(op)
          m.set('status', 'agreed')
          acList(doc).push([m])
          created.acIds.push(m.get('id') as string)
          break
        }
        case 'update_ac': {
          const a = findById(acList(doc), op.acId)!.item
          if (op.given != null) setTextDiff(textOf(a, 'given'), op.given)
          if (op.when != null) setTextDiff(textOf(a, 'when'), op.when)
          if (op.then != null) setTextDiff(textOf(a, 'then'), op.then)
          if (op.ruleIds) a.set('ruleIds', Y.Array.from(op.ruleIds))
          break
        }
        case 'remove_ac': {
          const a = findById(acList(doc), op.acId)!
          acList(doc).delete(a.index, 1)
          break
        }
        case 'add_question': {
          const m = newQuestion(op.text, op.ruleIds ?? [])
          questions(doc).push([m])
          created.questionIds.push(m.get('id') as string)
          break
        }
        case 'close_question': {
          const q = findById(questions(doc), op.questionId)!.item
          q.set('status', 'closed')
          setTextDiff(textOf(q, 'conclusion'), op.conclusion)
          break
        }
        case 'add_ux_check':
          uxChecks(doc).push([newUx(op.text)])
          break
      }
    }
  }, origin)
  assignNumbers(doc)
  return { ok: true, conflicts: [], created }
}

/** 提案卡片的预览：每个 op 的修改前后文本（基于导出的 JSON，前后端都可用） */
export function previewOps(a: ArtifactsJSON, ops: ProposalOp[]): { label: string; before: string | null; after: string | null }[] {
  const rule = (id: string) => a.spec.rules.find((r) => r.id === id)
  const ac = (id: string) => a.ac.find((x) => x.id === id)
  const q = (id: string) => a.questions.find((x) => x.id === id)
  const gwt = (x: { given: string; when: string; then: string }) => `Given ${x.given} / When ${x.when} / Then ${x.then}`
  return ops.map((op) => {
    switch (op.op) {
      case 'set_text':
        return { label: op.path === 'spec.background' ? '修改背景与目标' : '修改范围外', before: op.path === 'spec.background' ? a.spec.background : a.spec.outOfScope, after: op.text }
      case 'add_rule':
        return { label: '新增规则', before: null, after: op.text }
      case 'update_rule': {
        const r = rule(op.ruleId)
        return { label: `修改 ${label('R', r?.no ?? null)}`, before: r?.text ?? null, after: op.text }
      }
      case 'remove_rule': {
        const r = rule(op.ruleId)
        return { label: `删除 ${label('R', r?.no ?? null)}`, before: r?.text ?? null, after: null }
      }
      case 'set_rule_status': {
        const r = rule(op.ruleId)
        return { label: `${label('R', r?.no ?? null)} 标记为${op.status === 'agreed' ? '已共识' : '草稿'}`, before: null, after: r?.text ?? null }
      }
      case 'upsert_tech_section': {
        const s = a.tech.sections.find((x) => x.key === op.key)
        return { label: `${s ? '修改' : '新增'}方案章节「${op.title || TECH_TITLES[op.key]}」`, before: s?.body ?? null, after: op.body }
      }
      case 'add_ac': {
        const cov = op.ruleIds.map((id) => label('R', rule(id)?.no ?? null)).join('、')
        return { label: `新增验收标准（覆盖 ${cov}）`, before: null, after: gwt(op) }
      }
      case 'update_ac': {
        const x = ac(op.acId)
        return { label: `修改 ${label('AC', x?.no ?? null)}`, before: x ? gwt(x) : null, after: x ? gwt({ given: op.given ?? x.given, when: op.when ?? x.when, then: op.then ?? x.then }) : null }
      }
      case 'remove_ac': {
        const x = ac(op.acId)
        return { label: `删除 ${label('AC', x?.no ?? null)}`, before: x ? gwt(x) : null, after: null }
      }
      case 'add_question':
        return { label: '新增待确认', before: null, after: op.text }
      case 'close_question': {
        const x = q(op.questionId)
        return { label: `关闭 ${label('Q', x?.no ?? null)}`, before: x?.text ?? null, after: `结论：${op.conclusion}` }
      }
      case 'add_ux_check':
        return { label: '新增体验抽查项', before: null, after: op.text }
    }
  })
}

/* ---------------- 版本恢复 ---------------- */

/**
 * 把当前文档改写成目标 JSON（来自历史快照）。按 id 做差异：删除多余条目、
 * 用最小文本差异更新已有条目、补回缺失条目（保留原 id 与编号）。
 * 不替换 Y.Doc 本身，在线客户端可以正常合并。
 */
export function restoreFromJSON(doc: Y.Doc, target: ArtifactsJSON, origin: string): void {
  const sync = <T extends { id: string }>(
    arr: Y.Array<Y.Map<unknown>>,
    items: T[],
    update: (m: Y.Map<unknown>, it: T) => void,
    create: (it: T) => Y.Map<unknown>,
  ) => {
    const want = new Set(items.map((i) => i.id))
    for (let i = arr.length - 1; i >= 0; i--) if (!want.has(arr.get(i).get('id') as string)) arr.delete(i, 1)
    items.forEach((it, idx) => {
      const cur = arr.toArray().findIndex((m) => m.get('id') === it.id)
      if (cur >= 0) update(arr.get(cur), it)
      else arr.insert(Math.min(idx, arr.length), [create(it)])
    })
  }
  const withId = (m: Y.Map<unknown>, id: string, no: number | null) => {
    m.set('id', id)
    m.set('no', no)
    return m
  }
  doc.transact(() => {
    setTextDiff(background(doc), target.spec.background)
    setTextDiff(outOfScope(doc), target.spec.outOfScope)
    sync(
      rules(doc),
      target.spec.rules,
      (m, r) => {
        setTextDiff(m.get('text') as Y.Text, r.text)
        m.set('status', r.status)
      },
      (r) => {
        const m = withId(newRule(r.text, r.source), r.id, r.no)
        m.set('status', r.status)
        return m
      },
    )
    sync(
      techSections(doc),
      target.tech.sections,
      (m, s) => {
        m.set('title', s.title)
        setTextDiff(m.get('body') as Y.Text, s.body)
      },
      (s) => {
        const m = newTechSection(s.key, s.title, s.body)
        m.set('id', s.id)
        return m
      },
    )
    sync(
      acList(doc),
      target.ac,
      (m, x) => {
        setTextDiff(m.get('given') as Y.Text, x.given)
        setTextDiff(m.get('when') as Y.Text, x.when)
        setTextDiff(m.get('then') as Y.Text, x.then)
        m.set('ruleIds', Y.Array.from(x.ruleIds))
        m.set('method', x.method)
        m.set('status', x.status)
      },
      (x) => {
        const m = withId(newAc(x), x.id, x.no)
        m.set('status', x.status)
        return m
      },
    )
    sync(
      uxChecks(doc),
      target.uxChecks,
      (m, u) => setTextDiff(m.get('text') as Y.Text, u.text),
      (u) => {
        const m = newUx(u.text)
        m.set('id', u.id)
        return m
      },
    )
    sync(
      questions(doc),
      target.questions,
      (m, q) => {
        setTextDiff(m.get('text') as Y.Text, q.text)
        setTextDiff(m.get('conclusion') as Y.Text, q.conclusion)
        m.set('status', q.status)
      },
      (q) => {
        const m = withId(newQuestion(q.text, q.ruleIds), q.id, q.no)
        m.set('status', q.status)
        setTextDiff(m.get('conclusion') as Y.Text, q.conclusion)
        return m
      },
    )
    const buildDesign = (d: DesignJSON) => {
      const m = newDesign({ title: d.title, kind: d.kind, ruleIds: d.ruleIds, link: d.link })
      m.set('id', d.id)
      m.set('no', d.no)
      fillDesign(m, d)
      return m
    }
    const fillDesign = (m: Y.Map<unknown>, d: DesignJSON) => {
      setTextDiff(m.get('title') as Y.Text, d.title)
      setTextDiff(m.get('notes') as Y.Text, d.notes)
      m.set('kind', d.kind)
      m.set('status', d.status)
      m.set('link', d.link)
      m.set('ruleIds', Y.Array.from(d.ruleIds))
      const vs = new Y.Array<Y.Map<unknown>>()
      vs.push(d.versions.map((v) => { const x = new Y.Map<unknown>(); for (const [k, val] of Object.entries(v)) x.set(k, val); return x }))
      m.set('versions', vs)
      const ps = new Y.Array<Y.Map<unknown>>()
      ps.push(d.pins.map((p) => { const x = newPin(p); x.set('id', p.id); x.set('resolved', p.resolved); x.set('at', p.at); return x }))
      m.set('pins', ps)
    }
    sync(designs(doc), target.designs ?? [], fillDesign, buildDesign)
  }, origin)
}

/** 从快照（Y.encodeStateAsUpdate 的结果）读取 JSON */
export function artifactsFromSnapshot(state: Uint8Array): ArtifactsJSON {
  const d = new Y.Doc()
  Y.applyUpdate(d, state)
  const a = readArtifacts(d)
  d.destroy()
  return a
}
