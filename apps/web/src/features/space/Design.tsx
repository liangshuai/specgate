import { useRef, useState } from 'react'
import * as Y from 'yjs'
import { Check, Columns2, ExternalLink, ImagePlus, Link2, MapPin, Maximize, Plus, Trash2, X } from 'lucide-react'
import { designs, newDesign, newDesignVersion, newPin } from '@specgate/collab-core'
import type { DesignJSON, DesignKind, DesignStatus } from '@specgate/shared'
import { Button, cn, Pill, Spinner } from '@specgate/ui'
import { CollabEditor } from './CollabEditor'
import { moveItem, type PaneProps } from './Artifacts'

const KIND: Record<DesignKind, string> = { flow: '流程图', wireframe: '线框图', visual: '视觉稿', prototype: '交互原型' }
const STATUS: Record<DesignStatus, [string, 'gray' | 'blue' | 'ok']> = { draft: ['草稿', 'gray'], review: ['评审中', 'blue'], final: ['已定稿', 'ok'] }
const img = (pid: string, attId: string) => `/api/projects/${pid}/uploads/${attId}`

const mapOf = (doc: Y.Doc, id: string) => designs(doc).toArray().find((m) => m.get('id') === id)

/** 设计稿：线框 / 视觉稿版本管理、图上标注、关联规则、定稿与签核 */
export function DesignView(props: PaneProps) {
  const { doc, a, readOnly } = props
  const [kind, setKind] = useState<DesignKind>('visual')
  const add = () => {
    const m = newDesign({ title: '', kind })
    designs(doc).push([m])
  }
  return (
    <>
      <div className="mb-3 mt-1 text-[12px] leading-relaxed text-tx3">
        上传线框图、视觉稿或贴 Figma / 原型链接。每次上传是一个新版本，评审意见直接标在图上；全部标注解决后由设计签核人定稿。设计稿会和规约一起交给编码智能体。
      </div>
      {a.designs.map((d, i) => <DesignCard key={d.id} d={d} index={i} {...props} />)}
      {!a.designs.length && <div className="rounded-lg border border-dashed border-frame px-3 py-6 text-center text-[12.5px] text-tx3">还没有设计稿</div>}
      {!readOnly && (
        <div className="mt-3 flex items-center gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value as DesignKind)} className="h-7 rounded-[7px] border border-line bg-panel px-2 text-[12.5px] outline-none">
            {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <Button size="sm" onClick={add}><Plus size={12} />添加设计稿</Button>
        </div>
      )}
    </>
  )
}

function DesignCard({ d, index, pid, doc, a, provider, readOnly, userName, signable, onQuote, onSelection, flashId, toast }: PaneProps & { d: DesignJSON; index: number }) {
  const m = mapOf(doc, d.id)
  const [ver, setVer] = useState<string | null>(null)
  const [pinMode, setPinMode] = useState(false)
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null)
  const [pinText, setPinText] = useState('')
  const [compare, setCompare] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [linking, setLinking] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const label = `D${d.no ?? '?'}`
  const cur = d.versions.find((v) => v.id === ver) ?? d.versions.at(-1)
  const curIdx = cur ? d.versions.indexOf(cur) : -1
  const prev = curIdx > 0 ? d.versions[curIdx - 1] : undefined
  const pins = d.pins.filter((p) => p.versionId === cur?.id)
  const open = d.pins.filter((p) => !p.resolved).length
  const canFinal = signable.includes('design')
  const ruleNo = new Map(a.spec.rules.map((r) => [r.id, `R${r.no ?? '?'}`]))

  const upload = async (f: File) => {
    if (!f.type.startsWith('image/')) return toast('请选择图片文件（PNG / JPG / WebP / GIF）')
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', f)
      const res = await fetch(`/api/projects/${pid}/uploads`, { method: 'POST', body: fd, credentials: 'include' })
      const j = await res.json()
      if (!res.ok) return toast(j.error?.message ?? '上传失败')
      const dims = await new Promise<{ w: number; h: number }>((ok) => {
        const im = new Image()
        im.onload = () => ok({ w: im.naturalWidth, h: im.naturalHeight })
        im.onerror = () => ok({ w: 0, h: 0 })
        im.src = URL.createObjectURL(f)
      })
      const v = newDesignVersion({ attId: j.attachment.id, name: f.name, by: userName, ...dims })
      doc.transact(() => {
        ;(m!.get('versions') as Y.Array<Y.Map<unknown>>).push([v])
        if (d.status === 'final') m!.set('status', 'review')
      }, 'local')
      setVer(null)
    } finally {
      setUploading(false)
      if (file.current) file.current.value = ''
    }
  }

  const addPin = () => {
    if (!draft || !cur || !pinText.trim()) return
    const no = Math.max(0, ...d.pins.map((p) => p.no)) + 1
    ;(m!.get('pins') as Y.Array<Y.Map<unknown>>).push([newPin({ no, versionId: cur.id, x: draft.x, y: draft.y, text: pinText.trim(), by: userName })])
    setDraft(null)
    setPinText('')
  }
  const pinMap = (id: string) => (m!.get('pins') as Y.Array<Y.Map<unknown>>).toArray().find((p) => p.get('id') === id)
  const setStatus = (s: DesignStatus) => {
    if (s === 'final' && open) return toast(`还有 ${open} 个未解决的标注`)
    if (s === 'final' && !d.versions.length && !d.link) return toast('还没有上传设计稿')
    m!.set('status', s)
  }
  const toggleRule = (rid: string) => {
    const ids = m!.get('ruleIds') as Y.Array<string>
    const i = ids.toArray().indexOf(rid)
    if (i >= 0) ids.delete(i, 1)
    else ids.push([rid])
  }

  const onImgClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinMode || readOnly) return
    const r = e.currentTarget.getBoundingClientRect()
    setDraft({ x: Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, y: Math.round(((e.clientY - r.top) / r.height) * 1000) / 10 })
  }

  if (!m) return null
  const Stage = ({ big }: { big?: boolean }) =>
    cur ? (
      <div className={cn('relative select-none', pinMode && !readOnly && 'cursor-crosshair')} onClick={onImgClick}>
        <img src={img(pid, cur.attId)} alt={cur.name} draggable={false} className={cn('block w-full rounded-md border border-line bg-soft', big ? 'max-h-none' : 'max-h-[460px] object-contain object-top')} />
        {pins.map((p) => (
          <span key={p.id} title={p.text} className={cn('absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-[10px] font-bold text-white shadow ring-2 ring-white', p.resolved ? 'bg-tx3' : 'bg-err')} style={{ left: `${p.x}%`, top: `${p.y}%` }}>{p.no}</span>
        ))}
        {draft && <span className="absolute size-5 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-blue ring-2 ring-white" style={{ left: `${draft.x}%`, top: `${draft.y}%` }} />}
      </div>
    ) : null

  return (
    <div data-block={d.id} data-label={label} className={cn('@container mb-4 rounded-[10px] border border-line', flashId === d.id && 'flash')}>
      <div className="flex items-center gap-2 border-b border-line2 px-3 py-2">
        <span className="rounded-[5px] bg-chip px-1.5 font-mono text-[11px] font-semibold leading-5">{label}</span>
        <div className="min-w-0 flex-1">
          <CollabEditor ytext={m.get('title') as Y.Text} provider={provider} focusKey={`design:${d.id}:title`} readOnly={readOnly} singleLine placeholder="设计稿名称，例如：简历列表页" className="font-medium" />
        </div>
        <select disabled={readOnly} value={d.kind} onChange={(e) => m.set('kind', e.target.value)} className="h-6 rounded-[6px] bg-chip px-1.5 text-[11.5px] outline-none">
          {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select
          disabled={readOnly}
          value={d.status}
          onChange={(e) => setStatus(e.target.value as DesignStatus)}
          className={cn('h-6 rounded-[6px] px-1.5 text-[11.5px] font-medium outline-none', d.status === 'final' ? 'bg-okbg text-ok' : d.status === 'review' ? 'bg-bluebg text-blue' : 'bg-chip text-tx2')}
        >
          {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k} disabled={k === 'final' && !canFinal}>{l}</option>)}
        </select>
        <span className="flex gap-px">
          {!readOnly && index > 0 && <button title="上移" onClick={() => moveItem(designs(doc), d.id, index - 1)} className="grid size-6 place-items-center rounded text-tx3 hover:bg-sel">↑</button>}
          {!readOnly && <button title="删除设计稿" onClick={() => confirm('删除这份设计稿及所有版本和标注？') && designs(doc).delete(designs(doc).toArray().indexOf(m), 1)} className="grid size-6 place-items-center rounded text-tx3 hover:bg-sel hover:text-err"><Trash2 size={13} /></button>}
        </span>
      </div>

      <div className="grid gap-3 p-3 @[640px]:grid-cols-[1fr_230px]">
        <div className="min-w-0">
          {d.versions.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {d.versions.map((v, i) => (
                <button key={v.id} onClick={() => setVer(v.id)} title={`${v.name} · ${v.by}`} className={cn('h-6 rounded-[6px] px-2 text-[11.5px]', cur?.id === v.id ? 'bg-inv text-invtx' : 'bg-chip text-tx2 hover:text-tx')}>v{i + 1}</button>
              ))}
              <span className="ml-1 truncate text-[11px] text-tx3">{cur?.name} · {cur?.by}{cur?.w ? ` · ${cur.w}×${cur.h}` : ''}</span>
              <span className="flex-1" />
              {prev && <button onClick={() => setCompare((c) => !c)} className={cn('flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px]', compare ? 'bg-sel text-tx' : 'text-tx2 hover:bg-sel')}><Columns2 size={12} />对比上一版</button>}
              <button onClick={() => setZoom(true)} className="flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] text-tx2 hover:bg-sel"><Maximize size={12} />放大</button>
              {!readOnly && <button onClick={() => { setPinMode((p) => !p); setDraft(null) }} className={cn('flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px]', pinMode ? 'bg-err text-white' : 'text-tx2 hover:bg-sel')}><MapPin size={12} />{pinMode ? '点击图片添加标注' : '标注'}</button>}
            </div>
          )}
          {compare && prev ? (
            <div className="grid grid-cols-2 gap-2">
              <div><div className="mb-1 text-[11px] text-tx3">v{curIdx}（上一版）</div><img src={img(pid, prev.attId)} alt="" className="w-full rounded-md border border-line" /></div>
              <div><div className="mb-1 text-[11px] text-tx3">v{curIdx + 1}</div><Stage /></div>
            </div>
          ) : (
            <Stage />
          )}
          {!d.versions.length && (
            <div className="grid h-[150px] place-items-center rounded-lg border border-dashed border-frame text-[12px] text-tx3">
              {d.link ? '已关联外部链接，可以上传截图作为版本便于标注' : '上传图片或贴设计工具链接'}
            </div>
          )}
          {draft && (
            <div className="mt-2 flex gap-1.5">
              <input autoFocus value={pinText} onChange={(e) => setPinText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPin()} placeholder="这个位置的问题或修改意见" className="h-7 flex-1 rounded-md border border-line bg-panel px-2 text-[12.5px] outline-none focus:border-tx3" />
              <Button size="sm" variant="primary" onClick={addPin}>添加</Button>
              <Button size="sm" onClick={() => setDraft(null)}>取消</Button>
            </div>
          )}
          {!readOnly && (
            <div className="mt-2 flex items-center gap-1.5">
              <Button size="sm" disabled={uploading} onClick={() => file.current?.click()}>{uploading ? <Spinner size={12} /> : <ImagePlus size={12} />}{d.versions.length ? '上传新版本' : '上传设计稿'}</Button>
              <input ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {linking ? (
                <input autoFocus defaultValue={d.link} onBlur={(e) => { m.set('link', e.target.value.trim()); setLinking(false) }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder="https://www.figma.com/file/…" className="h-7 flex-1 rounded-md border border-line bg-panel px-2 text-[12px] outline-none focus:border-tx3" />
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setLinking(true)}><Link2 size={12} />{d.link ? '修改链接' : '设计工具链接'}</Button>
              )}
            </div>
          )}
          {d.link && !linking && (
            <a href={d.link} target="_blank" rel="noreferrer" className="mt-1.5 flex items-center gap-1 truncate text-[12px] text-blue hover:underline"><ExternalLink size={12} />{d.link}</a>
          )}
        </div>

        <div className="min-w-0 border-t border-line2 pt-3 @[640px]:border-l @[640px]:border-t-0 @[640px]:pl-3 @[640px]:pt-0">
          <div className="mb-1 text-[11.5px] font-medium text-tx3">对应规则</div>
          <div className="mb-3 flex flex-wrap gap-1">
            {a.spec.rules.map((r) => {
              const on = d.ruleIds.includes(r.id)
              if (readOnly && !on) return null
              return <button key={r.id} disabled={readOnly} title={r.text} onClick={() => toggleRule(r.id)} className={cn('rounded-[5px] border px-1.5 font-mono text-[11px]', on ? 'border-tx bg-inv text-invtx' : 'border-line text-tx3 hover:border-tx3')}>{ruleNo.get(r.id)}</button>
            })}
            {!a.spec.rules.length && <span className="text-[11.5px] text-tx3">暂无规则</span>}
          </div>
          <div className="mb-1 flex items-center text-[11.5px] font-medium text-tx3">标注<span className="ml-1">{open ? `· ${open} 未解决` : ''}</span></div>
          <div className="mb-3 max-h-[200px] space-y-1 overflow-auto">
            {!d.pins.length && <div className="text-[11.5px] text-tx3">点「标注」在图上加评审意见</div>}
            {d.pins.map((p) => (
              <div key={p.id} className={cn('group/pin flex items-start gap-1.5 rounded-md px-1 py-0.5 text-[12px] hover:bg-soft', p.resolved && 'text-tx3 line-through')}>
                <span className={cn('mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white', p.resolved ? 'bg-tx3' : 'bg-err')}>{p.no}</span>
                <button className="min-w-0 flex-1 text-left" onClick={() => setVer(p.versionId)} title={`${p.by} · v${d.versions.findIndex((v) => v.id === p.versionId) + 1}`}>{p.text}</button>
                <span className="hidden gap-px group-hover/pin:flex">
                  <button title="引用到讨论" onClick={() => onQuote(`#${label}`, `标注 ${p.no}：${p.text}`)} className="text-tx3 hover:text-tx">“</button>
                  {!readOnly && <button title={p.resolved ? '重新打开' : '标记已解决'} onClick={() => pinMap(p.id)?.set('resolved', !p.resolved)} className="text-tx3 hover:text-ok"><Check size={12} /></button>}
                  {!readOnly && <button title="删除" onClick={() => { const arr = m.get('pins') as Y.Array<Y.Map<unknown>>; arr.delete(arr.toArray().findIndex((x) => x.get('id') === p.id), 1) }} className="text-tx3 hover:text-err"><X size={12} /></button>}
                </span>
              </div>
            ))}
          </div>
          <div className="mb-1 text-[11.5px] font-medium text-tx3">设计说明</div>
          <CollabEditor ytext={m.get('notes') as Y.Text} provider={provider} focusKey={`design:${d.id}:notes`} readOnly={readOnly} rich placeholder="交互细节、状态（空态 / 加载 / 错误）、适配说明" className="text-[12.5px]" onSelection={(s) => onSelection(`#${label}`, s)} />
          <div className="mt-2"><Pill tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Pill></div>
        </div>
      </div>

      {zoom && cur && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/80" onClick={() => setZoom(false)}>
          <div className="flex items-center gap-3 px-5 py-3 text-[13px] text-white">
            <b>{label} {d.title}</b><span className="text-white/60">v{curIdx + 1} · {cur.name}</span>
            <span className="flex-1" /><button onClick={() => setZoom(false)}><X size={18} /></button>
          </div>
          <div className="scroll min-h-0 flex-1 overflow-auto px-10 pb-10" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto max-w-[1400px]"><Stage big /></div>
          </div>
        </div>
      )}
    </div>
  )
}
