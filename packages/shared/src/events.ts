import { z } from 'zod'
import type { NotificationDTO } from './account.js'
import type { AgentRunDTO, GateStateDTO, MessageDTO, ProposalDTO, RequirementDTO } from './types.js'

export type Topic = `project:${string}` | `req:${string}` | `channel:${string}` | `user:${string}`

/** 领域事件：server 进程内事件总线 + /ws 推送给前端，前后端共用 */
export type DomainEvent =
  | { type: 'message.created'; topic: Topic; message: MessageDTO }
  | { type: 'agent.run.started'; topic: Topic; run: AgentRunDTO }
  | { type: 'agent.run.finished'; topic: Topic; run: AgentRunDTO }
  | { type: 'agent.delta'; topic: Topic; runId: string; messageId: string; agentId: string; delta: string }
  | { type: 'agent.tool'; topic: Topic; runId: string; agentId: string; tool: string; phase: 'start' | 'end' }
  | { type: 'channels.changed'; topic: Topic }
  | { type: 'repos.changed'; topic: Topic }
  | { type: 'refs.changed'; topic: Topic }
  | { type: 'proposal.created'; topic: Topic; proposal: ProposalDTO }
  | { type: 'proposal.updated'; topic: Topic; proposal: ProposalDTO }
  | { type: 'gate.updated'; topic: Topic; reqId: string; gate: GateStateDTO }
  | { type: 'req.updated'; topic: Topic; req: RequirementDTO }
  | { type: 'inbox.changed'; topic: Topic; count: number }
  | { type: 'notification.created'; topic: Topic; notification: NotificationDTO; unread: number }
  | { type: 'notifications.changed'; topic: Topic; unread: number }
  | { type: 'session.revoked'; topic: Topic; sessionIds: string[] }
  | { type: 'presence'; topic: Topic; users: string[] }

/** 客户端 → 服务端 */
export const ClientMsgZ = z.discriminatedUnion('op', [
  z.object({ op: z.literal('sub'), topics: z.array(z.string()).max(50) }),
  z.object({ op: z.literal('unsub'), topics: z.array(z.string()).max(50) }),
  z.object({ op: z.literal('ping') }),
])
export type ClientMsg = z.infer<typeof ClientMsgZ>

/** 服务端 → 客户端 */
export type ServerMsg =
  | { op: 'event'; event: DomainEvent }
  | { op: 'pong' }
  | { op: 'error'; code: string; topic?: string }
