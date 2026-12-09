import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Logo } from '../common/Logo'

/** 认证页布局：左侧表单，右侧一段产品语境（窄屏隐藏） */
export function AuthLayout({ title, sub, children, foot }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="grid h-full overflow-y-auto bg-white text-[#16181d] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="flex min-h-full flex-col px-6 py-6 sm:px-12">
        <Link to="/" className="flex w-fit items-center gap-2 text-[14px] font-semibold">
          <Logo size={24} />
          SpecGate
        </Link>
        <div className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center py-10">
          <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{title}</h1>
          {sub && <div className="mt-1.5 text-[13px] leading-relaxed text-[#6b7079]">{sub}</div>}
          <div className="mt-7">{children}</div>
        </div>
        {foot && <div className="mx-auto w-full max-w-[360px] text-[12.5px] text-[#6b7079]">{foot}</div>}
      </div>
      <aside className="relative hidden overflow-hidden bg-[#F6F7F8] lg:block">
        <AuthAside />
      </aside>
    </div>
  )
}

function AuthAside() {
  const rows: [string, boolean][] = [
    ['规则达成共识', true],
    ['待确认问题清零', true],
    ['验收标准覆盖全部规则', true],
    ['技术方案签核', false],
  ]
  return (
    <div className="flex h-full flex-col justify-center px-14">
      <div className="max-w-[420px]">
        <div className="text-[13px] font-medium text-[#F05A23]">REQ-142 · 简历解析失败重试</div>
        <div className="mt-2 text-[24px] font-semibold leading-snug tracking-[-0.01em]">把需求谈清楚，<br />再交给 AI 去实现。</div>
        <div className="mt-8 rounded-[14px] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.04),0_8px_24px_rgba(16,24,40,.06)]">
          <div className="mb-3 flex items-center justify-between text-[12.5px]">
            <span className="font-semibold">进入实现前的门禁</span>
            <span className="text-[#8a9099]">3 / 4</span>
          </div>
          {rows.map(([t, ok]) => (
            <div key={t} className="flex items-center gap-2.5 border-t border-[#f0f1f3] py-2 text-[12.5px]">
              <span className={`grid size-4 place-items-center rounded-full text-[10px] text-white ${ok ? 'bg-[#1c835f]' : 'border border-[#d5d8dd] bg-white'}`}>{ok ? '✓' : ''}</span>
              <span className={ok ? '' : 'text-[#8a9099]'}>{t}</span>
              {!ok && <span className="ml-auto rounded-md bg-[#FFF1EA] px-1.5 text-[11px] text-[#c2410c]">待叶杰签核</span>}
            </div>
          ))}
        </div>
        <div className="mt-6 text-[12.5px] leading-relaxed text-[#6b7079]">支持 GitHub、GitLab、企业微信、钉钉、飞书与企业 OIDC 单点登录；可要求组织成员开启两步验证。</div>
      </div>
    </div>
  )
}

export const authInput = 'h-9 w-full rounded-[8px] border border-[#e3e5e8] bg-white px-3 text-[13px] outline-none transition placeholder:text-[#a8adb5] focus:border-[#F05A23] focus:ring-[3px] focus:ring-[#F05A23]/12'
export const authBtn = 'inline-flex h-9 w-full items-center justify-center gap-2 rounded-[8px] bg-[#F05A23] text-[13px] font-semibold text-white transition hover:bg-[#e04e18] disabled:cursor-not-allowed disabled:opacity-60'
export const authBtnGhost = 'inline-flex h-9 w-full items-center justify-center gap-2 rounded-[8px] border border-[#e3e5e8] bg-white text-[13px] font-medium transition hover:border-[#c9ccd2] hover:bg-[#fafafa] disabled:opacity-60'
export const authLink = 'font-medium text-[#c2410c] hover:underline'

export function AuthField({ label, right, children, hint }: { label: string; right?: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-4 block">
      <span className="mb-1.5 flex items-center text-[12.5px] font-medium text-[#3d424a]">
        {label}
        {right && <span className="ml-auto font-normal">{right}</span>}
      </span>
      {children}
      {hint && <span className="mt-1.5 block text-[11.5px] text-[#8a9099]">{hint}</span>}
    </label>
  )
}

export function FormError({ msg }: { msg: string }) {
  if (!msg) return null
  return <div className="mb-4 rounded-[8px] bg-[#fdecea] px-3 py-2 text-[12.5px] text-[#b42318]">{msg}</div>
}

export function Notice({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-[8px] bg-[#FFF1EA] px-3 py-2 text-[12.5px] leading-relaxed text-[#9a3412]">{children}</div>
}

/** 密码强度提示：与服务端规则一致（≥8 位，含字母与数字） */
export function PasswordHint({ value }: { value: string }) {
  const checks: [string, boolean][] = [
    ['至少 8 位', value.length >= 8],
    ['包含字母', /[a-zA-Z]/.test(value)],
    ['包含数字', /\d/.test(value)],
  ]
  return (
    <div className="mt-1.5 flex gap-3 text-[11.5px]">
      {checks.map(([t, ok]) => (
        <span key={t} className={ok ? 'text-[#1c835f]' : 'text-[#a8adb5]'}>{ok ? '✓' : '○'} {t}</span>
      ))}
    </div>
  )
}
export const passwordOk = (v: string) => v.length >= 8 && /[a-zA-Z]/.test(v) && /\d/.test(v)

export const nextParam = (sp: URLSearchParams) => {
  const n = sp.get('next')
  return n && /^\/(?!\/)/.test(n) ? n : null
}
