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
  | 'design_present'
  | 'design_final'
  | 'design_signed'

export type GateRuleMatrix = Record<Level, Partial<Record<CheckKey, GateRequirement>>>

/** 内置检查项说明：给设置页和门禁详情使用 */
export const CHECK_CATALOG: Record<CheckKey, { gate: 'G0' | 'G1' | 'G2'; name: string; why: string; how: string; tab: GateItem['target']['tab'] }> = {
  rules_present: { gate: 'G0', name: '有业务规则', why: '没有规则，智能体只能猜需求', how: '需求规格中至少有 1 条业务规则', tab: 'spec' },
  rules_agreed: { gate: 'G0', name: '规则达成共识', why: '讨论中的规则随时可能改，不能作为实现依据', how: '所有规则状态为「已共识」', tab: 'spec' },
  no_vague_words: { gate: 'G0', name: '无模糊词', why: '「合理」「及时」这类词无法验收', how: '规则文本不含模糊词表中的任何词', tab: 'spec' },
  questions_closed: { gate: 'G0', name: '待确认清零', why: '未决问题会被智能体自行假设', how: '待确认列表中没有未关闭的问题', tab: 'qs' },
  out_of_scope: { gate: 'G0', name: '写明范围外', why: '防止智能体顺手扩展需求', how: '「范围外」不为空', tab: 'spec' },
  spec_signed: { gate: 'G0', name: '需求规格签核', why: '需求方对当前版本负责', how: '需求规格签核人签核当前内容；内容变化后签核自动失效', tab: 'spec' },
  design_present: { gate: 'G1', name: '有设计稿', why: '界面类需求没有设计稿，实现结果无从比对', how: '至少 1 份设计稿且上传了图片或链接', tab: 'design' },
  design_final: { gate: 'G1', name: '设计稿定稿', why: '评审中的设计稿会继续变化', how: '所有设计稿状态为「已定稿」且没有未解决的标注', tab: 'design' },
  design_signed: { gate: 'G1', name: '设计签核', why: '设计师对视觉与交互负责', how: '设计签核人签核当前设计稿', tab: 'design' },
  tech_contract: { gate: 'G1', name: '接口契约', why: '前后端和外部系统按契约联调', how: '技术方案有「接口契约」章节且不为空', tab: 'tech' },
  tech_boundary: { gate: 'G1', name: 'AI 实现边界', why: '限定智能体可改动的范围和禁止事项', how: '技术方案有「AI 实现边界」章节且不为空', tab: 'tech' },
  tech_signed: { gate: 'G1', name: '技术方案签核', why: '开发负责人对方案负责', how: '技术方案签核人签核当前内容', tab: 'tech' },
  ac_coverage: { gate: 'G2', name: '验收标准覆盖规则', why: '没有验收标准的规则无法判断是否做对', how: '每条规则至少被 1 条验收标准覆盖', tab: 'ac' },
  ac_auto_ratio: { gate: 'G2', name: '可自动验证比例', why: '自动化比例越高，验收越不依赖人工', how: 'api / e2e / unit 方式的验收标准占比不低于该分级的阈值', tab: 'ac' },
  ux_checks: { gate: 'G2', name: '体验抽查清单', why: '主观体验需要人在验收时抽查', how: '体验抽查清单至少 1 项', tab: 'ac' },
  ac_signed: { gate: 'G2', name: '验收标准签核', why: '测试负责人对验收口径负责', how: '验收标准签核人签核当前内容', tab: 'ac' },
}

export interface CustomCheck {
  id: string
  gate: 'G0' | 'G1' | 'G2'
  label: string
  description: string
  /** 谁可以确认：对应签核人或管理员 */
  confirmBy: SignoffKey | 'admin'
  levels: Record<Level, GateRequirement>
}

export interface GateOverrideInput {
  key: string
  kind: 'waive' | 'confirm'
  by: string
  reason: string
  at: number
}

const R: GateRequirement = 'required', S: GateRequirement = 'suggested', N: GateRequirement = 'none'

export const DEFAULT_GATE_RULES: GateRuleMatrix = {
  L1: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: S, spec_signed: R, design_present: N, design_final: N, design_signed: N, tech_contract: N, tech_boundary: S, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: N, ac_signed: R },
  L2: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: R, spec_signed: R, design_present: S, design_final: S, design_signed: N, tech_contract: R, tech_boundary: R, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: R, ac_signed: R },
  L3: { rules_present: R, rules_agreed: R, no_vague_words: R, questions_closed: R, out_of_scope: R, spec_signed: R, design_present: R, design_final: R, design_signed: R, tech_contract: R, tech_boundary: R, tech_signed: R, ac_coverage: R, ac_auto_ratio: R, ux_checks: R, ac_signed: R },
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
  autoRatio?: Partial<Record<Level, number>>
  customChecks?: CustomCheck[]
  overrides?: GateOverrideInput[]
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
  const waiveOf = (key: string) => input.overrides?.find((o) => o.key === key && o.kind === 'waive')
  const confirmOf = (key: string) => input.overrides?.find((o) => o.key === key && o.kind === 'confirm')
  const add = (key: CheckKey, gate: GateItem['gate'], label: string, passed: boolean, target: GateItem['target']) => {
    const requirement = rules[key] ?? DEFAULT_GATE_RULES[input.level][key] ?? 'none'
    if (requirement === 'none') return
    const w = passed ? undefined : waiveOf(key)
    items.push({ key, gate, label, passed: passed || Boolean(w), requirement, target, kind: 'auto', waived: w ? { by: w.by, reason: w.reason, at: w.at } : null })
  }

  const vagueRule = specRules.find((r) => vague.some((w) => r.text.includes(w)))
  const draftRule = specRules.find((r) => r.status !== 'agreed')
  add('rules_present', 'G0', '业务规则为空', specRules.length > 0, { tab: 'spec' })
  add('rules_agreed', 'G0', draftRule ? `R${draftRule.no ?? '?'} 未达成共识` : specRules.length ? '规则均已共识' : '规则未达成共识', specRules.length > 0 && !draftRule, { tab: 'spec', id: draftRule?.id })
  add('no_vague_words', 'G0', vagueRule ? `R${vagueRule.no ?? '?'} 含模糊词` : '无模糊词', !vagueRule, { tab: 'spec', id: vagueRule?.id })
  add('questions_closed', 'G0', `待确认 ${s?.openQuestions ?? 0} 项`, (s?.openQuestions ?? 0) === 0, { tab: 'qs' })
  add('out_of_scope', 'G0', '缺少范围外声明', Boolean(s?.outOfScopeFilled), { tab: 'spec' })
  add('spec_signed', 'G0', '需求规格待签核', Boolean(input.signed.spec), { tab: 'spec' })

  const ds = s?.designs ?? []
  const firstDraft = ds.find((d) => d.status !== 'final')
  add('design_present', 'G1', ds.some((d) => d.versions > 0) ? '已有设计稿' : '缺少设计稿', ds.some((d) => d.versions > 0), { tab: 'design' })
  add('design_final', 'G1', firstDraft ? '设计稿未定稿' : '设计稿已定稿', ds.length > 0 && !firstDraft, { tab: 'design', id: firstDraft?.id })
  add('design_signed', 'G1', '设计稿待签核', Boolean(input.signed.design), { tab: 'design' })
  add('tech_contract', 'G1', '缺少接口契约', Boolean(s?.techKeys.includes('contract')), { tab: 'tech' })
  add('tech_boundary', 'G1', '缺少 AI 实现边界', Boolean(s?.techKeys.includes('boundary')), { tab: 'tech' })
  add('tech_signed', 'G1', '技术方案待签核', Boolean(input.signed.tech), { tab: 'tech' })

  const covered = new Set((s?.ac ?? []).flatMap((a) => a.ruleIds))
  const uncovered = specRules.find((r) => !covered.has(r.id))
  const acs = s?.ac ?? []
  const ratio = acs.length ? acs.filter((a) => AUTO_METHODS.includes(a.method)).length / acs.length : 0
  add('ac_coverage', 'G2', uncovered ? `R${uncovered.no ?? '?'} 缺验收标准` : 'AC 覆盖全部规则', specRules.length > 0 && !uncovered, { tab: 'ac', id: uncovered?.id })
  const threshold = input.autoRatio?.[input.level] ?? AUTO_RATIO[input.level]
  add('ac_auto_ratio', 'G2', `AC 自动化比例 ${Math.round(ratio * 100)}%（要求 ${Math.round(threshold * 100)}%）`, acs.length > 0 && ratio >= threshold, { tab: 'ac' })
  add('ux_checks', 'G2', '缺少体验抽查清单', (s?.uxChecks ?? 0) > 0, { tab: 'ac' })
  add('ac_signed', 'G2', '验收标准待签核', Boolean(input.signed.ac), { tab: 'ac' })

  // 自定义人工检查项：由指定角色确认，也可被豁免
  for (const c of input.customChecks ?? []) {
    const requirement = c.levels[input.level] ?? 'none'
    if (requirement === 'none') continue
    const cf = confirmOf(c.id)
    const w = cf ? undefined : waiveOf(c.id)
    items.push({
      key: c.id,
      gate: c.gate,
      label: c.label,
      passed: Boolean(cf || w),
      requirement,
      target: { tab: c.gate === 'G0' ? 'spec' : c.gate === 'G1' ? 'tech' : 'ac' },
      kind: 'manual',
      confirmBy: c.confirmBy,
      confirmed: cf ? { by: cf.by, at: cf.at } : null,
      waived: w ? { by: w.by, reason: w.reason, at: w.at } : null,
    })
  }
  items.sort((a, b) => a.gate.localeCompare(b.gate))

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
