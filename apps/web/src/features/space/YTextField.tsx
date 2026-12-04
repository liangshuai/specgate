import { useEffect, useLayoutEffect, useRef } from 'react'
import type * as Y from 'yjs'
import type { WebsocketProvider } from 'y-websocket'
import { bindText } from '@specgate/collab-core/bind'
import { cn } from '@specgate/ui'

/** 绑定 Y.Text 的自适应高度文本框；只读时渲染为纯文本 */
export function YTextField({ ytext, provider, focusKey, readOnly, placeholder, className, singleLine }: {
  ytext: Y.Text | undefined
  provider: WebsocketProvider | null
  focusKey: string
  readOnly: boolean
  placeholder?: string
  className?: string
  singleLine?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }
  useEffect(() => {
    const el = ref.current
    if (!el || !ytext) return
    const off = bindText(ytext, el, (focused) => provider?.awareness.setLocalStateField('focus', focused ? focusKey : null))
    fit()
    el.addEventListener('input', fit)
    el.addEventListener('yremote', fit)
    return () => {
      off()
      el.removeEventListener('input', fit)
      el.removeEventListener('yremote', fit)
    }
  }, [ytext, provider, focusKey])
  useLayoutEffect(fit)
  return (
    <textarea
      ref={ref}
      rows={1}
      readOnly={readOnly}
      placeholder={readOnly ? '' : placeholder}
      onKeyDown={(e) => singleLine && e.key === 'Enter' && e.preventDefault()}
      className={cn(
        'block w-full resize-none overflow-hidden rounded-[5px] border-0 bg-transparent px-1 -mx-1 text-[13.5px] leading-[1.75] text-tx outline-none placeholder:text-tx3 focus:bg-soft focus:shadow-[0_0_0_1px_var(--line)]',
        readOnly && 'cursor-default focus:bg-transparent focus:shadow-none',
        className,
      )}
    />
  )
}
