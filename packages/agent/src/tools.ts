import { Type } from '@mariozechner/pi-ai'
import type { AgentTool } from '@mariozechner/pi-agent-core'
import { opArtifact, ProposalOpSchema, ProposalOpZ, type AgentConfigDTO, type ArtifactKey } from '@specgate/shared'
import type { AgentHost } from './host.js'

export interface RunContext {
  host: AgentHost
  agent: AgentConfigDTO
  reqId: string
  runId: string
  proposalIds: string[]
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }], details: {} })

export function readArtifactsTool(ctx: RunContext): AgentTool {
  return {
    name: 'read_artifacts',
    label: '读取产物',
    description: '读取当前需求的产物：需求规格（规则含 id、编号、hash）、技术方案、验收标准、待确认。',
    parameters: Type.Object({}),
    execute: async () => text(JSON.stringify(await ctx.host.readArtifacts(ctx.reqId))),
  }
}

export function readMessagesTool(ctx: RunContext): AgentTool {
  return {
    name: 'read_messages',
    label: '读取讨论',
    description: '读取需求空间最近的讨论消息。',
    parameters: Type.Object({ limit: Type.Optional(Type.Number({ minimum: 1, maximum: 50 })) }),
    execute: async (_id, p) => {
      const ms = await ctx.host.listMessages(ctx.reqId, (p as { limit?: number }).limit ?? 20)
      return text(ms.map((m) => `[${new Date(m.createdAt).toISOString()}] ${m.authorName}: ${m.body}`).join('\n'))
    },
  }
}

export function assertOwns(agent: AgentConfigDTO, artifact: ArtifactKey, ops: { op: string }[]): void {
  if (!agent.owns.includes(artifact)) throw new Error(`你不负责「${artifact}」，不能对它提交提案`)
  for (const op of ops) {
    const a = opArtifact(op as never)
    if (!agent.owns.includes(a)) throw new Error(`操作 ${op.op} 属于「${a}」，你不负责该产物`)
  }
}

export function proposeChangeTool(ctx: RunContext): AgentTool {
  return {
    name: 'propose_change',
    label: '提交提案',
    description: '对产物提出修改。修改不会立即生效，需要签核人采纳。一次提案只针对一个产物，可以包含多个操作。',
    parameters: Type.Object({
      artifact: Type.Union([Type.Literal('spec'), Type.Literal('tech'), Type.Literal('ac'), Type.Literal('questions')]),
      ops: Type.Array(ProposalOpSchema, { minItems: 1, maxItems: 20 }),
      rationale: Type.String({ description: '一句话说明理由' }),
      sources: Type.Optional(
        Type.Array(Type.Object({ kind: Type.Union([Type.Literal('kb'), Type.Literal('message'), Type.Literal('doc')]), id: Type.String(), quote: Type.String() })),
      ),
    }),
    executionMode: 'sequential',
    execute: async (_id, raw) => {
      const p = raw as { artifact: ArtifactKey; ops: unknown[]; rationale: string; sources?: { kind: 'kb' | 'message' | 'doc'; id: string; quote: string }[] }
      const ops = p.ops.map((o) => ProposalOpZ.parse(o))
      assertOwns(ctx.agent, p.artifact, ops)
      const prop = await ctx.host.createProposal({
        reqId: ctx.reqId,
        agentId: ctx.agent.id,
        runId: ctx.runId,
        artifact: p.artifact,
        ops,
        rationale: p.rationale ?? '',
        sources: p.sources ?? [],
      })
      ctx.proposalIds.push(prop.id)
      return { content: [{ type: 'text' as const, text: `已提交提案 ${prop.id}，包含 ${ops.length} 个操作，等待采纳` }], details: { proposalId: prop.id } }
    },
  }
}

export function toolsFor(ctx: RunContext): AgentTool[] {
  return [readArtifactsTool(ctx), readMessagesTool(ctx), proposeChangeTool(ctx)]
}
