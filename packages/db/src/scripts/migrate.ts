import { loadEnv } from '@specgate/config'
import { openDb, runMigrations } from '../client.js'

const env = loadEnv()
const db = openDb(env.DATABASE_PATH)
runMigrations(db)
console.log(`迁移完成：${env.DATABASE_PATH}`)
db.$client.close()
