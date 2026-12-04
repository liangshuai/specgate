import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { getRequestListener } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { loadEnv, repoRoot } from '@specgate/config'
import { openDb, runMigrations } from '@specgate/db'
import { createApp } from './app.js'
import { httpCollabClient } from './collab-client.js'
import { consoleLogger, type Deps } from './deps.js'
import { Bus } from './realtime/bus.js'
import { attachGateway } from './realtime/gateway.js'
import { startAgentRuntime } from './services/agentsvc.js'
import { retryPendingInit } from './services/requirement.js'

const env = loadEnv()
const db = openDb(env.DATABASE_PATH)
runMigrations(db)
const deps: Deps = { env, db, bus: new Bus(), collab: httpCollabClient(env.COLLAB_INTERNAL_URL, env.INTERNAL_TOKEN), clock: Date.now, log: consoleLogger }
const scheduler = startAgentRuntime(deps)
const app = createApp(deps)

// 生产环境托管前端构建产物
const webDist = resolve(repoRoot(), 'apps/web/dist')
if (existsSync(webDist)) {
  app.use('/*', serveStatic({ root: webDist }))
  app.get('*', serveStatic({ path: resolve(webDist, 'index.html') }))
}

const server = createServer(getRequestListener(app.fetch))
const gateway = attachGateway(server, deps)
server.listen(env.SERVER_PORT, () => console.log(`[server] listening on :${env.SERVER_PORT}${env.LLM_FAUX ? '（模拟模型）' : ` · model ${env.LLM_DEFAULT_MODEL}`}`))
const retry = setInterval(() => void retryPendingInit(deps), 30_000)

const shutdown = () => {
  clearInterval(retry)
  scheduler.stop()
  gateway.close()
  server.close()
  db.$client.close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
