import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.js'

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database }

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('synchronous = NORMAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  return drizzle(sqlite, { schema }) as DB
}

export const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../drizzle')

export function runMigrations(db: DB): void {
  migrate(db, { migrationsFolder })
}

/** 测试用：内存库 + 迁移 */
export function openTestDb(): DB {
  const db = openDb(':memory:')
  runMigrations(db)
  return db
}
