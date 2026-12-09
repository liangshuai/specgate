import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, Settings2 } from 'lucide-react'
import { cn, Spinner } from '@specgate/ui'
import { NOTIFICATION_TYPES, type DomainEvent, type NotificationDTO } from '@specgate/shared'
import { api } from '../../lib/api'
import { useRealtimeEvent } from '../../lib/realtime'
import { Popover, timeAgo } from '../common/Popover'

type Page = { items: NotificationDTO[]; unread: number }

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: ['notifications'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api<Page>(`/api/notifications?limit=20${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.items.length === 20 ? last.items[last.items.length - 1]!.createdAt : undefined),
  })
}

/** 通知铃铛：未读数 + 浮层列表；实时事件直接写入缓存 */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const q = useNotifications()
  const qc = useQueryClient()
  const nav = useNavigate()
  const unread = q.data?.pages[0]?.unread ?? 0

  useRealtimeEvent((e: DomainEvent) => {
    if (e.type === 'notification.created')
      qc.setQueryData<{ pages: Page[]; pageParams: unknown[] }>(['notifications'], (o) =>
        o ? { ...o, pages: o.pages.map((p, i) => (i === 0 ? { items: [e.notification, ...p.items.filter((x) => x.id !== e.notification.id)], unread: e.unread } : p)) } : o,
      )
    if (e.type === 'notifications.changed') void qc.invalidateQueries({ queryKey: ['notifications'] })
  }, [])

  const read = async (body: { ids: string[] } | { all: true }) => {
    await api('/api/notifications/read', body)
    await qc.invalidateQueries({ queryKey: ['notifications'] })
  }
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((n) => tab === 'all' || !n.readAt)
  const openItem = (n: NotificationDTO) => {
    if (!n.readAt) void read({ ids: [n.id] })
    setOpen(false)
    if (n.link) nav(n.link)
  }
  return (
    <>
      <button data-popover-trigger title="通知" onClick={() => setOpen((v) => !v)} className={cn('relative grid size-[34px] place-items-center rounded-[9px] text-tx2 hover:bg-side-hover hover:text-tx', open && 'bg-side-sel text-tx')}>
        <Bell size={16} />
        {unread > 0 && <span className="absolute right-0.5 top-0.5 min-w-[15px] rounded-full bg-brand px-1 text-center text-[9.5px] font-semibold leading-[15px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="bottom-3 left-[62px] flex max-h-[min(560px,calc(100vh-24px))] w-[380px] flex-col">
        <div className="flex items-center gap-1 border-b border-line2 px-3 py-2">
          <span className="mr-2 text-[13px] font-semibold">通知</span>
          {(['all', 'unread'] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={cn('h-6 rounded-md px-2 text-[12px] text-tx2 hover:bg-hover', tab === k && 'bg-sel font-medium text-tx')}>
              {k === 'all' ? '全部' : `未读${unread ? ` ${unread}` : ''}`}
            </button>
          ))}
          <span className="flex-1" />
          <button title="全部标为已读" disabled={!unread} onClick={() => read({ all: true })} className="grid size-7 place-items-center rounded-md text-tx3 hover:bg-hover hover:text-tx disabled:opacity-40"><CheckCheck size={14} /></button>
          <button title="通知设置" onClick={() => { setOpen(false); nav('/settings/notifications') }} className="grid size-7 place-items-center rounded-md text-tx3 hover:bg-hover hover:text-tx"><Settings2 size={14} /></button>
        </div>
        <div className="scroll min-h-0 flex-1 overflow-y-auto">
          {q.isLoading && <div className="grid place-items-center py-10"><Spinner /></div>}
          {!q.isLoading && items.length === 0 && <div className="px-4 py-12 text-center text-[12.5px] text-tx3">{tab === 'unread' ? '没有未读通知' : '还没有通知。被 @、待签署、安全提醒都会出现在这里。'}</div>}
          {items.map((n) => (
            <button key={n.id} onClick={() => openItem(n)} className={cn('flex w-full gap-2.5 border-b border-line2 px-3.5 py-2.5 text-left last:border-0 hover:bg-hover', !n.readAt && 'bg-brandbg/40')}>
              <TypeMark type={n.type} />
              <div className="min-w-0 flex-1">
                <div className={cn('text-[12.5px] leading-snug', n.readAt ? 'text-tx2' : 'font-medium text-tx')}>{n.title}</div>
                {n.body && <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-tx3">{n.body}</div>}
                <div className="mt-1 text-[11px] text-tx3">{NOTIFICATION_TYPES[n.type]?.label ?? n.type} · {timeAgo(n.createdAt)}</div>
              </div>
            </button>
          ))}
          {q.hasNextPage && (
            <button onClick={() => q.fetchNextPage()} className="w-full py-2.5 text-[12px] text-tx3 hover:text-tx">{q.isFetchingNextPage ? '加载中…' : '加载更早的通知'}</button>
          )}
        </div>
      </Popover>
    </>
  )
}

function TypeMark({ type }: { type: string }) {
  const m: Record<string, [string, string]> = {
    mention: ['@', 'bg-bluebg text-blue'],
    signoff: ['签', 'bg-brandbg text-brandtx'],
    proposal: ['提', 'bg-chip text-tx2'],
    question: ['问', 'bg-warnbg text-warn'],
    acceptance: ['验', 'bg-okbg text-ok'],
    org: ['组', 'bg-chip text-tx2'],
    security: ['安', 'bg-errbg text-err'],
  }
  const [t, c] = m[type] ?? ['·', 'bg-chip text-tx2']
  return <span className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-[7px] text-[11px] font-semibold', c)}>{t}</span>
}
