import { agents, attachments, channels, eq, inArray, kbDocs, messages, users, and } from '@specgate/db'
import { DomainError, parseMentions, parseRefs, type DomainEvent, type MessageDTO, type QuoteRef } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, listMembers, projectAgents, toMessages } from './core.js'
import { addInbox } from './inbox.js'

export function insertMessage(
  deps: Deps,
  m: { id?: string; channelId: string; authorKind: 'user' | 'agent' | 'system'; authorId: string | null; body: string; quotes?: QuoteRef[]; proposalIds?: string[]; agentRunId?: string | null; attachmentIds?: string[]; replyTo?: string | null; kbRefs?: string[] },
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
      replyTo: m.replyTo ?? null,
      kbRefs: m.kbRefs ?? [],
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
  input: { body: string; quotes: QuoteRef[]; attachmentIds: string[]; kbRefs?: string[]; replyTo?: string | null },
): { message: MessageDTO; events: DomainEvent[] } {
  const ch = deps.db.select().from(channels).where(eq(channels.id, channelId)).get()!
  if (ch.archivedAt) throw new DomainError('INVALID_TRANSITION', '频道已归档，不能发言')
  const kbRefs = input.kbRefs?.length ? deps.db.select({ id: kbDocs.id }).from(kbDocs).where(and(inArray(kbDocs.id, input.kbRefs), eq(kbDocs.projectId, ch.projectId))).all().map((x) => x.id) : []
  const replyMsg = input.replyTo ? deps.db.select().from(messages).where(and(eq(messages.id, input.replyTo), eq(messages.channelId, channelId))).get() : undefined
  const msg = insertMessage(deps, { channelId, authorKind: 'user', authorId: userId, body: input.body, quotes: input.quotes, attachmentIds: input.attachmentIds, kbRefs, replyTo: replyMsg?.id ?? null })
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

  // 被回复的人也收到提及待办
  if (replyMsg?.authorKind === 'user' && replyMsg.authorId && replyMsg.authorId !== userId && !mentionedUsers.some((m) => m.userId === replyMsg.authorId))
    events.push(...addInbox(deps, [{ projectId: ch.projectId, userId: replyMsg.authorId, type: 'mention' as const, title: `${author.name} 回复了你`, body: input.body.slice(0, 200), reqId: ch.reqId, refId: msg.id }]))

  if (deps.agentRuntime) {
    const quoteText = input.quotes.map((q) => `${q.label} ${q.text}`).join('\n')
    const atts = input.attachmentIds.length ? deps.db.select().from(attachments).where(inArray(attachments.id, input.attachmentIds)).all() : []
    const attText = atts.map((a) => `【附件 ${a.name}】\n${(a.textContent ?? '（无法提取文本）').slice(0, 6000)}`).join('\n\n')
    const docs = kbRefs.length ? deps.db.select().from(kbDocs).where(inArray(kbDocs.id, kbRefs)).all() : []
    const kbText = docs.map((d) => `【${d.category} / ${d.name}】\n${d.contentText.slice(0, 8000)}`).join('\n\n')
    const text = [input.body, quoteText && `引用：\n${quoteText}`].filter(Boolean).join('\n')
    const extra = { ...(attText ? { attachments: attText } : {}), ...(kbText ? { kbText } : {}), ...(replyMsg ? { replyText: replyMsg.body } : {}) }
    // 回复智能体的消息等同于 @ 它
    const repliedAgent = replyMsg?.authorKind === 'agent' ? ags.find((a) => a.id === replyMsg.authorId) : undefined
    const explicit = [...new Set([...mentionedAgents, ...(repliedAgent ? [repliedAgent] : [])])]
    if (ch.reqId) {
      const targets = explicit.length ? explicit : mentionedUsers.length ? [] : ags.filter((a) => a.roleKey === 'pm')
      for (const a of targets) deps.agentRuntime.enqueue({ projectId: ch.projectId, reqId: ch.reqId, agentId: a.id, trigger: 'mention', input: { messageId: msg.id, text, authorName: author.name, ...extra } })
    } else {
      // 项目频道：只有 @ 或回复智能体时才触发问答
      for (const a of explicit)
        deps.agentRuntime.enqueue({ projectId: ch.projectId, reqId: null, agentId: a.id, trigger: 'channel_qa', input: { messageId: msg.id, text, authorName: author.name, channelId, channelName: ch.name, ...extra } })
    }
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
