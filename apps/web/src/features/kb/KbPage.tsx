import { useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, FolderCog, Lock, Plus, Search, Trash2, Upload } from 'lucide-react'
import { Button, cn, Field, Input, Modal, Pill, Spinner, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'
import { fmtSize, fmtTime, PageHeader } from '../common/Page'

interface Doc { id: string; category: string; name: string; mime: string; size: number; status: 'ready' | 'failed'; createdAt: number }
interface Hit { id: string; name: string; category: string; snippet: string }
interface Cat { id: string; name: string; description: string; sort: number; system: boolean; count: number }

export function KbPage() {
  const { pid = '' } = useParams()
  const canWrite = useProject(pid).data?.me.perm !== 'readonly'
  const docs = useQuery({ queryKey: ['kb', pid], queryFn: () => api<{ docs: Doc[] }>(`/api/projects/${pid}/kb`).then((r) => r.docs) })
  const [cat, setCat] = useState('全部')
  const [q, setQ] = useState('')
  const [sp, setSp] = useSearchParams()
  const sel = sp.get('doc')
  const setSel = (id: string | null) => setSp(id ? { doc: id } : {}, { replace: true })
  const [manage, setManage] = useState(false)
  const catsQ = useQuery({ queryKey: ['kb-cats', pid], queryFn: () => api<{ categories: Cat[] }>(`/api/projects/${pid}/kb-categories`).then((r) => r.categories) })
  const isAdmin = useProject(pid).data?.me.perm === 'admin'
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()
  const hits = useQuery({ queryKey: ['kb-search', pid, q], enabled: q.trim().length > 0, queryFn: () => api<{ results: Hit[] }>(`/api/projects/${pid}/kb?q=${encodeURIComponent(q.trim())}`).then((r) => r.results) })
  const cats = [...(catsQ.data ?? []).map((c) => c.name), ...[...new Set((docs.data ?? []).map((d) => d.category))].filter((c) => !catsQ.data?.some((x) => x.name === c))]
  const catInfo = (n: string) => catsQ.data?.find((c) => c.name === n)
  const list = (docs.data ?? []).filter((d) => cat === '全部' || d.category === cat)
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('category', cat === '全部' ? '未分类' : cat)
      for (const f of files) fd.append('file', f)
      const res = await fetch(`/api/projects/${pid}/kb`, { method: 'POST', body: fd, credentials: 'include' })
      if (!res.ok) alert((await res.json()).error?.message ?? '上传失败')
      await Promise.all([qc.invalidateQueries({ queryKey: ['kb', pid] }), qc.invalidateQueries({ queryKey: ['kb-cats', pid] })])
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }
  const remove = async (d: Doc) => {
    if (!confirm(`删除「${d.name}」？`)) return
    await api(`/api/projects/${pid}/kb/${d.id}`, undefined, 'DELETE')
    if (sel === d.id) setSel(null)
    await qc.invalidateQueries({ queryKey: ['kb', pid] })
  }
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="知识库" desc="项目规范、接口文档与历史偏差。智能体讨论时会检索这里的内容并在提案中引用">
        {canWrite && (
          <>
            <Button onClick={() => setNote(true)}><Plus size={13} />新建文本</Button>
            <Button variant="primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? <Spinner size={12} /> : <Upload size={13} />}上传文档</Button>
            <input ref={file} type="file" multiple hidden accept=".md,.txt,.csv,.json,.yaml,.yml,.docx,.pdf,.sql,.xml,.html" onChange={(e) => upload(e.target.files)} />
          </>
        )}
      </PageHeader>
      <div className="grid min-h-0 flex-1 grid-cols-[180px_minmax(300px,380px)_1fr]">
        <div className="border-r border-line2 p-2.5">
          {['全部', ...cats].map((c) => (
            <button key={c} title={catInfo(c)?.description} onClick={() => { setCat(c); setQ('') }} className={cn('flex h-[30px] w-full items-center gap-1 rounded-lg px-2.5 text-[13px] text-tx2 hover:bg-hover', cat === c && !q && 'bg-sel font-medium text-tx')}>
              {c}{catInfo(c)?.system && <Lock size={10} className="text-tx3" />}<span className="ml-auto text-[11.5px] text-tx3">{c === '全部' ? docs.data?.length ?? '' : (docs.data ?? []).filter((d) => d.category === c).length || ''}</span>
            </button>
          ))}
          {isAdmin && <button onClick={() => setManage(true)} className="mt-2 flex h-[28px] w-full items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-tx3 hover:bg-hover hover:text-tx"><FolderCog size={13} />管理分类</button>}
          {cat !== '全部' && catInfo(cat)?.description && <div className="mt-2 px-2.5 text-[11.5px] leading-relaxed text-tx3">{catInfo(cat)!.description}</div>}
        </div>
        <div className="flex min-h-0 flex-col border-r border-line2">
          <label className="m-2.5 flex h-8 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-tx3">
            <Search size={13} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="全文检索，例如：评分阈值" className="w-full bg-transparent text-[12.5px] text-tx outline-none" />
          </label>
          <div className="scroll min-h-0 flex-1 overflow-auto px-2.5 pb-3">
            {q.trim() ? (
              <>
                {hits.isFetching && <div className="py-6 text-center"><Spinner /></div>}
                {!hits.isFetching && !hits.data?.length && <div className="py-10 text-center text-[12.5px] text-tx3">没有匹配的内容</div>}
                {hits.data?.map((h) => (
                  <button key={h.id} onClick={() => setSel(h.id)} className={cn('mb-1 block w-full rounded-lg px-2.5 py-2 text-left hover:bg-hover', sel === h.id && 'bg-sel')}>
                    <div className="flex items-center gap-1.5 text-[13px] font-medium"><FileText size={13} className="text-tx3" />{h.name}<Pill className="ml-auto">{h.category}</Pill></div>
                    <div className="mt-1 text-[12px] leading-relaxed text-tx2" dangerouslySetInnerHTML={{ __html: escapeHl(h.snippet) }} />
                  </button>
                ))}
              </>
            ) : (
              <>
                {!list.length && <div className="py-10 text-center text-[12.5px] text-tx3">{cat === '偏差记录' ? '验收打回时填写的偏差会自动记录在这里' : '还没有文档'}</div>}
                {list.map((d) => (
                  <div key={d.id} onClick={() => setSel(d.id)} className={cn('group mb-px flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-hover', sel === d.id && 'bg-sel')}>
                    <FileText size={15} className="shrink-0 text-tx3" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{d.name}</div>
                      <div className="text-[11.5px] text-tx3">{d.category} · {fmtSize(d.size)} · {fmtTime(d.createdAt)}{d.status === 'failed' && <span className="text-err"> · 无法提取文本</span>}</div>
                    </div>
                    {canWrite && <button title="删除" onClick={(e) => { e.stopPropagation(); void remove(d) }} className="hidden size-6 place-items-center rounded text-tx3 hover:text-err group-hover:grid"><Trash2 size={12} /></button>}
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
        <Preview pid={pid} id={sel} cats={cats} canWrite={canWrite} />
      </div>
      <CategoryManager pid={pid} open={manage} onOpenChange={setManage} cats={catsQ.data ?? []} />
      <NoteDialog pid={pid} open={note} onOpenChange={setNote} cats={cats} defaultCat={cat === '全部' ? '业务规范' : cat} />
    </div>
  )
}

const escapeHl = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/【/g, '<mark class="rounded-sm bg-hl px-0.5 text-tx">').replace(/】/g, '</mark>')

function Preview({ pid, id, cats, canWrite }: { pid: string; id: string | null; cats: string[]; canWrite: boolean }) {
  const q = useQuery({ queryKey: ['kb-doc', pid, id], enabled: Boolean(id), queryFn: () => api<{ doc: Doc & { contentText: string } }>(`/api/projects/${pid}/kb/${id}`).then((r) => r.doc) })
  const qc = useQueryClient()
  const move = async (category: string) => {
    await api(`/api/projects/${pid}/kb/${id}`, { category }, 'PATCH')
    await Promise.all([qc.invalidateQueries({ queryKey: ['kb', pid] }), qc.invalidateQueries({ queryKey: ['kb-doc', pid, id] }), qc.invalidateQueries({ queryKey: ['kb-cats', pid] })])
  }
  if (!id) return <div className="grid place-items-center text-[12.5px] text-tx3">选择左侧文档预览</div>
  if (!q.data) return <div className="grid place-items-center"><Spinner /></div>
  return (
    <div className="flex min-h-0 flex-col">
      <div className="border-b border-line2 px-5 py-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate text-[14px] font-semibold">{q.data.name}</div>
          {canWrite && (
            <select value={q.data.category} onChange={(e) => move(e.target.value)} title="移动到分类" className="h-7 rounded-[7px] border border-line bg-panel px-1.5 text-[12px] outline-none">
              {[...new Set([...cats, q.data.category])].map((c) => <option key={c}>{c}</option>)}
            </select>
          )}
        </div>
        <div className="text-[11.5px] text-tx3">{q.data.category} · {fmtSize(q.data.size)} · {fmtTime(q.data.createdAt)}</div>
      </div>
      <pre className="scroll min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-5 py-4 font-sans text-[13px] leading-relaxed text-tx">{q.data.contentText || '（没有可预览的文本）'}</pre>
    </div>
  )
}

function NoteDialog({ pid, open, onOpenChange, cats, defaultCat }: { pid: string; open: boolean; onOpenChange: (v: boolean) => void; cats: string[]; defaultCat: string }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState(defaultCat)
  const [text, setText] = useState('')
  const qc = useQueryClient()
  const save = async () => {
    await api(`/api/projects/${pid}/kb`, { name: name.endsWith('.md') ? name : `${name}.md`, category, text })
    await qc.invalidateQueries({ queryKey: ['kb', pid] })
    setName('')
    setText('')
    onOpenChange(false)
  }
  return (
    <Modal open={open} onOpenChange={(v) => { if (v) setCategory(defaultCat); onOpenChange(v) }} title="新建文本" width={620} footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" disabled={!name.trim() || !text.trim()} onClick={save}>保存</Button></>}>
      <div className="grid grid-cols-[1fr_160px] gap-3">
        <Field label="标题" required><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="分类">
          <Input list="kb-cats" value={category} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="kb-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <Field label="内容" hint="支持 Markdown"><Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} /></Field>
    </Modal>
  )
}

function CategoryManager({ pid, open, onOpenChange, cats }: { pid: string; open: boolean; onOpenChange: (v: boolean) => void; cats: Cat[] }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState('')
  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    try {
      await fn()
      await Promise.all([qc.invalidateQueries({ queryKey: ['kb-cats', pid] }), qc.invalidateQueries({ queryKey: ['kb', pid] })])
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="管理知识库分类" width={620}>
      <div className="text-[12px] text-tx3">分类帮助成员和智能体定位文档。改名会同步到文档；删除分类时文档移到「未分类」。「偏差记录」由验收打回自动写入，不能删除。</div>
      <div className="overflow-hidden rounded-lg border border-line">
        {cats.map((c, i) => (
          <div key={c.id} className="flex items-center gap-2 border-b border-line2 px-2.5 py-1.5 last:border-0">
            <div className="flex flex-col">
              <button disabled={i === 0} onClick={() => run(() => api(`/api/projects/${pid}/kb-categories/${c.id}`, { name: c.name, sort: cats[i - 1]!.sort - 1 }, 'PUT'))} className="text-[10px] leading-3 text-tx3 hover:text-tx disabled:opacity-30">▲</button>
              <button disabled={i === cats.length - 1} onClick={() => run(() => api(`/api/projects/${pid}/kb-categories/${c.id}`, { name: c.name, sort: cats[i + 1]!.sort + 1 }, 'PUT'))} className="text-[10px] leading-3 text-tx3 hover:text-tx disabled:opacity-30">▼</button>
            </div>
            <input defaultValue={c.name} disabled={c.system} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && run(() => api(`/api/projects/${pid}/kb-categories/${c.id}`, { name: e.target.value.trim() }, 'PUT'))} className="h-7 w-[120px] rounded-md border border-transparent bg-transparent px-1.5 text-[13px] font-medium outline-none hover:border-line focus:border-tx3 disabled:text-tx2" />
            <input defaultValue={c.description} onBlur={(e) => e.target.value !== c.description && run(() => api(`/api/projects/${pid}/kb-categories/${c.id}`, { name: c.name, description: e.target.value }, 'PUT'))} placeholder="用途说明" className="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[12px] text-tx2 outline-none hover:border-line focus:border-tx3" />
            <span className="w-[44px] text-right text-[11.5px] text-tx3">{c.count} 篇</span>
            {c.system ? <Lock size={12} className="mx-1.5 text-tx3" /> : <button title="删除" onClick={() => confirm(`删除分类「${c.name}」？其中 ${c.count} 篇文档会移到「未分类」。`) && run(() => api(`/api/projects/${pid}/kb-categories/${c.id}`, { moveTo: '未分类' }, 'DELETE'))} className="grid size-6 place-items-center rounded text-tx3 hover:text-err"><Trash2 size={12} /></button>}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="新分类名称" className="w-[140px]" />
        <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="用途说明（可选）" />
        <Button variant="primary" disabled={!name.trim()} onClick={() => run(async () => { await api(`/api/projects/${pid}/kb-categories`, { name: name.trim(), description: desc }); setName(''); setDesc('') })}><Plus size={12} />添加</Button>
      </div>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
