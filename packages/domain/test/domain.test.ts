import { describe, expect, it } from 'vitest'
import type { ArtifactSummary } from '@specgate/shared'
import { can, computeGate, transition } from '../src/index.js'

const summary = (over: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  rules: [{ id: 'r1', no: 1, status: 'agreed', text: '单个文件不超过 10 MB' }],
  openQuestions: 0,
  questions: 0,
  ac: [{ id: 'a1', ruleIds: ['r1'], method: 'api' }],
  uxChecks: 1,
  techKeys: ['contract', 'boundary'],
  backgroundFilled: true,
  outOfScopeFilled: true,
  hashes: { spec: 'a', tech: 'b', ac: 'c', questions: 'd' },
  ...over,
})

describe('domain', () => {
  it('状态机', () => {
    expect(transition('backlog', 'start_discussion')).toBe('drafting')
    expect(() => transition('backlog', 'handoff')).toThrow()
    expect(transition('accepting', 'cancel')).toBe('cancelled')
  })

  it('权限：签核人只能决定自己负责的产物', () => {
    const tester = { perm: 'member' as const, signoff: 'ac' as const }
    expect(can(tester, 'proposal.decide', 'ac')).toBe(true)
    expect(can(tester, 'proposal.decide', 'spec')).toBe(false)
    expect(can({ perm: 'readonly', signoff: null }, 'artifact.edit')).toBe(false)
    expect(can({ perm: 'member', signoff: 'spec' }, 'proposal.decide', 'questions')).toBe(true)
  })

  it('门禁：全部满足时通过', () => {
    const g = computeGate({ reqId: 'x', level: 'L2', summary: summary(), signed: { spec: true, tech: true, ac: true }, now: 1 })
    expect(g.passed).toBe(true)
    expect(g.blocking).toBe(0)
  })

  it('门禁：模糊词、未覆盖规则、待确认会阻塞', () => {
    const g = computeGate({
      reqId: 'x',
      level: 'L2',
      summary: summary({ rules: [{ id: 'r1', no: 1, status: 'agreed', text: '支持大批量导出' }, { id: 'r2', no: 2, status: 'agreed', text: 'x' }], openQuestions: 2 }),
      signed: { spec: true, tech: true, ac: true },
      now: 1,
    })
    const failed = g.items.filter((i) => !i.passed).map((i) => i.key)
    expect(failed).toEqual(expect.arrayContaining(['no_vague_words', 'questions_closed', 'ac_coverage']))
    expect(g.items.find((i) => i.key === 'ac_coverage')!.label).toBe('R2 缺验收标准')
  })

  it('门禁：L1 不要求接口契约', () => {
    const g = computeGate({ reqId: 'x', level: 'L1', summary: summary({ techKeys: [] }), signed: { spec: true, tech: true, ac: true }, now: 1 })
    expect(g.items.some((i) => i.key === 'tech_contract')).toBe(false)
    expect(g.passed).toBe(true)
  })
})
