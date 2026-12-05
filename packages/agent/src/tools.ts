import { Type } from '@mariozechner/pi-ai'
import type { AgentTool } from '@mariozechner/pi-agent-core'
import { opArtifact, ProposalOpSchema, ProposalOpZ, type AgentConfigDTO, type ArtifactKey } from '@specgate/shared'
import type { AgentHost } from './host.js'

export interface RunContext {
  projectId: string
  host: AgentHost
  agent: AgentConfigDTO
  reqId: string
  runId: string
  proposalIds: string[]
  skills?: { name: string; description: string; content: string }[]
  repoIds?: string[]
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

export function searchKbTool(ctx: RunContext): AgentTool {
  return {
    name: 'search_kb',
    label: '检索知识库',
    description: '在项目知识库（会议纪要、规范、架构文档、偏差记录）中全文检索，返回文档 id、标题和片段。',
    parameters: Type.Object({ query: Type.String({ description: '关键词，至少 2 个字' }) }),
    execute: async (_id, p) => {
      const hits = await ctx.host.searchKb(ctx.projectId, (p as { query: string }).query)
      return text(hits.length ? hits.map((h) => `[${h.id}] ${h.name}：${h.snippet}`).join('\n') : '没有找到相关文档')
    },
  }
}

export function readKbDocTool(ctx: RunContext): AgentTool {
  return {
    name: 'read_kb_doc',
    label: '读取知识库文档',
    description: '分段读取知识库文档正文，每段 6000 字符。',
    parameters: Type.Object({ docId: Type.String(), offset: Type.Optional(Type.Number({ minimum: 0 })) }),
    execute: async (_id, p) => {
      const q = p as { docId: string; offset?: number }
      return text(await ctx.host.readKbDoc(ctx.projectId, q.docId, q.offset ?? 0))
    },
  }
}

export function submitSplitTool(host: AgentHost, runId: string): AgentTool {
  return {
    name: 'submit_split',
    label: '提交拆分结果',
    description: '提交特性拆分出的候选需求。每条需求可独立验收，粒度为智能体 1–3 天可完成。',
    parameters: Type.Object({
      items: Type.Array(
        Type.Object({
          title: Type.String(),
          description: Type.String(),
          level: Type.Union([Type.Literal('L1'), Type.Literal('L2'), Type.Literal('L3')]),
          priority: Type.Union([Type.Literal('P0'), Type.Literal('P1'), Type.Literal('P2')]),
        }),
        { minItems: 1, maxItems: 12 },
      ),
    }),
    execute: async (_id, p) => {
      const items = (p as { items: import('./host.js').SplitCandidate[] }).items
      await host.saveSplitCandidates(runId, items)
      return { content: [{ type: 'text' as const, text: `已提交 ${items.length} 个候选需求` }], details: {}, terminate: true }
    },
  }
}

export function toolsFor(ctx: RunContext): AgentTool[] {
  return [readArtifactsTool(ctx), readMessagesTool(ctx), searchKbTool(ctx), readKbDocTool(ctx), proposeChangeTool(ctx), ...codeTools(ctx), ...(ctx.skills?.length ? [useSkillTool(ctx.skills)] : [])]
}

export function useSkillTool(skills: { name: string; content: string }[]): AgentTool {
  return {
    name: 'use_skill',
    label: '加载技能',
    description: '加载一个已挂载技能的完整指令。任务与技能描述相关时先调用，再按指令执行。',
    parameters: Type.Object({ name: Type.String({ description: '技能名称' }) }),
    execute: async (_id, p) => {
      const s = skills.find((x) => x.name === (p as { name: string }).name)
      return text(s ? s.content : `没有名为「${(p as { name: string }).name}」的技能，可用：${skills.map((x) => x.name).join('、')}`)
    },
  }
}

export function codeTools(ctx: RunContext): AgentTool[] {
  return [
    {
      name: 'search_code',
      label: '检索代码',
      description: '在项目代码库中全文检索（关键词至少 2 个字符），返回仓库、文件路径和片段。默认只查需求关联的代码库，all=true 查全部。',
      parameters: Type.Object({ query: Type.String(), all: Type.Optional(Type.Boolean()) }),
      execute: async (_id, p) => {
        const q = p as { query: string; all?: boolean }
        const hits = await ctx.host.searchCode(ctx.projectId, q.query, q.all ? [] : (ctx.repoIds ?? []))
        return text(hits.length ? hits.map((h) => `[${h.repoId}] ${h.repo}/${h.path}\n  ${h.snippet}`).join('\n') : '没有找到匹配的代码')
      },
    },
    {
      name: 'list_code_files',
      label: '列出代码文件',
      description: '列出代码库中某个目录前缀下的文件路径（最多 200 个）。',
      parameters: Type.Object({ repoId: Type.String(), prefix: Type.Optional(Type.String()) }),
      execute: async (_id, p) => {
        const q = p as { repoId: string; prefix?: string }
        return text((await ctx.host.listCodeFiles(ctx.projectId, q.repoId, q.prefix ?? '')).join('\n') || '（空）')
      },
    },
    {
      name: 'read_code',
      label: '读取代码',
      description: '读取代码库中的文件内容（最多 8000 字符，offset 分段）。',
      parameters: Type.Object({ repoId: Type.String(), path: Type.String(), offset: Type.Optional(Type.Number({ minimum: 0 })) }),
      execute: async (_id, p) => {
        const q = p as { repoId: string; path: string; offset?: number }
        const c = await ctx.host.readCode(ctx.projectId, q.repoId, q.path)
        return text(c.slice(q.offset ?? 0, (q.offset ?? 0) + 8000))
      },
    },
    {
      name: 'search_specs',
      label: '检索历史规约',
      description: '检索本项目其他需求的规约（标题或正文包含关键词），用于参考相似需求的规则、方案与验收标准。',
      parameters: Type.Object({ query: Type.String() }),
      execute: async (_id, p) => {
        const hits = await ctx.host.searchSpecs(ctx.projectId, (p as { query: string }).query)
        return text(hits.length ? hits.map((h) => `REQ-${h.number} ${h.title}（${h.statusLabel}）：${h.snippet}`).join('\n') : '没有找到相关的历史规约')
      },
    },
    {
      name: 'read_spec',
      label: '读取历史规约',
      description: '读取某个需求最新版本的规约全文（Markdown）。',
      parameters: Type.Object({ number: Type.Number({ description: '需求编号，例如 12 表示 REQ-12' }) }),
      execute: async (_id, p) => text((await ctx.host.readSpec(ctx.projectId, (p as { number: number }).number)).slice(0, 12000)),
    },
  ]
}
