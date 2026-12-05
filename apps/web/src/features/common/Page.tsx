import type { ReactNode } from 'react'
import { cn } from '@specgate/ui'

export function PageHeader({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line pl-[22px] pr-3.5">
      <div className="text-[15px] font-semibold">{title}</div>
      {desc && <div className="min-w-0 flex-1 truncate text-[12px] text-tx3">{desc}</div>}
      {!desc && <span className="flex-1" />}
      {children}
    </header>
  )
}

export function Tabs<K extends string>({ tabs, value, onChange, right }: { tabs: readonly (readonly [K, string])[]; value: K; onChange: (k: K) => void; right?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-line2 px-[22px] py-2.5">
      {tabs.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={cn('h-[26px] rounded-[7px] px-2.5 text-[12.5px] text-tx2 hover:bg-hover', value === k && 'bg-sel font-medium text-tx')}>{l}</button>
      ))}
      <span className="flex-1" />
      {right}
    </div>
  )
}

export function Section({ title, desc, children, danger }: { title: string; desc?: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className={cn('mb-5 rounded-[10px] border border-line', danger && 'border-err/40')}>
      <div className="border-b border-line2 px-4 py-2.5">
        <div className={cn('text-[13px] font-semibold', danger && 'text-err')}>{title}</div>
        {desc && <div className="text-[12px] text-tx3">{desc}</div>}
      </div>
      <div className="px-4 py-3.5">{children}</div>
    </section>
  )
}

export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={cn('relative h-[18px] w-8 shrink-0 rounded-full transition disabled:opacity-50', checked ? 'bg-ok' : 'bg-line')}>
      <i className={cn('absolute top-[2px] size-[14px] rounded-full bg-white shadow transition-all', checked ? 'left-[16px]' : 'left-[2px]')} />
    </button>
  )
}

export const ROLE_LABEL = { product: '产品', dev: '开发', test: '测试', design: '设计', biz: '业务', architect: '架构' } as const
export const PERM_LABEL = { admin: '管理员', member: '成员', readonly: '只读' } as const
export const SIGN_LABEL = { spec: '需求规格', design: '设计稿', tech: '技术方案', ac: '验收标准', ux: '体验' } as const
export const fmtTime = (t: number) => new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
