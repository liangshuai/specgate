import { and, eq, inArray, isNull, orgDomains, orgMembers, organizations, projectMembers, projects, users } from '@specgate/db'
import { DomainError, type OrgBriefDTO, type OrgRole } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { randomToken } from '../auth/crypto.js'
import { audit, type ReqMeta } from '../auth/audit.js'
import { notify } from './notify.js'

export const ROLE_RANK: Record<OrgRole, number> = { guest: 0, member: 1, admin: 2, owner: 3 }
export const isOrgAdmin = (r: OrgRole | undefined) => r === 'owner' || r === 'admin'
export const emailDomain = (email: string) => email.split('@')[1]?.toLowerCase() ?? ''

export function slugify(name: string) {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32)
  return s.length >= 3 ? s : `org-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '')}`
}

export function orgMembership(deps: Deps, orgId: string, userId: string) {
  return deps.db.select().from(orgMembers).where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId))).get()
}

export function mustOrg(deps: Deps, orgId: string) {
  const o = deps.db.select().from(organizations).where(eq(organizations.id, orgId)).get()
  if (!o || o.deletedAt) throw new DomainError('NOT_FOUND', '组织不存在')
  return o
}

/** 当前用户在组织中的角色，非成员（或被停用）返回 404 */
export function requireOrgRole(deps: Deps, orgId: string, userId: string, min: OrgRole) {
  const org = mustOrg(deps, orgId)
  const m = orgMembership(deps, orgId, userId)
  if (!m || m.suspendedAt) throw new DomainError('NOT_FOUND', '组织不存在')
  if (ROLE_RANK[m.role] < ROLE_RANK[min]) throw new DomainError('FORBIDDEN', min === 'owner' ? '只有组织所有者可以执行此操作' : '需要组织管理员权限')
  return { org, member: m }
}

export function myOrgs(deps: Deps, userId: string): OrgBriefDTO[] {
  return deps.db
    .select({ o: organizations, m: orgMembers })
    .from(orgMembers)
    .innerJoin(organizations, eq(organizations.id, orgMembers.orgId))
    .where(and(eq(orgMembers.userId, userId), isNull(organizations.deletedAt), isNull(orgMembers.suspendedAt)))
    .all()
    .sort((a, b) => a.m.joinedAt - b.m.joinedAt)
    .map(({ o, m }) => ({ id: o.id, slug: o.slug, name: o.name, logoColor: o.logoColor, role: m.role }))
}

export function currentOrgId(deps: Deps, user: typeof users.$inferSelect): string | null {
  const orgs = myOrgs(deps, user.id)
  return orgs.find((o) => o.id === user.lastOrgId)?.id ?? orgs[0]?.id ?? null
}

export function createOrg(deps: Deps, userId: string, input: { name: string; slug?: string | undefined }, meta?: ReqMeta) {
  const slug = (input.slug || slugify(input.name)).toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) throw new DomainError('VALIDATION', '标识只能包含小写字母、数字和短横线，3–40 位')
  if (deps.db.select().from(organizations).where(eq(organizations.slug, slug)).get()) throw new DomainError('CONFLICT', '该标识已被使用')
  const id = randomToken(9)
  const now = deps.clock()
  deps.db.transaction((tx) => {
    tx.insert(organizations).values({ id, slug, name: input.name, createdBy: userId, createdAt: now }).run()
    tx.insert(orgMembers).values({ orgId: id, userId, role: 'owner', joinedVia: 'create', joinedAt: now }).run()
    tx.update(users).set({ lastOrgId: id }).where(eq(users.id, userId)).run()
  })
  audit(deps, { action: 'org.created', actorId: userId, orgId: id, target: id, targetName: input.name, meta: meta ?? null })
  return mustOrg(deps, id)
}

/** 加入组织（幂等）；guest → 更高角色时提升 */
export function addOrgMember(deps: Deps, orgId: string, userId: string, role: OrgRole, via: 'invite' | 'domain' | 'sso' | 'create', actorId: string | null, meta?: ReqMeta | null) {
  const cur = orgMembership(deps, orgId, userId)
  if (cur) {
    if (ROLE_RANK[role] > ROLE_RANK[cur.role]) deps.db.update(orgMembers).set({ role }).where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId))).run()
    return false
  }
  deps.db.insert(orgMembers).values({ orgId, userId, role, joinedVia: via, joinedAt: deps.clock() }).run()
  const u = deps.db.select().from(users).where(eq(users.id, userId)).get()!
  if (!u.lastOrgId) deps.db.update(users).set({ lastOrgId: orgId }).where(eq(users.id, userId)).run()
  audit(deps, { action: 'member.joined', actorId: actorId ?? userId, orgId, target: userId, targetName: u.name, data: { via, role }, meta: meta ?? null })
  const org = mustOrg(deps, orgId)
  const admins = deps.db.select().from(orgMembers).where(and(eq(orgMembers.orgId, orgId), inArray(orgMembers.role, ['owner', 'admin']))).all()
  notify(deps, admins.map((a) => a.userId), { type: 'org', title: `${u.name} 加入了 ${org.name}`, body: via === 'domain' ? `通过已验证域名 ${emailDomain(u.email)} 自动加入` : via === 'sso' ? '通过 SSO 首次登录自动加入' : '', link: `/org/${orgId}/members`, orgId, actorId: userId })
  return true
}

/** 邮箱验证后：按已验证域名自动加入组织 */
export function autoJoinByDomain(deps: Deps, userId: string, email: string, meta?: ReqMeta | null) {
  const d = deps.db.select().from(orgDomains).where(eq(orgDomains.domain, emailDomain(email))).get()
  if (!d?.verifiedAt || !d.autoJoin) return
  const org = deps.db.select().from(organizations).where(eq(organizations.id, d.orgId)).get()
  if (!org || org.deletedAt) return
  addOrgMember(deps, d.orgId, userId, d.autoJoinRole, 'domain', null, meta)
}

/** 邮箱所在域名被组织强制 SSO 时返回组织；组织所有者例外，避免 IdP 故障时被锁在门外 */
export function ssoEnforcement(deps: Deps, email: string, userId?: string) {
  const d = deps.db.select().from(orgDomains).where(eq(orgDomains.domain, emailDomain(email))).get()
  if (!d?.verifiedAt) return null
  const sso = deps.db.$client.prepare('SELECT enabled, enforced FROM org_sso WHERE org_id = ?').get(d.orgId) as { enabled: number; enforced: number } | undefined
  if (!sso?.enabled || !sso.enforced) return null
  if (userId && orgMembership(deps, d.orgId, userId)?.role === 'owner') return null
  const org = deps.db.select().from(organizations).where(eq(organizations.id, d.orgId)).get()
  if (!org || org.deletedAt) return null
  return { orgId: org.id, orgName: org.name }
}

/** 用户可见的组织内项目（成员 / 管理员全部 / 组织公开项目可加入） */
export function orgProjects(deps: Deps, orgId: string, userId: string, archived = false) {
  const m = orgMembership(deps, orgId, userId)
  if (!m) return { mine: [], joinable: [] }
  const all = deps.db.select().from(projects).where(eq(projects.orgId, orgId)).all().filter((p) => Boolean(p.archivedAt) === archived)
  const mem = deps.db.select().from(projectMembers).where(eq(projectMembers.userId, userId)).all()
  const mine = all.filter((p) => mem.some((x) => x.projectId === p.id) || isOrgAdmin(m.role)).map((p) => ({ p, m: mem.find((x) => x.projectId === p.id) }))
  const joinable = m.role === 'guest' ? [] : all.filter((p) => p.visibility === 'org' && !mine.some((x) => x.p.id === p.id))
  return { mine, joinable }
}
