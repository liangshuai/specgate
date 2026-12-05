import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import { and, asc, eq, repoFiles, repos } from '@specgate/db'
import { DomainError } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id } from './core.js'

const exec = promisify(execFile)
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'target', 'vendor', '.next', '.nuxt', 'coverage', '.idea', '.vscode', '__pycache__', '.venv', 'venv'])
const SKIP_EXT = /\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|gz|tgz|jar|war|class|so|dll|exe|bin|woff2?|ttf|eot|mp[34]|mov|lock|min\.js|map)$/i
const MAX_FILE = 256 * 1024
const MAX_FILES = 6000

export type RepoRow = typeof repos.$inferSelect
export const listRepos = (deps: Deps, pid: string) => deps.db.select().from(repos).where(eq(repos.projectId, pid)).orderBy(asc(repos.createdAt)).all()

function validUrl(deps: Deps, url: string) {
  if (/^(https:\/\/|ssh:\/\/|git@)[\w.@:/~-]+$/.test(url)) return
  // 本地路径只在非生产环境允许（测试与演示）
  if (deps.env.NODE_ENV !== 'production' && url.startsWith('/')) return
  throw new DomainError('VALIDATION', '仓库地址需要是 https://、ssh:// 或 git@ 开头')
}

export function addRepo(deps: Deps, pid: string, input: { name: string; url: string; branch: string; description: string }) {
  validUrl(deps, input.url)
  if (deps.db.select().from(repos).where(and(eq(repos.projectId, pid), eq(repos.name, input.name))).get()) throw new DomainError('CONFLICT', '已有同名代码库')
  const rid = id()
  deps.db.insert(repos).values({ id: rid, projectId: pid, ...input, createdAt: deps.clock() }).run()
  void syncRepo(deps, rid)
  return deps.db.select().from(repos).where(eq(repos.id, rid)).get()!
}

export function updateRepo(deps: Deps, pid: string, rid: string, patch: { name?: string; branch?: string; description?: string; url?: string }) {
  if (patch.url) validUrl(deps, patch.url)
  deps.db.update(repos).set(patch).where(and(eq(repos.id, rid), eq(repos.projectId, pid))).run()
  return deps.db.select().from(repos).where(eq(repos.id, rid)).get()
}

export function deleteRepo(deps: Deps, pid: string, rid: string) {
  deps.db.delete(repos).where(and(eq(repos.id, rid), eq(repos.projectId, pid))).run()
  rmSync(resolve(deps.env.REPO_DIR, rid), { recursive: true, force: true })
}

const syncing = new Map<string, Promise<void>>()

/** 浅克隆并重建文件索引；同一仓库同时只同步一次 */
export function syncRepo(deps: Deps, rid: string): Promise<void> {
  const cur = syncing.get(rid)
  if (cur) return cur
  const p = doSync(deps, rid).finally(() => syncing.delete(rid))
  syncing.set(rid, p)
  return p
}

async function doSync(deps: Deps, rid: string) {
  const repo = deps.db.select().from(repos).where(eq(repos.id, rid)).get()
  if (!repo) return
  const publish = () => deps.bus.publish({ type: 'repos.changed', topic: `project:${repo.projectId}` })
  deps.db.update(repos).set({ status: 'syncing', error: null }).where(eq(repos.id, rid)).run()
  publish()
  const dir = resolve(deps.env.REPO_DIR, rid)
  try {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(deps.env.REPO_DIR, { recursive: true })
    await exec('git', ['clone', '--depth', '1', '--single-branch', '--branch', repo.branch, repo.url, dir], { timeout: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    const { stdout } = await exec('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'])
    const files: { path: string; size: number; content: string }[] = []
    const walk = (d: string) => {
      for (const name of readdirSync(d)) {
        if (files.length >= MAX_FILES) return
        const full = join(d, name)
        const st = statSync(full)
        if (st.isDirectory()) {
          if (!SKIP_DIRS.has(name)) walk(full)
        } else if (st.isFile() && st.size <= MAX_FILE && !SKIP_EXT.test(name)) {
          const buf = readFileSync(full)
          if (buf.subarray(0, 8000).includes(0)) continue
          files.push({ path: relative(dir, full).split('\\').join('/'), size: st.size, content: buf.toString('utf8') })
        }
      }
    }
    walk(dir)
    deps.db.transaction((tx) => {
      tx.delete(repoFiles).where(eq(repoFiles.repoId, rid)).run()
      for (const f of files) tx.insert(repoFiles).values({ repoId: rid, ...f }).run()
      tx.update(repos).set({ status: 'ready', commit: stdout.trim(), fileCount: files.length, lastSyncedAt: deps.clock(), error: null }).where(eq(repos.id, rid)).run()
    })
  } catch (e) {
    const msg = (e as { stderr?: string }).stderr?.trim().split('\n').at(-1) || (e as Error).message
    deps.db.update(repos).set({ status: 'failed', error: msg.slice(0, 300) }).where(eq(repos.id, rid)).run()
  }
  publish()
}

export function repoTree(deps: Deps, pid: string, rid: string) {
  const repo = deps.db.select().from(repos).where(and(eq(repos.id, rid), eq(repos.projectId, pid))).get()
  if (!repo) throw new DomainError('NOT_FOUND', '代码库不存在')
  return deps.db.select({ path: repoFiles.path, size: repoFiles.size }).from(repoFiles).where(eq(repoFiles.repoId, rid)).orderBy(asc(repoFiles.path)).all()
}

export function readRepoFile(deps: Deps, pid: string, rid: string, path: string) {
  const f = deps.db
    .select({ path: repoFiles.path, content: repoFiles.content, projectId: repos.projectId })
    .from(repoFiles)
    .innerJoin(repos, eq(repos.id, repoFiles.repoId))
    .where(and(eq(repoFiles.repoId, rid), eq(repoFiles.path, path)))
    .get()
  if (!f || f.projectId !== pid) throw new DomainError('NOT_FOUND', '文件不存在')
  return f.content
}

/** 代码全文检索（trigram）；repoIds 为空时检索项目全部代码库 */
export function searchCode(deps: Deps, pid: string, q: string, repoIds: string[] = [], limit = 12) {
  const query = q.trim()
  if (!query) return []
  const c = deps.db.$client
  const scope = repoIds.length ? `AND r.id IN (${repoIds.map(() => '?').join(',')})` : ''
  if ([...query].length >= 3) {
    return c
      .prepare(
        `SELECT r.id AS repoId, r.name AS repo, f.path, snippet(code_fts, 1, '【', '】', '…', 20) AS snippet
         FROM code_fts JOIN repo_files f ON f.id = code_fts.rowid JOIN repos r ON r.id = f.repo_id
         WHERE code_fts MATCH ? AND r.project_id = ? ${scope} ORDER BY rank LIMIT ?`,
      )
      .all('"' + query.replace(/"/g, '""') + '"', pid, ...repoIds, limit) as { repoId: string; repo: string; path: string; snippet: string }[]
  }
  const rows = c
    .prepare(`SELECT r.id AS repoId, r.name AS repo, f.path, f.content FROM repo_files f JOIN repos r ON r.id = f.repo_id WHERE r.project_id = ? ${scope} AND (f.content LIKE ? OR f.path LIKE ?) LIMIT ?`)
    .all(pid, ...repoIds, `%${query}%`, `%${query}%`, limit) as { repoId: string; repo: string; path: string; content: string }[]
  return rows.map(({ content, ...r }) => {
    const i = content.indexOf(query)
    return { ...r, snippet: i >= 0 ? '…' + content.slice(Math.max(0, i - 30), i + 50) + '…' : '' }
  })
}
