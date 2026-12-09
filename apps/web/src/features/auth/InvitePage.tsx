import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Field, Input, Spinner } from '@specgate/ui'
import { api, ApiError } from '../../lib/api'
import { ROLE_LABEL } from '../common/Page'

export function InvitePage() {
  const { token = '' } = useParams()
  const info = useQuery({ queryKey: ['invite', token], retry: false, queryFn: () => api<{ email: string; projectName: string; role: keyof typeof ROLE_LABEL; needsPassword: boolean }>(`/api/auth/invite/${token}`) })
  const [name, setName] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const nav = useNavigate()
  const accept = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ projectId: string }>('/api/auth/accept-invite', { token, name, password: pw })
      qc.clear()
      nav(`/p/${r.projectId}/pool`, { replace: true })
    } catch (e) {
      const ae = e as ApiError
      if (ae.details?.reason === 'login_required') return nav(`/login?email=${encodeURIComponent(String(ae.details.email))}&next=${encodeURIComponent(`/invite/${token}`)}`)
      setErr(ae.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid h-full place-items-center bg-app">
      <div className="w-[380px] rounded-[14px] border border-frame bg-panel p-7 shadow-panel">
        <div className="mb-5 flex items-center gap-2 text-[15px] font-semibold"><span className="grid size-7 place-items-center rounded-lg bg-inv text-[12px] text-invtx">SG</span>SpecGate</div>
        {info.isLoading && <Spinner />}
        {info.isError && <div className="text-[13px] text-tx2">邀请链接不存在或已失效，请联系项目管理员重新邀请。</div>}
        {info.data && (
          <form onSubmit={accept} className="flex flex-col gap-3">
            <div className="text-[13px] leading-relaxed">你被邀请以 <b>{ROLE_LABEL[info.data.role]}</b> 身份加入项目 <b>{info.data.projectName}</b></div>
            <Field label="邮箱"><Input value={info.data.email} disabled /></Field>
            {info.data.needsPassword && (
              <>
                <Field label="姓名" required><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
                <Field label="设置密码" hint="至少 8 位，包含字母和数字"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
              </>
            )}
            {err && <div className="text-[12.5px] text-err">{err}</div>}
            <Button variant="primary" type="submit" disabled={busy}>{info.data.needsPassword ? '创建账号并加入' : '加入项目'}</Button>
          </form>
        )}
      </div>
    </div>
  )
}
