import { z } from 'zod'
import { Type } from 'typebox'

const techKey = z.enum(['scope', 'contract', 'data', 'boundary', 'other'])
const acMethod = z.enum(['api', 'e2e', 'unit', 'manual'])

/** 提案操作：智能体对产物的结构化修改建议，按 id 定位，不按下标 */
export const ProposalOpZ = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set_text'), path: z.enum(['spec.background', 'spec.outOfScope']), text: z.string(), expectHash: z.string().optional() }),
  z.object({ op: z.literal('add_rule'), text: z.string().min(1), after: z.string().optional() }),
  z.object({ op: z.literal('update_rule'), ruleId: z.string(), text: z.string().min(1), expectHash: z.string() }),
  z.object({ op: z.literal('remove_rule'), ruleId: z.string() }),
  z.object({ op: z.literal('set_rule_status'), ruleId: z.string(), status: z.enum(['draft', 'agreed']) }),
  z.object({ op: z.literal('upsert_tech_section'), key: techKey, title: z.string(), body: z.string(), expectHash: z.string().optional() }),
  z.object({ op: z.literal('add_ac'), ruleIds: z.array(z.string()), given: z.string(), when: z.string(), then: z.string(), method: acMethod }),
  z.object({
    op: z.literal('update_ac'),
    acId: z.string(),
    given: z.string().optional(),
    when: z.string().optional(),
    then: z.string().optional(),
    ruleIds: z.array(z.string()).optional(),
    expectHash: z.string(),
  }),
  z.object({ op: z.literal('remove_ac'), acId: z.string() }),
  z.object({ op: z.literal('add_question'), text: z.string().min(1), ruleIds: z.array(z.string()).optional() }),
  z.object({ op: z.literal('close_question'), questionId: z.string(), conclusion: z.string() }),
  z.object({ op: z.literal('add_ux_check'), text: z.string().min(1) }),
])
export type ProposalOp = z.infer<typeof ProposalOpZ>

/** 每种 op 属于哪个产物，用于校验智能体是否越权 */
export function opArtifact(op: ProposalOp): 'spec' | 'tech' | 'ac' | 'questions' {
  switch (op.op) {
    case 'set_text':
    case 'add_rule':
    case 'update_rule':
    case 'remove_rule':
    case 'set_rule_status':
      return 'spec'
    case 'upsert_tech_section':
      return 'tech'
    case 'add_ac':
    case 'update_ac':
    case 'remove_ac':
    case 'add_ux_check':
      return 'ac'
    case 'add_question':
    case 'close_question':
      return 'questions'
  }
}

/** 给 Agent 工具用的 TypeBox 版本（JSON Schema 直接发给模型） */
const S = Type.String
export const ProposalOpSchema = Type.Union([
  Type.Object({ op: Type.Literal('set_text'), path: Type.Union([Type.Literal('spec.background'), Type.Literal('spec.outOfScope')]), text: S(), expectHash: Type.Optional(S()) }),
  Type.Object({ op: Type.Literal('add_rule'), text: S({ description: '一条业务规则，一条一事，不使用模糊量词' }), after: Type.Optional(S({ description: '插在这条规则 id 之后' })) }),
  Type.Object({ op: Type.Literal('update_rule'), ruleId: S(), text: S(), expectHash: S({ description: '目标规则当前的 hash' }) }),
  Type.Object({ op: Type.Literal('remove_rule'), ruleId: S() }),
  Type.Object({ op: Type.Literal('set_rule_status'), ruleId: S(), status: Type.Union([Type.Literal('draft'), Type.Literal('agreed')]) }),
  Type.Object({
    op: Type.Literal('upsert_tech_section'),
    key: Type.Union(['scope', 'contract', 'data', 'boundary', 'other'].map((k) => Type.Literal(k))),
    title: S(),
    body: S(),
    expectHash: Type.Optional(S()),
  }),
  Type.Object({
    op: Type.Literal('add_ac'),
    ruleIds: Type.Array(S()),
    given: S(),
    when: S(),
    then: S({ description: '必须可观测、可断言' }),
    method: Type.Union(['api', 'e2e', 'unit', 'manual'].map((k) => Type.Literal(k))),
  }),
  Type.Object({ op: Type.Literal('update_ac'), acId: S(), given: Type.Optional(S()), when: Type.Optional(S()), then: Type.Optional(S()), ruleIds: Type.Optional(Type.Array(S())), expectHash: S() }),
  Type.Object({ op: Type.Literal('remove_ac'), acId: S() }),
  Type.Object({ op: Type.Literal('add_question'), text: S({ description: '纪要和讨论中没有结论、需要人拍板的问题' }), ruleIds: Type.Optional(Type.Array(S())) }),
  Type.Object({ op: Type.Literal('close_question'), questionId: S(), conclusion: S() }),
  Type.Object({ op: Type.Literal('add_ux_check'), text: S() }),
])
