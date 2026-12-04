import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { shortHash } from '@specgate/shared'
import { applyOps, assignNumbers, initDoc, newRule, previewOps, readArtifacts, rules, summarize, toMarkdown } from '../src/index.js'

const fresh = () => {
  const d = new Y.Doc()
  initDoc(d, { reqId: 'r1', title: '简历初筛评分', background: '背景' })
  return d
}
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
}

describe('collab-core', () => {
  it('initDoc 幂等', () => {
    const d = fresh()
    expect(initDoc(d, { reqId: 'r1', title: 'x', background: '另一个' })).toBe(false)
    expect(readArtifacts(d).spec.background).toBe('背景')
  })

  it('applyOps 新增规则、AC、待确认并编号', () => {
    const d = fresh()
    const r = applyOps(d, [{ op: 'add_rule', text: '支持 PDF、Word，单个文件不超过 10 MB' }, { op: 'add_question', text: '阈值是否按岗位配置？' }], 'proposal:p1')
    expect(r.ok).toBe(true)
    const ruleId = r.created.ruleIds[0]!
    applyOps(d, [{ op: 'add_ac', ruleIds: [ruleId], given: '上传 11 MB', when: '提交', then: '提示超限', method: 'e2e' }], 'proposal:p2')
    const a = readArtifacts(d)
    expect(a.spec.rules[0]).toMatchObject({ no: 1, status: 'agreed' })
    expect(a.questions[0]!.no).toBe(1)
    expect(a.ac[0]).toMatchObject({ no: 1, ruleIds: [ruleId] })
    const s = summarize(d)
    expect(s.openQuestions).toBe(1)
    expect(s.ac).toHaveLength(1)
  })

  it('expectHash 不匹配时整批不执行', () => {
    const d = fresh()
    const { created } = applyOps(d, [{ op: 'add_rule', text: '原文' }], 'p')
    const id = created.ruleIds[0]!
    const r = applyOps(d, [{ op: 'add_rule', text: '新增' }, { op: 'update_rule', ruleId: id, text: '改写', expectHash: 'bad' }], 'p2')
    expect(r.ok).toBe(false)
    expect(readArtifacts(d).spec.rules).toHaveLength(1)
    const ok = applyOps(d, [{ op: 'update_rule', ruleId: id, text: '改写', expectHash: shortHash('原文') }], 'p3')
    expect(ok.ok).toBe(true)
    expect(readArtifacts(d).spec.rules[0]!.text).toBe('改写')
  })

  it('两端并发编辑同一条规则后收敛', () => {
    const a = fresh()
    const b = new Y.Doc()
    sync(a, b)
    applyOps(a, [{ op: 'add_rule', text: '分数 70 分以上进入一面' }], 'p')
    sync(a, b)
    const ta = rules(a).get(0).get('text') as Y.Text
    const tb = rules(b).get(0).get('text') as Y.Text
    ta.insert(0, '【A】')
    tb.insert(tb.length, '【B】')
    sync(a, b)
    expect(ta.toString()).toBe(tb.toString())
    expect(ta.toString()).toContain('【A】')
    expect(ta.toString()).toContain('【B】')
  })

  it('并发新增规则由服务端统一编号，不重复', () => {
    const a = fresh()
    const b = new Y.Doc()
    sync(a, b)
    rules(a).push([newRule('A')])
    rules(b).push([newRule('B')])
    sync(a, b)
    assignNumbers(a)
    sync(a, b)
    const nos = readArtifacts(b).spec.rules.map((r) => r.no)
    expect(new Set(nos).size).toBe(2)
    expect(nos.every((n) => n != null)).toBe(true)
  })

  it('预览与 Markdown 导出', () => {
    const d = fresh()
    const { created } = applyOps(d, [{ op: 'add_rule', text: '原文' }], 'p')
    const p = previewOps(readArtifacts(d), [{ op: 'update_rule', ruleId: created.ruleIds[0]!, text: '新文', expectHash: 'x' }])
    expect(p[0]).toEqual({ label: '修改 R1', before: '原文', after: '新文' })
    const md = toMarkdown(d)
    expect(md).toContain('# 简历初筛评分')
    expect(md).toContain('- **R1** 原文')
  })
})

describe('版本恢复', () => {
  it('restoreFromJSON 按 id 恢复内容并保留编号', async () => {
    const { artifactsFromSnapshot, restoreFromJSON } = await import('../src/index.js')
    const d = fresh()
    const { created } = applyOps(d, [{ op: 'add_rule', text: 'v1 规则' }, { op: 'add_question', text: 'Q?' }], 'p')
    const snap = Y.encodeStateAsUpdate(d)
    applyOps(d, [{ op: 'update_rule', ruleId: created.ruleIds[0]!, text: 'v2 规则', expectHash: shortHash('v1 规则') }, { op: 'add_rule', text: '新增' }], 'p2')
    restoreFromJSON(d, artifactsFromSnapshot(snap), 'restore')
    const a = readArtifacts(d)
    expect(a.spec.rules.map((r) => [r.no, r.text])).toEqual([[1, 'v1 规则']])
    expect(a.questions).toHaveLength(1)
  })
})
