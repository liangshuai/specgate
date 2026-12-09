import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Spinner } from '@specgate/ui'
import { useSession } from '../../lib/queries'

const Center = ({ children }: { children: ReactNode }) => <div className="grid h-full place-items-center">{children}</div>

/**
 * 登录后页面的统一入口检查：
 * 未登录 → 登录页（带回跳）；邮箱未验证 → 验证页；没有组织 → 创建/加入组织。
 */
export function RequireApp({ children, allowNoOrg }: { children: ReactNode; allowNoOrg?: boolean }) {
  const s = useSession()
  const loc = useLocation()
  const nav = useNavigate()
  useEffect(() => {
    const unauth = () => nav(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
    const blocked = (e: Event) => {
      const reason = (e as CustomEvent<string>).detail
      if (reason === 'email_unverified') nav('/verify-email')
    }
    window.addEventListener('sg:unauthorized', unauth)
    window.addEventListener('sg:blocked', blocked)
    return () => {
      window.removeEventListener('sg:unauthorized', unauth)
      window.removeEventListener('sg:blocked', blocked)
    }
  }, [nav])
  if (s.isLoading) return <Center><Spinner /></Center>
  const d = s.data
  if (!d?.user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  if (d.needsEmailVerification) return <Navigate to="/verify-email" replace />
  if (!d.orgs.length && !allowNoOrg) return <Navigate to="/onboarding" replace />
  return <>{children}</>
}
