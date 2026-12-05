import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Field, Input } from '@specgate/ui'
import { api } from '../../lib/api'

export function LoginPage() {
  const [email, setEmail] = useState('huangqing@example.com')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const qc = useQueryClient()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await api('/api/auth/login', { email, password })
      await qc.invalidateQueries({ queryKey: ['session'] })
      nav('/app')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid h-full place-items-center bg-app">
      <form onSubmit={submit} className="w-[360px] rounded-[14px] border border-frame bg-panel p-7 shadow-panel">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-[10px] bg-inv text-[13px] font-bold text-invtx">SG</span>
          <div>
            <div className="text-[15px] font-semibold">SpecGate</div>
            <div className="text-[12px] text-tx3">需求规约与 AI 协作平台</div>
          </div>
        </div>
        <Field label="邮箱">
          <Input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
        </Field>
        <Field label="密码" hint="种子账号密码：specgate123">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
        </Field>
        {err && <div className="mb-3 text-[12.5px] text-err">{err}</div>}
        <Button variant="primary" className="h-8 w-full justify-center" disabled={busy}>
          {busy ? '登录中…' : '登录'}
        </Button>
        <Link to="/" className="mt-4 block text-center text-[12px] text-tx3 hover:text-tx">了解 SpecGate</Link>
      </form>
    </div>
  )
}
