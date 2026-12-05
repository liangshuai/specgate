import { Agent } from '@mariozechner/pi-agent-core'
import { registerFauxProvider, type Model } from '@mariozechner/pi-ai'
import { nanoid } from 'nanoid'
import type { AgentHost, AgentJob } from './host.js'
import { buildPrompt } from './context.js'
import { fauxChannelPlan, fauxPlan, fauxSplitPlan } from './faux.js'
import { channelPrompt, systemPrompt } from './roles.js'
import { codeTools, readKbDocTool, searchKbTool, submitSplitTool, toolsFor, useSkillTool, type RunContext } from './tools.js'

export interface RuntimeConfig {
  models: Map<string, Model<'openai-completions'>>
  defaultModel: string
  apiKey: string
  faux: boolean
  maxTurns: number
  timeoutMs: number
  projectName: (projectId: string) => Promise<string>
}

export interface RunResult {
  status: 'succeeded' | 'failed' | 'cancelled'
  error?: string
  usage: { input: number; output: number }
  messageId: string | null
  proposalIds: string[]
}

/** 执行单个智能体任务：每次新建一个 Agent，不跨任务保留对话历史 */
export async function runJob(job: AgentJob, host: AgentHost, cfg: RuntimeConfig, signal?: AbortSignal): Promise<RunResult> {
  if (job.trigger === 'feature_split') return runSplit(job, host, cfg, signal)
  if (job.trigger === 'channel_qa') return runChannel(job, host, cfg, signal)
  const agentCfg = await host.getAgent(job.agentId)
  const skills = await host.listSkills(job.projectId, agentCfg.skills)
  const req = await host.getRequirement(job.reqId)
  const [artifacts, msgs, pending, refs] = await Promise.all([
    host.readArtifacts(job.reqId),
    host.listMessages(job.reqId, 30),
    host.listPendingProposals(job.reqId, job.agentId),
    host.getReqRefs(job.reqId),
  ])
  const ctx: RunContext = { projectId: job.projectId, host, agent: agentCfg, reqId: job.reqId, runId: job.id, proposalIds: [], skills, repoIds: refs.repoIds }

  let model: Model<string> = cfg.models.get(agentCfg.modelId) ?? cfg.models.get(cfg.defaultModel)!
  let unregister: (() => void) | null = null
  if (cfg.faux) {
    const reg = registerFauxProvider({ api: `faux-${job.id}`, provider: `faux-${job.id}`, tokensPerSecond: 120 })
    reg.setResponses(fauxPlan(job, agentCfg, req, artifacts))
    model = reg.getModel()
    unregister = reg.unregister
  }

  const agent = new Agent({
    initialState: { systemPrompt: systemPrompt(agentCfg, await cfg.projectName(job.projectId), skills), model, thinkingLevel: 'off', tools: toolsFor(ctx) },
    getApiKey: async () => cfg.apiKey,
    toolExecution: 'sequential',
    sessionId: job.id,
  })

  const messageId = nanoid(12)
  const topic = `req:${job.reqId}` as const
  let turns = 0
  let lastText = ''
  let aborted = false
  const usage = { input: 0, output: 0 }
  const abort = () => {
    aborted = true
    agent.abort()
  }
  signal?.addEventListener('abort', abort)
  agent.subscribe((e) => {
    if (e.type === 'turn_start') lastText = ''
    if (e.type === 'message_update' && e.assistantMessageEvent.type === 'text_delta') {
      lastText += e.assistantMessageEvent.delta
      host.emit({ type: 'agent.delta', topic, runId: job.id, messageId, agentId: agentCfg.id, delta: e.assistantMessageEvent.delta })
    }
    if (e.type === 'tool_execution_start') host.emit({ type: 'agent.tool', topic, runId: job.id, agentId: agentCfg.id, tool: e.toolName, phase: 'start' })
    if (e.type === 'tool_execution_end') host.emit({ type: 'agent.tool', topic, runId: job.id, agentId: agentCfg.id, tool: e.toolName, phase: 'end' })
    if (e.type === 'message_end' && e.message.role === 'assistant') {
      const u = (e.message as { usage?: { input: number; output: number } }).usage
      if (u) {
        usage.input += u.input
        usage.output += u.output
      }
    }
    if (e.type === 'turn_end' && ++turns >= cfg.maxTurns) agent.abort()
  })
  const timer = setTimeout(abort, cfg.timeoutMs)
  try {
    await agent.prompt(buildPrompt(job, req, artifacts, msgs, pending, refs.text))
    if (aborted) return { status: 'cancelled', usage, messageId: null, proposalIds: ctx.proposalIds }
    if (agent.state.errorMessage) return { status: 'failed', error: agent.state.errorMessage, usage, messageId: null, proposalIds: ctx.proposalIds }
    const body = lastText.trim() || (ctx.proposalIds.length ? '已提交提案，请查看。' : '已处理。')
    await host.postAgentMessage({ reqId: job.reqId, agentId: agentCfg.id, runId: job.id, messageId, body, proposalIds: ctx.proposalIds })
    return { status: 'succeeded', usage, messageId, proposalIds: ctx.proposalIds }
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message : String(e), usage, messageId: null, proposalIds: ctx.proposalIds }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    unregister?.()
  }
}

/** 特性拆分：读取特性与知识库，调用 submit_split 提交候选需求 */
async function runSplit(job: AgentJob, host: AgentHost, cfg: RuntimeConfig, signal?: AbortSignal): Promise<RunResult> {
  const agentCfg = await host.getAgent(job.agentId)
  const feature = await host.getFeature(job.input.featureId!)
  const ctx: RunContext = { projectId: job.projectId, host, agent: agentCfg, reqId: '', runId: job.id, proposalIds: [] }
  let model: Model<string> = cfg.models.get(agentCfg.modelId) ?? cfg.models.get(cfg.defaultModel)!
  let unregister: (() => void) | null = null
  if (cfg.faux) {
    const reg = registerFauxProvider({ api: `faux-${job.id}`, provider: `faux-${job.id}`, tokensPerSecond: 400 })
    reg.setResponses(fauxSplitPlan(feature))
    model = reg.getModel()
    unregister = reg.unregister
  }
  const agent = new Agent({
    initialState: {
      systemPrompt: `你是 SpecGate 项目「${await cfg.projectName(job.projectId)}」的产品经理智能体 ${agentCfg.name}。把特性拆分成可独立验收的需求：每条需求一句话标题、一段描述，粒度为智能体 1–3 天能完成，给出建议分级（L1 全自动 / L2 规约驱动 / L3 人工主导）和优先级。不要重复已有需求。可以先检索知识库，最后必须调用 submit_split。`,
      model,
      thinkingLevel: 'off',
      tools: [searchKbTool(ctx), readKbDocTool(ctx), submitSplitTool(host, job.id)],
    },
    getApiKey: async () => cfg.apiKey,
    toolExecution: 'sequential',
    sessionId: job.id,
  })
  const usage = { input: 0, output: 0 }
  const abort = () => agent.abort()
  signal?.addEventListener('abort', abort)
  const timer = setTimeout(abort, cfg.timeoutMs)
  try {
    await agent.prompt(`## 特性\n${feature.name}\n目标：${feature.goal || '（未填写）'}\n范围：${feature.scope || '（未填写）'}\n成功指标：${feature.metric || '（未填写）'}\n\n## 已有需求\n${feature.requirements.join('\n') || '（无）'}`)
    if (agent.state.errorMessage) return { status: 'failed', error: agent.state.errorMessage, usage, messageId: null, proposalIds: [] }
    return { status: 'succeeded', usage, messageId: null, proposalIds: [] }
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message : String(e), usage, messageId: null, proposalIds: [] }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    unregister?.()
  }
}

/** 项目频道问答：检索知识库后回答，不修改任何产物 */
async function runChannel(job: AgentJob, host: AgentHost, cfg: RuntimeConfig, signal?: AbortSignal): Promise<RunResult> {
  const agentCfg = await host.getAgent(job.agentId)
  const skills = await host.listSkills(job.projectId, agentCfg.skills)
  const channelId = job.input.channelId!
  const ctx: RunContext = { projectId: job.projectId, host, agent: agentCfg, reqId: '', runId: job.id, proposalIds: [], skills }
  let model: Model<string> = cfg.models.get(agentCfg.modelId) ?? cfg.models.get(cfg.defaultModel)!
  let unregister: (() => void) | null = null
  if (cfg.faux) {
    const reg = registerFauxProvider({ api: `faux-${job.id}`, provider: `faux-${job.id}`, tokensPerSecond: 200 })
    reg.setResponses(fauxChannelPlan(job.input.text ?? ''))
    model = reg.getModel()
    unregister = reg.unregister
  }
  const msgs = await host.listChannelMessages(channelId, 20)
  const agent = new Agent({
    initialState: {
      systemPrompt: channelPrompt(agentCfg, await cfg.projectName(job.projectId), job.input.channelName ?? 'general', skills),
      model,
      thinkingLevel: 'off',
      tools: [searchKbTool(ctx), readKbDocTool(ctx), ...codeTools(ctx), ...(skills.length ? [useSkillTool(skills)] : [])],
    },
    getApiKey: async () => cfg.apiKey,
    toolExecution: 'sequential',
    sessionId: job.id,
  })
  const messageId = nanoid(12)
  const topic = `channel:${channelId}` as const
  const usage = { input: 0, output: 0 }
  let lastText = ''
  agent.subscribe((e) => {
    if (e.type === 'turn_start') lastText = ''
    if (e.type === 'message_update' && e.assistantMessageEvent.type === 'text_delta') {
      lastText += e.assistantMessageEvent.delta
      host.emit({ type: 'agent.delta', topic, runId: job.id, messageId, agentId: agentCfg.id, delta: e.assistantMessageEvent.delta })
    }
    if (e.type === 'tool_execution_start') host.emit({ type: 'agent.tool', topic, runId: job.id, agentId: agentCfg.id, tool: e.toolName, phase: 'start' })
    if (e.type === 'tool_execution_end') host.emit({ type: 'agent.tool', topic, runId: job.id, agentId: agentCfg.id, tool: e.toolName, phase: 'end' })
    if (e.type === 'message_end' && e.message.role === 'assistant') {
      const u = (e.message as { usage?: { input: number; output: number } }).usage
      if (u) {
        usage.input += u.input
        usage.output += u.output
      }
    }
  })
  const abort = () => agent.abort()
  signal?.addEventListener('abort', abort)
  const timer = setTimeout(abort, cfg.timeoutMs)
  try {
    const history = msgs.map((m) => `${m.authorName}：${m.body}`).join('\n')
    const parts = [`## 最近的频道消息\n${history.slice(-6000) || '（暂无）'}`, `## 需要回答\n${job.input.authorName ?? '成员'}：${job.input.text ?? ''}`]
    if (job.input.kbText) parts.push(`## 消息引用的知识库文档\n${job.input.kbText.slice(0, 16000)}`)
    if (job.input.attachments) parts.push(`## 消息附件\n${job.input.attachments.slice(0, 12000)}`)
    await agent.prompt(parts.join('\n\n'))
    if (signal?.aborted) return { status: 'cancelled', usage, messageId: null, proposalIds: [] }
    if (agent.state.errorMessage) return { status: 'failed', error: agent.state.errorMessage, usage, messageId: null, proposalIds: [] }
    await host.postChannelMessage({ channelId, agentId: agentCfg.id, runId: job.id, messageId, body: lastText.trim() || '没有找到相关内容。' })
    return { status: 'succeeded', usage, messageId, proposalIds: [] }
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message : String(e), usage, messageId: null, proposalIds: [] }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    unregister?.()
  }
}
