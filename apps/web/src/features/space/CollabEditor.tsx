import { useEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import type { WebsocketProvider } from 'y-websocket'
import { EditorState, Compartment, type Extension } from '@codemirror/state'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import * as YM from 'yjs'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { Bold, Code, Eye, Link2, List, ListOrdered, Pencil, Quote, Table } from 'lucide-react'
import { cn } from '@specgate/ui'

const hl = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '600', color: 'var(--tx)' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', color: 'var(--blue)' },
  { tag: tags.link, color: 'var(--blue)' },
  { tag: tags.url, color: 'var(--tx3)' },
  { tag: [tags.processingInstruction, tags.meta], color: 'var(--tx3)' },
  { tag: tags.quote, color: 'var(--tx2)' },
])

const theme = EditorView.theme({
  '&': { fontSize: '13.5px', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { padding: '2px 0', fontFamily: 'inherit', lineHeight: '1.75', caretColor: 'var(--tx)' },
  '.cm-line': { padding: '0 4px' },
  '.cm-placeholder': { color: 'var(--tx3)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--hl) !important' },
  '.cm-ySelectionInfo': { fontSize: '10px', fontFamily: 'inherit', padding: '1px 4px', borderRadius: '3px', opacity: 1, top: '-1.3em' },
  '.cm-ySelectionCaret': { borderLeftWidth: '2px' },
})

export interface EditorSelection {
  text: string
  rect: DOMRect
}

/**
 * 基于 CodeMirror 6 + y-codemirror.next 的协同编辑器：
 * 远端光标与姓名、协同撤销、Markdown 高亮与工具栏、预览切换、自动高度。
 */
export function CollabEditor({
  ytext,
  provider,
  focusKey,
  readOnly,
  placeholder,
  singleLine,
  rich,
  className,
  onSelection,
}: {
  ytext: Y.Text | undefined
  provider: WebsocketProvider | null
  focusKey: string
  readOnly: boolean
  placeholder?: string
  singleLine?: boolean
  /** 富文本字段：显示 Markdown 工具栏与预览切换 */
  rich?: boolean
  className?: string
  onSelection?: (s: EditorSelection | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const ro = useRef(new Compartment())
  const [focused, setFocused] = useState(false)
  const [preview, setPreview] = useState(false)
  const selCb = useRef(onSelection)
  selCb.current = onSelection

  useEffect(() => {
    if (!host.current || !ytext || preview) return
    const undo = new YM.UndoManager(ytext)
    const exts: Extension[] = [
      history(),
      keymap.of([...yUndoManagerKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab, ...mdKeymap]),
      EditorView.lineWrapping,
      theme,
      ro.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
      yCollab(ytext, provider?.awareness ?? null, { undoManager: undo }),
      EditorView.updateListener.of((u) => {
        if (u.focusChanged) {
          setFocused(u.view.hasFocus)
          provider?.awareness.setLocalStateField('focus', u.view.hasFocus ? focusKey : null)
        }
        if (u.selectionSet || u.focusChanged) {
          const r = u.state.selection.main
          const text = u.state.sliceDoc(r.from, r.to).trim()
          if (text.length >= 2 && u.view.hasFocus) {
            const a = u.view.coordsAtPos(r.from)
            const b = u.view.coordsAtPos(r.to)
            if (a && b) selCb.current?.({ text, rect: new DOMRect(Math.min(a.left, b.left), a.top, Math.abs(b.right - a.left), b.bottom - a.top) })
          } else selCb.current?.(null)
        }
      }),
    ]
    if (placeholder) exts.push(cmPlaceholder(placeholder))
    if (rich) exts.push(markdown(), syntaxHighlighting(hl))
    if (singleLine) exts.push(EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > 1 ? [] : tr)))
    const v = new EditorView({ parent: host.current, state: EditorState.create({ doc: ytext.toString(), extensions: exts }) })
    view.current = v
    return () => {
      v.destroy()
      undo.destroy()
      view.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ytext, provider, focusKey, preview, rich, singleLine])

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) })
  }, [readOnly])

  const wrap = (before: string, after = before, ph = '文本') => {
    const v = view.current
    if (!v) return
    const r = v.state.selection.main
    const sel = v.state.sliceDoc(r.from, r.to) || ph
    v.dispatch({ changes: { from: r.from, to: r.to, insert: before + sel + after }, selection: { anchor: r.from + before.length, head: r.from + before.length + sel.length } })
    v.focus()
  }
  const linePrefix = (p: (i: number) => string) => {
    const v = view.current
    if (!v) return
    const r = v.state.selection.main
    const from = v.state.doc.lineAt(r.from).number
    const to = v.state.doc.lineAt(r.to).number
    const changes = []
    for (let n = from; n <= to; n++) changes.push({ from: v.state.doc.line(n).from, insert: p(n - from) })
    v.dispatch({ changes })
    v.focus()
  }
  const insert = (text: string) => {
    const v = view.current
    if (!v) return
    const r = v.state.selection.main
    v.dispatch({ changes: { from: r.to, insert: text }, selection: { anchor: r.to + text.length } })
    v.focus()
  }

  const tool = 'grid size-6 place-items-center rounded-[5px] text-tx3 hover:bg-sel hover:text-tx'
  const showBar = rich && !readOnly && (focused || preview)
  return (
    <div className={cn('group/ed relative -mx-1 rounded-[6px] transition', !readOnly && !preview && 'hover:bg-soft', focused && 'bg-soft shadow-[0_0_0_1px_var(--line)]', className)}>
      {rich && (
        <div className={cn('absolute -top-7 right-0 z-10 flex items-center gap-px rounded-[7px] border border-line bg-panel p-0.5 shadow-sm transition', showBar ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover/ed:pointer-events-auto group-hover/ed:opacity-100')}>
          {!readOnly && !preview && (
            <>
              <button title="加粗 ⌘B" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap('**')}><Bold size={12} /></button>
              <button title="行内代码" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap('`')}><Code size={12} /></button>
              <button title="链接" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap('[', '](https://)', '链接文字')}><Link2 size={12} /></button>
              <button title="无序列表" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => linePrefix(() => '- ')}><List size={12} /></button>
              <button title="有序列表" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => linePrefix((i) => `${i + 1}. `)}><ListOrdered size={12} /></button>
              <button title="引用" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => linePrefix(() => '> ')}><Quote size={12} /></button>
              <button title="插入表格" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => insert('\n| 字段 | 类型 | 说明 |\n| --- | --- | --- |\n|  |  |  |\n')}><Table size={12} /></button>
              <span className="mx-0.5 h-3.5 w-px bg-line" />
            </>
          )}
          <button title={preview ? '编辑' : '预览'} className={tool} onMouseDown={(e) => e.preventDefault()} onClick={() => setPreview((p) => !p)}>{preview ? <Pencil size={12} /> : <Eye size={12} />}</button>
        </div>
      )}
      {preview ? (
        <div className="md px-1 py-0.5 text-[13.5px] leading-[1.75]" onDoubleClick={() => !readOnly && setPreview(false)} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(ytext?.toString() || '（空）', { async: false }) as string) }} />
      ) : (
        <div ref={host} className={cn(readOnly && '[&_.cm-content]:cursor-default')} />
      )}
    </div>
  )
}

const mdKeymap = [
  {
    key: 'Mod-b',
    run: (v: EditorView) => {
      const r = v.state.selection.main
      const sel = v.state.sliceDoc(r.from, r.to)
      v.dispatch({ changes: { from: r.from, to: r.to, insert: `**${sel}**` }, selection: { anchor: r.from + 2, head: r.from + 2 + sel.length } })
      return true
    },
  },
]

/** 渲染只读 Markdown（聊天、预览共用） */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={cn('md', className)} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }) as string) }} />
}
