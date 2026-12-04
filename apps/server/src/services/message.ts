import { agents, attachments, channels, eq, inArray, messages, users, and } from '@specgate/db'
import { parseMentions, parseRefs, type DomainEvent, type MessageDTO, type QuoteRef } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, listMembers, projectAgents, toMessages } from './core.js'
import { addInbox } from './inbox.js'

export function insertMessage(
  deps: Deps,
  m: { id?: string; channelId: string; authorKind: 'user' | 'agent' | 'system'; authorId: string | null; body: string; quotes?: QuoteRef[]; proposalIds?: string[]; agentRunId?: string | null; attachmentIds?: string[] },
): MessageDTO {
  const mid = m.id ?? id()
  deps.db
    .insert(messages)
    .values({
      id: mid,
      channelId: m.channelId,
      authorKind: m.authorKind,
      authorId: m.authorId,
      body: m.body,
      quotes: m.quotes ?? [],
      refs: parseRefs(m.body + ' ' + (m.quotes ?? []).map((q) => q.label).join(' ')),
      proposalIds: m.proposalIds ?? [],
      agentRunId: m.agentRunId ?? null,
      createdAt: deps.clock(),
    })
    .run()
  if (m.attachmentIds?.length) deps.db.update(attachments).set({ messageId: mid }).where(inArray(attachments.id, m.attachmentIds)).run()
  return toMessages(deps.db, [deps.db.select().from(messages).where(eq(messages.id, mid)).get()!])[0]!
}

export function messageEvent(msg: MessageDTO): DomainEvent {
  return { type: 'message.created', topic: msg.reqId ? `req:${msg.reqId}` : `channel:${msg.channelId}`, message: msg }
}

export function postSystem(deps: Deps, channelId: string, body: string): DomainEvent {
  return messageEvent(insertMessage(deps, { channelId, authorKind: 'system', authorId: null, body }))
}

/** 成员发消息：写库、生成提及待办、按规则触发智能体 */
export function postUserMessage(
  deps: Deps,
  userId: string,
  channelId: string,
  input: { body: string; quotes: QuoteRef[]; attachmentIds: string[] },
): { message: MessageDTO; events: DomainEvent[] } {
  const ch = deps.db.select().from(channels).where(eq(channels.id, channelId)).get()!
  const msg = insertMessage(deps, { channelId, authorKind: 'user', authorId: userId, body: input.body, quotes: input.quotes, attachmentIds: input.attachmentIds })
  const events: DomainEvent[] = [messageEvent(msg)]

  const members = listMembers(deps.db, ch.projectId)
  const ags = projectAgents(deps.db, ch.projectId).filter((a) => a.enabled)
  const mentionedUsers = members.filter((m) => m.userId !== userId && input.body.includes('@' + m.name))
  const mentionedAgents = ags.filter((a) => parseMentions(input.body, [a.name]).length)
  const author = deps.db.select().from(users).where(eq(users.id, userId)).get()!

  if (mentionedUsers.length)
    events.push(
      ...addInbox(
        deps,
        mentionedUsers.map((m) => ({ projectId: ch.projectId, userId: m.userId, type: 'mention' as const, title: `${author.name} 提到了你`, body: input.body.slice(0, 200), reqId: ch.reqId, refId: msg.id })),
      ),
    )

  if (ch.reqId && deps.agentRuntime) {
    const quoteText = input.quotes.map((q) => `${q.label} ${q.text}`).join('\n')
    const atts = input.attachmentIds.length ? deps.db.select().from(attachments).where(inArray(attachments.id, input.attachmentIds)).all() : []
    const attText = atts.map((a) => `【附件 ${a.name}】\n${(a.textContent ?? '（无法提取文本）').slice(0, 6000)}`).join('\n\n')
    const text = [input.body, quoteText && `引用：\n${quoteText}`].filter(Boolean).join('\n')
    const targets = mentionedAgents.length ? mentionedAgents : mentionedUsers.length ? [] : ags.filter((a) => a.roleKey === 'pm')
    for (const a of targets) deps.agentRuntime.enqueue({ projectId: ch.projectId, reqId: ch.reqId, agentId: a.id, trigger: 'mention', input: { messageId: msg.id, text, authorName: author.name, ...(attText ? { attachments: attText } : {}) } })
  } else if (!ch.reqId && mentionedAgents.length) {
    // 频道中 @智能体：提醒把需求讨论放到需求空间
    for (const a of mentionedAgents)
      events.push(messageEvent(insertMessage(deps, { channelId, authorKind: 'agent', authorId: a.id, body: '收到。需求相关的讨论建议放到对应的需求空间，方便沉淀到文档里。' })))
  }
  return { message: msg, events }
}

export function listChannelMessages(deps: Deps, channelId: string, opts: { before?: number; limit: number }): MessageDTO[] {
  const all = deps.db.select().from(messages).where(eq(messages.channelId, channelId)).all()
  const rows = all
    .filter((m) => (opts.before ? m.createdAt < opts.before : true))
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-opts.limit)
  return toMessages(deps.db, rows)
}

export function agentById(deps: Deps, agentId: string) {
  return deps.db.select().from(agents).where(eq(agents.id, agentId)).get()
}

export function generalChannel(deps: Deps, projectId: string) {
  return deps.db.select().from(channels).where(and(eq(channels.projectId, projectId), eq(channels.kind, 'channel'), eq(channels.name, 'general'))).get()
}
