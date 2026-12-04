import type { ArtifactsJSON, ArtifactSummary, ProposalOp } from '@specgate/shared'
import { DomainError } from '@specgate/shared'

export interface ApplyResponse {
  ok: boolean
  duplicate?: boolean
  conflicts: { index: number; op: string; reason: string }[]
  created: { ruleIds: string[]; acIds: string[]; questionIds: string[] }
  summary: ArtifactSummary
}

export interface SnapshotResponse {
  state: string
  summary: ArtifactSummary
  markdown: string
  artifacts: ArtifactsJSON
}

export interface CollabClient {
  init(docName: string, body: { reqId: string; title: string; background?: string }): Promise<{ created: boolean; summary: ArtifactSummary }>
  apply(docName: string, ops: ProposalOp[], origin: string): Promise<ApplyResponse>
  exportJson(docName: string): Promise<ArtifactsJSON>
  snapshot(docName: string): Promise<SnapshotResponse>
  kick(userId: string, projectId: string): Promise<void>
  restore(docName: string, state: string, origin: string): Promise<{ summary: ArtifactSummary }>
}

export function httpCollabClient(baseUrl: string, token: string): CollabClient {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (path: string, body?: unknown, allow409 = false): Promise<any> => {
    let res: Response
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      })
    } catch (e) {
      throw new DomainError('COLLAB_UNAVAILABLE', `协同服务不可用：${String(e)}`)
    }
    if (res.status === 409 && allow409) return res.json()
    if (!res.ok) throw new DomainError('COLLAB_UNAVAILABLE', `协同服务返回 ${res.status}`)
    return res.json()
  }
  return {
    init: (d, b) => call(`/internal/docs/${d}/init`, b),
    apply: (d, ops, origin) => call(`/internal/docs/${d}/apply`, { ops, origin }, true),
    exportJson: (d) => call(`/internal/docs/${d}/export?format=json`),
    snapshot: (d) => call(`/internal/docs/${d}/snapshot`, {}),
    restore: (d, state, origin) => call(`/internal/docs/${d}/restore`, { state, origin }),
    kick: async (userId, projectId) => {
      await call('/internal/kick', { userId, projectId }).catch(() => {})
    },
  }
}
