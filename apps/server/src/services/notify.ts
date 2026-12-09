import { and, count, desc, eq, inArray, isNull, lt, notificationPrefs, notifications, users } from '@specgate/db'
import { NOTIFICATION_TYPES, type NotificationDTO, type NotificationType } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { randomToken } from '../auth/crypto.js'
import { sendMail } from '../auth/mailer.js'

export function unreadCount(deps: Deps, userId: string) {
  return deps.db.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.readAt))).get()?.n ?? 0
}

export function getPrefs(deps: Deps, userId: string) {
  const rows = deps.db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId)).all()
  return (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).map((type) => {
    const r = rows.find((x) => x.type === type)
    const d = NOTIFICATION_TYPES[type]
    return { type, label: d.label, desc: d.desc, inApp: r?.inApp ?? d.inApp, email: r?.email ?? d.email }
  })
}

export function setPref(deps: Deps, userId: string, type: NotificationType, patch: { inApp?: boolean; email?: boolean }) {
  const cur = getPrefs(deps, userId).find((p) => p.type === type)!
  const next = { inApp: patch.inApp ?? cur.inApp, email: patch.email ?? cur.email }
  // 安全提醒始终在站内保留
  if (type === 'security') next.inApp = true
  deps.db.insert(notificationPrefs).values({ userId, type, ...next }).onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: next }).run()
  return getPrefs(deps, userId)
}

export function toNotification(deps: Deps, rows: (typeof notifications.$inferSelect)[]): NotificationDTO[] {
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => Boolean(x)))]
  const actors = actorIds.length ? deps.db.select({ id: users.id, name: users.name, initials: users.initials }).from(users).where(inArray(users.id, actorIds)).all() : []
  return rows.map((r) => {
    const a = actors.find((x) => x.id === r.actorId)
    return { id: r.id, type: r.type as NotificationType, title: r.title, body: r.body, link: r.link, projectId: r.projectId, actor: a ? { name: a.name, initials: a.initials } : null, readAt: r.readAt, createdAt: r.createdAt }
  })
}

/** 发送通知：按个人偏好决定站内与邮件；actor 自己触发的不通知自己 */
export function notify(
  deps: Deps,
  userIds: string[],
  n: { type: NotificationType; title: string; body?: string; link?: string | null; orgId?: string | null; projectId?: string | null; actorId?: string | null },
) {
  const now = deps.clock()
  for (const uid of [...new Set(userIds)]) {
    if (n.actorId && uid === n.actorId && n.type !== 'security') continue
    const pref = getPrefs(deps, uid).find((p) => p.type === n.type)!
    const u = deps.db.select().from(users).where(eq(users.id, uid)).get()
    if (!u || u.status !== 'active') continue
    let emailedAt: number | null = null
    if (pref.email && u.emailVerifiedAt) {
      sendMail(deps, {
        to: u.email,
        subject: n.title,
        lines: [`${u.name}，你好：`, n.title, ...(n.body ? [n.body] : [])],
        ...(n.link ? { action: { label: '在 SpecGate 中查看', url: deps.env.PUBLIC_URL + n.link } } : {}),
        footer: '你可以在「账号设置 → 通知」中调整邮件提醒。',
      })
      emailedAt = now
    }
    if (!pref.inApp) continue
    const row = { id: randomToken(12), userId: uid, orgId: n.orgId ?? null, projectId: n.projectId ?? null, type: n.type, title: n.title, body: n.body ?? '', link: n.link ?? null, actorId: n.actorId ?? null, readAt: null, emailedAt, createdAt: now }
    deps.db.insert(notifications).values(row).run()
    deps.bus.publish({ type: 'notification.created', topic: `user:${uid}`, notification: toNotification(deps, [row])[0]!, unread: unreadCount(deps, uid) })
  }
}

export function listNotifications(deps: Deps, userId: string, opts: { unread?: boolean; before?: number; limit?: number }) {
  const conds = [eq(notifications.userId, userId)]
  if (opts.unread) conds.push(isNull(notifications.readAt))
  if (opts.before) conds.push(lt(notifications.createdAt, opts.before))
  const rows = deps.db.select().from(notifications).where(and(...conds)).orderBy(desc(notifications.createdAt)).limit(opts.limit ?? 30).all()
  return { items: toNotification(deps, rows), unread: unreadCount(deps, userId) }
}

export function markRead(deps: Deps, userId: string, ids: string[] | 'all') {
  const now = deps.clock()
  const where = ids === 'all' ? and(eq(notifications.userId, userId), isNull(notifications.readAt)) : and(eq(notifications.userId, userId), inArray(notifications.id, ids))
  deps.db.update(notifications).set({ readAt: now }).where(where).run()
  const unread = unreadCount(deps, userId)
  deps.bus.publish({ type: 'notifications.changed', topic: `user:${userId}`, unread })
  return unread
}
