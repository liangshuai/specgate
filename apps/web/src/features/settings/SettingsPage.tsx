import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, cn, Field, Input, Modal, Textarea } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'
import { applyTheme, useUI, type Theme } from '../../stores/ui'
import { PageHeader, Section } from '../common/Page'

type Req = 'required' | 'suggested' | 'none'
type Matrix = Record<'L1' | 'L2' | 'L3', Record<string, Req>>
const CHECKS: [string, string, string][] = [
  ['rules_present', 'G0 需求规格', '至少有一条业务规则'],
  ['rules_agreed', 'G0 需求规格', '规则全部达成共识'],
  ['no_vague_words', 'G0 需求规格', '没有模糊词'],
  ['questions_closed', 'G0 需求规格', '待确认问题全部关闭'],
  ['out_of_scope', 'G0 需求规格', '写明不做什么'],
  ['spec_signed', 'G0 需求规格', '需求规格签核'],
  ['tech_contract', 'G1 技术方案', '接口契约已定义'],
  ['tech_boundary', 'G1 技术方案', '改动边界已说明'],
  ['tech_signed', 'G1 技术方案', '技术方案签核'],
  ['ac_coverage', 'G2 验收标准', '每条规则至少一条验收标准'],
  ['ac_auto_ratio', 'G2 验收标准', '可自动化验证比例达标'],
  ['ux_checks', 'G2 验收标准', '体验检查项已列出'],
  ['ac_signed', 'G2 验收标准', '验收标准签核'],
]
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
      {admin && <div className="flex items-center gap-2"><Button variant="primary" disabled={!dirty || !f.name.trim()} onClick={save}>保存</Button>{saved && <span className="text-[12px] text-ok">已保存</span>}</div>}
    </Section>
  )
}

function GateRules({ pid, admin }: { pid: string; admin: boolean }) {
  const q = useQuery({ queryKey: ['gate-rules', pid], queryFn: () => api<{ matrix: Matrix; vagueWords: string[] }>(`/api/projects/${pid}/gate-rules`) })
  const [m, setM] = useState<Matrix | null>(null)
  const [words, setWords] = useState('')
  const [msg, setMsg] = useState('')
  const qc = useQueryClient()
  useEffect(() => {
    if (q.data) {
      setM(q.data.matrix)
      setWords(q.data.vagueWords.join('、'))
    }
  }, [q.data])
  if (!m) return null
  const save = async () => {
    const vagueWords = words.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean)
    await api(`/api/projects/${pid}/gate-rules`, { matrix: m, vagueWords }, 'PUT')
    await qc.invalidateQueries({ queryKey: ['gate-rules', pid] })
    void qc.invalidateQueries({ queryKey: ['req', pid] })
    setMsg('已保存，进行中的需求已按新规则重算门禁')
    setTimeout(() => setMsg(''), 2500)
  }
  let lastGroup = ''
  return (
    <Section title="门禁规则" desc="按需求分级配置每项检查：必须项未通过会阻塞交付，建议项只提示。点击单元格切换">
      <table className="w-full border-separate border-spacing-0 text-[12.5px]">
        <thead>
          <tr className="[&>th]:border-b [&>th]:border-line [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:text-[11.5px] [&>th]:font-medium [&>th]:text-tx3">
            <th className="w-[110px]">阶段</th><th>检查项</th>
            {(['L1', 'L2', 'L3'] as const).map((l) => <th key={l} className="w-[72px] !text-center">{l}</th>)}
          </tr>
        </thead>
        <tbody>
          {CHECKS.map(([k, g, label]) => {
            const showG = g !== lastGroup
            lastGroup = g
            return (
              <tr key={k} className="[&>td]:border-b [&>td]:border-line2 [&>td]:px-2 [&>td]:py-1.5">
                <td className="text-[11.5px] text-tx3">{showG ? g : ''}</td>
                <td>{label}</td>
                {(['L1', 'L2', 'L3'] as const).map((l) => {
                  const v = m[l][k] ?? 'none'
                  const [txt, cls] = REQ_UI[v]
                  return (
                    <td key={l} className="text-center">
                      <button disabled={!admin} onClick={() => setM({ ...m, [l]: { ...m[l], [k]: NEXT[v] } })} className={cn('h-[20px] w-[46px] rounded-[5px] text-[11px] font-medium', cls, admin && 'hover:opacity-80')}>{txt}</button>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="mt-4">
        <Field label="模糊词" hint="出现在业务规则中会被标记，需要改成可验证的表述。用顿号或逗号分隔">
          <Textarea disabled={!admin} rows={2} value={words} onChange={(e) => setWords(e.target.value)} />
        </Field>
      </div>
      {admin && <div className="flex items-center gap-2"><Button variant="primary" onClick={save}>保存门禁规则</Button>{msg && <span className="text-[12px] text-ok">{msg}</span>}</div>}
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
    nav('/')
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
