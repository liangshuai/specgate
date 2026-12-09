import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { resolveTxt } from 'node:dns/promises'
import { and, auditLog, desc, eq, inArray, isNull, lt, orgDomains, orgInvites, orgMembers, orgSso, organizations, projectMembers, projects, users } from '@specgate/db'
import { AUDIT_ACTION_LABEL, DomainError, EmailZ, ORG_ROLE_LABEL, type AuditEntryDTO, type OrgRole } from '@specgate/shared'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { audit, reqMeta } from '../auth/audit.js'
import { encrypt, randomToken, sha256 } from '../auth/crypto.js'
import { sendMail } from '../auth/mailer.js'
import { discover } from '../auth/providers.js'
import { addOrgMember, createOrg, emailDomain, isOrgAdmin, myOrgs, mustOrg, orgMembership, requireOrgRole, ROLE_RANK } from '../services/orgs.js'
import { notify } from '../services/notify.js'

export function toAudit(deps: Deps, rows: (typeof auditLog.$inferSelect)[]): AuditEntryDTO[] {
  const ids = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => Boolean(x)))]
  const us = ids.length ? deps.db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)).all() : []
  const ag = ids.length ? (deps.db.$client.prepare(`SELECT id, name FROM agents WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) as { id: string; name: string }[]) : []
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    actor: { kind: r.actorKind, id: r.actorId, name: us.find((u) => u.id === r.actorId)?.name ?? ag.find((a) => a.id === r.actorId)?.name ?? (r.actorKind === 'system' ? '系统' : '未知用户') },
    target: r.target,
    targetName: r.targetName,
    projectId: r.projectId,
    ip: r.ip,
    userAgent: r.userAgent,
    data: r.data,
    createdAt: r.createdAt,
  }))
}

const INVITE_TTL = 7 * 86400_000
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
/** 公共邮箱域名不允许被组织认领 */
const PUBLIC_DOMAINS = new Set(['gmail.com', 'outlook.com', 'hotmail.com', 'qq.com', '163.com', '126.com', 'foxmail.com', 'yahoo.com', 'icloud.com', 'sina.com', 'live.com', 'aliyun.com'])

export function orgRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const uid = (c: Context<AppEnv>) => c.get('user').id
  const oid = (c: Context<AppEnv>) => c.req.param('oid')!
  const admin = (c: Context<AppEnv>) => requireOrgRole(deps, oid(c), uid(c), 'admin')

  /* ---------- 组织 ---------- */

  r.get('/', (c) => c.json({ orgs: myOrgs(deps, uid(c)) }))

  /** 可通过已验证域名直接加入的组织 */
  r.get('/discover', (c) => {
    const u = c.get('user')
    if (!u.emailVerifiedAt) return c.json({ orgs: [] })
    const d = deps.db.select().from(orgDomains).where(eq(orgDomains.domain, emailDomain(u.email))).get()
    if (!d?.verifiedAt || !d.autoJoin || orgMembership(deps, d.orgId, u.id)) return c.json({ orgs: [] })
    const o = deps.db.select().from(organizations).where(and(eq(organizations.id, d.orgId), isNull(organizations.deletedAt))).get()
    return c.json({ orgs: o ? [{ id: o.id, name: o.name, logoColor: o.logoColor, domain: d.domain, role: d.autoJoinRole }] : [] })
  })
  r.post('/:oid/join', (c) => {
    const u = c.get('user')
    const d = deps.db.select().from(orgDomains).where(and(eq(orgDomains.domain, emailDomain(u.email)), eq(orgDomains.orgId, oid(c)))).get()
    if (!u.emailVerifiedAt || !d?.verifiedAt || !d.autoJoin) throw new DomainError('FORBIDDEN', '无法加入该组织，请联系管理员邀请')
    addOrgMember(deps, oid(c), u.id, d.autoJoinRole, 'domain', null, reqMeta(c))
    deps.db.update(users).set({ lastOrgId: oid(c) }).where(eq(users.id, u.id)).run()
    return c.json({ ok: true })
  })

  r.post('/', async (c) => {
    const body = z.object({ name: z.string().trim().min(1).max(40), slug: z.string().trim().toLowerCase().optional() }).parse(await c.req.json())
    const o = createOrg(deps, uid(c), body, reqMeta(c))
    return c.json({ org: o }, 201)
  })

  r.post('/:oid/switch', (c) => {
    const m = orgMembership(deps, oid(c), uid(c))
    if (!m || m.suspendedAt) throw new DomainError('NOT_FOUND', '组织不存在')
    deps.db.update(users).set({ lastOrgId: oid(c) }).where(eq(users.id, uid(c))).run()
    return c.json({ ok: true })
  })

  r.get('/:oid', (c) => {
    const { org, member } = requireOrgRole(deps, oid(c), uid(c), 'guest')
    const counts = deps.db.$client
      .prepare(`SELECT (SELECT COUNT(*) FROM org_members WHERE org_id = ?) AS members, (SELECT COUNT(*) FROM projects WHERE org_id = ? AND archived_at IS NULL) AS projects`)
      .get(org.id, org.id) as { members: number; projects: number }
    return c.json({ org, role: member.role, counts })
  })

  r.patch('/:oid', async (c) => {
    const { member } = admin(c)
    const body = z
      .object({
        name: z.string().trim().min(1).max(40).optional(),
        slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, '标识只能包含小写字母、数字和短横线，3–40 位').optional(),
        description: z.string().max(200).optional(),
        logoColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        defaultProjectVisibility: z.enum(['org', 'private']).optional(),
        membersCanCreateProjects: z.boolean().optional(),
        requireMfa: z.boolean().optional(),
      })
      .parse(await c.req.json())
    if (body.requireMfa !== undefined && member.role !== 'owner') throw new DomainError('FORBIDDEN', '只有所有者可以修改两步验证要求')
    if (body.requireMfa && !c.get('user').totpEnabledAt) throw new DomainError('VALIDATION', '请先为自己开启两步验证')
    if (body.slug) {
      const hit = deps.db.select().from(organizations).where(eq(organizations.slug, body.slug)).get()
      if (hit && hit.id !== oid(c)) throw new DomainError('CONFLICT', '该标识已被使用')
    }
    deps.db.update(organizations).set(body).where(eq(organizations.id, oid(c))).run()
    audit(deps, { action: 'org.updated', actorId: uid(c), orgId: oid(c), target: oid(c), data: body, meta: reqMeta(c) })
    return c.json({ org: mustOrg(deps, oid(c)) })
  })

  r.delete('/:oid', async (c) => {
    const { org } = requireOrgRole(deps, oid(c), uid(c), 'owner')
    const { confirm } = z.object({ confirm: z.string() }).parse(await c.req.json())
    if (confirm !== org.slug) throw new DomainError('VALIDATION', '请输入组织标识以确认')
    deps.db.update(organizations).set({ deletedAt: deps.clock() }).where(eq(organizations.id, org.id)).run()
    deps.db.update(projects).set({ archivedAt: deps.clock() }).where(and(eq(projects.orgId, org.id), isNull(projects.archivedAt))).run()
    audit(deps, { action: 'org.deleted', actorId: uid(c), orgId: org.id, target: org.id, targetName: org.name, meta: reqMeta(c) })
    return c.json({ ok: true })
  })

  /* ---------- 成员 ---------- */

  const listOrgMembers = (orgId: string) => {
    const rows = deps.db.select({ m: orgMembers, u: users }).from(orgMembers).innerJoin(users, eq(users.id, orgMembers.userId)).where(eq(orgMembers.orgId, orgId)).all()
    const pc = deps.db.$client.prepare(`SELECT pm.user_id AS u, COUNT(*) AS n FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE p.org_id = ? GROUP BY pm.user_id`).all(orgId) as { u: string; n: number }[]
    return rows
      .sort((a, b) => ROLE_RANK[b.m.role] - ROLE_RANK[a.m.role] || a.m.joinedAt - b.m.joinedAt)
      .map(({ m, u }) => ({ userId: u.id, name: u.name, initials: u.initials, email: u.email, avatarUrl: u.avatarUrl, role: m.role, title: m.title, joinedVia: m.joinedVia, joinedAt: m.joinedAt, suspended: Boolean(m.suspendedAt), mfa: Boolean(u.totpEnabledAt), lastLoginAt: u.lastLoginAt, projects: pc.find((x) => x.u === u.id)?.n ?? 0 }))
  }

  r.get('/:oid/members', (c) => {
    requireOrgRole(deps, oid(c), uid(c), 'member')
    return c.json({ members: listOrgMembers(oid(c)) })
  })

  r.patch('/:oid/members/:uid', async (c) => {
    const { member: me } = admin(c)
    const target = orgMembership(deps, oid(c), c.req.param('uid'))
    if (!target) throw new DomainError('NOT_FOUND', '成员不存在')
    const body = z.object({ role: z.enum(['owner', 'admin', 'member', 'guest']).optional(), title: z.string().max(30).optional(), suspended: z.boolean().optional() }).parse(await c.req.json())
    // 管理员不能动所有者，也不能授予所有者
    if ((target.role === 'owner' || body.role === 'owner') && me.role !== 'owner') throw new DomainError('FORBIDDEN', '只有所有者可以变更所有者')
    const owners = deps.db.select().from(orgMembers).where(and(eq(orgMembers.orgId, oid(c)), eq(orgMembers.role, 'owner'))).all()
    if (target.role === 'owner' && ((body.role && body.role !== 'owner') || body.suspended) && owners.length === 1) throw new DomainError('VALIDATION', '组织至少需要一位所有者')
    if (target.userId === uid(c) && body.suspended) throw new DomainError('VALIDATION', '不能停用自己')
    const patch: Partial<typeof orgMembers.$inferInsert> = {}
    if (body.role) patch.role = body.role
    if (body.title !== undefined) patch.title = body.title
    if (body.suspended !== undefined) patch.suspendedAt = body.suspended ? deps.clock() : null
    deps.db.update(orgMembers).set(patch).where(and(eq(orgMembers.orgId, oid(c)), eq(orgMembers.userId, target.userId))).run()
    const tu = deps.db.select().from(users).where(eq(users.id, target.userId)).get()!
    if (body.role && body.role !== target.role) {
      audit(deps, { action: 'member.role_changed', actorId: uid(c), orgId: oid(c), target: tu.id, targetName: tu.name, data: { from: target.role, to: body.role }, meta: reqMeta(c) })
      notify(deps, [tu.id], { type: 'org', title: `你在 ${mustOrg(deps, oid(c)).name} 的角色变为「${ORG_ROLE_LABEL[body.role]}」`, link: `/org/${oid(c)}`, orgId: oid(c), actorId: uid(c) })
    }
    if (body.suspended !== undefined) audit(deps, { action: body.suspended ? 'member.suspended' : 'member.unsuspended', actorId: uid(c), orgId: oid(c), target: tu.id, targetName: tu.name, meta: reqMeta(c) })
    return c.json({ members: listOrgMembers(oid(c)) })
  })

  const removeFromOrg = async (orgId: string, userId: string) => {
    const pids = deps.db.select({ id: projects.id }).from(projects).where(eq(projects.orgId, orgId)).all().map((p) => p.id)
    if (pids.length) deps.db.delete(projectMembers).where(and(eq(projectMembers.userId, userId), inArray(projectMembers.projectId, pids))).run()
    deps.db.delete(orgMembers).where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId))).run()
    for (const pid of pids) await deps.collab.kick(userId, pid).catch(() => undefined)
  }

  r.delete('/:oid/members/:uid', async (c) => {
    const { member: me, org } = admin(c)
    const target = orgMembership(deps, oid(c), c.req.param('uid'))
    if (!target) throw new DomainError('NOT_FOUND', '成员不存在')
    if (target.userId === uid(c)) throw new DomainError('VALIDATION', '请使用「退出组织」')
    if (target.role === 'owner' && me.role !== 'owner') throw new DomainError('FORBIDDEN', '只有所有者可以移除所有者')
    // 项目里唯一的管理员不能被直接移除
    const sole = deps.db.$client
      .prepare(`SELECT p.name FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE p.org_id = ? AND pm.user_id = ? AND pm.perm = 'admin' AND p.archived_at IS NULL
                AND (SELECT COUNT(*) FROM project_members x WHERE x.project_id = pm.project_id AND x.perm = 'admin') = 1`)
      .pluck()
      .all(org.id, target.userId) as string[]
    if (sole.length) throw new DomainError('VALIDATION', `该成员是项目「${sole.join('、')}」唯一的管理员，请先指定新的项目管理员`)
    await removeFromOrg(org.id, target.userId)
    const tu = deps.db.select().from(users).where(eq(users.id, target.userId)).get()!
    audit(deps, { action: 'member.removed', actorId: uid(c), orgId: org.id, target: tu.id, targetName: tu.name, meta: reqMeta(c) })
    notify(deps, [tu.id], { type: 'org', title: `你已被移出 ${org.name}`, orgId: org.id, actorId: uid(c) })
    return c.json({ members: listOrgMembers(org.id) })
  })

  r.post('/:oid/leave', async (c) => {
    const { org, member } = requireOrgRole(deps, oid(c), uid(c), 'guest')
    const owners = deps.db.select().from(orgMembers).where(and(eq(orgMembers.orgId, org.id), eq(orgMembers.role, 'owner'))).all()
    if (member.role === 'owner' && owners.length === 1) throw new DomainError('VALIDATION', '你是唯一的所有者，请先转让所有权')
    await removeFromOrg(org.id, uid(c))
    audit(deps, { action: 'member.left', actorId: uid(c), orgId: org.id, target: uid(c), targetName: c.get('user').name, meta: reqMeta(c) })
    return c.json({ ok: true })
  })

  r.post('/:oid/transfer', async (c) => {
    const { org } = requireOrgRole(deps, oid(c), uid(c), 'owner')
    const { userId } = z.object({ userId: z.string() }).parse(await c.req.json())
    const t = orgMembership(deps, org.id, userId)
    if (!t || t.suspendedAt) throw new DomainError('NOT_FOUND', '成员不存在')
    deps.db.update(orgMembers).set({ role: 'owner' }).where(and(eq(orgMembers.orgId, org.id), eq(orgMembers.userId, userId))).run()
    deps.db.update(orgMembers).set({ role: 'admin' }).where(and(eq(orgMembers.orgId, org.id), eq(orgMembers.userId, uid(c)))).run()
    audit(deps, { action: 'org.ownership_transferred', actorId: uid(c), orgId: org.id, target: userId, meta: reqMeta(c) })
    notify(deps, [userId], { type: 'org', title: `你已成为 ${org.name} 的所有者`, link: `/org/${org.id}`, orgId: org.id, actorId: uid(c) })
    return c.json({ members: listOrgMembers(org.id) })
  })

  /* ---------- 邀请 ---------- */

  const listInv = (orgId: string) =>
    deps.db
      .select()
      .from(orgInvites)
      .where(and(eq(orgInvites.orgId, orgId), isNull(orgInvites.acceptedAt), isNull(orgInvites.revokedAt)))
      .orderBy(desc(orgInvites.createdAt))
      .all()
      .map((i) => ({ id: i.id, email: i.email, role: i.role, projectIds: i.projectIds, invitedBy: i.invitedBy, expiresAt: i.expiresAt, createdAt: i.createdAt, expired: i.expiresAt < deps.clock() }))

  const mailOrgInvite = (orgName: string, inviter: string, email: string, raw: string, role: OrgRole) =>
    sendMail(deps, { to: email, subject: `${inviter} 邀请你加入 ${orgName}`, lines: [`${inviter} 邀请你以「${ORG_ROLE_LABEL[role]}」身份加入 ${orgName} 的 SpecGate 工作区。`, '邀请 7 天内有效。'], action: { label: '接受邀请', url: `${deps.env.PUBLIC_URL}/join/${raw}` } })

  r.get('/:oid/invites', (c) => {
    admin(c)
    return c.json({ invites: listInv(oid(c)) })
  })
  r.post('/:oid/invites', async (c) => {
    const { org, member } = admin(c)
    const body = z.object({ emails: z.array(EmailZ).min(1).max(50), role: z.enum(['admin', 'member', 'guest']), projectIds: z.array(z.string()).max(20).default([]) }).parse(await c.req.json())
    if (body.role === 'admin' && member.role !== 'owner' && member.role !== 'admin') throw new DomainError('FORBIDDEN', '没有权限')
    const valid = deps.db.select({ id: projects.id }).from(projects).where(eq(projects.orgId, org.id)).all().map((p) => p.id)
    const pids = body.projectIds.filter((p) => valid.includes(p))
    const now = deps.clock()
    const skipped: string[] = []
    for (const email of [...new Set(body.emails)]) {
      const u = deps.db.select().from(users).where(eq(users.email, email)).get()
      if (u && orgMembership(deps, org.id, u.id)) {
        skipped.push(email)
        continue
      }
      deps.db.update(orgInvites).set({ revokedAt: now }).where(and(eq(orgInvites.orgId, org.id), eq(orgInvites.email, email), isNull(orgInvites.acceptedAt), isNull(orgInvites.revokedAt))).run()
      const raw = randomToken(24)
      deps.db.insert(orgInvites).values({ id: randomToken(9), orgId: org.id, email, role: body.role, projectIds: pids, tokenHash: sha256(raw), invitedBy: uid(c), expiresAt: now + INVITE_TTL, createdAt: now }).run()
      mailOrgInvite(org.name, c.get('user').name, email, raw, body.role)
      if (u) notify(deps, [u.id], { type: 'org', title: `${c.get('user').name} 邀请你加入 ${org.name}`, link: `/join/${raw}`, orgId: org.id, actorId: uid(c) })
      audit(deps, { action: 'invite.created', actorId: uid(c), orgId: org.id, target: email, targetName: email, data: { role: body.role, projects: pids.length }, meta: reqMeta(c) })
    }
    return c.json({ invites: listInv(org.id), skipped }, 201)
  })
  r.post('/:oid/invites/:iid/resend', (c) => {
    const { org } = admin(c)
    const inv = deps.db.select().from(orgInvites).where(and(eq(orgInvites.id, c.req.param('iid')), eq(orgInvites.orgId, org.id))).get()
    if (!inv || inv.acceptedAt || inv.revokedAt) throw new DomainError('NOT_FOUND', '邀请不存在')
    const raw = randomToken(24)
    deps.db.update(orgInvites).set({ tokenHash: sha256(raw), expiresAt: deps.clock() + INVITE_TTL }).where(eq(orgInvites.id, inv.id)).run()
    mailOrgInvite(org.name, c.get('user').name, inv.email, raw, inv.role)
    return c.json({ invites: listInv(org.id) })
  })
  r.delete('/:oid/invites/:iid', (c) => {
    const { org } = admin(c)
    const inv = deps.db.select().from(orgInvites).where(and(eq(orgInvites.id, c.req.param('iid')), eq(orgInvites.orgId, org.id))).get()
    if (!inv) throw new DomainError('NOT_FOUND', '邀请不存在')
    deps.db.update(orgInvites).set({ revokedAt: deps.clock() }).where(eq(orgInvites.id, inv.id)).run()
    audit(deps, { action: 'invite.revoked', actorId: uid(c), orgId: org.id, target: inv.email, targetName: inv.email, meta: reqMeta(c) })
    return c.json({ invites: listInv(org.id) })
  })

  /* ---------- 域名 ---------- */

  const listDomains = (orgId: string) => deps.db.select().from(orgDomains).where(eq(orgDomains.orgId, orgId)).all()
  r.get('/:oid/domains', (c) => {
    admin(c)
    return c.json({ domains: listDomains(oid(c)) })
  })
  r.post('/:oid/domains', async (c) => {
    const { org } = admin(c)
    const { domain } = z.object({ domain: z.string().trim().toLowerCase() }).parse(await c.req.json())
    if (!DOMAIN_RE.test(domain)) throw new DomainError('VALIDATION', '域名格式不正确')
    if (PUBLIC_DOMAINS.has(domain)) throw new DomainError('VALIDATION', '公共邮箱域名不能被组织认领')
    if (deps.db.select().from(orgDomains).where(eq(orgDomains.domain, domain)).get()) throw new DomainError('CONFLICT', '该域名已被认领')
    deps.db.insert(orgDomains).values({ id: randomToken(9), orgId: org.id, domain, verifyToken: `specgate-verify=${randomToken(16)}`, createdAt: deps.clock() }).run()
    audit(deps, { action: 'domain.added', actorId: uid(c), orgId: org.id, target: domain, targetName: domain, meta: reqMeta(c) })
    return c.json({ domains: listDomains(org.id) }, 201)
  })
  r.post('/:oid/domains/:did/verify', async (c) => {
    const { org } = admin(c)
    const d = deps.db.select().from(orgDomains).where(and(eq(orgDomains.id, c.req.param('did')), eq(orgDomains.orgId, org.id))).get()
    if (!d) throw new DomainError('NOT_FOUND', '域名不存在')
    if (!d.verifiedAt) {
      let ok = deps.env.DOMAIN_VERIFY_BYPASS && deps.env.NODE_ENV !== 'production'
      if (!ok) {
        const recs = await resolveTxt(`_specgate.${d.domain}`).catch(() => [] as string[][])
        ok = recs.some((parts) => parts.join('') === d.verifyToken)
      }
      if (!ok) throw new DomainError('VALIDATION', `未找到 TXT 记录：_specgate.${d.domain} → ${d.verifyToken}（DNS 生效可能需要几分钟）`)
      deps.db.update(orgDomains).set({ verifiedAt: deps.clock() }).where(eq(orgDomains.id, d.id)).run()
      audit(deps, { action: 'domain.verified', actorId: uid(c), orgId: org.id, target: d.domain, targetName: d.domain, meta: reqMeta(c) })
    }
    return c.json({ domains: listDomains(org.id) })
  })
  r.patch('/:oid/domains/:did', async (c) => {
    const { org } = admin(c)
    const body = z.object({ autoJoin: z.boolean().optional(), autoJoinRole: z.enum(['member', 'guest']).optional() }).parse(await c.req.json())
    const d = deps.db.select().from(orgDomains).where(and(eq(orgDomains.id, c.req.param('did')), eq(orgDomains.orgId, org.id))).get()
    if (!d) throw new DomainError('NOT_FOUND', '域名不存在')
    if (body.autoJoin && !d.verifiedAt) throw new DomainError('VALIDATION', '请先验证域名')
    deps.db.update(orgDomains).set(body).where(eq(orgDomains.id, d.id)).run()
    audit(deps, { action: 'domain.updated', actorId: uid(c), orgId: org.id, target: d.domain, targetName: d.domain, data: body, meta: reqMeta(c) })
    return c.json({ domains: listDomains(org.id) })
  })
  r.delete('/:oid/domains/:did', (c) => {
    const { org } = admin(c)
    const d = deps.db.select().from(orgDomains).where(and(eq(orgDomains.id, c.req.param('did')), eq(orgDomains.orgId, org.id))).get()
    if (!d) throw new DomainError('NOT_FOUND', '域名不存在')
    deps.db.delete(orgDomains).where(eq(orgDomains.id, d.id)).run()
    audit(deps, { action: 'domain.removed', actorId: uid(c), orgId: org.id, target: d.domain, targetName: d.domain, meta: reqMeta(c) })
    return c.json({ domains: listDomains(org.id) })
  })

  /* ---------- SSO ---------- */

  const ssoView = (orgId: string) => {
    const s = deps.db.select().from(orgSso).where(eq(orgSso.orgId, orgId)).get()
    return s ? { issuer: s.issuer, clientId: s.clientId, hasSecret: Boolean(s.clientSecret), scopes: s.scopes, enabled: s.enabled, enforced: s.enforced, jitProvisioning: s.jitProvisioning, updatedAt: s.updatedAt } : null
  }
  r.get('/:oid/sso', (c) => {
    admin(c)
    return c.json({ sso: ssoView(oid(c)), callbackUrl: `${deps.env.PUBLIC_URL.replace(/\/$/, '')}/api/auth/oauth/sso:${oid(c)}/callback` })
  })
  r.put('/:oid/sso', async (c) => {
    const { org, member } = admin(c)
    const body = z
      .object({ issuer: z.string().url(), clientId: z.string().min(1), clientSecret: z.string().optional(), scopes: z.string().default('openid email profile'), enabled: z.boolean(), enforced: z.boolean(), jitProvisioning: z.boolean() })
      .parse(await c.req.json())
    const cur = deps.db.select().from(orgSso).where(eq(orgSso.orgId, org.id)).get()
    if (!cur && !body.clientSecret) throw new DomainError('VALIDATION', '请填写 Client Secret')
    if (body.enforced && member.role !== 'owner') throw new DomainError('FORBIDDEN', '只有所有者可以强制 SSO')
    if (body.enforced && !listDomains(org.id).some((d) => d.verifiedAt)) throw new DomainError('VALIDATION', '强制 SSO 前请至少验证一个域名')
    if (body.enabled) await discover(body.issuer)
    const row = {
      orgId: org.id,
      issuer: body.issuer.replace(/\/$/, ''),
      clientId: body.clientId,
      clientSecret: body.clientSecret ? encrypt(deps.env.APP_SECRET, body.clientSecret) : cur!.clientSecret,
      scopes: body.scopes,
      enabled: body.enabled,
      enforced: body.enabled && body.enforced,
      jitProvisioning: body.jitProvisioning,
      updatedAt: deps.clock(),
    }
    deps.db.insert(orgSso).values(row).onConflictDoUpdate({ target: orgSso.orgId, set: row }).run()
    audit(deps, { action: 'sso.updated', actorId: uid(c), orgId: org.id, data: { issuer: row.issuer, enabled: row.enabled, enforced: row.enforced, secretChanged: Boolean(body.clientSecret) }, meta: reqMeta(c) })
    return c.json({ sso: ssoView(org.id) })
  })
  r.post('/:oid/sso/test', async (c) => {
    admin(c)
    const { issuer } = z.object({ issuer: z.string().url() }).parse(await c.req.json())
    const d = await discover(issuer)
    return c.json({ ok: true, authorization: d.authorization_endpoint, token: d.token_endpoint, userinfo: d.userinfo_endpoint })
  })

  /* ---------- 审计日志 ---------- */

  const auditQuery = (c: Context<AppEnv>, limit: number) => {
    const conds = [eq(auditLog.orgId, oid(c))]
    const q = c.req.query()
    if (q.action) conds.push(eq(auditLog.action, q.action))
    if (q.actor) conds.push(eq(auditLog.actorId, q.actor))
    if (q.project) conds.push(eq(auditLog.projectId, q.project))
    if (q.before) conds.push(lt(auditLog.id, Number(q.before)))
    return deps.db.select().from(auditLog).where(and(...conds)).orderBy(desc(auditLog.id)).limit(limit).all()
  }
  r.get('/:oid/audit', (c) => {
    admin(c)
    const rows = auditQuery(c, Math.min(Number(c.req.query('limit') ?? 50), 200))
    return c.json({ items: toAudit(deps, rows), next: rows.length ? rows[rows.length - 1]!.id : null })
  })
  r.get('/:oid/audit.csv', (c) => {
    admin(c)
    const rows = toAudit(deps, auditQuery(c, 10_000))
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['时间,操作,操作人,对象,IP,User-Agent,详情']
      .concat(rows.map((r) => [new Date(r.createdAt).toISOString(), AUDIT_ACTION_LABEL[r.action] ?? r.action, r.actor.name, r.targetName ?? r.target ?? '', r.ip ?? '', r.userAgent ?? '', r.data ? JSON.stringify(r.data) : ''].map(esc).join(',')))
      .join('\n')
    c.header('content-type', 'text/csv; charset=utf-8')
    c.header('content-disposition', `attachment; filename="audit-${oid(c)}.csv"`)
    return c.body('﻿' + csv)
  })

  /* ---------- 组织内项目 ---------- */

  r.get('/:oid/projects', (c) => {
    const { member } = requireOrgRole(deps, oid(c), uid(c), 'guest')
    const all = deps.db.select().from(projects).where(eq(projects.orgId, oid(c))).all()
    const mine = deps.db.select().from(projectMembers).where(eq(projectMembers.userId, uid(c))).all()
    const counts = deps.db.$client.prepare(`SELECT project_id AS p, COUNT(*) AS n FROM project_members GROUP BY project_id`).all() as { p: string; n: number }[]
    const visible = all.filter((p) => isOrgAdmin(member.role) || mine.some((m) => m.projectId === p.id) || (member.role !== 'guest' && p.visibility === 'org'))
    return c.json({
      projects: visible.map((p) => ({ id: p.id, name: p.name, abbr: p.abbr, color: p.color, description: p.description, visibility: p.visibility, archivedAt: p.archivedAt, createdAt: p.createdAt, members: counts.find((x) => x.p === p.id)?.n ?? 0, joined: mine.some((m) => m.projectId === p.id) })),
    })
  })

  return r
}

/** 接受组织邀请（已登录，邮箱需一致） */
export function orgInviteAcceptRoute(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.post('/:token/accept', (c) => {
    const u = c.get('user')
    const inv = deps.db.select().from(orgInvites).where(eq(orgInvites.tokenHash, sha256(c.req.param('token')))).get()
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < deps.clock()) throw new DomainError('NOT_FOUND', '邀请不存在或已失效')
    if (inv.email !== u.email) throw new DomainError('FORBIDDEN', `该邀请发给 ${inv.email}，请切换到对应账号`, { reason: 'email_mismatch', email: inv.email })
    const org = mustOrg(deps, inv.orgId)
    const now = deps.clock()
    // 邀请邮件证明了邮箱归属
    if (!u.emailVerifiedAt) deps.db.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, u.id)).run()
    addOrgMember(deps, org.id, u.id, inv.role, 'invite', inv.invitedBy, reqMeta(c))
    for (const pid of inv.projectIds) {
      const exists = deps.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, pid), eq(projectMembers.userId, u.id))).get()
      if (!exists) deps.db.insert(projectMembers).values({ projectId: pid, userId: u.id, role: 'dev', perm: 'member', signoff: null, joinedAt: now }).run()
    }
    deps.db.update(orgInvites).set({ acceptedAt: now }).where(eq(orgInvites.id, inv.id)).run()
    deps.db.update(users).set({ lastOrgId: org.id }).where(eq(users.id, u.id)).run()
    audit(deps, { action: 'invite.accepted', actorId: u.id, orgId: org.id, target: u.id, targetName: u.name, meta: reqMeta(c) })
    return c.json({ orgId: org.id, projectId: inv.projectIds[0] ?? null })
  })
  return r
}
