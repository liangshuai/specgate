import type { AgentConfigDTO, ChannelDTO, FeatureDTO, IterationDTO, MemberDTO, MessageDTO, ProjectDTO, ProposalDTO, RequirementDTO, SignoffKey, UserDTO } from '@specgate/shared'

export interface ProjectBundle {
  project: ProjectDTO & { visibility: 'org' | 'private'; orgId: string | null }
  me: { projectId: string; userId: string; role: string; perm: 'admin' | 'member' | 'readonly'; signoff: SignoffKey | null; implicit?: boolean }
  members: MemberDTO[]
  agents: AgentConfigDTO[]
  models: string[]
  generalChannelId: string | null
  channels: ChannelDTO[]
  iterations: IterationDTO[]
}
export interface PoolData {
  features: FeatureDTO[]
  requirements: RequirementDTO[]
}
export interface ReqDetail {
  requirement: RequirementDTO
  proposals: ProposalDTO[]
  versions: { versionNo: number; reason: string; createdAt: number }[]
}
export interface InboxItem {
  id: string
  type: 'proposal' | 'signoff' | 'mention' | 'acceptance' | 'question'
  title: string
  body: string
  reqId: string | null
  reqNumber: number | null
  refId: string | null
  doneAt: number | null
  createdAt: number
}
export type { MessageDTO, UserDTO }
