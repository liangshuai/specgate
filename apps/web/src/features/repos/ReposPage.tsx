import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, File, Folder, GitBranch, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { Button, cn, Field, Input, Modal, Pill, Spinner, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'
import { fmtTime, PageHeader } from '../common/Page'

interface Repo { id: string; name: string; url: string; branch: string; description: string; status: 'pending' | 'syncing' | 'ready' | 'failed'; commit: string | null; fileCount: number; error: string | null; lastSyncedAt: number | null }
const ST = { pending: ['等待同步', 'gray'], syncing: ['同步中', 'blue'], ready: ['已索引', 'ok'], failed: ['同步失败', 'err'] } as const

/** 代码库：浅克隆并建立代码索引，供智能体起草技术方案时检索真实代码 */
export function ReposPage() {
  const { pid = '' } = useParams()
  const [sp, setSp] = useSearchParams()
  const proj = useProject(pid)
  const isAdmin = proj.data?.me.perm === 'admin'
  const qc = useQueryClient()
  const repos = useQuery({ queryKey: ['repos', pid], queryFn: () => api<{ repos: Repo[] }>(`/api/projects/${pid}/repos`).then((r) => r.repos), refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'syncing' || r.status === 'pending') ? 2000 : false) })
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const sel = sp.get('repo') ?? repos.data?.[0]?.id ?? null
  const repo = repos.data?.find((r) => r.id === sel)
  const sync = async (r: Repo) => {
    await api(`/api/projects/${pid}/repos/${r.id}/sync`, {})
    await qc.invalidateQueries({ queryKey: ['repos', pid] })
  }
  const remove = async (r: Repo) => {
    if (!confirm(`移除代码库 ${r.name}？索引会删除，需求上的关联也会失效。`)) return
    await api(`/api/projects/${pid}/repos/${r.id}`, undefined, 'DELETE')
    setSp({}, { replace: true })
    await qc.invalidateQueries({ queryKey: ['repos', pid] })
  }
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="代码库" desc="登记项目涉及的仓库，平台浅克隆并建立代码索引。需求在「参考」里关联代码库后，James 起草技术方案会检索真实代码">
        {isAdmin && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={13} />登记代码库</Button>}
      </PageHeader>
      <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
        <div className="scroll min-h-0 overflow-auto border-r border-line2 p-2.5">
          {repos.isLoading && <Spinner />}
          {!repos.isLoading && !repos.data?.length && <div className="px-2 py-8 text-center text-[12.5px] text-tx3">还没有代码库{isAdmin ? '，点右上角登记' : ''}</div>}
          {repos.data?.map((r) => (
            <button key={r.id} onClick={() => setSp({ repo: r.id }, { replace: true })} className={cn('mb-1 block w-full rounded-lg px-2.5 py-2 text-left hover:bg-hover', sel === r.id && 'bg-sel')}>
              <div className="flex items-center gap-1.5 text-[13px] font-medium"><GitBranch size={13} className="text-tx3" />{r.name}<Pill tone={ST[r.status][1]} className="ml-auto">{ST[r.status][0]}</Pill></div>
              <div className="truncate pl-5 text-[11.5px] text-tx3">{r.branch}{r.commit ? ` @ ${r.commit}` : ''} · {r.fileCount} 个文件</div>
            </button>
          ))}
        </div>
        {repo ? (
          <div className="flex min-h-0 flex-col">
            <div className="border-b border-line2 px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold">{repo.name}</span>
                <Pill tone={ST[repo.status][1]}>{ST[repo.status][0]}</Pill>
                <span className="flex-1" />
                {proj.data?.me.perm !== 'readonly' && <Button size="sm" disabled={repo.status === 'syncing'} onClick={() => sync(repo)}><RefreshCw size={12} className={cn(repo.status === 'syncing' && 'animate-spin')} />重新同步</Button>}
                {isAdmin && <Button size="sm" variant="ghost" onClick={() => remove(repo)}><Trash2 size={12} /></Button>}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11.5px] text-tx3">{repo.url} · {repo.branch}{repo.lastSyncedAt ? ` · 同步于 ${fmtTime(repo.lastSyncedAt)}` : ''}</div>
              {repo.description && <div className="mt-1 text-[12.5px] text-tx2">{repo.description}</div>}
              {repo.error && <div className="mt-1 rounded-md bg-errbg px-2 py-1 text-[12px] text-err">{repo.error}</div>}
            </div>
            <CodeBrowser pid={pid} repo={repo} q={q} setQ={setQ} />
          </div>
        ) : (
          <div className="grid place-items-center p-10">
            <div className="max-w-[460px] text-center text-[12.5px] leading-relaxed text-tx3">
              <GitBranch size={26} className="mx-auto mb-2" />
              规约要贴合已有系统：登记仓库后，智能体可以用 <code className="rounded bg-chip px-1">search_code</code> / <code className="rounded bg-chip px-1">read_code</code> 查阅代码，技术方案里的影响范围、接口契约会基于真实实现起草。平台只做只读浅克隆，跳过二进制和依赖目录。
            </div>
          </div>
        )}
      </div>
      <AddRepo pid={pid} open={adding} onOpenChange={setAdding} />
    </div>
  )
}

function CodeBrowser({ pid, repo, q, setQ }: { pid: string; repo: Repo; q: string; setQ: (s: string) => void }) {
  const [path, setPath] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const tree = useQuery({ queryKey: ['repo-tree', repo.id, repo.commit], enabled: repo.status === 'ready', queryFn: () => api<{ files: { path: string; size: number }[] }>(`/api/projects/${pid}/repos/${repo.id}/tree`).then((r) => r.files) })
  const hits = useQuery({ queryKey: ['code-search', repo.id, q], enabled: q.trim().length >= 2, queryFn: () => api<{ results: { path: string; snippet: string }[] }>(`/api/projects/${pid}/code-search?repo=${repo.id}&q=${encodeURIComponent(q.trim())}`).then((r) => r.results) })
  const file = useQuery({ queryKey: ['repo-file', repo.id, path], enabled: Boolean(path), queryFn: () => api<{ content: string }>(`/api/projects/${pid}/repos/${repo.id}/file?path=${encodeURIComponent(path!)}`).then((r) => r.content) })
  const nodes = useMemo(() => {
    const dirs = new Map<string, Set<string>>()
    for (const f of tree.data ?? []) {
      const parts = f.path.split('/')
      for (let i = 0; i < parts.length; i++) {
        const parent = parts.slice(0, i).join('/')
        const self = parts.slice(0, i + 1).join('/')
        if (!dirs.has(parent)) dirs.set(parent, new Set())
        dirs.get(parent)!.add(self + (i < parts.length - 1 ? '/' : ''))
      }
    }
    return dirs
  }, [tree.data])
  const render = (dir: string, depth: number): React.ReactNode =>
    [...(nodes.get(dir) ?? [])]
      .sort((a, b) => (a.endsWith('/') === b.endsWith('/') ? a.localeCompare(b) : a.endsWith('/') ? -1 : 1))
      .map((p) => {
        const isDir = p.endsWith('/')
        const key = isDir ? p.slice(0, -1) : p
        const name = key.split('/').pop()
        return (
          <div key={p}>
            <button onClick={() => (isDir ? setOpen((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n }) : setPath(key))} className={cn('flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[12.5px] hover:bg-hover', path === key && 'bg-sel')} style={{ paddingLeft: depth * 12 + 4 }}>
              {isDir ? <ChevronRight size={12} className={cn('shrink-0 text-tx3 transition', open.has(key) && 'rotate-90')} /> : <span className="w-3" />}
              {isDir ? <Folder size={13} className="shrink-0 text-tx3" /> : <File size={13} className="shrink-0 text-tx3" />}
              <span className="truncate">{name}</span>
            </button>
            {isDir && open.has(key) && render(key, depth + 1)}
          </div>
        )
      })
  if (repo.status !== 'ready') return <div className="grid flex-1 place-items-center text-[12.5px] text-tx3">{repo.status === 'failed' ? '同步失败，检查地址、分支和访问权限后重新同步' : <Spinner />}</div>
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
      <div className="flex min-h-0 flex-col border-r border-line2">
        <label className="m-2 flex h-8 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-tx3">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="全文检索代码" className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
        </label>
        <div className="scroll min-h-0 flex-1 overflow-auto px-1.5 pb-3">
          {q.trim().length >= 2 ? (
            <>
              {hits.isFetching && <Spinner />}
              {hits.data?.map((h, i) => (
                <button key={i} onClick={() => setPath(h.path)} className={cn('mb-1 block w-full rounded-md px-2 py-1.5 text-left hover:bg-hover', path === h.path && 'bg-sel')}>
                  <div className="truncate font-mono text-[11.5px] text-tx2">{h.path}</div>
                  <div className="truncate font-mono text-[11px] text-tx3" dangerouslySetInnerHTML={{ __html: h.snippet.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/【/g, '<mark class="bg-hl text-tx">').replace(/】/g, '</mark>') }} />
                </button>
              ))}
              {!hits.isFetching && !hits.data?.length && <div className="py-6 text-center text-[12px] text-tx3">没有匹配</div>}
            </>
          ) : (
            render('', 0)
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-col">
        {path ? (
          <>
            <div className="border-b border-line2 px-4 py-2 font-mono text-[12px] text-tx2">{path}</div>
            <pre className="scroll min-h-0 flex-1 overflow-auto py-2 font-mono text-[12px] leading-[1.65]">
              {(file.data ?? '').split('\n').map((l, i) => {
                const hit = q.trim().length >= 2 && l.includes(q.trim())
                return <div key={i} className={cn('flex', hit && 'bg-hl')}><span className="w-12 shrink-0 select-none pr-3 text-right text-tx3">{i + 1}</span><span className="whitespace-pre pr-4">{l}</span></div>
              })}
            </pre>
          </>
        ) : (
          <div className="grid flex-1 place-items-center text-[12.5px] text-tx3">{tree.data?.length ?? 0} 个已索引文件 · 选择左侧文件查看</div>
        )}
      </div>
    </div>
  )
}

function AddRepo({ pid, open, onOpenChange }: { pid: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [f, setF] = useState({ name: '', url: '', branch: 'main', description: '' })
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const [, setSp] = useSearchParams()
  const save = async () => {
    setErr('')
    try {
      const r = await api<{ repo: Repo }>(`/api/projects/${pid}/repos`, f)
      await qc.invalidateQueries({ queryKey: ['repos', pid] })
      setSp({ repo: r.repo.id }, { replace: true })
      setF({ name: '', url: '', branch: 'main', description: '' })
      onOpenChange(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="登记代码库" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" disabled={!f.name.trim() || !f.url.trim()} onClick={save}>登记并同步</Button></>}>
      <Field label="仓库地址" required hint="https:// 或 ssh://；私有仓库需要服务器已配置访问凭据"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value, name: f.name || (e.target.value.split('/').pop() ?? '').replace(/\.git$/, '') })} placeholder="https://github.com/org/resume-service.git" autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="名称" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="分支"><Input value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} /></Field>
      </div>
      <Field label="说明" hint="这个仓库负责什么，帮助智能体判断要不要查它"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="简历解析与评分服务（Java / Spring Boot）" /></Field>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
