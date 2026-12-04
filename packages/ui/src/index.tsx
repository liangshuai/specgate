import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...v: ClassValue[]) => twMerge(clsx(v))

type BtnVariant = 'default' | 'primary' | 'ghost' | 'danger'
export const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' }>(
  ({ className, variant = 'default', size = 'md', ...p }, ref) => (
    <button
      ref={ref}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[7px] border transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-6 px-2 text-[12px]' : 'h-7 px-[11px] text-[12.5px]',
        variant === 'default' && 'border-line bg-panel text-tx hover:border-tx3',
        variant === 'primary' && 'border-inv bg-inv text-invtx hover:opacity-90',
        variant === 'ghost' && 'border-transparent bg-transparent text-tx2 hover:bg-hover hover:text-tx',
        variant === 'danger' && 'border-line bg-panel text-err hover:border-err',
        className,
      )}
      {...p}
    />
  ),
)
Button.displayName = 'Button'

export const IconButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }>(({ className, active, ...p }, ref) => (
  <button ref={ref} className={cn('grid size-[30px] shrink-0 place-items-center rounded-lg text-tx2 hover:bg-hover hover:text-tx', active && 'bg-sel text-tx', className)} {...p} />
))
IconButton.displayName = 'IconButton'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn('h-8 w-full rounded-[7px] border border-line bg-panel px-2.5 text-[13px] text-tx outline-none focus:border-tx3', className)} {...p} />
))
Input.displayName = 'Input'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn('w-full resize-y rounded-[7px] border border-line bg-panel px-2.5 py-2 text-[13px] leading-relaxed text-tx outline-none focus:border-tx3', className)} {...p} />
))
Textarea.displayName = 'Textarea'

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn('h-8 w-full rounded-[7px] border border-line bg-panel px-2 text-[13px] text-tx outline-none focus:border-tx3', className)} {...p} />
))
Select.displayName = 'Select'

export function Field({ label, hint, children, required }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="mb-3.5 block">
      <span className="mb-1.5 block text-[12px] font-medium text-tx2">
        {label}
        {required && <em className="not-italic text-err"> *</em>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-tx3">{hint}</span>}
    </label>
  )
}

export type PillTone = 'ok' | 'warn' | 'err' | 'gray' | 'blue'
export function Pill({ tone = 'gray', className, children }: { tone?: PillTone; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-[5px] px-1.5 text-[11px] font-medium leading-[18px]',
        tone === 'ok' && 'bg-okbg text-ok',
        tone === 'warn' && 'bg-warnbg text-warn',
        tone === 'err' && 'bg-errbg text-err',
        tone === 'gray' && 'bg-chip text-tx2',
        tone === 'blue' && 'bg-bluebg text-blue',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Avatar({ text, size = 32, online, className }: { text: string; size?: number; online?: boolean; className?: string }) {
  return (
    <span className={cn('relative grid shrink-0 place-items-center rounded-full bg-chip font-semibold text-tx2', className)} style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {text.slice(0, 2)}
      {online !== undefined && <span className={cn('absolute -bottom-px -right-px size-[9px] rounded-[3px] border-2 border-panel', online ? 'bg-online' : 'bg-tx3')} />}
    </span>
  )
}

export function BotAvatar({ color, size = 32, className }: { color: string; size?: number; className?: string }) {
  return (
    <span className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 32 32">
        <rect width="32" height="32" rx={size > 24 ? 9 : 7} fill={color} />
        <rect x="7" y="10" width="18" height="13" rx="4.5" fill="#fff" />
        <rect x="11.5" y="14.5" width="2.6" height="4.4" rx="1.3" fill={color} />
        <rect x="17.9" y="14.5" width="2.6" height="4.4" rx="1.3" fill={color} />
        <rect x="14.7" y="5.5" width="2.6" height="4.5" rx="1.3" fill="#fff" />
      </svg>
    </span>
  )
}

export function Modal({ open, onOpenChange, title, children, footer, width = 520 }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: React.ReactNode; footer?: React.ReactNode; width?: number }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mask)]" />
        <Dialog.Content className="fixed left-1/2 top-[10vh] z-50 flex max-h-[80vh] -translate-x-1/2 flex-col rounded-[14px] border border-line bg-panel shadow-pop outline-none" style={{ width, maxWidth: '92vw' }}>
          <Dialog.Title className="px-[18px] pb-1.5 pt-3.5 text-[15px] font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
          <div className="scroll overflow-auto px-[18px] py-2.5">{children}</div>
          {footer && <div className="flex items-center justify-end gap-2 px-[18px] pb-4 pt-2.5">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="spin inline-block rounded-full border-2 border-line border-t-tx" style={{ width: size, height: size }} />
}
