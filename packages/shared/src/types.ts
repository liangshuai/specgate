export const REQ_STATUS = [
  'backlog',
  'drafting',
  'discussing',
  'ready',
  'implementing',
  'accepting',
  'done',
  'cancelled',
] as const
export type ReqStatus = (typeof REQ_STATUS)[number]

export const REQ_STATUS_LABEL: Record<ReqStatus, string> = {
  backlog: '待规划',
  drafting: '起草中',
  discussing: '讨论中',
  ready: '已就绪',
  implementing: 'AI 实现中',
  accepting: '待验收',
  done: '已完成',
  cancelled: '已取消',
}

export type Priority = 'P0' | 'P1' | 'P2'
export type Level = 'L1' | 'L2' | 'L3'
export type ArtifactKey = 'spec' | 'tech' | 'ac' | 'questions'
export type SignoffKey = 'spec' | 'tech' | 'ac' | 'ux' | 'design'
export type MemberRole = 'product' | 'dev' | 'test' | 'design' | 'biz' | 'architect'
export type MemberPerm = 'admin' | 'member' | 'readonly'

export interface UserDTO {
  id: string
  email: string
  name: string
  initials: string
}

export interface ProjectDTO {
  id: string
  name: string
  description: string
  color: string
  abbr: string
  createdAt: number
}

export interface MemberDTO {
  userId: string
  name: string
  initials: string
  email: string
  role: MemberRole
  perm: MemberPerm
  signoff: SignoffKey | null
}

export interface AgentConfigDTO {
  id: string
  projectId: string
  name: string
  role: string
  roleKey: 'pm' | 'dev' | 'test' | 'design' | 'custom'
  color: string
  owns: ArtifactKey[]
  modelId: string
  writeMode: 'propose' | 'draft'
  skills: string[]
  promptExtra: string
  escalationRules: string
  enabled: boolean
}

export interface FeatureDTO {
  id: string
  projectId: string
  number: number
  name: string
  goal: string
  scope: string
  metric: string
  status: 'planning' | 'active' | 'done' | 'closed'
  iteration: string | null
}

export interface RequirementDTO {
  id: string
  projectId: string
  number: number
  featureId: string | null
  title: string
  description: string
  priority: Priority
  level: Level
  status: ReqStatus
  ownerId: string | null
  iteration: string | null
  source: string | null
  docName: string
  channelId: string | null
  createdAt: number
  updatedAt: number
  gate?: GateStateDTO | null
}

export interface QuoteRef {
  label: string
  text: string
}

export interface AttachmentDTO {
  id: string
  name: string
  size: number
  mime: string
}

export interface MessageDTO {
  id: string
  channelId: string
  reqId: string | null
  authorKind: 'user' | 'agent' | 'system'
  authorId: string | null
  authorName: string
  body: string
  quotes: QuoteRef[]
  refs: string[]
  attachments: AttachmentDTO[]
  proposalIds: string[]
  agentRunId: string | null
  replyTo: { id: string; authorName: string; excerpt: string } | null
  kbRefs: { id: string; name: string; category: string }[]
  createdAt: number
}

export interface ChannelDTO {
  id: string
  name: string
  description: string
  createdBy: string | null
  archivedAt: number | null
  createdAt: number
}

export interface IterationDTO {
  id: string
  projectId: string
  name: string
  goal: string
  startDate: string | null
  endDate: string | null
  status: 'planned' | 'active' | 'closed'
  createdAt: number
}

export interface SkillDTO {
  id: string
  name: string
  description: string
  content: string
  createdAt: number
  updatedAt: number
}

export interface SourceRef {
  kind: 'kb' | 'message' | 'doc'
  id: string
  quote: string
}

export type ProposalStatus = 'pending' | 'accepted' | 'rejected' | 'superseded' | 'conflict'

export interface ProposalDTO {
  id: string
  reqId: string
  artifact: ArtifactKey
  agentId: string | null
  runId: string | null
  ops: import('./proposal.js').ProposalOp[]
  /** 渲染用：每个 op 的前后文本 */
  preview: { label: string; before: string | null; after: string | null }[]
  rationale: string
  sources: SourceRef[]
  baseVersionNo: number
  status: ProposalStatus
  decidedBy: string | null
  decidedAt: number | null
  createdAt: number
}

export interface GateItem {
  key: string
  gate: 'G0' | 'G1' | 'G2'
  label: string
  passed: boolean
  requirement: 'required' | 'suggested' | 'none'
  target: { tab: 'spec' | 'tech' | 'ac' | 'qs' | 'design'; id?: string }
  /** auto：按产物自动判断；manual：由指定签核人人工确认 */
  kind?: 'auto' | 'manual'
  confirmBy?: SignoffKey | 'admin'
  waived?: { by: string; reason: string; at: number } | null
  confirmed?: { by: string; at: number } | null
}

export interface GateStateDTO {
  reqId: string
  items: GateItem[]
  ready: number
  total: number
  blocking: number
  passed: boolean
  updatedAt: number
}

export interface AgentRunDTO {
  id: string
  reqId: string | null
  agentId: string
  agentName: string
  trigger: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  error: string | null
  createdAt: number
}

/** collab-core 计算出的产物摘要，用于门禁 */
export interface ArtifactSummary {
  rules: { id: string; no: number | null; status: 'draft' | 'agreed'; text: string }[]
  openQuestions: number
  questions: number
  ac: { id: string; ruleIds: string[]; method: AcMethod }[]
  uxChecks: number
  techKeys: string[]
  backgroundFilled: boolean
  outOfScopeFilled: boolean
  designs?: { id: string; status: DesignStatus; ruleIds: string[]; versions: number }[]
  /** 每个产物的内容哈希，变化时撤销对应签核 */
  hashes: Record<ArtifactKey, string> & { design?: string }
}

export type DesignKind = 'flow' | 'wireframe' | 'visual' | 'prototype'
export type DesignStatus = 'draft' | 'review' | 'final'
export interface DesignJSON {
  id: string
  no: number | null
  title: string
  kind: DesignKind
  status: DesignStatus
  ruleIds: string[]
  link: string
  notes: string
  versions: { id: string; attId: string; name: string; w: number; h: number; by: string; at: number; note: string }[]
  pins: { id: string; no: number; versionId: string; x: number; y: number; text: string; by: string; resolved: boolean; at: number }[]
}

export type AcMethod = 'api' | 'e2e' | 'unit' | 'manual'
export type TechKey = 'scope' | 'contract' | 'data' | 'boundary' | 'other'

export interface ArtifactsJSON {
  title: string
  spec: {
    background: string
    outOfScope: string
    rules: { id: string; no: number | null; text: string; status: 'draft' | 'agreed'; source: string; hash: string }[]
  }
  tech: { sections: { id: string; key: TechKey; title: string; body: string; hash: string }[] }
  ac: {
    id: string
    no: number | null
    ruleIds: string[]
    given: string
    when: string
    then: string
    method: AcMethod
    status: 'draft' | 'agreed'
    hash: string
  }[]
  uxChecks: { id: string; text: string }[]
  questions: { id: string; no: number | null; text: string; status: 'open' | 'closed'; conclusion: string; ruleIds: string[] }[]
  designs: DesignJSON[]
}
