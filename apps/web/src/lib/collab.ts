import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { IndexeddbPersistence } from 'y-indexeddb'
import { readArtifacts } from '@specgate/collab-core'
import type { ArtifactsJSON } from '@specgate/shared'
import { api } from './api'

export interface ReqDoc {
  doc: Y.Doc
  provider: WebsocketProvider | null
  synced: boolean
  readOnly: boolean
  status: 'connecting' | 'connected' | 'disconnected'
}

const COLORS = ['#3D7BF7', '#12A37F', '#E5484D', '#E0662E', '#0E7490', '#7C5C3B']

/** 需求产物的 Y.Doc：IndexedDB 本地缓存 + 协同票据 + y-websocket；每 5 分钟刷新票据 */
export function useReqDoc(projectId: string, reqNumber: number, docName: string | undefined, user: { id: string; name: string } | null): ReqDoc {
  const doc = useMemo(() => new Y.Doc(), [docName])
  const [provider, setProvider] = useState<WebsocketProvider | null>(null)
  const [synced, setSynced] = useState(false)
  const [readOnly, setReadOnly] = useState(true)
  const [status, setStatus] = useState<ReqDoc['status']>('connecting')

  useEffect(() => {
    if (!docName) return
    let cancelled = false
    const idb = new IndexeddbPersistence(docName, doc)
    let p: WebsocketProvider | null = null
    let refresh: number | undefined
    const getTicket = () => api<{ ticket: string; perm: 'read' | 'write' }>(`/api/projects/${projectId}/collab/ticket`, { reqNumber })
    getTicket().then(({ ticket, perm }) => {
      if (cancelled) return
      setReadOnly(perm !== 'write')
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`
      p = new WebsocketProvider(url, docName, doc, { params: { ticket } })
      p.on('sync', (s: boolean) => setSynced(s))
      p.on('status', (e: { status: ReqDoc['status'] }) => setStatus(e.status))
      if (user) p.awareness.setLocalStateField('user', { id: user.id, name: user.name, color: COLORS[user.id.charCodeAt(user.id.length - 1) % COLORS.length] })
      setProvider(p)
      refresh = window.setInterval(() => {
        getTicket()
          .then(({ ticket: t }) => {
            if (p) p.params = { ticket: t }
          })
          .catch(() => {})
      }, 5 * 60_000)
    })
    return () => {
      cancelled = true
      window.clearInterval(refresh)
      p?.destroy()
      void idb.destroy()
      setProvider(null)
      setSynced(false)
    }
  }, [doc, docName, projectId, reqNumber, user?.id])

  useEffect(() => () => doc.destroy(), [doc])
  return { doc, provider, synced, readOnly, status }
}

/** 订阅整个文档的 JSON 视图（文档很小，直接全量重算即可） */
export function useArtifacts(doc: Y.Doc): ArtifactsJSON {
  const store = useMemo(() => {
    let cache = readArtifacts(doc)
    return {
      subscribe: (cb: () => void) => {
        const h = () => {
          cache = readArtifacts(doc)
          cb()
        }
        doc.on('update', h)
        return () => doc.off('update', h)
      },
      get: () => cache,
    }
  }, [doc])
  return useSyncExternalStore(store.subscribe, store.get)
}

/** 正在编辑每个条目的其他用户（来自 awareness） */
export function useFocusMap(provider: WebsocketProvider | null): Map<string, { name: string; color: string }[]> {
  const [map, setMap] = useState(new Map<string, { name: string; color: string }[]>())
  useEffect(() => {
    if (!provider) return
    const aw = provider.awareness
    const h = () => {
      const m = new Map<string, { name: string; color: string }[]>()
      aw.getStates().forEach((s, clientId) => {
        if (clientId === aw.clientID) return
        const f = s.focus as string | undefined
        const u = s.user as { name: string; color: string } | undefined
        if (f && u) m.set(f, [...(m.get(f) ?? []), u])
      })
      setMap(m)
    }
    aw.on('change', h)
    return () => aw.off('change', h)
  }, [provider])
  return map
}
