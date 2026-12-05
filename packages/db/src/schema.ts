import { sqliteTable, text, integer, blob, uniqueIndex, index, primaryKey } from 'drizzle-orm/sqlite-core'
import type { ArtifactSummary, GateItem, ProposalOp, QuoteRef, SourceRef } from '@specgate/shared'
import { REQ_STATUS } from '@specgate/shared'

const ts = (name: string) => integer(name).notNull()

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  initials: text('initials').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: ts('created_at'),
})

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  color: text('color').notNull().default('#1F2329'),
  abbr: text('abbr').notNull(),
  reqSeq: integer('req_seq').notNull().default(0),
  featureSeq: integer('feature_seq').notNull().default(0),
  createdBy: text('created_by').notNull(),
  createdAt: ts('created_at'),
  archivedAt: integer('archived_at'),
})

export const projectMembers = sqliteTable(
  'project_members',
  {
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id),
    role: text('role', { enum: ['product', 'dev', 'test', 'design', 'biz', 'architect'] }).notNull(),
    perm: text('perm', { enum: ['admin', 'member', 'readonly'] }).notNull(),
    signoff: text('signoff', { enum: ['spec', 'tech', 'ac', 'ux', 'design'] }),
    joinedAt: ts('joined_at'),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] })],
)

export const agents = sqliteTable('agents', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  role: text('role').notNull(),
  roleKey: text('role_key', { enum: ['pm', 'dev', 'test', 'design', 'custom'] }).notNull(),
  color: text('color').notNull(),
  owns: text('owns', { mode: 'json' }).$type<('spec' | 'tech' | 'ac' | 'questions')[]>().notNull(),
  modelId: text('model_id').notNull(),
  writeMode: text('write_mode', { enum: ['propose', 'draft'] }).notNull().default('propose'),
  skills: text('skills', { mode: 'json' }).$type<string[]>().notNull(),
  promptExtra: text('prompt_extra').notNull().default(''),
  escalationRules: text('escalation_rules').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: ts('created_at'),
})

export const features = sqliteTable('features', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  name: text('name').notNull(),
  goal: text('goal').notNull().default(''),
  scope: text('scope').notNull().default(''),
  metric: text('metric').notNull().default(''),
  status: text('status', { enum: ['planning', 'active', 'done', 'closed'] }).notNull().default('planning'),
  iteration: text('iteration'),
  createdAt: ts('created_at'),
})

export const requirements = sqliteTable(
  'requirements',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    featureId: text('feature_id').references(() => features.id),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    priority: text('priority', { enum: ['P0', 'P1', 'P2'] }).notNull().default('P1'),
    level: text('level', { enum: ['L1', 'L2', 'L3'] }).notNull().default('L2'),
    status: text('status', { enum: REQ_STATUS }).notNull().default('backlog'),
    ownerId: text('owner_id').references(() => users.id),
    iteration: text('iteration'),
    source: text('source'),
    docName: text('doc_name').notNull(),
    pendingInit: integer('pending_init', { mode: 'boolean' }).notNull().default(false),
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [uniqueIndex('req_project_number').on(t.projectId, t.number), index('req_project_status').on(t.projectId, t.status)],
)

export const channels = sqliteTable('channels', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['req', 'channel'] }).notNull(),
  reqId: text('req_id').references(() => requirements.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  createdBy: text('created_by'),
  archivedAt: integer('archived_at'),
  createdAt: ts('created_at'),
})

export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    channelId: text('channel_id').notNull().references(() => channels.id, { onDelete: 'cascade' }),
    authorKind: text('author_kind', { enum: ['user', 'agent', 'system'] }).notNull(),
    authorId: text('author_id'),
    body: text('body').notNull().default(''),
    quotes: text('quotes', { mode: 'json' }).$type<QuoteRef[]>().notNull().default([]),
    refs: text('refs', { mode: 'json' }).$type<string[]>().notNull().default([]),
    proposalIds: text('proposal_ids', { mode: 'json' }).$type<string[]>().notNull().default([]),
    agentRunId: text('agent_run_id'),
    replyTo: text('reply_to'),
    kbRefs: text('kb_refs', { mode: 'json' }).$type<string[]>().notNull().default([]),
    createdAt: ts('created_at'),
  },
  (t) => [index('msg_channel_time').on(t.channelId, t.createdAt)],
)

export const attachments = sqliteTable('attachments', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  messageId: text('message_id'),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  path: text('path').notNull(),
  textContent: text('text_content'),
  createdBy: text('created_by').notNull(),
  createdAt: ts('created_at'),
})

export const proposals = sqliteTable(
  'proposals',
  {
    id: text('id').primaryKey(),
    reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
    artifact: text('artifact', { enum: ['spec', 'tech', 'ac', 'questions'] }).notNull(),
    agentId: text('agent_id'),
    runId: text('run_id'),
    ops: text('ops', { mode: 'json' }).$type<ProposalOp[]>().notNull(),
    preview: text('preview', { mode: 'json' }).$type<{ label: string; before: string | null; after: string | null }[]>().notNull(),
    rationale: text('rationale').notNull().default(''),
    sources: text('sources', { mode: 'json' }).$type<SourceRef[]>().notNull().default([]),
    baseVersionNo: integer('base_version_no').notNull(),
    status: text('status', { enum: ['pending', 'accepted', 'rejected', 'superseded', 'conflict'] }).notNull().default('pending'),
    decidedBy: text('decided_by'),
    decidedAt: integer('decided_at'),
    decisionNote: text('decision_note'),
    resultVersionNo: integer('result_version_no'),
    createdAt: ts('created_at'),
  },
  (t) => [index('proposal_req').on(t.reqId, t.status)],
)

export const docVersions = sqliteTable(
  'doc_versions',
  {
    id: text('id').primaryKey(),
    reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
    versionNo: integer('version_no').notNull(),
    snapshot: blob('snapshot', { mode: 'buffer' }).notNull(),
    markdown: text('markdown').notNull(),
    reason: text('reason').notNull(),
    createdBy: text('created_by'),
    createdAt: ts('created_at'),
  },
  (t) => [uniqueIndex('version_req_no').on(t.reqId, t.versionNo)],
)

export const signoffs = sqliteTable('signoffs', {
  id: text('id').primaryKey(),
  reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
  artifact: text('artifact', { enum: ['spec', 'tech', 'ac', 'ux', 'design'] }).notNull(),
  versionNo: integer('version_no').notNull(),
  contentHash: text('content_hash').notNull(),
  userId: text('user_id').notNull(),
  revokedAt: integer('revoked_at'),
  createdAt: ts('created_at'),
})

export const artifactSummaries = sqliteTable('artifact_summaries', {
  reqId: text('req_id').primaryKey(),
  summary: text('summary', { mode: 'json' }).$type<ArtifactSummary>().notNull(),
  updatedAt: ts('updated_at'),
})

export const gateStates = sqliteTable('gate_states', {
  reqId: text('req_id').primaryKey(),
  items: text('items', { mode: 'json' }).$type<GateItem[]>().notNull(),
  ready: integer('ready').notNull(),
  total: integer('total').notNull(),
  blocking: integer('blocking').notNull(),
  passed: integer('passed', { mode: 'boolean' }).notNull(),
  updatedAt: ts('updated_at'),
})

export const inboxItems = sqliteTable(
  'inbox_items',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    type: text('type', { enum: ['proposal', 'signoff', 'mention', 'acceptance', 'question'] }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    reqId: text('req_id'),
    refId: text('ref_id'),
    doneAt: integer('done_at'),
    createdAt: ts('created_at'),
  },
  (t) => [index('inbox_user').on(t.userId, t.doneAt)],
)

export const agentRuns = sqliteTable(
  'agent_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    reqId: text('req_id'),
    agentId: text('agent_id').notNull(),
    trigger: text('trigger').notNull(),
    input: text('input', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    output: text('output', { mode: 'json' }).$type<Record<string, unknown>>(),
    status: text('status', { enum: ['queued', 'running', 'succeeded', 'failed', 'cancelled'] }).notNull().default('queued'),
    error: text('error'),
    usage: text('usage', { mode: 'json' }).$type<{ input: number; output: number }>(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    createdAt: ts('created_at'),
  },
  (t) => [index('runs_status').on(t.status, t.createdAt)],
)

export const agentRunEvents = sqliteTable('agent_run_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: text('run_id').notNull(),
  type: text('type').notNull(),
  data: text('data', { mode: 'json' }).$type<unknown>(),
  createdAt: ts('created_at'),
})

export const yjsUpdates = sqliteTable(
  'yjs_updates',
  {
    docName: text('doc_name').notNull(),
    seq: integer('seq').notNull(),
    update: blob('update', { mode: 'buffer' }).notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [primaryKey({ columns: [t.docName, t.seq] })],
)

export const yjsSnapshots = sqliteTable('yjs_snapshots', {
  docName: text('doc_name').primaryKey(),
  state: blob('state', { mode: 'buffer' }).notNull(),
  seqUpto: integer('seq_upto').notNull(),
  appliedOrigins: text('applied_origins', { mode: 'json' }).$type<string[]>().notNull().default([]),
  updatedAt: ts('updated_at'),
})

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: text('project_id'),
  actorKind: text('actor_kind').notNull(),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  target: text('target'),
  data: text('data', { mode: 'json' }).$type<unknown>(),
  createdAt: ts('created_at'),
})

export const invites = sqliteTable('invites', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role', { enum: ['product', 'dev', 'test', 'design', 'biz', 'architect'] }).notNull(),
  perm: text('perm', { enum: ['admin', 'member', 'readonly'] }).notNull(),
  signoff: text('signoff', { enum: ['spec', 'tech', 'ac', 'ux', 'design'] }),
  token: text('token').notNull().unique(),
  invitedBy: text('invited_by').notNull(),
  expiresAt: integer('expires_at').notNull(),
  acceptedAt: integer('accepted_at'),
  createdAt: ts('created_at'),
})

export const gateRules = sqliteTable('gate_rules', {
  projectId: text('project_id').primaryKey().references(() => projects.id, { onDelete: 'cascade' }),
  matrix: text('matrix', { mode: 'json' }).$type<Record<string, Record<string, 'required' | 'suggested' | 'none'>>>().notNull(),
  vagueWords: text('vague_words', { mode: 'json' }).$type<string[]>().notNull(),
  autoRatio: text('auto_ratio', { mode: 'json' }).$type<Record<string, number>>(),
  customChecks: text('custom_checks', { mode: 'json' }).$type<unknown[]>(),
  allowWaiver: integer('allow_waiver', { mode: 'boolean' }).notNull().default(true),
  updatedAt: ts('updated_at'),
})

/** 门禁豁免与人工确认：豁免由管理员填写原因；人工检查项由指定签核人确认 */
export const gateOverrides = sqliteTable(
  'gate_overrides',
  {
    id: text('id').primaryKey(),
    reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    kind: text('kind', { enum: ['waive', 'confirm'] }).notNull(),
    reason: text('reason').notNull().default(''),
    userId: text('user_id').notNull(),
    revokedAt: integer('revoked_at'),
    createdAt: ts('created_at'),
  },
  (t) => [index('override_req').on(t.reqId)],
)

export const skills = sqliteTable('skills', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  content: text('content').notNull().default(''),
  createdBy: text('created_by').notNull(),
  createdAt: ts('created_at'),
  updatedAt: ts('updated_at'),
})

export const iterations = sqliteTable('iterations', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  goal: text('goal').notNull().default(''),
  startDate: text('start_date'),
  endDate: text('end_date'),
  status: text('status', { enum: ['planned', 'active', 'closed'] }).notNull().default('planned'),
  createdAt: ts('created_at'),
})

export const kbCategories = sqliteTable('kb_categories', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  sort: integer('sort').notNull().default(0),
  system: integer('system', { mode: 'boolean' }).notNull().default(false),
  createdAt: ts('created_at'),
})

export const kbDocs = sqliteTable(
  'kb_docs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    path: text('path'),
    contentText: text('content_text').notNull().default(''),
    status: text('status', { enum: ['indexing', 'ready', 'failed'] }).notNull().default('ready'),
    uploadedBy: text('uploaded_by').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [index('kb_project').on(t.projectId)],
)

export const acceptanceEvidence = sqliteTable(
  'acceptance_evidence',
  {
    id: text('id').primaryKey(),
    reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
    acId: text('ac_id'),
    title: text('title').notNull(),
    status: text('status', { enum: ['passed', 'failed', 'info'] }).notNull(),
    summary: text('summary').notNull().default(''),
    artifactUrl: text('artifact_url'),
    reportedBy: text('reported_by').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [index('evidence_req').on(t.reqId)],
)

/** 代码库：浅克隆后索引文本文件，供智能体检索 */
export const repos = sqliteTable('repos', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  url: text('url').notNull(),
  branch: text('branch').notNull().default('main'),
  description: text('description').notNull().default(''),
  status: text('status', { enum: ['pending', 'syncing', 'ready', 'failed'] }).notNull().default('pending'),
  commit: text('commit'),
  fileCount: integer('file_count').notNull().default(0),
  error: text('error'),
  lastSyncedAt: integer('last_synced_at'),
  createdAt: ts('created_at'),
})

export const repoFiles = sqliteTable(
  'repo_files',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    repoId: text('repo_id').notNull().references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    size: integer('size').notNull(),
    content: text('content').notNull(),
  },
  (t) => [uniqueIndex('repo_file_path').on(t.repoId, t.path)],
)

/** 需求的参考资料：知识库文档、历史需求规约、代码库 */
export const reqRefs = sqliteTable(
  'req_refs',
  {
    reqId: text('req_id').notNull().references(() => requirements.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['kb', 'spec', 'repo'] }).notNull(),
    refId: text('ref_id').notNull(),
    note: text('note').notNull().default(''),
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at'),
  },
  (t) => [primaryKey({ columns: [t.reqId, t.kind, t.refId] })],
)
