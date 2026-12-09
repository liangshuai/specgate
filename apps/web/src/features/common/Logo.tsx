export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <rect width="28" height="28" rx="8" fill="#F05A23" />
      <path d="M8 9.5h12M8 14h8M8 18.5h5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M17 18l2 2 3.5-4" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

/** 组织标识：取名称首字 */
export function OrgMark({ name, color, size = 28, className = '' }: { name: string; color: string; size?: number; className?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center font-semibold text-white ${className}`} style={{ width: size, height: size, borderRadius: size * 0.28, background: color, fontSize: size * 0.44 }}>
      {Array.from(name.trim())[0]?.toUpperCase() ?? '·'}
    </span>
  )
}
