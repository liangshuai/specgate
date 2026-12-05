import { mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { and, attachments, desc, eq, kbDocs } from '@specgate/db'
import { DomainError } from '@specgate/shared'
import type { Deps } from '../deps.js'
import { id } from './core.js'
import { ensureCategory } from './workspace.js'

export const MAX_UPLOAD = 20 * 1024 * 1024
const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.json', '.yaml', '.yml', '.log', '.sql', '.ts', '.js', '.java', '.py', '.xml', '.html'])

/** 抽取文本：纯文本直接读；docx 用 mammoth；pdf 用 unpdf；其他类型不抽取 */
export async function extractText(name: string, buf: Buffer): Promise<string | null> {
  const ext = extname(name).toLowerCase()
  try {
    if (TEXT_EXT.has(ext)) return buf.toString('utf8')
    if (ext === '.docx') {
      const mammoth = await import('mammoth')
      return (await mammoth.extractRawText({ buffer: buf })).value
    }
    if (ext === '.pdf') {
      const { extractText: pdf, getDocumentProxy } = await import('unpdf')
      const doc = await getDocumentProxy(new Uint8Array(buf))
      const { text } = await pdf(doc, { mergePages: true })
      return Array.isArray(text) ? text.join('\n') : text
    }
  } catch {
    return null
  }
  return null
}

function saveFile(deps: Deps, projectId: string, fid: string, buf: Buffer): string {
  const dir = resolve(deps.env.UPLOAD_DIR, projectId)
  mkdirSync(dir, { recursive: true })
  const p = resolve(dir, fid)
  writeFileSync(p, buf)
  return p
}

export async function uploadKbDoc(deps: Deps, userId: string, projectId: string, file: File, category: string) {
  if (file.size > MAX_UPLOAD) throw new DomainError('VALIDATION', '文件不能超过 20 MB')
  const buf = Buffer.from(await file.arrayBuffer())
  const did = id()
  ensureCategory(deps, projectId, category || '未分类')
  const path = saveFile(deps, projectId, `kb_${did}`, buf)
  const text = await extractText(file.name, buf)
  deps.db
    .insert(kbDocs)
    .values({ id: did, projectId, category: category || '未分类', name: file.name, mime: file.type || 'application/octet-stream', size: file.size, path, contentText: text ?? '', status: text == null ? 'failed' : 'ready', uploadedBy: userId, createdAt: deps.clock() })
    .run()
  return deps.db.select().from(kbDocs).where(eq(kbDocs.id, did)).get()!
}

export function addKbText(deps: Deps, userId: string, projectId: string, input: { name: string; category: string; text: string }) {
  const did = id()
  ensureCategory(deps, projectId, input.category)
  deps.db.insert(kbDocs).values({ id: did, projectId, category: input.category, name: input.name, mime: 'text/markdown', size: Buffer.byteLength(input.text), path: null, contentText: input.text, status: 'ready', uploadedBy: userId, createdAt: deps.clock() }).run()
  return deps.db.select().from(kbDocs).where(eq(kbDocs.id, did)).get()!
}

export function listKb(deps: Deps, projectId: string) {
  return deps.db
    .select({ id: kbDocs.id, category: kbDocs.category, name: kbDocs.name, mime: kbDocs.mime, size: kbDocs.size, status: kbDocs.status, uploadedBy: kbDocs.uploadedBy, createdAt: kbDocs.createdAt })
    .from(kbDocs)
    .where(eq(kbDocs.projectId, projectId))
    .orderBy(desc(kbDocs.createdAt))
    .all()
}

export function getKbDoc(deps: Deps, projectId: string, docId: string) {
  const d = deps.db.select().from(kbDocs).where(and(eq(kbDocs.id, docId), eq(kbDocs.projectId, projectId))).get()
  if (!d) throw new DomainError('NOT_FOUND', '文档不存在')
  return d
}

export function deleteKbDoc(deps: Deps, projectId: string, docId: string) {
  const d = getKbDoc(deps, projectId, docId)
  if (d.path && existsSync(d.path)) unlinkSync(d.path)
  deps.db.delete(kbDocs).where(eq(kbDocs.id, docId)).run()
}

/** FTS5 trigram 全文检索；少于 3 个字符时退回 LIKE */
export function searchKb(deps: Deps, projectId: string, q: string, limit = 8): { id: string; name: string; category: string; snippet: string }[] {
  const query = q.trim()
  if (!query) return []
  const c = deps.db.$client
  if ([...query].length >= 3) {
    const phrase = '"' + query.replace(/"/g, '""') + '"'
    return c
      .prepare(
        `SELECT d.id, d.name, d.category, snippet(kb_fts, 1, '【', '】', '…', 24) AS snippet
         FROM kb_fts JOIN kb_docs d ON d.rowid = kb_fts.rowid
         WHERE kb_fts MATCH ? AND d.project_id = ? ORDER BY rank LIMIT ?`,
      )
      .all(phrase, projectId, limit) as { id: string; name: string; category: string; snippet: string }[]
  }
  const rows = c
    .prepare(`SELECT id, name, category, content_text FROM kb_docs WHERE project_id = ? AND (content_text LIKE ? OR name LIKE ?) LIMIT ?`)
    .all(projectId, `%${query}%`, `%${query}%`, limit) as { id: string; name: string; category: string; content_text: string }[]
  return rows.map((r) => {
    const i = r.content_text.indexOf(query)
    return { id: r.id, name: r.name, category: r.category, snippet: i >= 0 ? '…' + r.content_text.slice(Math.max(0, i - 20), i + 40) + '…' : r.content_text.slice(0, 60) }
  })
}

/* ---------- 讨论附件 ---------- */

export async function uploadAttachment(deps: Deps, userId: string, projectId: string, file: File) {
  if (file.size > MAX_UPLOAD) throw new DomainError('VALIDATION', '文件不能超过 20 MB')
  const buf = Buffer.from(await file.arrayBuffer())
  const aid = id()
  const path = saveFile(deps, projectId, `att_${aid}`, buf)
  const text = await extractText(file.name, buf)
  deps.db.insert(attachments).values({ id: aid, projectId, messageId: null, name: file.name, mime: file.type || 'application/octet-stream', size: file.size, path, textContent: text?.slice(0, 50_000) ?? null, createdBy: userId, createdAt: deps.clock() }).run()
  return { id: aid, name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }
}

export function readAttachment(deps: Deps, projectId: string, attId: string) {
  const a = deps.db.select().from(attachments).where(and(eq(attachments.id, attId), eq(attachments.projectId, projectId))).get()
  if (!a || !existsSync(a.path)) throw new DomainError('NOT_FOUND', '附件不存在')
  return { meta: a, buf: readFileSync(a.path) }
}
