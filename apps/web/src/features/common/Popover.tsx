import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@specgate/ui'

/** 轻量浮层：点外部或 Esc 关闭；位置由调用方用 className 指定（fixed） */
export function Popover({ open, onClose, className, children }: { open: boolean; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-popover-trigger]')) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div ref={ref} className={cn('fixed z-50 rounded-[12px] border border-line bg-panel shadow-pop', className)}>
      {children}
    </div>
  )
}

export const timeAgo = (t: number) => {
  const d = (Date.now() - t) / 1000
  if (d < 60) return '刚刚'
  if (d < 3600) return `${Math.floor(d / 60)} 分钟前`
  if (d < 86400) return `${Math.floor(d / 3600)} 小时前`
  if (d < 86400 * 7) return `${Math.floor(d / 86400)} 天前`
  return new Date(t).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}
