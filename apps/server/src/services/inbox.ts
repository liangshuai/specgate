import { and, count, eq, inboxItems, isNull, projectMembers } from '@specgate/db'
import type { DomainEvent, SignoffKey } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id } from './core.js'

export function inboxCount(deps: Deps, userId: string): number {
  return deps.db.select({ n: count() }).from(inboxItems).where(and(eq(inboxItems.userId, userId), isNull(inboxItems.doneAt))).get()?.n ?? 0
}

export function addInbox(
  deps: Deps,
  items: { projectId: string; userId: string; type: 'proposal' | 'signoff' | 'mention' | 'acceptance' | 'question'; title: string; body?: string; reqId?: string | null; refId?: string | null }[],
): DomainEvent[] {
  const now = deps.clock()
  for (const it of items) deps.db.insert(inboxItems).values({ id: id(), body: '', reqId: null, refId: null, ...it, createdAt: now }).run()
  return [...new Set(items.map((i) => i.userId))].map((u) => ({ type: 'inbox.changed', topic: `user:${u}`, count: inboxCount(deps, u) }) as DomainEvent)
}

export function signers(deps: Deps, projectId: string, key: SignoffKey): string[] {
  const rows = deps.db.select().from(projectMembers).where(eq(projectMembers.projectId, projectId)).all()
  const s = rows.filter((m) => m.signoff === key).map((m) => m.userId)
  return s.length ? s : rows.filter((m) => m.perm === 'admin').map((m) => m.userId)
}

export function resolveInboxByRef(deps: Deps, refId: string): DomainEvent[] {
  const open = deps.db.select().from(inboxItems).where(and(eq(inboxItems.refId, refId), isNull(inboxItems.doneAt))).all()
  if (!open.length) return []
  deps.db.update(inboxItems).set({ doneAt: deps.clock() }).where(and(eq(inboxItems.refId, refId), isNull(inboxItems.doneAt))).run()
  return [...new Set(open.map((i) => i.userId))].map((u) => ({ type: 'inbox.changed', topic: `user:${u}`, count: inboxCount(deps, u) }) as DomainEvent)
}
