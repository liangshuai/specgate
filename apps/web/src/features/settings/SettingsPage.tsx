import { Fragment, useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { CHECK_CATALOG } from '@specgate/domain'
import { useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, cn, Field, Input, Modal, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'
import { applyTheme, useUI, type Theme } from '../../stores/ui'
import { PageHeader, Section, Switch } from '../common/Page'

type Req = 'required' | 'suggested' | 'none'
type Matrix = Record<'L1' | 'L2' | 'L3', Record<string, Req>>
const NEXT: Record<Req, Req> = { required: 'suggested', suggested: 'none', none: 'required' }
const REQ_UI: Record<Req, [string, string]> = { required: ['必须', 'bg-inv text-invtx'], suggested: ['建议', 'bg-warnbg text-warn'], none: ['—', 'bg-chip text-tx3'] }
const COLORS = ['#1F2329', '#E0662E', '#2C8C6A', '#2F6FEB', '#C2410C', '#7C5C3B', '#D6453D', '#0E7490']

export function SettingsPage() {
  const { pid = '' } = useParams()
  const proj = useProject(pid)
  const admin = proj.data?.me.perm === 'admin'
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="项目设置" desc={admin ? undefined : '只有管理员可以修改项目设置'} />
      <div className="scroll min-h-0 flex-1 overflow-auto px-7 py-5">
        <div className="max-w-[820px]">
          {proj.data && <Basic pid={pid} admin={admin} />}
          <GateRules pid={pid} admin={admin} />
          <Appearance />
          {admin && proj.data && <Danger pid={pid} name={proj.data.project.name} />}
        </div>
      </div>
    </div>
  )
}

function Basic({ pid, admin }: { pid: string; admin: boolean }) {
  const p = useProject(pid).data!.project
  const [f, setF] = useState({ name: p.name, description: p.description, color: p.color, abbr: p.abbr })
  const [saved, setSaved] = useState(false)
  const qc = useQueryClient()
  useEffect(() => setF({ name: p.name, description: p.description, color: p.color, abbr: p.abbr }), [p.name, p.description, p.color, p.abbr])
  const dirty = f.name !== p.name || f.description !== p.description || f.color !== p.color || f.abbr !== p.abbr
  const setVisibility = async (visibility: 'org' | 'private') => {
    await api(`/api/projects/${pid}/visibility`, { visibility }, 'PATCH')
    await qc.invalidateQueries({ queryKey: ['project', pid] })
  }
  const save = async () => {
    await api(`/api/projects/${pid}/settings`, f, 'PATCH')
    await Promise.all([qc.invalidateQueries({ queryKey: ['project', pid] }), qc.invalidateQueries({ queryKey: ['projects'] })])
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }
  return (
    <Section title="基本信息">
      <div className="grid grid-cols-[1fr_90px] gap-3">
        <Field label="项目名称"><Input disabled={!admin} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="简称"><Input disabled={!admin} maxLength={2} value={f.abbr} onChange={(e) => setF({ ...f, abbr: e.target.value })} /></Field>
      </div>
      <Field label="简介"><Input disabled={!admin} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="颜色">
        <div className="flex gap-2">
          {COLORS.map((c) => <button key={c} disabled={!admin} type="button" onClick={() => setF({ ...f, color: c })} className={cn('size-6 rounded-[7px] ring-offset-2 ring-offset-panel', c === f.color && 'ring-2 ring-tx')} style={{ background: c }} />)}
        </div>
      </Field>
      <Field label="可见性">
        <div className="grid grid-cols-2 gap-2">
          {([['org', '组织内公开', '组织成员可在项目列表中看到并自行加入'], ['private', '私有', '仅受邀成员可见；组织管理员始终可进入']] as const).map(([k, t, d]) => (
            <button key={k} type="button" disabled={!admin} onClick={() => setVisibility(k)} className={cn('rounded-[9px] border px-3 py-2 text-left disabled:cursor-default', p.visibility === k ? 'border-brand bg-brandbg/50' : 'border-line hover:border-tx3')}>
              <div className="text-[12.5px] font-medium">{t}</div><div className="text-[11.5px] text-tx3">{d}</div>
            </button>
          ))}
        </div>
      </Field>
      {admin && <div className="flex items-center gap-2"><Button variant="primary" disabled={!dirty || !f.name.trim()} onClick={save}>保存</Button>{saved && <span className="text-[12px] text-ok">已保存</span>}</div>}
    </Section>
  )
}

interface Custom { id: string; gate: 'G0' | 'G1' | 'G2'; label: string; description: string; confirmBy: 'spec' | 'tech' | 'ac' | 'ux' | 'design' | 'admin'; levels: Record<'L1' | 'L2' | 'L3', Req> }
interface Policy { matrix: Matrix; vagueWords: string[]; autoRatio: Record<'L1' | 'L2' | 'L3', number>; customChecks: Custom[]; allowWaiver: boolean }
const LV = ['L1', 'L2', 'L3'] as const
const LV_DESC = { L1: '全自动：小改动，智能体直接实现', L2: '规约驱动：常规需求，规约齐全后实现', L3: '人工主导：高风险或体验敏感，设计与方案必须评审' }
const STAGES = { G0: ['G0 需求规格', '讨论清楚做什么、不做什么'], G1: ['G1 设计与技术方案', '界面怎么呈现、代码怎么改'], G2: ['G2 验收标准', '怎样算做对了'] } as const
const CONFIRM_BY = { admin: '管理员', spec: '需求规格签核人', design: '设计签核人', tech: '技术方案签核人', ac: '验收标准签核人' } as const

function ModeCell({ v, onChange, disabled }: { v: Req; onChange: (r: Req) => void; disabled: boolean }) {
  const [txt, cls] = REQ_UI[v]
  return <button disabled={disabled} title="点击切换：必须 → 建议 → 不检查" onClick={() => onChange(NEXT[v])} className={cn('h-[20px] w-[46px] rounded-[5px] text-[11px] font-medium', cls, !disabled && 'hover:opacity-80')}>{txt}</button>
}

function GateRules({ pid, admin }: { pid: string; admin: boolean }) {
  const q = useQuery({ queryKey: ['gate-rules', pid], queryFn: () => api<Policy>(`/api/projects/${pid}/gate-rules`) })
  const [p, setP] = useState<Policy | null>(null)
  const [word, setWord] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const qc = useQueryClient()
  useEffect(() => {
    if (q.data) setP(q.data)
  }, [q.data])
  if (!p) return null
  const dirty = JSON.stringify(p) !== JSON.stringify(q.data)
  const save = async () => {
    try {
      await api(`/api/projects/${pid}/gate-rules`, p, 'PUT')
      await qc.invalidateQueries({ queryKey: ['gate-rules', pid] })
      void qc.invalidateQueries({ queryKey: ['req', pid] })
      void qc.invalidateQueries({ queryKey: ['pool', pid] })
      setMsg(['已保存，讨论中的需求已按新规则重算门禁', true])
    } catch (e) {
      setMsg([(e as Error).message, false])
    }
    setTimeout(() => setMsg(null), 3000)
  }
  const setMode = (l: (typeof LV)[number], k: string, v: Req) => setP({ ...p, matrix: { ...p.matrix, [l]: { ...p.matrix[l], [k]: v } } })
  const setCustom = (i: number, patch: Partial<Custom>) => setP({ ...p, customChecks: p.customChecks.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const th = '[&>th]:border-b [&>th]:border-line [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:text-[11.5px] [&>th]:font-medium [&>th]:text-tx3'
  return (
    <Section title="门禁规则" desc="交给智能体实现之前必须满足的条件。按需求分级配置，讨论中的需求实时计算">
      <div className="mb-4 grid grid-cols-3 gap-2.5 text-[12px]">
        <div className="rounded-lg bg-soft p-2.5"><b className="text-tx">自动检查</b><div className="mt-0.5 text-tx3">根据产物内容和签核状态实时判断，下表配置每项在各分级是否必须</div></div>
        <div className="rounded-lg bg-soft p-2.5"><b className="text-tx">人工确认</b><div className="mt-0.5 text-tx3">自动无法判断的事项（如安全评审），由指定签核人在门禁详情中确认</div></div>
        <div className="rounded-lg bg-soft p-2.5"><b className="text-tx">豁免</b><div className="mt-0.5 text-tx3">特殊情况下管理员可以豁免未通过项，必须填写原因，记录在讨论区和交付记录中</div></div>
      </div>
      <div className="mb-2 flex gap-4 text-[11.5px] text-tx3">{LV.map((l) => <span key={l}><b className="text-tx2">{l}</b> {LV_DESC[l]}</span>)}</div>
      <table className="w-full border-separate border-spacing-0 text-[12.5px]">
        <thead><tr className={th}><th>检查项</th>{LV.map((l) => <th key={l} className="w-[64px] !text-center">{l}</th>)}</tr></thead>
        <tbody>
          {(['G0', 'G1', 'G2'] as const).map((g) => (
            <Fragment key={g}>
              <tr><td colSpan={4} className="bg-soft px-2 py-1 text-[11.5px] font-semibold text-tx2">{STAGES[g][0]}<span className="ml-2 font-normal text-tx3">{STAGES[g][1]}</span></td></tr>
              {(Object.entries(CHECK_CATALOG) as [string, (typeof CHECK_CATALOG)[keyof typeof CHECK_CATALOG]][]).filter(([, c]) => c.gate === g).map(([k, c]) => (
                <tr key={k} className="[&>td]:border-b [&>td]:border-line2 [&>td]:px-2 [&>td]:py-1.5">
                  <td>
                    <div className="font-medium">{c.name}</div>
                    <div className="text-[11.5px] text-tx3">{c.how}{k === 'ac_auto_ratio' && '（阈值见下方）'}</div>
                  </td>
                  {LV.map((l) => <td key={l} className="text-center"><ModeCell disabled={!admin} v={(p.matrix[l][k] ?? 'none') as Req} onChange={(v) => setMode(l, k, v)} /></td>)}
                </tr>
              ))}
              {p.customChecks.map((c, i) => c.gate === g && (
                <tr key={c.id} className="[&>td]:border-b [&>td]:border-line2 [&>td]:px-2 [&>td]:py-1.5">
                  <td>
                    <div className="flex items-center gap-1.5">
                      <input disabled={!admin} value={c.label} onChange={(e) => setCustom(i, { label: e.target.value })} className="h-6 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 font-medium outline-none hover:border-line focus:border-tx3" />
                      <span className="rounded bg-bluebg px-1 text-[10.5px] text-blue">人工</span>
                      <select disabled={!admin} value={c.confirmBy} onChange={(e) => setCustom(i, { confirmBy: e.target.value as Custom['confirmBy'] })} className="h-6 rounded border border-line bg-panel px-1 text-[11.5px] outline-none">
                        {Object.entries(CONFIRM_BY).map(([k, l]) => <option key={k} value={k}>{l}确认</option>)}
                      </select>
                      {admin && <button title="删除" onClick={() => setP({ ...p, customChecks: p.customChecks.filter((_, j) => j !== i) })} className="text-tx3 hover:text-err"><Trash2 size={12} /></button>}
                    </div>
                    <input disabled={!admin} value={c.description} onChange={(e) => setCustom(i, { description: e.target.value })} placeholder="什么情况下算通过" className="mt-0.5 h-6 w-full rounded border border-transparent bg-transparent px-1 text-[11.5px] text-tx3 outline-none hover:border-line focus:border-tx3" />
                  </td>
                  {LV.map((l) => <td key={l} className="text-center"><ModeCell disabled={!admin} v={c.levels[l]} onChange={(v) => setCustom(i, { levels: { ...c.levels, [l]: v } })} /></td>)}
                </tr>
              ))}
              {admin && (
                <tr><td colSpan={4} className="px-2 py-1"><button onClick={() => setP({ ...p, customChecks: [...p.customChecks, { id: `c_${Date.now().toString(36)}`, gate: g, label: g === 'G0' ? '业务方确认' : g === 'G1' ? '安全评审' : '性能基线', description: '', confirmBy: 'admin', levels: { L1: 'none', L2: 'suggested', L3: 'required' } }] })} className="flex items-center gap-1 text-[11.5px] text-tx3 hover:text-tx"><Plus size={11} />添加人工检查项</button></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className="mt-5 grid grid-cols-[1fr_1fr] gap-5">
        <Field label="可自动验证比例阈值" hint="api / e2e / unit 方式的验收标准占比">
          <div className="flex gap-2">
            {LV.map((l) => (
              <label key={l} className="flex items-center gap-1 text-[12px] text-tx2">
                {l}
                <input disabled={!admin} type="number" min={0} max={100} step={5} value={Math.round(p.autoRatio[l] * 100)} onChange={(e) => setP({ ...p, autoRatio: { ...p.autoRatio, [l]: Math.min(100, Math.max(0, Number(e.target.value))) / 100 } })} className="h-7 w-[56px] rounded-md border border-line bg-panel px-1.5 text-right text-[12.5px] outline-none focus:border-tx3" />%
              </label>
            ))}
          </div>
        </Field>
        <Field label="门禁豁免" hint="关闭后只能通过修改产物让检查项通过">
          <label className="flex items-center gap-2 text-[12.5px]"><Switch checked={p.allowWaiver} disabled={!admin} onChange={(v) => setP({ ...p, allowWaiver: v })} />允许管理员填写原因后豁免未通过项</label>
        </Field>
      </div>
      <Field label="模糊词表" hint="规则中出现这些词时「无模糊词」检查不通过，需要改成可验证的表述">
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line p-1.5">
          {p.vagueWords.map((w) => (
            <span key={w} className="inline-flex items-center gap-1 rounded-md bg-chip px-1.5 py-0.5 text-[12px]">{w}{admin && <button onClick={() => setP({ ...p, vagueWords: p.vagueWords.filter((x) => x !== w) })} className="text-tx3 hover:text-tx">×</button>}</span>
          ))}
          {admin && <input value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && word.trim()) { e.preventDefault(); setP({ ...p, vagueWords: [...new Set([...p.vagueWords, ...word.split(/[、,，\s]+/).filter(Boolean)])] }); setWord('') } }} placeholder="输入后回车添加" className="h-6 min-w-[120px] flex-1 bg-transparent px-1 text-[12px] outline-none" />}
        </div>
      </Field>
      {admin && (
        <div className="flex items-center gap-2">
          <Button variant="primary" disabled={!dirty} onClick={save}>保存门禁规则</Button>
          {dirty && <Button onClick={() => setP(q.data!)}>放弃修改</Button>}
          {msg && <span className={cn('text-[12px]', msg[1] ? 'text-ok' : 'text-err')}>{msg[0]}</span>}
        </div>
      )}
    </Section>
  )
}

function Appearance() {
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const opts: [Theme, string][] = [['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']]
  return (
    <Section title="外观" desc="只影响当前浏览器">
      <div className="inline-flex gap-0.5 rounded-[8px] border border-line p-0.5">
        {opts.map(([k, l]) => (
          <button key={k} onClick={() => { setTheme(k); applyTheme(k) }} className={cn('h-[26px] rounded-[6px] px-3 text-[12.5px] text-tx2', theme === k && 'bg-sel font-medium text-tx')}>{l}</button>
        ))}
      </div>
    </Section>
  )
}

function Danger({ pid, name }: { pid: string; name: string }) {
  const [del, setDel] = useState(false)
  const [confirmName, setConfirmName] = useState('')
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const leave = async () => {
    await qc.invalidateQueries({ queryKey: ['projects'] })
    nav('/app')
  }
  const archive = async () => {
    if (!confirm(`归档「${name}」？归档后不再出现在项目列表，数据保留。`)) return
    await api(`/api/projects/${pid}/archive`, {})
    await leave()
  }
  const remove = async () => {
    try {
      await api(`/api/projects/${pid}`, { confirmName }, 'DELETE')
      await leave()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Section title="危险操作" danger>
      <div className="flex items-center gap-3 border-b border-line2 pb-3">
        <div className="flex-1"><div className="text-[13px] font-medium">归档项目</div><div className="text-[12px] text-tx3">从项目列表隐藏，所有数据保留</div></div>
        <Button onClick={archive}>归档</Button>
      </div>
      <div className="flex items-center gap-3 pt-3">
        <div className="flex-1"><div className="text-[13px] font-medium">删除项目</div><div className="text-[12px] text-tx3">永久删除需求、讨论、产物、版本和知识库，无法恢复</div></div>
        <Button variant="danger" onClick={() => setDel(true)}>删除</Button>
      </div>
      <Modal open={del} onOpenChange={setDel} title="删除项目" footer={<><Button onClick={() => setDel(false)}>取消</Button><Button variant="danger" disabled={confirmName !== name} onClick={remove}>永久删除</Button></>}>
        <div className="text-[13px]">此操作无法撤销。请输入项目名称 <b>{name}</b> 确认。</div>
        <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoFocus />
        {err && <div className="text-[12.5px] text-err">{err}</div>}
      </Modal>
    </Section>
  )
}
