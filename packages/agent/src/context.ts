import type { ArtifactsJSON, MessageDTO, ProposalDTO, RequirementDTO } from '@specgate/shared'
import type { AgentJob } from './host.js'

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…（截断）' : s)

const TASK: Record<AgentJob['trigger'], (j: AgentJob) => string> = {
  discussion_started: () => '需求刚开启讨论。请根据需求描述和讨论起草需求规格：把已明确的内容提交为规则，把没有结论的内容提交为待确认项。',
  mention: (j) => `${j.input.authorName ?? '成员'}在讨论中发了一条消息（见「触发消息」），请处理。`,
  proposal_accepted: () => '需求规格的规则刚被采纳更新。请检查验收标准，为没有覆盖的规则补充 AC，并修改受影响的 AC。',
  gate_handoff: () => '需求规格已就绪，请起草技术方案。',
  feature_split: () => '请拆分特性。',
  channel_qa: (j) => j.input.text ?? '',
  manual: (j) => j.input.text ?? '请检查产物并给出建议。',
}

export function buildPrompt(j: AgentJob, req: RequirementDTO, a: ArtifactsJSON, msgs: MessageDTO[], pending: ProposalDTO[], refs = ''): string {
  const history = msgs
    .slice(-30)
    .map((m) => `${m.authorName}：${m.body}`)
    .join('\n')
  const parts = [
    `## 任务\n${TASK[j.trigger](j)}`,
    `## 需求\n${req.number ? `REQ-${req.number} ` : ''}${req.title}（分级 ${req.level}，优先级 ${req.priority}）\n${cut(req.description || '（无描述）', 2000)}`,
    `## 产物现状\n${cut(JSON.stringify(a), 12000)}`,
    `## 最近讨论\n${cut(history || '（暂无）', 8000)}`,
  ]
  if (j.input.text && j.trigger === 'mention') parts.push(`## 触发消息\n${cut(j.input.text, 6000)}`)
  if (refs) parts.push(`## 参考资料（成员为这条需求挂载，优先参考）\n${cut(refs, 20000)}`)
  if (j.input.replyText) parts.push(`## 被回复的消息\n${cut(j.input.replyText, 2000)}`)
  if (j.input.kbText) parts.push(`## 消息引用的知识库文档\n${cut(j.input.kbText, 16000)}`)
  if (j.input.attachments) parts.push(`## 消息附件（已提取文本）\n${cut(j.input.attachments, 12000)}`)
  if (pending.length)
    parts.push(`## 你尚未被处理的提案（不要重复提交）\n${pending.map((p) => `- ${p.preview.map((x) => `${x.label}：${x.after ?? x.before ?? ''}`).join('；')}`).join('\n')}`)
  return parts.join('\n\n')
}
