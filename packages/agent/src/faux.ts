import { fauxAssistantMessage, fauxText, fauxToolCall, type AssistantMessage, type FauxResponseStep } from '@mariozechner/pi-ai'
import type { AgentConfigDTO, ArtifactsJSON, ProposalOp, RequirementDTO } from '@specgate/shared'
import type { AgentJob, SplitCandidate } from './host.js'

/**
 * 模拟模型（LLM_FAUX=1）：不调用真实模型，按规则生成“调用 propose_change → 文字回复”两步响应，
 * 用于演示与端到端测试。真实环境下由模型自己决定调用哪些工具。
 */
export function fauxPlan(job: AgentJob, agent: AgentConfigDTO, req: RequirementDTO, a: ArtifactsJSON): AssistantMessage[] {
  const plan = planOps(job, agent, req, a)
  if (!plan) return [fauxAssistantMessage(fauxText(idleReply(agent)))]
  return [
    fauxAssistantMessage([fauxText(plan.lead), fauxToolCall('propose_change', { artifact: plan.artifact, ops: plan.ops, rationale: plan.rationale, sources: [] })], { stopReason: 'toolUse' }),
    fauxAssistantMessage(fauxText(plan.reply)),
  ]
}

const clean = (s: string) => s.replace(/@\S+\s?/g, '').replace(/#(R|AC|Q)\d+/g, '').trim()
const sentences = (s: string) =>
  s
    .split(/[。；;\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 4)

function idleReply(a: AgentConfigDTO): string {
  return a.roleKey === 'test' ? '目前所有规则都已有验收标准覆盖，暂无需要补充的内容。' : '收到。目前没有需要修改的内容，如有新的规则或问题请直接在这里说明。'
}

interface Plan {
  artifact: 'spec' | 'tech' | 'ac' | 'questions'
  ops: ProposalOp[]
  rationale: string
  lead: string
  reply: string
}

function planOps(job: AgentJob, agent: AgentConfigDTO, req: RequirementDTO, a: ArtifactsJSON): Plan | null {
  if (agent.roleKey === 'pm') {
    if (job.trigger === 'discussion_started') {
      const rules = sentences(req.description).slice(0, 6)
      const ops: ProposalOp[] = rules.map((text) => ({ op: 'add_rule', text }))
      if (!ops.length) return { artifact: 'questions', ops: [{ op: 'add_question', text: '目标用户和使用场景是什么？' }, { op: 'add_question', text: '有哪些数量或时间上的边界？' }], rationale: '需求描述为空，先列出需要确认的问题', lead: '需求描述为空，我先整理待确认问题。', reply: '需求描述还是空的，我列了 2 个待确认问题。可以直接在这里描述规则，我会整理成提案。' }
      return { artifact: 'spec', ops, rationale: '按需求描述原文整理为业务规则', lead: '我先按需求描述起草业务规则。', reply: `已按需求描述起草 ${ops.length} 条规则，请确认后采纳。纪要里没有的细节（数量边界、范围外）还需要补充。` }
    }
    const t = clean(job.input.text ?? '')
    if (!t) return null
    const isQ = /[？?]$/.test(t) || /^(是否|能否|要不要|需不需要)/.test(t)
    const closing = a.questions.find((q) => q.status === 'open' && /(结论|定了|确定|就按)/.test(t))
    if (closing) return { artifact: 'questions', ops: [{ op: 'close_question', questionId: closing.id, conclusion: t }], rationale: '讨论给出了结论', lead: '这条看起来是对待确认项的结论。', reply: `已整理为关闭 Q${closing.no ?? '?'} 的提案，结论按你的原话记录。` }
    if (isQ) return { artifact: 'questions', ops: [{ op: 'add_question', text: t }], rationale: '讨论中提出、尚无结论的问题', lead: '这是一个需要拍板的问题。', reply: '已把这个问题整理为待确认项提案，有结论后告诉我，我来关闭它并更新规则。' }
    return { artifact: 'spec', ops: [{ op: 'add_rule', text: t.replace(/[。.]?$/, '。') }], rationale: '讨论中明确的规则', lead: '把这条整理成规则。', reply: '已整理成一条规则提案，采纳后写入需求规格。' }
  }
  if (agent.roleKey === 'test') {
    const covered = new Set(a.ac.flatMap((x) => x.ruleIds))
    const missing = a.spec.rules.filter((r) => !covered.has(r.id)).slice(0, 5)
    if (!missing.length) return null
    const ops: ProposalOp[] = missing.map((r) => ({ op: 'add_ac', ruleIds: [r.id], given: `满足 R${r.no ?? '?'} 的前置条件`, when: '执行相关操作', then: r.text.replace(/。$/, '') + '，结果可通过接口断言', method: 'api' }))
    return { artifact: 'ac', ops, rationale: '为未覆盖的规则补充验收标准', lead: '检查到有规则没有验收标准。', reply: `为 ${missing.map((r) => `R${r.no ?? '?'}`).join('、')} 补充了验收标准草稿，Then 部分需要测试负责人细化成可断言的条件。` }
  }
  if (agent.roleKey === 'dev') {
    if (!a.spec.rules.length) return null
    const ops: ProposalOp[] = [
      { op: 'upsert_tech_section', key: 'scope', title: '影响范围', body: `涉及 ${a.spec.rules.length} 条业务规则对应的前后端模块（待根据仓库确认）。` },
      { op: 'upsert_tech_section', key: 'boundary', title: 'AI 实现边界', body: '允许改动：与本需求相关的模块目录。禁止：修改权限模型、引入新依赖；遇到时暂停并上报。' },
    ]
    return { artifact: 'tech', ops, rationale: '根据需求规格起草技术方案骨架', lead: '起草技术方案骨架。', reply: '已提交技术方案骨架（影响范围、AI 实现边界），接口契约需要结合仓库补充。' }
  }
  return null
}

/** 模拟模型的特性拆分：按范围里的顿号 / 逗号切分，每项一个需求 */
export function fauxSplitPlan(feature: { name: string; goal: string; scope: string; requirements: string[] }): AssistantMessage[] {
  const parts = feature.scope
    .split(/[、，,；;\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2 && !/首版不做|规划/.test(x))
  const base = parts.length ? parts : ['基础数据维护', '核心流程', '结果通知', '权限与审计']
  const items: SplitCandidate[] = base
    .slice(0, 6)
    .map((p, i) => ({
      title: p.includes(feature.name) ? p : `${feature.name}：${p}`,
      description: `${feature.goal ? `为实现「${feature.goal}」，` : ''}完成${p}相关能力，可独立验收。`,
      level: (i === 0 ? 'L2' : i % 3 === 2 ? 'L3' : 'L1') as SplitCandidate['level'],
      priority: (i === 0 ? 'P0' : i < 3 ? 'P1' : 'P2') as SplitCandidate['priority'],
    }))
    .filter((it) => !feature.requirements.includes(it.title))
  return [
    fauxAssistantMessage([fauxText(`按特性范围拆成 ${items.length} 个可独立验收的需求。`), fauxToolCall('submit_split', { items })], { stopReason: 'toolUse' }),
    fauxAssistantMessage(fauxText('已提交拆分结果。')),
  ]
}

/** 模拟模型的频道问答：用问题里的关键词检索知识库，再根据检索结果作答 */
export function fauxChannelPlan(question: string): FauxResponseStep[] {
  const q = clean(question).replace(/[？?。！!，,]/g, ' ').trim()
  const key = q.split(/\s+/).sort((a, b) => b.length - a.length)[0]?.slice(0, 8) || q.slice(0, 8)
  return [
    fauxAssistantMessage([fauxToolCall('search_kb', { query: key })], { stopReason: 'toolUse' }),
    (ctx) => {
      const last = [...ctx.messages].reverse().find((m) => m.role === 'toolResult') as { content?: { type: string; text?: string }[] } | undefined
      const hit = last?.content?.find((c) => c.type === 'text')?.text ?? ''
      if (!hit || hit.startsWith('没有找到')) return fauxAssistantMessage(fauxText(`知识库里没有找到和「${key}」相关的内容。建议在知识库补充对应规范，或在需求空间里讨论确认。`))
      const lines = hit.split('\n').slice(0, 3).map((l) => '· ' + l.replace(/^\[[^\]]+\]\s*/, ''))
      return fauxAssistantMessage(fauxText(`在知识库里找到以下相关内容：\n${lines.join('\n')}`))
    },
  ]
}
