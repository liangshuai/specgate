import { Hono } from 'hono'
import { listModelIds } from '@specgate/agent'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'

/** 系统信息（账号相关接口在 /api/account） */
export function meRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.get('/system', (c) =>
    c.json({
      llm: { mode: deps.env.LLM_FAUX ? 'faux' : 'live', baseUrl: deps.env.LLM_FAUX ? null : deps.env.LLM_BASE_URL, defaultModel: deps.env.LLM_DEFAULT_MODEL, models: listModelIds(deps.env) },
      agent: { concurrency: deps.env.AGENT_CONCURRENCY, maxTurns: deps.env.AGENT_MAX_TURNS },
      impl: { webhook: Boolean(deps.env.IMPL_WEBHOOK_URL) },
      auth: { signup: deps.env.ALLOW_SIGNUP, emailVerification: deps.env.REQUIRE_EMAIL_VERIFICATION, smtp: Boolean(deps.env.SMTP_URL) },
      version: '0.4.0',
    }),
  )
  return r
}
