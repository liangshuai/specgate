import type { Context } from 'hono'
import { auditLog } from '@specgate/db'
import type { Deps } from '../deps.js'

export interface ReqMeta {
  ip: string
  ua: string
}

/** 取客户端信息；部署在反向代理之后时信任 X-Forwarded-For 的第一个地址 */
export function reqMeta(c: Context): ReqMeta {
  const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  const raw = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress
  return { ip: (xff || c.req.header('x-real-ip') || raw || '').replace(/^::ffff:/, ''), ua: (c.req.header('user-agent') ?? '').slice(0, 300) }
}

export function audit(
  deps: Deps,
  e: { action: string; actorId: string | null; actorKind?: 'user' | 'agent' | 'system'; orgId?: string | null; projectId?: string | null; target?: string | null; targetName?: string | null; data?: unknown; meta?: ReqMeta | null },
) {
  deps.db
    .insert(auditLog)
    .values({
      action: e.action,
      actorKind: e.actorKind ?? (e.actorId ? 'user' : 'system'),
      actorId: e.actorId,
      orgId: e.orgId ?? null,
      projectId: e.projectId ?? null,
      target: e.target ?? null,
      targetName: e.targetName ?? null,
      data: e.data ?? null,
      ip: e.meta?.ip ?? null,
      userAgent: e.meta?.ua ?? null,
      createdAt: deps.clock(),
    })
    .run()
}
