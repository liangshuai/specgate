import { Hono } from 'hono'
import { z } from 'zod'
import { signJwt } from '@specgate/config'
import { isEditable } from '@specgate/domain'
import { asc, eq, proposals, channels, requirements, docVersions, desc, inboxItems, and, isNull } from '@specgate/db'
import { DomainError, PostMessageZ, RejectProposalZ, SignoffZ } from '@specgate/shared'
import { toMarkdownJSON } from '@specgate/collab-core'
import type { Deps } from '../deps.js'
import type { AppEnv } from '../context.js'
import { projectMember, requirePerm } from '../middleware.js'
import { mustReq, reqByNumber, reqChannel, toProposal, toReq } from '../services/core.js'
import { startDiscussion } from '../services/requirement.js'
import { listChannelMessages, postUserMessage } from '../services/message.js'
import { acceptProposal, rejectProposal, signoff } from '../services/proposal.js'
import { inboxCount } from '../services/inbox.js'

const pidOf = (c: { req: { param: (k: string) => string | undefined } }) => c.req.param('pid')!

/** 以 /api/projects/:pid 为前缀 */
export function reqRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  r.use('*', projectMember(deps))

  const reqOf = (pid: string, num: string) => {
    const n = Number(num)
    if (!Number.isInteger(n)) throw new DomainError('NOT_FOUND', '需求不存在')
    return reqByNumber(deps.db, pid, n)
  }

  r.get('/reqs/:num', async (c) => {
    const req = reqOf(pidOf(c), c.req.param('num'))
    const ps = deps.db.select().from(proposals).where(eq(proposals.reqId, req.id)).orderBy(asc(proposals.createdAt)).all().map(toProposal)
    const versions = deps.db.select({ versionNo: docVersions.versionNo, reason: docVersions.reason, createdAt: docVersions.createdAt }).from(docVersions).where(eq(docVersions.reqId, req.id)).orderBy(desc(docVersions.versionNo)).all()
    return c.json({ requirement: toReq(deps.db, req), proposals: ps, versions })
  })

  r.post('/reqs/:num/start', async (c) => {
    requirePerm(c, 'req.write')
    const req = reqOf(pidOf(c), c.req.param('num'))
    return c.json({ requirement: await startDiscussion(deps, c.get('user').id, req.id) })
  })

  r.get('/reqs/:num/messages', (c) => {
    const req = reqOf(pidOf(c), c.req.param('num'))
    const ch = reqChannel(deps.db, req.id)
    if (!ch) return c.json({ messages: [] })
    const before = c.req.query('before') ? Number(c.req.query('before')) : undefined
    return c.json({ messages: listChannelMessages(deps, ch.id, { before, limit: 200 }) })
  })

  r.post('/reqs/:num/messages', async (c) => {
    const req = reqOf(pidOf(c), c.req.param('num'))
    const ch = reqChannel(deps.db, req.id)
    if (!ch) throw new DomainError('INVALID_TRANSITION', '需求尚未开启讨论')
    const body = PostMessageZ.parse(await c.req.json())
    if (!body.body.trim() && !body.quotes.length && !body.attachmentIds.length) throw new DomainError('VALIDATION', '消息为空')
    const { message, events } = postUserMessage(deps, c.get('user').id, ch.id, body)
    deps.bus.publishAll(events)
    return c.json({ message }, 201)
  })

  r.get('/channels/:cid/messages', (c) => {
    const ch = deps.db.select().from(channels).where(eq(channels.id, c.req.param('cid'))).get()
    if (!ch || ch.projectId !== pidOf(c)) throw new DomainError('NOT_FOUND', '频道不存在')
    return c.json({ messages: listChannelMessages(deps, ch.id, { limit: 200 }) })
  })

  r.post('/channels/:cid/messages', async (c) => {
    const ch = deps.db.select().from(channels).where(eq(channels.id, c.req.param('cid'))).get()
    if (!ch || ch.projectId !== pidOf(c)) throw new DomainError('NOT_FOUND', '频道不存在')
    const body = PostMessageZ.parse(await c.req.json())
    const { message, events } = postUserMessage(deps, c.get('user').id, ch.id, body)
    deps.bus.publishAll(events)
    return c.json({ message }, 201)
  })

  r.post('/proposals/:id/accept', async (c) => {
    const p = deps.db.select().from(proposals).where(eq(proposals.id, c.req.param('id'))).get()
    if (!p || mustReq(deps.db, p.reqId).projectId !== pidOf(c)) throw new DomainError('NOT_FOUND', '提案不存在')
    return c.json({ proposal: await acceptProposal(deps, c.get('user').id, p.id) })
  })

  r.post('/proposals/:id/reject', async (c) => {
    const p = deps.db.select().from(proposals).where(eq(proposals.id, c.req.param('id'))).get()
    if (!p || mustReq(deps.db, p.reqId).projectId !== pidOf(c)) throw new DomainError('NOT_FOUND', '提案不存在')
    const body = RejectProposalZ.parse(await c.req.json().catch(() => ({})))
    return c.json({ proposal: rejectProposal(deps, c.get('user').id, p.id, body.reason) })
  })

  r.post('/reqs/:num/signoffs', async (c) => {
    const req = reqOf(pidOf(c), c.req.param('num'))
    const body = SignoffZ.parse(await c.req.json())
    await signoff(deps, c.get('user').id, req.id, body.artifact)
    return c.json({ requirement: toReq(deps.db, mustReq(deps.db, req.id)) })
  })

  r.get('/reqs/:num/export.md', async (c) => {
    const req = reqOf(pidOf(c), c.req.param('num'))
    const artifact = z.enum(['all', 'spec', 'tech', 'ac', 'questions']).parse(c.req.query('artifact') ?? 'all')
    return c.text(toMarkdownJSON(await deps.collab.exportJson(req.docName), artifact))
  })

  /** 协同票据：只读成员与已进入实现的需求发 read 票据 */
  r.post('/collab/ticket', async (c) => {
    const body = z.object({ reqNumber: z.number().int() }).parse(await c.req.json())
    const req = reqOf(pidOf(c), String(body.reqNumber))
    const m = c.get('member')
    const perm = m.perm !== 'readonly' && isEditable(req.status) ? 'write' : 'read'
    const ticket = signJwt({ docName: req.docName, userId: m.userId, projectId: req.projectId, perm }, deps.env.JWT_SECRET, 600)
    return c.json({ ticket, docName: req.docName, perm })
  })

  r.get('/inbox', (c) => {
    const rows = deps.db.select().from(inboxItems).where(and(eq(inboxItems.userId, c.get('user').id), eq(inboxItems.projectId, pidOf(c)))).orderBy(desc(inboxItems.createdAt)).limit(100).all()
    const reqNums = new Map(deps.db.select({ id: requirements.id, n: requirements.number }).from(requirements).where(eq(requirements.projectId, pidOf(c))).all().map((x) => [x.id, x.n]))
    return c.json({ items: rows.map((x) => ({ ...x, reqNumber: x.reqId ? (reqNums.get(x.reqId) ?? null) : null })) })
  })

  r.post('/inbox/:id/done', (c) => {
    deps.db.update(inboxItems).set({ doneAt: deps.clock() }).where(and(eq(inboxItems.id, c.req.param('id')), eq(inboxItems.userId, c.get('user').id), isNull(inboxItems.doneAt))).run()
    const count = inboxCount(deps, c.get('user').id)
    deps.bus.publish({ type: 'inbox.changed', topic: `user:${c.get('user').id}`, count })
    return c.json({ count })
  })

  void requirements
  return r
}
