import { randomBytes } from 'node:crypto'
import { and, eq, invites, projectMembers, projects, users, hashPassword, isNull } from '@specgate/db'
import { DomainError, initials, type MemberPerm, type MemberRole, type SignoffKey } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id, listMembers } from './core.js'

export function listInvites(deps: Deps, projectId: string) {
  return deps.db.select().from(invites).where(and(eq(invites.projectId, projectId), isNull(invites.acceptedAt))).all()
}

export function inviteMembers(
  deps: Deps,
  userId: string,
  projectId: string,
  input: { emails: string[]; role: MemberRole; perm: MemberPerm; signoff: SignoffKey | null },
) {
  const now = deps.clock()
  const created = []
  for (const raw of input.emails) {
    const email = raw.trim().toLowerCase()
    const existing = deps.db.select().from(users).where(eq(users.email, email)).get()
    if (existing && listMembers(deps.db, projectId).some((m) => m.userId === existing.id)) continue
    // 已注册的用户直接加入项目
    if (existing) {
      deps.db.insert(projectMembers).values({ projectId, userId: existing.id, role: input.role, perm: input.perm, signoff: input.signoff, joinedAt: now }).run()
      continue
    }
    const inv = { id: id(), projectId, email, role: input.role, perm: input.perm, signoff: input.signoff, token: randomBytes(24).toString('base64url'), invitedBy: userId, expiresAt: now + 7 * 86400_000, createdAt: now }
    deps.db.delete(invites).where(and(eq(invites.projectId, projectId), eq(invites.email, email), isNull(invites.acceptedAt))).run()
    deps.db.insert(invites).values(inv).run()
    created.push(inv)
  }
  return created
}

export function resendInvite(deps: Deps, projectId: string, inviteId: string) {
  const inv = deps.db.select().from(invites).where(and(eq(invites.id, inviteId), eq(invites.projectId, projectId))).get()
  if (!inv) throw new DomainError('NOT_FOUND', '邀请不存在')
  deps.db.update(invites).set({ token: randomBytes(24).toString('base64url'), expiresAt: deps.clock() + 7 * 86400_000 }).where(eq(invites.id, inviteId)).run()
  return deps.db.select().from(invites).where(eq(invites.id, inviteId)).get()!
}

export function revokeInvite(deps: Deps, projectId: string, inviteId: string) {
  deps.db.delete(invites).where(and(eq(invites.id, inviteId), eq(invites.projectId, projectId))).run()
}

export function inviteInfo(deps: Deps, token: string) {
  const inv = deps.db.select().from(invites).where(eq(invites.token, token)).get()
  if (!inv || inv.acceptedAt || inv.expiresAt < deps.clock()) throw new DomainError('NOT_FOUND', '邀请不存在或已失效')
  const p = deps.db.select().from(projects).where(eq(projects.id, inv.projectId)).get()!
  const existing = deps.db.select().from(users).where(eq(users.email, inv.email)).get()
  return { email: inv.email, projectName: p.name, role: inv.role, needsPassword: !existing }
}

/** 接受邀请：新用户设置姓名与密码；已有账号直接加入 */
export function acceptInvite(deps: Deps, token: string, input: { name?: string; password?: string }) {
  const inv = deps.db.select().from(invites).where(eq(invites.token, token)).get()
  if (!inv || inv.acceptedAt || inv.expiresAt < deps.clock()) throw new DomainError('NOT_FOUND', '邀请不存在或已失效')
  const now = deps.clock()
  let user = deps.db.select().from(users).where(eq(users.email, inv.email)).get()
  deps.db.transaction((tx) => {
    if (!user) {
      if (!input.name?.trim() || !input.password || input.password.length < 8) throw new DomainError('VALIDATION', '请填写姓名，密码至少 8 位')
      const uid = id()
      tx.insert(users).values({ id: uid, email: inv.email, name: input.name.trim(), initials: initials(input.name), passwordHash: hashPassword(input.password), createdAt: now }).run()
      user = tx.select().from(users).where(eq(users.id, uid)).get()!
    }
    const exists = tx.select().from(projectMembers).where(and(eq(projectMembers.projectId, inv.projectId), eq(projectMembers.userId, user.id))).get()
    if (!exists) tx.insert(projectMembers).values({ projectId: inv.projectId, userId: user.id, role: inv.role, perm: inv.perm, signoff: inv.signoff, joinedAt: now }).run()
    tx.update(invites).set({ acceptedAt: now }).where(eq(invites.id, inv.id)).run()
  })
  return { user: user!, projectId: inv.projectId }
}

export async function removeMember(deps: Deps, projectId: string, userId: string) {
  const ms = listMembers(deps.db, projectId)
  const target = ms.find((m) => m.userId === userId)
  if (!target) throw new DomainError('NOT_FOUND', '成员不存在')
  if (target.perm === 'admin' && ms.filter((m) => m.perm === 'admin').length === 1) throw new DomainError('VALIDATION', '不能移除最后一位管理员')
  deps.db.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))).run()
  await deps.collab.kick(userId, projectId)
}

export function updateMember(deps: Deps, projectId: string, userId: string, patch: { role?: MemberRole; perm?: MemberPerm; signoff?: SignoffKey | null }) {
  const ms = listMembers(deps.db, projectId)
  const target = ms.find((m) => m.userId === userId)
  if (!target) throw new DomainError('NOT_FOUND', '成员不存在')
  if (patch.perm && patch.perm !== 'admin' && target.perm === 'admin' && ms.filter((m) => m.perm === 'admin').length === 1) throw new DomainError('VALIDATION', '项目至少需要一位管理员')
  deps.db.update(projectMembers).set(patch).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))).run()
  return listMembers(deps.db, projectId)
}
