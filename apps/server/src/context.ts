import type { projectMembers, users } from '@specgate/db'

export type AppEnv = {
  Variables: {
    user: typeof users.$inferSelect
    member: typeof projectMembers.$inferSelect
  }
}

export const SESSION_COOKIE = 'sg_session'
