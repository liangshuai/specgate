import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { cn } from '@specgate/ui'
import { Rail } from '../shell/Shell'

export interface NavGroup {
  title?: string
  items: { to: string; label: string; icon?: ReactNode; hidden?: boolean }[]
}

/** 全局设置类页面：项目栏 + 二级导航 + 内容 */
export function SettingsLayout({ head, nav, children }: { head: ReactNode; nav: NavGroup[]; children: ReactNode }) {
  return (
    <div className="grid h-full grid-cols-[58px_220px_1fr]">
      <Rail pid="" />
      <aside className="flex min-h-0 flex-col bg-app px-2.5 py-3">
        <div className="mb-2 px-2 py-1">{head}</div>
        {nav.map((g, i) => (
          <div key={i} className="mb-2">
            {g.title && <div className="px-2.5 pb-1 pt-2 text-[11.5px] font-medium text-tx3">{g.title}</div>}
            {g.items.filter((x) => !x.hidden).map((it) => (
              <NavLink key={it.to} to={it.to} className={({ isActive }) => cn('flex h-[31px] items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-tx2 hover:bg-side-hover hover:text-tx', isActive && 'bg-side-sel font-medium text-tx')}>
                {it.icon}
                {it.label}
              </NavLink>
            ))}
          </div>
        ))}
      </aside>
      <main className="relative m-2 ml-0 min-h-0 min-w-0 overflow-hidden rounded-[14px] border border-frame bg-panel shadow-panel">{children}</main>
    </div>
  )
}

export function SettingsPage({ title, desc, actions, children, wide }: { title: string; desc?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="scroll h-full overflow-y-auto">
      <div className={cn('mx-auto px-8 py-7', wide ? 'max-w-[980px]' : 'max-w-[760px]')}>
        <div className="mb-6 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h1>
            {desc && <p className="mt-1 text-[12.5px] leading-relaxed text-tx3">{desc}</p>}
          </div>
          {actions}
        </div>
        {children}
      </div>
    </div>
  )
}

/** 设置行：左标题说明，右控件 */
export function Row({ title, desc, children, last }: { title: ReactNode; desc?: ReactNode; children?: ReactNode; last?: boolean }) {
  return (
    <div className={cn('flex items-center gap-6 py-3.5', !last && 'border-b border-line2')}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium">{title}</div>
        {desc && <div className="mt-0.5 text-[12px] leading-relaxed text-tx3">{desc}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

export function Block({ title, desc, children, danger, right }: { title: string; desc?: ReactNode; children: ReactNode; danger?: boolean; right?: ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-2 flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-[13.5px] font-semibold', danger && 'text-err')}>{title}</h2>
          {desc && <div className="mt-0.5 text-[12px] text-tx3">{desc}</div>}
        </div>
        {right}
      </div>
      <div className={cn('rounded-[12px] border px-4', danger ? 'border-err/30' : 'border-line')}>{children}</div>
    </section>
  )
}

export function Msg({ m }: { m: [string, boolean] | null }) {
  if (!m) return null
  return <span className={cn('text-[12px]', m[1] ? 'text-ok' : 'text-err')}>{m[0]}</span>
}

export const fmtDate = (t: number | null | undefined) => (t ? new Date(t).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
