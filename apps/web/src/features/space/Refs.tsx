import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, FileClock, GitBranch, Plus, Search, X } from 'lucide-react'
import { Button, cn, Modal, Pill } from '@specgate/ui'
import { api } from '../../lib/api'
import { useRealtimeEvent } from '../../lib/realtime'

type Kind = 'kb' | 'spec' | 'repo'
interface Ref { kind: Kind; refId: string; note: string; target: { id: string; name?: string; category?: string; number?: number; title?: string; status?: string; fileCount?: number } }
const KIND: Record<Kind, [string, typeof BookOpen, string]> = {
  kb: ['知识库文档', BookOpen, '规范、接口文档、会议纪要'],
  spec: ['历史规约', FileClock, '相似需求的规则、方案与验收标准'],
  repo: ['代码库', GitBranch, '智能体起草方案时检索的真实代码'],
}

export const useRefs = (pid: string, n: number) => useQuery({ queryKey: ['refs', pid, n], queryFn: () => api<{ refs: Ref[] }>(`/api/projects/${pid}/reqs/${n}/refs`).then((r) => r.refs) })

/** 需求的参考资料：智能体每次运行都会读取 */
export function RefsView({ pid, n, readOnly }: { pid: string; n: number; readOnly: boolean }) {
  const q = useRefs(pid, n)
  const qc = useQueryClient()
  const [adding, setAdding] = useState<Kind | null>(null)
  useRealtimeEvent((e) => { if (e.type === 'refs.changed') void qc.invalidateQueries({ queryKey: ['refs', pid, n] }) }, [pid, n])
  const remove = async (r: Ref) => {
    await api(`/api/projects/${pid}/reqs/${n}/refs/${r.kind}/${r.refId}`, undefined, 'DELETE')
    await qc.invalidateQueries({ queryKey: ['refs', pid, n] })
  }
  return (
    <div className="mt-1">
      <div className="mb-4 text-[12px] leading-relaxed text-tx3">规约很少从零开始：把相关的知识库文档、相似需求的历史规约和涉及的代码库挂在这里。智能体每次处理这条需求都会带上这些资料，技术方案会基于代码库里的真实代码起草。</div>
      {(Object.keys(KIND) as Kind[]).map((k) => {
        const [label, Icon, desc] = KIND[k]
        const list = (q.data ?? []).filter((r) => r.kind === k)
        return (
          <div key={k} className="mb-4">
            <div className="mb-1.5 flex items-center gap-2">
              <Icon size={14} className="text-tx3" />
              <span className="text-[13px] font-semibold">{label}</span>
              <span className="text-[11.5px] text-tx3">{desc}</span>
              <span className="flex-1" />
              {!readOnly && <Button size="sm" variant="ghost" onClick={() => setAdding(k)}><Plus size={12} />添加</Button>}
            </div>
            <div className="overflow-hidden rounded-[10px] border border-line">
              {!list.length && <div className="px-3 py-2.5 text-[12px] text-tx3">未添加</div>}
              {list.map((r) => (
                <div key={r.refId} className="group flex items-center gap-2 border-b border-line2 px-3 py-2 text-[13px] last:border-0">
                  {k === 'kb' && <Link to={`/p/${pid}/kb?doc=${r.refId}`} className="min-w-0 flex-1 truncate hover:underline">{r.target.name}<span className="ml-2 text-[11.5px] text-tx3">{r.target.category}</span></Link>}
                  {k === 'spec' && <Link to={`/p/${pid}/specs?num=${r.target.number}`} className="min-w-0 flex-1 truncate hover:underline"><span className="mr-1.5 font-mono text-[11px] text-tx3">REQ-{r.target.number}</span>{r.target.title}</Link>}
                  {k === 'repo' && <Link to={`/p/${pid}/repos?repo=${r.refId}`} className="min-w-0 flex-1 truncate hover:underline">{r.target.name}<span className="ml-2 text-[11.5px] text-tx3">{r.target.fileCount} 个文件</span></Link>}
                  {r.note && <span className="truncate text-[11.5px] text-tx3">{r.note}</span>}
                  {!readOnly && <button title="移除" onClick={() => remove(r)} className="text-tx3 opacity-0 hover:text-err group-hover:opacity-100"><X size={13} /></button>}
                </div>
              ))}
            </div>
          </div>
        )
      })}
      <RefPicker pid={pid} n={n} kind={adding} onClose={() => setAdding(null)} exclude={(q.data ?? []).map((r) => r.refId)} />
    </div>
  )
}

function RefPicker({ pid, n, kind, onClose, exclude }: { pid: string; n: number; kind: Kind | null; onClose: () => void; exclude: string[] }) {
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const qc = useQueryClient()
  const res = useQuery({
    queryKey: ['ref-pick', pid, kind, q],
    enabled: Boolean(kind),
    queryFn: async (): Promise<{ id: string; title: string; sub: string }[]> => {
      if (kind === 'kb') {
        if (q.trim()) return (await api<{ results: { id: string; name: string; category: string; snippet: string }[] }>(`/api/projects/${pid}/kb?q=${encodeURIComponent(q)}`)).results.map((d) => ({ id: d.id, title: d.name, sub: d.snippet.replace(/[【】]/g, '') }))
        return (await api<{ docs: { id: string; name: string; category: string }[] }>(`/api/projects/${pid}/kb`)).docs.map((d) => ({ id: d.id, title: d.name, sub: d.category }))
      }
      if (kind === 'spec') {
        const specs = (await api<{ specs: { number: number; title: string; statusLabel: string; snippet: string }[] }>(`/api/projects/${pid}/specs?q=${encodeURIComponent(q)}`)).specs.filter((s) => s.number !== n)
        const pool = await api<{ requirements: { id: string; number: number }[] }>(`/api/projects/${pid}/pool`)
        return specs.map((s) => ({ id: pool.requirements.find((r) => r.number === s.number)!.id, title: `REQ-${s.number} ${s.title}`, sub: `${s.statusLabel} · ${s.snippet}` }))
      }
      const repos = (await api<{ repos: { id: string; name: string; description: string; status: string; fileCount: number }[] }>(`/api/projects/${pid}/repos`)).repos
      return repos.filter((r) => !q || r.name.includes(q)).map((r) => ({ id: r.id, title: r.name, sub: `${r.description || '无说明'} · ${r.status === 'ready' ? `${r.fileCount} 个文件` : r.status}` }))
    },
  })
  const add = async (refId: string) => {
    await api(`/api/projects/${pid}/reqs/${n}/refs`, { kind, refId, note })
    await qc.invalidateQueries({ queryKey: ['refs', pid, n] })
    setNote('')
    onClose()
  }
  return (
    <Modal open={Boolean(kind)} onOpenChange={(v) => !v && onClose()} title={`添加${kind ? KIND[kind][0] : ''}`} width={560}>
      <label className="flex h-8 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-tx3">
        <Search size={13} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'repo' ? '按名称筛选' : '搜索标题或正文'} className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
      </label>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="备注（可选）：为什么参考它" className="h-8 rounded-[8px] border border-line bg-panel px-2.5 text-[12.5px] outline-none focus:border-tx3" />
      <div className="scroll max-h-[340px] overflow-auto rounded-lg border border-line">
        {!res.data?.length && <div className="py-8 text-center text-[12.5px] text-tx3">{kind === 'repo' ? '还没有代码库，去「代码库」页登记' : '没有结果'}</div>}
        {res.data?.map((it) => {
          const used = exclude.includes(it.id)
          return (
            <button key={it.id} disabled={used} onClick={() => add(it.id)} className={cn('block w-full border-b border-line2 px-3 py-2 text-left last:border-0 hover:bg-soft', used && 'opacity-50')}>
              <div className="flex items-center gap-2 text-[13px] font-medium">{it.title}{used && <Pill>已添加</Pill>}</div>
              <div className="truncate text-[11.5px] text-tx3">{it.sub}</div>
            </button>
          )
        })}
      </div>
    </Modal>
  )
}
