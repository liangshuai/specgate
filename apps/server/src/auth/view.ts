import { eq, organizations, users } from '@specgate/db'
import type { SessionDTO, SessionUserDTO } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { currentOrgId, myOrgs } from '../services/orgs.js'

type User = typeof users.$inferSelect

export const toSessionUser = (u: User): SessionUserDTO => ({
  id: u.id,
  email: u.email,
  name: u.name,
  initials: u.initials,
  avatarUrl: u.avatarUrl,
  emailVerified: Boolean(u.emailVerifiedAt),
  hasPassword: Boolean(u.passwordHash),
  mfaEnabled: Boolean(u.totpEnabledAt),
  locale: u.locale,
  timezone: u.timezone,
  createdAt: u.createdAt,
})

export function sessionView(deps: Deps, s: { user: User; sessionId: string | null } | null): SessionDTO {
  if (!s) return { user: null, orgs: [], currentOrgId: null, sessionId: null, mfaRequired: false, needsEmailVerification: false }
  const orgs = myOrgs(deps, s.user.id)
  const cur = currentOrgId(deps, s.user)
  const org = cur ? deps.db.select({ r: organizations.requireMfa }).from(organizations).where(eq(organizations.id, cur)).get() : undefined
  return {
    user: toSessionUser(s.user),
    orgs,
    currentOrgId: cur,
    sessionId: s.sessionId,
    mfaRequired: Boolean(org?.r && !s.user.totpEnabledAt),
    needsEmailVerification: deps.env.REQUIRE_EMAIL_VERIFICATION && !s.user.emailVerifiedAt,
  }
}

/** 只允许站内相对路径，防止开放重定向 */
export const safeNext = (n: string | null | undefined) => (n && /^\/(?!\/)[^\s\\]*$/.test(n) ? n : null)
