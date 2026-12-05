import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, cn, Field, Input, Pill, Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/queries'
import { applyTheme, useUI, type Theme } from '../../stores/ui'
import { PageHeader, PERM_LABEL, ROLE_LABEL, Section } from '../common/Page'
import { Rail } from '../shell/Shell'

interface ProjRow { id: string; name: string; description: string; color: string; abbr: string; archivedAt: number | null; role: keyof typeof ROLE_LABEL; perm: keyof typeof PERM_LABEL }
interface Sys { llm: { mode: 'faux' | 'live'; baseUrl: string | null; defaultModel: string; models: string[] }; agent: { concurrency: number; maxTurns: number }; impl: { webhook: boolean }; version: string }

/** 全局设置：与具体项目无关的个人资料、安全、外观、项目归档与系统信息 */
export function AccountPage() {
  const s = useSession()
  if (s.isLoading) return <div className="grid h-full place-items-center"><Spinner /></div>
  if (!s.data?.user) return <Navigate to="/login" replace />
  return (
    <div className="grid h-full grid-cols-[58px_1fr]">
      <Rail pid="" />
      <main className="relative m-2 min-h-0 min-w-0 overflow-hidden rounded-[14px] border border-frame bg-panel shadow-panel">
        <div className="flex h-full flex-col">
          <PageHeader title="设置" desc="个人资料与偏好对所有项目生效；项目内的成员、智能体、门禁规则在各项目的「项目设置」中管理" />
          <div className="scroll min-h-0 flex-1 overflow-auto px-7 py-5">
            <div className="mx-auto max-w-[760px]">
              <Profile />
              <Password />
              <Appearance />
              <Projects />
              <System />
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

function Profile() {
  const u = useSession().data!.user!
  const [name, setName] = useState(u.name)
  const [msg, setMsg] = useState('')
  const qc = useQueryClient()
  const save = async () => {
    await api('/api/me', { name }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['session'] })
    setMsg('已保存')
    setTimeout(() => setMsg(''), 1500)
  }
  return (
    <Section title="个人资料">
      <div className="grid grid-cols-2 gap-3">
        <Field label="姓名"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="邮箱" hint="登录账号，不可修改"><Input value={u.email} disabled /></Field>
      </div>
      <div className="flex items-center gap-2"><Button variant="primary" disabled={!name.trim() || name === u.name} onClick={save}>保存</Button>{msg && <span className="text-[12px] text-ok">{msg}</span>}</div>
    </Section>
  )
}

function Password() {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const save = async () => {
    try {
      await api('/api/me/password', { current: cur, next })
      setCur('')
      setNext('')
      setAgain('')
      setMsg(['密码已更新', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
  }
  return (
    <Section title="修改密码">
      <div className="grid grid-cols-3 gap-3">
        <Field label="当前密码"><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label="新密码" hint="至少 8 位"><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="再输一次"><Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={!cur || next.length < 8 || next !== again} onClick={save}>更新密码</Button>
        {next && again && next !== again && <span className="text-[12px] text-err">两次输入不一致</span>}
        {msg && <span className={cn('text-[12px]', msg[1] ? 'text-ok' : 'text-err')}>{msg[0]}</span>}
      </div>
    </Section>
  )
}

function Appearance() {
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const opts: [Theme, string][] = [['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']]
  return (
    <Section title="外观" desc="保存在当前浏览器">
      <div className="inline-flex gap-0.5 rounded-[8px] border border-line p-0.5">
        {opts.map(([k, l]) => <button key={k} onClick={() => { setTheme(k); applyTheme(k) }} className={cn('h-[26px] rounded-[6px] px-3 text-[12.5px] text-tx2', theme === k && 'bg-sel font-medium text-tx')}>{l}</button>)}
      </div>
    </Section>
  )
}

function Projects() {
  const active = useQuery({ queryKey: ['projects'], queryFn: () => api<{ projects: ProjRow[] }>('/api/projects') })
  const archived = useQuery({ queryKey: ['projects', 'archived'], queryFn: () => api<{ projects: ProjRow[] }>('/api/projects?archived=1').then((r) => r.projects) })
  const qc = useQueryClient()
  const nav = useNavigate()
  const restore = async (p: ProjRow) => {
    await api(`/api/projects/${p.id}/unarchive`, {})
    await qc.invalidateQueries({ queryKey: ['projects'] })
  }
  const Row = ({ p, archived: a }: { p: ProjRow; archived?: boolean }) => (
    <div className="flex items-center gap-3 border-b border-line2 px-3 py-2 last:border-0">
      <span className="grid size-7 place-items-center rounded-[8px] text-[11px] font-bold text-white" style={{ background: p.color }}>{p.abbr}</span>
      <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{p.name}</div><div className="truncate text-[11.5px] text-tx3">{p.description}</div></div>
      <Pill>{ROLE_LABEL[p.role] ?? p.role} · {PERM_LABEL[p.perm]}</Pill>
      {a ? (p.perm === 'admin' ? <Button size="sm" onClick={() => restore(p)}>恢复</Button> : <span className="text-[11.5px] text-tx3">已归档</span>) : (
        <>
          <Button size="sm" variant="ghost" onClick={() => nav(`/p/${p.id}/pool`)}>打开</Button>
          {p.perm === 'admin' && <Button size="sm" variant="ghost" onClick={() => nav(`/p/${p.id}/settings`)}>项目设置</Button>}
        </>
      )}
    </div>
  )
  return (
    <Section title="我的项目" desc="归档的项目不出现在左侧项目栏，管理员可以在这里恢复">
      <div className="overflow-hidden rounded-lg border border-line">{active.data?.projects.map((p) => <Row key={p.id} p={p} />)}</div>
      {Boolean(archived.data?.length) && (
        <>
          <div className="mb-1.5 mt-3 text-[12px] text-tx3">已归档</div>
          <div className="overflow-hidden rounded-lg border border-line">{archived.data!.map((p) => <Row key={p.id} p={p} archived />)}</div>
        </>
      )}
    </Section>
  )
}

function System() {
  const q = useQuery({ queryKey: ['system'], queryFn: () => api<Sys>('/api/me/system') })
  if (!q.data) return null
  const d = q.data
  const row = (k: string, v: React.ReactNode) => <div className="flex border-b border-line2 py-1.5 text-[12.5px] last:border-0"><span className="w-[140px] text-tx3">{k}</span><span className="min-w-0 flex-1">{v}</span></div>
  return (
    <Section title="系统信息" desc="由部署环境变量决定（.env），只读">
      {row('模型接入', d.llm.mode === 'faux' ? <span><Pill tone="warn">模拟模型</Pill> <span className="text-tx3">LLM_FAUX=1，用于演示和测试</span></span> : <span>{d.llm.baseUrl}（Chat Completions）</span>)}
      {row('默认模型', d.llm.defaultModel)}
      {row('可用模型', d.llm.models.join('、'))}
      {row('智能体并发', `${d.agent.concurrency} 个任务 · 单次最多 ${d.agent.maxTurns} 轮`)}
      {row('交付实现', d.impl.webhook ? '外部编码智能体（IMPL_WEBHOOK_URL）' : '内置模拟实现')}
      {row('版本', d.version)}
    </Section>
  )
}
