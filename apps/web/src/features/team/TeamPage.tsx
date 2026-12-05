import { useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, FileUp, History, Plus, RotateCw, Settings2, Sparkles, Trash2, UserPlus, X } from 'lucide-react'
import type { AgentConfigDTO, ArtifactKey, MemberDTO, SkillDTO } from '@specgate/shared'
import { Avatar, BotAvatar, Button, cn, Field, Input, Modal, Pill, Select, Textarea, type PillTone } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject, useSession } from '../../lib/queries'
import { fmtTime, PageHeader, PERM_LABEL, ROLE_LABEL, SIGN_LABEL, Switch, Tabs } from '../common/Page'

interface Invite { id: string; email: string; role: keyof typeof ROLE_LABEL; perm: keyof typeof PERM_LABEL; signoff: keyof typeof SIGN_LABEL | null; token: string; expiresAt: number; createdAt: number }
const TABS = [['members', '成员'], ['agents', '智能体'], ['skills', '技能']] as const

export function TeamPage() {
  const { pid = '' } = useParams()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') as 'members' | 'agents' | 'skills') ?? 'members'
  const [skillEdit, setSkillEdit] = useState<Partial<SkillDTO> | null>(null)
  const proj = useProject(pid)
  const admin = proj.data?.me.perm === 'admin'
  const [inviting, setInviting] = useState(false)
  const [agentEdit, setAgentEdit] = useState<Partial<AgentConfigDTO> | null>(null)
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="团队" desc="成员负责讨论与签核；智能体负责起草、补全与检查，所有改动都以提案形式经人采纳">
        {admin && tab === 'members' && <Button variant="primary" onClick={() => setInviting(true)}><UserPlus size={13} />邀请成员</Button>}
        {admin && tab === 'agents' && <Button variant="primary" onClick={() => setAgentEdit({})}><Plus size={13} />添加智能体</Button>}
        {admin && tab === 'skills' && <SkillImport pid={pid} />}
        {admin && tab === 'skills' && <Button variant="primary" onClick={() => setSkillEdit({})}><Plus size={13} />新建技能</Button>}
      </PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={(k) => setSp(k === 'members' ? {} : { tab: k }, { replace: true })} />
      <div className="scroll min-h-0 flex-1 overflow-auto px-7 py-5">
        {tab === 'members' ? <Members pid={pid} admin={admin} /> : tab === 'agents' ? <Agents pid={pid} admin={admin} onEdit={setAgentEdit} /> : <Skills pid={pid} admin={admin} onEdit={setSkillEdit} />}
      </div>
      <InviteDialog pid={pid} open={inviting} onOpenChange={setInviting} />
      <AgentDialog pid={pid} agent={agentEdit} models={proj.data?.models ?? []} onClose={() => setAgentEdit(null)} />
      <SkillDialog pid={pid} skill={skillEdit} onClose={() => setSkillEdit(null)} />
    </div>
  )
}

const useMembers = (pid: string) => useQuery({ queryKey: ['members', pid], queryFn: () => api<{ members: MemberDTO[]; invites: Invite[] }>(`/api/projects/${pid}/members`) })

function Members({ pid, admin }: { pid: string; admin: boolean }) {
  const q = useMembers(pid)
  const me = useSession().data?.user
  const qc = useQueryClient()
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['members', pid] }), qc.invalidateQueries({ queryKey: ['project', pid] })])
  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const patch = (uid: string, body: object) => run(() => api(`/api/projects/${pid}/members/${uid}`, body, 'PATCH'))
  const copy = async (inv: Invite) => {
    await navigator.clipboard.writeText(`${location.origin}/invite/${inv.token}`)
    setCopied(inv.id)
    setTimeout(() => setCopied(''), 1500)
  }
  const th = '[&>th]:border-b [&>th]:border-line [&>th]:bg-soft [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:text-[11.5px] [&>th]:font-medium [&>th]:text-tx3'
  const td = '[&>td]:border-b [&>td]:border-line2 [&>td]:px-3 [&>td]:py-2 [&>td]:text-[13px]'
  return (
    <div className="max-w-[980px]">
      {err && <div className="mb-3 rounded-lg bg-errbg px-3 py-2 text-[12.5px] text-err">{err}</div>}
      <div className="overflow-hidden rounded-[10px] border border-line">
        <table className="w-full border-separate border-spacing-0">
          <thead><tr className={th}><th>成员</th><th>角色</th><th>权限</th><th>签核职责</th><th className="w-10" /></tr></thead>
          <tbody>
            {q.data?.members.map((m) => (
              <tr key={m.userId} className={td}>
                <td>
                  <div className="flex items-center gap-2.5">
                    <Avatar text={m.initials} size={26} />
                    <div><div className="font-medium">{m.name}{m.userId === me?.id && <span className="ml-1.5 text-[11.5px] text-tx3">（我）</span>}</div><div className="text-[11.5px] text-tx3">{m.email}</div></div>
                  </div>
                </td>
                <td><Select disabled={!admin} value={m.role} onChange={(e) => patch(m.userId, { role: e.target.value })} className="h-7 w-[92px]">{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></td>
                <td><Select disabled={!admin} value={m.perm} onChange={(e) => patch(m.userId, { perm: e.target.value })} className="h-7 w-[92px]">{Object.entries(PERM_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></td>
                <td><Select disabled={!admin} value={m.signoff ?? ''} onChange={(e) => patch(m.userId, { signoff: e.target.value || null })} className="h-7 w-[110px]"><option value="">无</option>{Object.entries(SIGN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></td>
                <td className="text-right">{admin && m.userId !== me?.id && <button title="移出项目" onClick={() => confirm(`把 ${m.name} 移出项目？`) && run(() => api(`/api/projects/${pid}/members/${m.userId}`, undefined, 'DELETE'))} className="grid size-7 place-items-center rounded-md text-tx3 hover:bg-hover hover:text-err"><Trash2 size={13} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {Boolean(q.data?.invites.length) && (
        <>
          <div className="mb-2 mt-6 text-[12px] font-medium text-tx3">待接受的邀请 · {q.data!.invites.length}</div>
          <div className="overflow-hidden rounded-[10px] border border-line">
            {q.data!.invites.map((i) => (
              <div key={i.id} className="flex items-center gap-3 border-b border-line2 px-3.5 py-2.5 text-[13px] last:border-0">
                <span className="grid size-[26px] place-items-center rounded-full border border-dashed border-tx3 text-[11px] text-tx3">?</span>
                <div className="min-w-0 flex-1"><div className="font-medium">{i.email}</div><div className="text-[11.5px] text-tx3">{ROLE_LABEL[i.role]} · {PERM_LABEL[i.perm]}{i.signoff && ` · 签核${SIGN_LABEL[i.signoff]}`} · {i.expiresAt < Date.now() ? '已过期' : `${fmtTime(i.expiresAt)} 前有效`}</div></div>
                <Button size="sm" onClick={() => copy(i)}><Copy size={12} />{copied === i.id ? '已复制' : '复制链接'}</Button>
                {admin && <Button size="sm" variant="ghost" title="重新生成链接并延长 7 天" onClick={() => run(() => api(`/api/projects/${pid}/invites/${i.id}/resend`, {}))}><RotateCw size={12} /></Button>}
                {admin && <Button size="sm" variant="ghost" title="撤销邀请" onClick={() => run(() => api(`/api/projects/${pid}/invites/${i.id}`, undefined, 'DELETE'))}><X size={12} /></Button>}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="mt-4 text-[12px] leading-relaxed text-tx3">签核职责决定谁能采纳对应产物的提案、谁的签核计入门禁。每类产物至少需要一位签核人，否则门禁无法通过。</div>
    </div>
  )
}

function InviteDialog({ pid, open, onOpenChange }: { pid: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [emails, setEmails] = useState('')
  const [role, setRole] = useState('dev')
  const [perm, setPerm] = useState('member')
  const [signoff, setSignoff] = useState('')
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const list = emails.split(/[\s,，;；]+/).map((s) => s.trim()).filter(Boolean)
  const submit = async () => {
    setErr('')
    try {
      await api(`/api/projects/${pid}/invites`, { emails: list, role, perm, signoff: signoff || null })
      await Promise.all([qc.invalidateQueries({ queryKey: ['members', pid] }), qc.invalidateQueries({ queryKey: ['project', pid] })])
      setEmails('')
      onOpenChange(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="邀请成员" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" disabled={!list.length} onClick={submit}>发送邀请{list.length > 1 && `（${list.length}）`}</Button></>}>
      <Field label="邮箱" hint="多个邮箱用逗号或换行分隔。已注册的用户直接加入；其他人生成邀请链接（7 天有效），复制后发给对方">
        <Textarea rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="yejie@example.com" autoFocus />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="角色"><Select value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="权限"><Select value={perm} onChange={(e) => setPerm(e.target.value)}>{Object.entries(PERM_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="签核职责"><Select value={signoff} onChange={(e) => setSignoff(e.target.value)}><option value="">无</option>{Object.entries(SIGN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      </div>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}

/* ---------------- 智能体 ---------------- */

const OWNS: [ArtifactKey, string][] = [['spec', '需求规格'], ['tech', '技术方案'], ['ac', '验收标准'], ['questions', '待确认']]
const ROLEKEY = { pm: '产品经理', dev: '开发工程师', test: '测试工程师', design: '交互设计', custom: '自定义' } as const
const TEMPLATES: Partial<AgentConfigDTO>[] = [
  { name: 'Steve', role: '产品经理', roleKey: 'pm', color: '#E0662E', owns: ['spec', 'questions'] },
  { name: 'James', role: '开发工程师', roleKey: 'dev', color: '#2F6FEB', owns: ['tech'] },
  { name: 'Kent', role: '测试工程师', roleKey: 'test', color: '#2C8C6A', owns: ['ac'] },
  { name: 'Ive', role: '交互设计', roleKey: 'design', color: '#C2410C', owns: ['spec'], promptExtra: '对照设计稿检查规则：每个页面的空态、加载、错误、无权限状态都要有对应规则或体验抽查项。' },
  { name: '', role: '安全评审', roleKey: 'custom', color: '#7C5C3B', owns: ['tech'], promptExtra: '重点检查鉴权、数据脱敏、审计日志与越权访问。' },
]

function Agents({ pid, admin, onEdit }: { pid: string; admin: boolean; onEdit: (a: Partial<AgentConfigDTO>) => void }) {
  const proj = useProject(pid)
  const qc = useQueryClient()
  const [runsOf, setRunsOf] = useState<AgentConfigDTO | null>(null)
  const skills = useSkills(pid)
  const skillMap = new Map((skills.data ?? []).map((x) => [x.id, x]))
  const toggle = async (a: AgentConfigDTO, enabled: boolean) => {
    await api(`/api/projects/${pid}/agents/${a.id}`, { enabled }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['project', pid] })
  }
  const remove = async (a: AgentConfigDTO) => {
    if (!confirm(`删除智能体 ${a.name}？历史消息和提案会保留。`)) return
    await api(`/api/projects/${pid}/agents/${a.id}`, undefined, 'DELETE')
    await qc.invalidateQueries({ queryKey: ['project', pid] })
  }
  return (
    <div className="grid max-w-[980px] grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
      {proj.data?.agents.map((a) => (
        <div key={a.id} className={cn('rounded-[10px] border border-line p-3.5', !a.enabled && 'opacity-60')}>
          <div className="flex items-center gap-2.5">
            <BotAvatar color={a.color} size={30} />
            <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold">{a.name}</div><div className="text-[11.5px] text-tx3">{a.role} · {a.modelId}</div></div>
            <Switch checked={a.enabled} disabled={!admin} onChange={(v) => toggle(a, v)} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1">
            {a.skills.map((id) => skillMap.get(id)).filter(Boolean).map((sk) => <Pill key={sk!.id} tone="warn"><Sparkles size={9} />{sk!.name}</Pill>)}
            {a.owns.map((o) => <Pill key={o} tone="blue">{OWNS.find((x) => x[0] === o)?.[1]}</Pill>)}
            <Pill>{a.writeMode === 'propose' ? '提案模式' : '草稿模式'}</Pill>
          </div>
          {a.promptExtra && <div className="mt-2 line-clamp-2 text-[12px] text-tx2">{a.promptExtra}</div>}
          <div className="mt-3 flex gap-1.5 border-t border-line2 pt-2.5">
            {admin && <Button size="sm" onClick={() => onEdit(a)}><Settings2 size={12} />配置</Button>}
            <Button size="sm" variant="ghost" onClick={() => setRunsOf(a)}><History size={12} />运行记录</Button>
            <span className="flex-1" />
            {admin && <Button size="sm" variant="ghost" title="删除" onClick={() => remove(a)}><Trash2 size={12} /></Button>}
          </div>
        </div>
      ))}
      <RunsDialog pid={pid} agent={runsOf} onClose={() => setRunsOf(null)} />
    </div>
  )
}

interface RunRow { id: string; trigger: string; status: string; error: string | null; createdAt: number; finishedAt: number | null; usage: { input?: number; output?: number } | null }
const TRIGGER = { discussion_started: '开启讨论', mention: '@提及', proposal_accepted: '提案被采纳', gate_handoff: '交付', feature_split: '特性拆分', manual: '手动' } as Record<string, string>
const RUN_TONE: Record<string, PillTone> = { succeeded: 'ok', failed: 'err', running: 'blue', queued: 'gray', cancelled: 'gray' }

function RunsDialog({ pid, agent, onClose }: { pid: string; agent: AgentConfigDTO | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['runs', agent?.id], enabled: Boolean(agent), queryFn: () => api<{ runs: RunRow[] }>(`/api/projects/${pid}/agents/${agent!.id}/runs`).then((r) => r.runs) })
  return (
    <Modal open={Boolean(agent)} onOpenChange={(v) => !v && onClose()} title={`${agent?.name ?? ''} 的运行记录`} width={620}>
      <div className="scroll max-h-[420px] overflow-auto rounded-lg border border-line">
        {!q.data?.length && <div className="py-10 text-center text-[12.5px] text-tx3">还没有运行记录</div>}
        {q.data?.map((r) => (
          <div key={r.id} className="flex items-center gap-3 border-b border-line2 px-3 py-2 text-[12.5px] last:border-0">
            <Pill tone={RUN_TONE[r.status] ?? 'gray'}>{r.status}</Pill>
            <span className="w-[76px] text-tx2">{TRIGGER[r.trigger] ?? r.trigger}</span>
            <span className="min-w-0 flex-1 truncate text-err">{r.error}</span>
            {r.usage?.input != null && <span className="text-[11.5px] text-tx3">{r.usage.input}/{r.usage.output} tok</span>}
            <span className="text-[11.5px] text-tx3">{r.finishedAt ? `${((r.finishedAt - r.createdAt) / 1000).toFixed(1)}s · ` : ''}{fmtTime(r.createdAt)}</span>
          </div>
        ))}
      </div>
    </Modal>
  )
}

function AgentDialog({ pid, agent, models, onClose }: { pid: string; agent: Partial<AgentConfigDTO> | null; models: string[]; onClose: () => void }) {
  const isNew = agent != null && !agent.id
  const [f, setF] = useState<Partial<AgentConfigDTO>>({})
  const [err, setErr] = useState('')
  const [seen, setSeen] = useState<unknown>(null)
  const qc = useQueryClient()
  const skills = useSkills(pid)
  if (agent !== seen) {
    setSeen(agent)
    setF(agent && !agent.id ? { ...TEMPLATES[4], name: '' } : (agent ?? {}))
    setErr('')
  }
  const set = (patch: Partial<AgentConfigDTO>) => setF((o) => ({ ...o, ...patch }))
  const save = async () => {
    setErr('')
    try {
      const body = { name: f.name, role: f.role, roleKey: f.roleKey, color: f.color, owns: f.owns, modelId: f.modelId, writeMode: f.writeMode, skills: f.skills ?? [], promptExtra: f.promptExtra ?? '', escalationRules: f.escalationRules ?? '' }
      if (isNew) await api(`/api/projects/${pid}/agents`, body)
      else await api(`/api/projects/${pid}/agents/${agent!.id}`, body, 'PATCH')
      await qc.invalidateQueries({ queryKey: ['project', pid] })
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={agent != null} onOpenChange={(v) => !v && onClose()} title={isNew ? '添加智能体' : `配置 ${agent?.name ?? ''}`} width={580} footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!f.name?.trim()} onClick={save}>保存</Button></>}>
      {isNew && (
        <Field label="从模板开始">
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((t, i) => (
              <button key={i} type="button" onClick={() => setF({ ...t, modelId: models[0] })} className={cn('flex h-7 items-center gap-1.5 rounded-[7px] border border-line px-2.5 text-[12.5px] hover:bg-hover', f.role === t.role && 'border-tx2 bg-sel')}>
                <i className="size-2 rounded-full" style={{ background: t.color }} />{t.role}
              </button>
            ))}
          </div>
        </Field>
      )}
      <div className="grid grid-cols-[1fr_1fr_80px] gap-3">
        <Field label="名称" required><Input value={f.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="例如 Linus" /></Field>
        <Field label="角色"><Input value={f.role ?? ''} onChange={(e) => set({ role: e.target.value })} /></Field>
        <Field label="颜色"><input type="color" value={f.color ?? '#5F6670'} onChange={(e) => set({ color: e.target.value })} className="h-8 w-full cursor-pointer rounded-[7px] border border-line bg-transparent" /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="行为模板"><Select value={f.roleKey ?? 'custom'} onChange={(e) => set({ roleKey: e.target.value as AgentConfigDTO['roleKey'] })}>{Object.entries(ROLEKEY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="模型"><Select value={f.modelId ?? models[0] ?? ''} onChange={(e) => set({ modelId: e.target.value })}>{models.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="写入方式"><Select value={f.writeMode ?? 'propose'} onChange={(e) => set({ writeMode: e.target.value as 'propose' | 'draft' })}><option value="propose">提案（需采纳）</option><option value="draft">草稿</option></Select></Field>
      </div>
      <Field label="负责的产物" hint="只能对负责的产物提交提案">
        <div className="flex gap-3">
          {OWNS.map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5 text-[12.5px]">
              <input type="checkbox" checked={f.owns?.includes(k) ?? false} onChange={(e) => set({ owns: e.target.checked ? [...(f.owns ?? []), k] : (f.owns ?? []).filter((x) => x !== k) })} />{l}
            </label>
          ))}
        </div>
      </Field>
      <Field label="技能" hint="挂载的技能会列在系统提示词里，任务相关时智能体会加载完整指令">
        <div className="flex flex-wrap gap-1.5">
          {!skills.data?.length && <span className="text-[12px] text-tx3">还没有技能，在「技能」页创建或导入 SKILL.md</span>}
          {skills.data?.map((sk) => {
            const on = f.skills?.includes(sk.id) ?? false
            return (
              <button key={sk.id} type="button" title={sk.description} onClick={() => set({ skills: on ? (f.skills ?? []).filter((x) => x !== sk.id) : [...(f.skills ?? []), sk.id] })} className={cn('flex h-7 items-center gap-1 rounded-[7px] border px-2 text-[12px]', on ? 'border-tx bg-inv text-invtx' : 'border-line text-tx2 hover:border-tx3')}>
                <Sparkles size={11} />{sk.name}
              </button>
            )
          })}
        </div>
      </Field>
      <Field label="补充提示词" hint="追加到系统提示词，用于约束关注点和输出风格"><Textarea rows={3} value={f.promptExtra ?? ''} onChange={(e) => set({ promptExtra: e.target.value })} /></Field>
      <Field label="升级规则" hint="遇到这些情况时不自行决定，转为待确认问题"><Textarea rows={2} value={f.escalationRules ?? ''} onChange={(e) => set({ escalationRules: e.target.value })} placeholder="例如：涉及金额、合规、跨系统接口变更" /></Field>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}

/* ---------------- 技能 ---------------- */

const useSkills = (pid: string) => useQuery({ queryKey: ['skills', pid], queryFn: () => api<{ skills: SkillDTO[] }>(`/api/projects/${pid}/skills`).then((r) => r.skills) })

const SKILL_TEMPLATES: Partial<SkillDTO>[] = [
  { name: '接口契约评审', description: '起草或审查接口契约时使用', content: '1. 每个接口写明方法、路径、请求与响应字段（类型、必填、约束）。\n2. 列出全部错误码及触发条件。\n3. 分页、排序、幂等键、鉴权方式必须说明。\n4. 与已有接口冲突时用 search_code 查实现并在 sources 中注明。' },
  { name: '验收标准写法', description: '把业务规则写成可自动断言的 Given/When/Then', content: '1. 每条规则至少一条正向、一条反向用例。\n2. Then 必须是可断言的结果。\n3. 数量边界写具体值和边界外一个值。\n4. method 优先 api，其次 e2e。' },
  { name: '数据迁移检查', description: '涉及表结构或数据变更时使用', content: '检查：迁移脚本可回滚；大表加字段的锁影响；历史数据回填策略；灰度期间新旧代码兼容。' },
]

function Skills({ pid, admin, onEdit }: { pid: string; admin: boolean; onEdit: (s: Partial<SkillDTO>) => void }) {
  const q = useSkills(pid)
  const proj = useProject(pid)
  const qc = useQueryClient()
  const remove = async (s: SkillDTO) => {
    if (!confirm(`删除技能「${s.name}」？挂载它的智能体会自动卸载。`)) return
    await api(`/api/projects/${pid}/skills/${s.id}`, undefined, 'DELETE')
    await Promise.all([qc.invalidateQueries({ queryKey: ['skills', pid] }), qc.invalidateQueries({ queryKey: ['project', pid] })])
  }
  return (
    <div className="max-w-[980px]">
      <div className="mb-4 rounded-[10px] bg-soft px-4 py-3 text-[12.5px] leading-relaxed text-tx2">
        技能是可复用的指令包：团队的规范、检查清单、写作口径。挂载到智能体后，它的名称和用途会出现在智能体的提示词里，任务相关时智能体调用 <code className="rounded bg-chip px-1">use_skill</code> 加载全文。兼容 SKILL.md 格式（frontmatter 中的 name / description + 正文）。
      </div>
      {!q.data?.length && (
        <div className="rounded-[10px] border border-dashed border-frame p-5">
          <div className="mb-2 text-[13px] font-medium">从模板开始</div>
          <div className="flex flex-wrap gap-2">{SKILL_TEMPLATES.map((t) => <Button key={t.name} size="sm" disabled={!admin} onClick={() => onEdit(t)}><Sparkles size={12} />{t.name}</Button>)}</div>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
        {q.data?.map((s) => {
          const users = (proj.data?.agents ?? []).filter((a) => a.skills.includes(s.id))
          return (
            <div key={s.id} className="flex flex-col rounded-[10px] border border-line p-3.5">
              <div className="flex items-center gap-2"><Sparkles size={14} className="text-warn" /><span className="text-[13.5px] font-semibold">{s.name}</span></div>
              <div className="mt-1 text-[12px] text-tx2">{s.description || '（未填写用途）'}</div>
              <pre className="mt-2 line-clamp-4 whitespace-pre-wrap rounded-md bg-soft px-2 py-1.5 font-sans text-[11.5px] text-tx3">{s.content}</pre>
              <div className="mt-auto flex items-center gap-1.5 border-t border-line2 pt-2.5 text-[11.5px] text-tx3">
                {users.length ? <>挂载于 {users.map((a) => <span key={a.id} className="rounded bg-chip px-1 text-tx2">{a.name}</span>)}</> : '未挂载'}
                <span className="flex-1" />
                {admin && <Button size="sm" variant="ghost" onClick={() => onEdit(s)}>编辑</Button>}
                {admin && <Button size="sm" variant="ghost" onClick={() => remove(s)}><Trash2 size={12} /></Button>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SkillImport({ pid }: { pid: string }) {
  const qc = useQueryClient()
  const ref = useRef<HTMLInputElement>(null)
  const up = async (f: File) => {
    const fd = new FormData()
    fd.append('file', f)
    const res = await fetch(`/api/projects/${pid}/skills`, { method: 'POST', body: fd, credentials: 'include' })
    if (!res.ok) alert((await res.json()).error?.message ?? '导入失败')
    await qc.invalidateQueries({ queryKey: ['skills', pid] })
    if (ref.current) ref.current.value = ''
  }
  return (
    <>
      <Button onClick={() => ref.current?.click()}><FileUp size={13} />导入 SKILL.md</Button>
      <input ref={ref} type="file" accept=".md,text/markdown" hidden onChange={(e) => e.target.files?.[0] && up(e.target.files[0])} />
    </>
  )
}

function SkillDialog({ pid, skill, onClose }: { pid: string; skill: Partial<SkillDTO> | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<SkillDTO>>({})
  const [seen, setSeen] = useState<unknown>(null)
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  if (skill !== seen) {
    setSeen(skill)
    setF(skill ?? {})
    setErr('')
  }
  const save = async () => {
    try {
      const body = { name: f.name, description: f.description ?? '', content: f.content ?? '' }
      if (skill?.id) await api(`/api/projects/${pid}/skills/${skill.id}`, body, 'PUT')
      else await api(`/api/projects/${pid}/skills`, body)
      await qc.invalidateQueries({ queryKey: ['skills', pid] })
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={skill != null} onOpenChange={(v) => !v && onClose()} title={skill?.id ? `编辑技能 ${skill.name}` : '新建技能'} width={640} footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!f.name?.trim()} onClick={save}>保存</Button></>}>
      <Field label="名称" required><Input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      <Field label="何时使用" hint="一句话，智能体据此判断是否加载"><Input value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="指令" hint="Markdown；写清步骤、检查项和输出要求"><Textarea rows={12} value={f.content ?? ''} onChange={(e) => setF({ ...f, content: e.target.value })} className="font-mono text-[12.5px]" /></Field>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
