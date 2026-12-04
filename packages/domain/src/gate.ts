import type { AcMethod, ArtifactSummary, GateItem, GateStateDTO, Level, SignoffKey } from '@specgate/shared'

export type GateRequirement = 'required' | 'suggested' | 'none'
export type CheckKey =
  | 'rules_present'
  | 'rules_agreed'
  | 'no_vague_words'
  | 'questions_closed'
  | 'out_of_scope'
  | 'spec_signed'
  | 'tech_contract'
  | 'tech_boundary'
  | 'tech_signed'
  | 'ac_coverage'
  | 'ac_auto_ratio'
  | 'ux_checks'
  | 'ac_signed'

export type GateRuleMatrix = Record<Level, Record<CheckKey, GateRequirement>>

const R: GateRequirement = 'required', S: GateRequirement = 'suggested', N: GateRequirement = 'none'

export const DEFAULT_GATE_RULES: GateRuleMatrix = {
  L1: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: S, spec_signed: R, tech_contract: N, tech_boundary: S, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: N, ac_signed: R },
  L2: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: R, spec_signed: R, tech_contract: R, tech_boundary: R, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: R, ac_signed: R },
  L3: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: R, spec_signed: R, tech_contract: R, tech_boundary: R, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: R, ac_signed: R },
}

export const AUTO_RATIO: Record<Level, number> = { L1: 1, L2: 0.9, L3: 0.8 }

export const DEFAULT_VAGUE_WORDS = ['大量', '大批量', '若干', '合理', '友好', '尽量', '适当', '良好', '较快', '及时', '等等']

export interface GateInput {
  level: Level
  summary: ArtifactSummary | null
  /** 当前仍有效的签核 */
  signed: Partial<Record<SignoffKey, boolean>>
  rules?: GateRuleMatrix
  vagueWords?: string[]
  now: number
  reqId: string
}

const AUTO_METHODS: AcMethod[] = ['api', 'e2e', 'unit']

/** 纯函数：根据产物摘要、签核和规则矩阵计算门禁 */
export function computeGate(input: GateInput): GateStateDTO {
  const rules = (input.rules ?? DEFAULT_GATE_RULES)[input.level]
  const vague = input.vagueWords ?? DEFAULT_VAGUE_WORDS
  const s = input.summary
  const specRules = s?.rules ?? []
  const items: GateItem[] = []
  const add = (key: CheckKey, gate: GateItem['gate'], label: string, passed: boolean, target: GateItem['target']) => {
    const requirement = rules[key]
    if (requirement === 'none') return
    items.push({ key, gate, label, passed, requirement, target })
  }

  const vagueRule = specRules.find((r) => vague.some((w) => r.text.includes(w)))
  const draftRule = specRules.find((r) => r.status !== 'agreed')
  add('rules_present', 'G0', '业务规则为空', specRules.length > 0, { tab: 'spec' })
  add('rules_agreed', 'G0', draftRule ? `R${draftRule.no ?? '?'} 未达成共识` : specRules.length ? '规则均已共识' : '规则未达成共识', specRules.length > 0 && !draftRule, { tab: 'spec', id: draftRule?.id })
  add('no_vague_words', 'G0', vagueRule ? `R${vagueRule.no ?? '?'} 含模糊词` : '无模糊词', !vagueRule, { tab: 'spec', id: vagueRule?.id })
  add('questions_closed', 'G0', `待确认 ${s?.openQuestions ?? 0} 项`, (s?.openQuestions ?? 0) === 0, { tab: 'qs' })
  add('out_of_scope', 'G0', '缺少范围外声明', Boolean(s?.outOfScopeFilled), { tab: 'spec' })
  add('spec_signed', 'G0', '需求规格待签核', Boolean(input.signed.spec), { tab: 'spec' })

  add('tech_contract', 'G1', '缺少接口契约', Boolean(s?.techKeys.includes('contract')), { tab: 'tech' })
  add('tech_boundary', 'G1', '缺少 AI 实现边界', Boolean(s?.techKeys.includes('boundary')), { tab: 'tech' })
  add('tech_signed', 'G1', '技术方案待签核', Boolean(input.signed.tech), { tab: 'tech' })

  const covered = new Set((s?.ac ?? []).flatMap((a) => a.ruleIds))
  const uncovered = specRules.find((r) => !covered.has(r.id))
  const acs = s?.ac ?? []
  const ratio = acs.length ? acs.filter((a) => AUTO_METHODS.includes(a.method)).length / acs.length : 0
  add('ac_coverage', 'G2', uncovered ? `R${uncovered.no ?? '?'} 缺验收标准` : 'AC 覆盖全部规则', specRules.length > 0 && !uncovered, { tab: 'ac', id: uncovered?.id })
  add('ac_auto_ratio', 'G2', `AC 自动化比例 ${Math.round(ratio * 100)}%`, acs.length > 0 && ratio >= AUTO_RATIO[input.level], { tab: 'ac' })
  add('ux_checks', 'G2', '缺少体验抽查清单', (s?.uxChecks ?? 0) > 0, { tab: 'ac' })
  add('ac_signed', 'G2', '验收标准待签核', Boolean(input.signed.ac), { tab: 'ac' })

  const required = items.filter((i) => i.requirement === 'required')
  const blocking = required.filter((i) => !i.passed).length
  return {
    reqId: input.reqId,
    items,
    ready: required.length - blocking,
    total: required.length,
    blocking,
    passed: blocking === 0,
    updatedAt: input.now,
  }
}
