import type {
  FeatureDTO,
  AgentConfigDTO,
  ArtifactKey,
  ArtifactsJSON,
  DomainEvent,
  MessageDTO,
  ProposalDTO,
  ProposalOp,
  RequirementDTO,
  SourceRef,
} from '@specgate/shared'

export interface NewProposal {
  reqId: string
  agentId: string
  runId: string
  artifact: ArtifactKey
  ops: ProposalOp[]
  rationale: string
  sources: SourceRef[]
}

/** Agent 包不访问数据库，所有读写经由 server 注入的 AgentHost，权限边界与人一致 */
export interface AgentHost {
  getAgent(agentId: string): Promise<AgentConfigDTO>
  getRequirement(reqId: string): Promise<RequirementDTO>
  readArtifacts(reqId: string): Promise<ArtifactsJSON>
  listMessages(reqId: string, limit: number): Promise<MessageDTO[]>
  listPendingProposals(reqId: string, agentId: string): Promise<ProposalDTO[]>
  createProposal(input: NewProposal): Promise<ProposalDTO>
  postAgentMessage(input: { reqId: string; agentId: string; runId: string; messageId: string; body: string; proposalIds: string[] }): Promise<MessageDTO>
  emit(event: DomainEvent): void
  searchKb(projectId: string, query: string): Promise<{ id: string; name: string; snippet: string }[]>
  readKbDoc(projectId: string, docId: string, offset: number): Promise<string>
  getFeature(featureId: string): Promise<FeatureDTO & { requirements: string[] }>
  saveSplitCandidates(runId: string, items: SplitCandidate[]): Promise<void>
  /** 智能体挂载的技能（项目内维护的指令包） */
  listSkills(projectId: string, ids: string[]): Promise<SkillDef[]>
  listChannelMessages(channelId: string, limit: number): Promise<MessageDTO[]>
  postChannelMessage(input: { channelId: string; agentId: string; runId: string; messageId: string; body: string }): Promise<MessageDTO>
  /** 代码库与历史规约 */
  searchCode(projectId: string, query: string, repoIds: string[]): Promise<{ repoId: string; repo: string; path: string; snippet: string }[]>
  listCodeFiles(projectId: string, repoId: string, prefix: string): Promise<string[]>
  readCode(projectId: string, repoId: string, path: string): Promise<string>
  searchSpecs(projectId: string, query: string): Promise<{ number: number; title: string; statusLabel: string; snippet: string }[]>
  readSpec(projectId: string, num: number): Promise<string>
  /** 需求挂载的参考资料（知识库、历史规约、代码库） */
  getReqRefs(reqId: string): Promise<{ text: string; repoIds: string[] }>
}

export interface SkillDef {
  id: string
  name: string
  description: string
  content: string
}

export interface SplitCandidate {
  title: string
  description: string
  level: 'L1' | 'L2' | 'L3'
  priority: 'P0' | 'P1' | 'P2'
}

export type Trigger = 'discussion_started' | 'mention' | 'proposal_accepted' | 'gate_handoff' | 'feature_split' | 'channel_qa' | 'manual'

export interface AgentJob {
  id: string
  projectId: string
  reqId: string
  agentId: string
  trigger: Trigger
  input: { messageId?: string; text?: string; attachments?: string; kbText?: string; channelId?: string; channelName?: string; replyText?: string; authorName?: string; proposalId?: string; featureId?: string }
}
