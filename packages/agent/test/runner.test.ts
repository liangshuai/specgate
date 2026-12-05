import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { initDoc, previewOps, readArtifacts, applyOps } from '@specgate/collab-core'
import type { AgentConfigDTO, DomainEvent, MessageDTO, ProposalDTO, RequirementDTO } from '@specgate/shared'
import { assertOwns, buildModels, runJob, type AgentHost, type AgentJob } from '../src/index.js'

const agent = (roleKey: AgentConfigDTO['roleKey'], owns: AgentConfigDTO['owns']): AgentConfigDTO => ({
  id: roleKey, projectId: 'p', name: roleKey === 'pm' ? 'Steve' : 'Kent', role: '产品经理', roleKey, color: '#000', owns, modelId: 'm', writeMode: 'propose', skills: [], promptExtra: '', escalationRules: '', enabled: true,
})

function memHost(req: RequirementDTO) {
  const doc = new Y.Doc()
  initDoc(doc, { reqId: req.id, title: req.title })
  const proposals: ProposalDTO[] = []
  const messages: MessageDTO[] = []
  const events: DomainEvent[] = []
  const splits: import('../src/index.js').SplitCandidate[] = []
  const agents: Record<string, AgentConfigDTO> = { pm: agent('pm', ['spec', 'questions']), test: agent('test', ['ac']) }
  const host: AgentHost = {
    getAgent: async (id) => agents[id]!,
    getRequirement: async () => req,
    readArtifacts: async () => readArtifacts(doc),
    listMessages: async () => messages,
    listPendingProposals: async () => [],
    createProposal: async (p) => {
      const dto = { id: `prop${proposals.length + 1}`, ...p, preview: previewOps(readArtifacts(doc), p.ops), baseVersionNo: 0, status: 'pending', decidedBy: null, decidedAt: null, createdAt: 0, agentId: p.agentId, runId: p.runId } as ProposalDTO
      proposals.push(dto)
      return dto
    },
    postAgentMessage: async (m) => {
      const dto = { id: m.messageId, channelId: 'c', reqId: req.id, authorKind: 'agent', authorId: m.agentId, authorName: 'Steve', body: m.body, quotes: [], refs: [], attachments: [], proposalIds: m.proposalIds, agentRunId: m.runId, createdAt: 0 } as unknown as MessageDTO
      messages.push(dto)
      return dto
    },
    emit: (e) => events.push(e),
    searchKb: async (_p, q) => (q.includes('阈值') ? [{ id: 'd1', name: '招聘规范.md', snippet: '评分阈值由招聘经理按岗位配置' }] : []),
    listSkills: async (_p, ids) => (ids.includes('s1') ? [{ id: 's1', name: 'GWT 写法', description: '验收标准写法', content: 'Then 必须可断言' }] : []),
    listChannelMessages: async () => [],
    searchCode: async () => [],
    listCodeFiles: async () => [],
    readCode: async () => '',
    searchSpecs: async () => [],
    readSpec: async () => '',
    getReqRefs: async () => ({ text: '', repoIds: [] }),
    postChannelMessage: async (m) => {
      const dto = { id: m.messageId, channelId: m.channelId, reqId: null, authorKind: 'agent', authorId: m.agentId, authorName: 'Steve', body: m.body, quotes: [], refs: [], attachments: [], proposalIds: [], agentRunId: m.runId, createdAt: 0 } as unknown as MessageDTO
      messages.push(dto)
      return dto
    },
    readKbDoc: async () => '',
    getFeature: async () => ({ id: 'f1', projectId: 'p', number: 1, name: 'AI 二面辅助', goal: '减少准备时间', scope: '追问清单、评分卡辅助、结论对比', metric: '', status: 'planning', iteration: null, requirements: [] }),
    saveSplitCandidates: async (_r, items) => void splits.push(...items),
  }
  return { host, doc, proposals, messages, events, splits }
}

const req: RequirementDTO = {
  id: 'r1', projectId: 'p', number: 12, featureId: null, title: '简历初筛评分', description: '支持上传 PDF、Word 格式简历，单个文件不超过 10 MB。AI 按岗位 JD 打分并给出命中依据。', priority: 'P0', level: 'L2', status: 'drafting', ownerId: null, iteration: null, source: null, docName: 'req:r1', channelId: 'c', createdAt: 0, updatedAt: 0,
}
const cfg = { models: buildModels({ LLM_BASE_URL: 'http://x', LLM_DEFAULT_MODEL: 'm' }), defaultModel: 'm', apiKey: 'k', faux: true, maxTurns: 6, timeoutMs: 10_000, projectName: async () => 'ai-interview' }

describe('agent runner（faux 模型）', () => {
  it('开启讨论：Steve 按描述提交规则提案、流式输出并发消息', async () => {
    const h = memHost(req)
    const job: AgentJob = { id: 'run1', projectId: 'p', reqId: 'r1', agentId: 'pm', trigger: 'discussion_started', input: {} }
    const r = await runJob(job, h.host, cfg)
    expect(r.status).toBe('succeeded')
    expect(h.proposals).toHaveLength(1)
    expect(h.proposals[0]!.ops).toEqual([
      { op: 'add_rule', text: '支持上传 PDF、Word 格式简历，单个文件不超过 10 MB' },
      { op: 'add_rule', text: 'AI 按岗位 JD 打分并给出命中依据' },
    ])
    expect(h.messages[0]!.proposalIds).toEqual(['prop1'])
    expect(h.events.some((e) => e.type === 'agent.delta')).toBe(true)
    expect(h.events.filter((e) => e.type === 'agent.tool').map((e) => (e as { phase: string }).phase)).toEqual(['start', 'end'])
  })

  it('提问被整理为待确认项', async () => {
    const h = memHost(req)
    const r = await runJob({ id: 'run2', projectId: 'p', reqId: 'r1', agentId: 'pm', trigger: 'mention', input: { text: '@Steve 阈值是否按岗位配置？', authorName: '黄晴' } }, h.host, cfg)
    expect(r.status).toBe('succeeded')
    expect(h.proposals[0]!.ops[0]).toEqual({ op: 'add_question', text: '阈值是否按岗位配置？' })
  })

  it('Kent 为未覆盖规则补 AC', async () => {
    const h = memHost(req)
    applyOps(h.doc, [{ op: 'add_rule', text: '单个文件不超过 10 MB' }], 'x')
    await runJob({ id: 'run3', projectId: 'p', reqId: 'r1', agentId: 'test', trigger: 'proposal_accepted', input: {} }, h.host, cfg)
    expect(h.proposals[0]!.artifact).toBe('ac')
    expect(h.proposals[0]!.preview[0]!.label).toBe('新增验收标准（覆盖 R1）')
  })

  it('特性拆分：按范围生成候选需求', async () => {
    const h = memHost(req)
    const r = await runJob({ id: 'run9', projectId: 'p', reqId: '', agentId: 'pm', trigger: 'feature_split', input: { featureId: 'f1' } }, h.host, cfg)
    expect(r.status).toBe('succeeded')
    expect(h.splits.map((x) => x.title)).toEqual(['AI 二面辅助：追问清单', 'AI 二面辅助：评分卡辅助', 'AI 二面辅助：结论对比'])
  })

  it('频道问答：检索知识库后作答', async () => {
    const h = memHost(req)
    const r = await runJob({ id: 'run10', projectId: 'p', reqId: '', agentId: 'pm', trigger: 'channel_qa', input: { channelId: 'c2', channelName: 'general', text: '@Steve 评分阈值 谁来配置？' } }, h.host, cfg)
    expect(r.status).toBe('succeeded')
    expect(h.messages.at(-1)!.body).toContain('招聘经理')
  })

  it('越权提案被拒绝', () => {
    expect(() => assertOwns(agent('pm', ['spec']), 'tech', [{ op: 'upsert_tech_section' }])).toThrow()
    expect(() => assertOwns(agent('pm', ['spec']), 'spec', [{ op: 'add_ac' }])).toThrow()
  })
})
