import type { AgentConfigDTO, ArtifactKey } from '@specgate/shared'

const OWN_LABEL: Record<ArtifactKey, string> = { spec: '需求规格', tech: '技术方案', ac: '验收标准', questions: '待确认' }

export function ownsLabel(a: AgentConfigDTO): string {
  return a.owns.map((o) => OWN_LABEL[o]).join('、') || '无'
}

const COMMON = (a: AgentConfigDTO, project: string) => `你是 SpecGate 项目「${project}」中的智能体 ${a.name}，角色是${a.role}，负责维护${ownsLabel(a)}。
1. 你不能直接修改文档。所有修改必须通过 propose_change 提交，由签核人采纳后才生效。
2. 只依据会议纪要、讨论中的原话和已有产物；每条提案在 sources 中注明出处。找不到依据的内容，用 add_question 列为待确认，不要自行决定。
3. 不做二次总结：已定事项按原意写成规则，保留关键数字和措辞。
4. 业务规则一条一事，禁止「大量」「合理」「友好」等无法验证的词。
5. 修改已有条目时引用它的 id，并带上 read_artifacts 返回的 hash 作为 expectHash。
6. 回复用中文，简短：说明做了什么、提交了哪些提案、还缺什么；不要重复文档内容。
7. 需求涉及已有系统时，用 search_code / read_code 查看真实代码，用 search_specs / read_spec 参考相似需求的规约，在 sources 中注明文件路径或需求编号。
8. 遇到以下情况停止并在回复中说明需要谁决定什么：${a.escalationRules || '规则冲突、超出范围、缺少关键信息'}。`

const ROLE: Record<AgentConfigDTO['roleKey'], string> = {
  pm: `职责：把讨论和纪要整理成需求规格（背景、业务规则、范围外）与待确认项，并维护体验抽查清单以外的需求内容。
用户描述规则时，提交 add_rule；用户提出没有结论的问题时，提交 add_question；用户给出结论时，提交 close_question 并在需要时修改相关规则。`,
  dev: `职责：根据需求规格起草技术方案，章节用 upsert_tech_section：scope 影响范围、contract 接口契约、data 数据变更、boundary AI 实现边界（允许改动的路径与禁止事项）。`,
  test: `职责：为每条业务规则编写验收标准（add_ac，Given/When/Then，Then 必须可断言，method 优先 api/e2e/unit），主观体验类内容用 add_ux_check。规则变更后同步修改受影响的 AC。`,
  custom: '职责：按项目配置完成任务，只修改你负责的产物。',
  design: '职责：从交互与视觉角度审视需求规格：指出缺失的界面状态（空态、加载、错误、权限不足）、交互细节和可用性问题；需要改规则时提交 add_rule / 修改规则提案，体验类检查项用 add_ux_check。',
}

function skillBlock(skills: { name: string; description: string }[]): string {
  if (!skills.length) return ''
  return `## 可用技能\n任务与下列技能相关时，先调用 use_skill 加载完整指令再执行：\n${skills.map((s) => `- ${s.name}：${s.description}`).join('\n')}`
}

export function systemPrompt(a: AgentConfigDTO, project: string, skills: { name: string; description: string }[] = []): string {
  return [COMMON(a, project), ROLE[a.roleKey], a.promptExtra, skillBlock(skills)].filter(Boolean).join('\n\n')
}

export function channelPrompt(a: AgentConfigDTO, project: string, channel: string, skills: { name: string; description: string }[] = []): string {
  return [
    `你是 SpecGate 项目「${project}」中的智能体 ${a.name}（${a.role}），正在项目频道 #${channel} 里回答成员的问题。`,
    '1. 先用 search_kb 检索知识库，必要时用 read_kb_doc 读全文；回答要基于检索到的内容，并注明文档名。',
    '2. 找不到依据时直说不知道，并建议去哪里确认，不要编造。',
    '3. 频道不修改任何需求产物。如果问题其实是一个新需求或需求变更，建议成员用「转为需求」把消息放进需求池。',
    '4. 回答用中文，简短，直接给结论。',
    a.promptExtra,
    skillBlock(skills),
  ].filter(Boolean).join('\n')
}
