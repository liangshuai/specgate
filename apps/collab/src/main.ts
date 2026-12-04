import { loadEnv } from '@specgate/config'
import { openDb, runMigrations } from '@specgate/db'
import { createCollab } from './app.js'

const env = loadEnv()
const db = openDb(env.DATABASE_PATH)
runMigrations(db)
const collab = createCollab({ env, db })
const server = await collab.listen(env.COLLAB_PORT)
console.log(`[collab] listening on :${env.COLLAB_PORT}`)

const shutdown = () => {
  console.log('[collab] shutting down, flushing docs…')
  collab.close()
  server.close()
  db.$client.close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
