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
}

export interface SplitCandidate {
  title: string
  description: string
  level: 'L1' | 'L2' | 'L3'
  priority: 'P0' | 'P1' | 'P2'
}

export type Trigger = 'discussion_started' | 'mention' | 'proposal_accepted' | 'gate_handoff' | 'feature_split' | 'manual'

export interface AgentJob {
  id: string
  projectId: string
  reqId: string
  agentId: string
  trigger: Trigger
  input: { messageId?: string; text?: string; attachments?: string; authorName?: string; proposalId?: string; featureId?: string }
}
