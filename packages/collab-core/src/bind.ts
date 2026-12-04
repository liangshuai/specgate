import * as Y from 'yjs'
import diff from 'fast-diff'

export const LOCAL_ORIGIN = 'local'

/**
 * 把 Y.Text 绑定到 textarea / input：
 * - 本地输入：fast-diff 比较新旧字符串，生成最小的 insert/delete（origin = local，便于 UndoManager 只撤销自己的修改）
 * - 远程变化：先把光标转成相对位置，更新文本后再还原，光标不跳
 * - 输入法组字期间不写入，compositionend 后一次性写入
 */
export function bindText(ytext: Y.Text, el: HTMLTextAreaElement | HTMLInputElement, onFocus?: (focused: boolean) => void): () => void {
  let composing = false
  let applyingRemote = false
  el.value = ytext.toString()

  const pushLocal = () => {
    if (composing || applyingRemote) return
    const prev = ytext.toString()
    const next = el.value
    if (prev === next) return
    ytext.doc!.transact(() => {
      let pos = 0
      for (const [kind, s] of diff(prev, next)) {
        if (kind === diff.EQUAL) pos += s.length
        else if (kind === diff.DELETE) ytext.delete(pos, s.length)
        else {
          ytext.insert(pos, s)
          pos += s.length
        }
      }
    }, LOCAL_ORIGIN)
  }

  const observer = (_e: Y.YTextEvent, tr: Y.Transaction) => {
    if (tr.origin === LOCAL_ORIGIN && tr.local) return
    const focused = document.activeElement === el
    const s = el.selectionStart ?? 0, e = el.selectionEnd ?? 0
    // 远程更新前，光标位置已经相对于旧文本；用 delta 推算新位置
    let ns = s, ne = e, idx = 0
    for (const d of _e.delta) {
      if (d.retain) idx += d.retain
      else if (typeof d.insert === 'string') {
        const n = d.insert.length
        if (idx <= ns) ns += n
        if (idx <= ne) ne += n
        idx += n
      } else if (d.delete) {
        const n = d.delete
        if (idx < ns) ns -= Math.min(n, ns - idx)
        if (idx < ne) ne -= Math.min(n, ne - idx)
      }
    }
    applyingRemote = true
    el.value = ytext.toString()
    applyingRemote = false
    if (focused && !composing) el.setSelectionRange(ns, ne)
    el.dispatchEvent(new Event('yremote'))
  }

  const onInput = () => pushLocal()
  const onCompStart = () => (composing = true)
  const onCompEnd = () => {
    composing = false
    pushLocal()
  }
  const onF = () => onFocus?.(true)
  const onB = () => onFocus?.(false)
  el.addEventListener('input', onInput)
  el.addEventListener('compositionstart', onCompStart)
  el.addEventListener('compositionend', onCompEnd)
  el.addEventListener('focus', onF)
  el.addEventListener('blur', onB)
  ytext.observe(observer)
  return () => {
    ytext.unobserve(observer)
    el.removeEventListener('input', onInput)
    el.removeEventListener('compositionstart', onCompStart)
    el.removeEventListener('compositionend', onCompEnd)
    el.removeEventListener('focus', onF)
    el.removeEventListener('blur', onB)
  }
}
