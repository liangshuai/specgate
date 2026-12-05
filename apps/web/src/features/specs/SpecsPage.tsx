import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, Lock, Search } from 'lucide-react'
import { Button, cn, Pill, Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { PageHeader } from '../common/Page'
import { Markdown } from '../space/CollabEditor'

interface SpecRow { number: number; title: string; status: string; statusLabel: string; level: string; feature: { name: string; number: number } | null; versions: number; latestVersion: number; frozen: boolean; updatedAt: number; snippet: string }

/** 历史规约：所有需求的规约版本，可检索、对照，作为新需求的参考 */
export function SpecsPage() {
  const { pid = '' } = useParams()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'all' | 'done' | 'frozen'>('all')
  const list = useQuery({ queryKey: ['specs', pid, q], queryFn: () => api<{ specs: SpecRow[] }>(`/api/projects/${pid}/specs?q=${encodeURIComponent(q)}`).then((r) => r.specs) })
  const num = Number(sp.get('num') ?? 0) || list.data?.[0]?.number || 0
  const rows = (list.data ?? []).filter((r) => status === 'all' || (status === 'done' ? r.status === 'done' : r.frozen))
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="历史规约" desc="每个需求的规约都按版本保存。新需求可以在「参考」里挂上相似需求的规约，智能体起草时会参照" />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,400px)_1fr]">
        <div className="flex min-h-0 flex-col border-r border-line2">
          <div className="flex items-center gap-1.5 p-2.5">
            <label className="flex h-8 flex-1 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-tx3">
              <Search size={13} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索标题或规约正文" className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
            </label>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-8 rounded-[8px] border border-line bg-panel px-1.5 text-[12px] outline-none">
              <option value="all">全部</option><option value="frozen">已交付</option><option value="done">已完成</option>
            </select>
          </div>
          <div className="scroll min-h-0 flex-1 overflow-auto px-2.5 pb-3">
            {list.isLoading && <div className="py-6 text-center"><Spinner /></div>}
            {!list.isLoading && !rows.length && <div className="py-10 text-center text-[12.5px] text-tx3">没有规约。需求开启讨论后会生成第一个版本</div>}
            {rows.map((r) => (
              <button key={r.number} onClick={() => setSp({ num: String(r.number) }, { replace: true })} className={cn('mb-px block w-full rounded-lg px-2.5 py-2 text-left hover:bg-hover', num === r.number && 'bg-sel')}>
                <div className="flex items-center gap-1.5 text-[13px] font-medium">
                  <span className="font-mono text-[11px] font-normal text-tx3">REQ-{r.number}</span><span className="truncate">{r.title}</span>
                  {r.frozen && <Lock size={11} className="shrink-0 text-tx3" />}
                </div>
                <div className="truncate text-[11.5px] text-tx3">{r.statusLabel} · {r.level} · v{r.latestVersion}{r.feature ? ` · F${r.feature.number} ${r.feature.name}` : ''}</div>
                {q && r.snippet && <div className="mt-0.5 truncate text-[11.5px] text-tx2">{r.snippet}</div>}
              </button>
            ))}
          </div>
        </div>
        {num ? <SpecViewer pid={pid} num={num} row={rows.find((r) => r.number === num)} /> : <div className="grid place-items-center text-tx3">选择左侧规约</div>}
      </div>
    </div>
  )
}

function SpecViewer({ pid, num, row }: { pid: string; num: number; row?: SpecRow }) {
  const [v, setV] = useState<number | null>(null)
  const [cur, setCur] = useState(num)
  if (cur !== num) {
    setCur(num)
    setV(null)
  }
  const vers = useQuery({ queryKey: ['versions', pid, num], queryFn: () => api<{ versions: { versionNo: number; reason: string; createdAt: number }[] }>(`/api/projects/${pid}/reqs/${num}/versions`).then((r) => r.versions) })
  const doc = useQuery({ queryKey: ['spec', pid, num, v], queryFn: () => api<{ title: string; versionNo: number; markdown: string }>(`/api/projects/${pid}/specs/${num}${v ? `?v=${v}` : ''}`) })
  const label = (r: string) => (r === 'handoff' ? '交付' : r.startsWith('restore') ? '回滚' : r.startsWith('signoff') ? '签核' : r.startsWith('proposal') ? '采纳提案' : r === 'init' ? '开启' : r)
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line2 px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">REQ-{num} {doc.data?.title ?? row?.title}</div>
          <div className="text-[11.5px] text-tx3">{row?.statusLabel}{row?.frozen ? ' · 已交付的版本不可修改' : ''}</div>
        </div>
        <select value={v ?? ''} onChange={(e) => setV(e.target.value ? Number(e.target.value) : null)} className="h-7 rounded-[7px] border border-line bg-panel px-2 text-[12px] outline-none">
          <option value="">最新版本</option>
          {vers.data?.map((x) => <option key={x.versionNo} value={x.versionNo}>v{x.versionNo} · {label(x.reason)} · {new Date(x.createdAt).toLocaleDateString('zh-CN')}</option>)}
        </select>
        <Button size="sm" onClick={() => doc.data && navigator.clipboard.writeText(doc.data.markdown)}><Copy size={12} />复制</Button>
        <Link to={`/p/${pid}/r/${num}`}><Button size="sm" variant="ghost"><ExternalLink size={12} />需求空间</Button></Link>
      </div>
      <div className="scroll min-h-0 flex-1 overflow-auto px-8 py-5">
        {doc.isLoading ? <Spinner /> : doc.error ? <div className="text-tx3">{(doc.error as Error).message}</div> : <div className="mx-auto max-w-[820px]"><Pill className="mb-2">v{doc.data?.versionNo}</Pill><Markdown text={doc.data?.markdown ?? ''} className="md-doc text-[13.5px] leading-[1.8]" /></div>}
      </div>
    </div>
  )
}
