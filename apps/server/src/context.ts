import type { projectMembers, users } from '@specgate/db'
import type { TokenScope } from '@specgate/shared'

export type AuthVia = { kind: 'session'; sessionId: string } | { kind: 'token'; tokenId: string; scopes: TokenScope[] }

export type AppEnv = {
  Variables: {
    user: typeof users.$inferSelect
    member: typeof projectMembers.$inferSelect & { implicit?: boolean }
    via: AuthVia
  }
}

export const SESSION_COOKIE = 'sg_session'
export const OAUTH_COOKIE = 'sg_oauth'
