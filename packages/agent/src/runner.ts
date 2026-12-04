import { Agent } from '@mariozechner/pi-agent-core'
import { registerFauxProvider, type Model } from '@mariozechner/pi-ai'
import { nanoid } from 'nanoid'
import type { AgentHost, AgentJob } from './host.js'
import { buildPrompt } from './context.js'
import { fauxPlan } from './faux.js'
import { systemPrompt } from './roles.js'
import { toolsFor, type RunContext } from './tools.js'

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
  const agentCfg = await host.getAgent(job.agentId)
  const req = await host.getRequirement(job.reqId)
  const [artifacts, msgs, pending] = await Promise.all([
    host.readArtifacts(job.reqId),
    host.listMessages(job.reqId, 30),
    host.listPendingProposals(job.reqId, job.agentId),
  ])
  const ctx: RunContext = { host, agent: agentCfg, reqId: job.reqId, runId: job.id, proposalIds: [] }

  let model: Model<string> = cfg.models.get(agentCfg.modelId) ?? cfg.models.get(cfg.defaultModel)!
  let unregister: (() => void) | null = null
  if (cfg.faux) {
    const reg = registerFauxProvider({ api: `faux-${job.id}`, provider: `faux-${job.id}`, tokensPerSecond: 120 })
    reg.setResponses(fauxPlan(job, agentCfg, req, artifacts))
    model = reg.getModel()
    unregister = reg.unregister
  }

  const agent = new Agent({
    initialState: { systemPrompt: systemPrompt(agentCfg, await cfg.projectName(job.projectId)), model, thinkingLevel: 'off', tools: toolsFor(ctx) },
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
    await agent.prompt(buildPrompt(job, req, artifacts, msgs, pending))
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
