import type { Env } from '@specgate/config'
import type { DB } from '@specgate/db'
import type { Bus } from './realtime/bus.js'
import type { CollabClient } from './collab-client.js'

export interface Logger {
  info(msg: string, extra?: unknown): void
  warn(msg: string, extra?: unknown): void
  error(msg: string, extra?: unknown): void
}

export interface Deps {
  env: Env
  db: DB
  bus: Bus
  collab: CollabClient
  clock: () => number
  log: Logger
  /** 由 agent 服务在启动时填充 */
  agentRuntime?: { enqueue: (j: { projectId: string; reqId: string | null; agentId: string; trigger: string; input: Record<string, unknown> }) => string | undefined; cancel: (runId: string) => boolean }
}

export const consoleLogger: Logger = {
  info: (m, e) => console.log(`[server] ${m}`, e ?? ''),
  warn: (m, e) => console.warn(`[server] ${m}`, e ?? ''),
  error: (m, e) => console.error(`[server] ${m}`, e ?? ''),
}
