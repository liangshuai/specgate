import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, RotateCw, Square } from 'lucide-react'
import { BotAvatar, Button, cn, Pill, Spinner, type PillTone } from '@specgate/ui'
import { api } from '../../lib/api'
import { useProject } from '../../lib/queries'
import { useStreams } from '../../stores/ui'
import { fmtTime, PageHeader, Tabs } from '../common/Page'

interface Run {
  id: string
  agentId: string
  agentName: string
  agentColor: string
  trigger: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  error: string | null
  usage: { input: number; output: number } | null
  req: { id: string; number: number; title: string } | null
  context: string | null
  input: string
  proposals: number
  steps: { tool: string; at: number }[]
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}
const TRIGGER: Record<string, string> = { discussion_started: '开启讨论', mention: '讨论中被提及', proposal_accepted: '规则被采纳', gate_handoff: '交付', feature_split: '特性拆分', channel_qa: '频道问答', manual: '手动检查' }
const TOOL: Record<string, string> = { read_artifacts: '读取产物', read_messages: '读取讨论', search_kb: '检索知识库', read_kb_doc: '阅读文档', propose_change: '提交提案', search_code: '检索代码', read_code: '阅读代码', list_code_files: '浏览目录', search_specs: '检索历史规约', read_spec: '阅读历史规约', use_skill: '加载技能', submit_split: '提交拆分' }
const ST: Record<Run['status'], [string, PillTone]> = { queued: ['排队中', 'gray'], running: ['运行中', 'blue'], succeeded: ['完成', 'ok'], failed: ['失败', 'err'], cancelled: ['已取消', 'gray'] }
const FILTERS = [['all', '全部'], ['active', '进行中'], ['failed', '失败']] as const
const dur = (r: Run) => (r.startedAt ? `${(((r.finishedAt ?? Date.now()) - r.startedAt) / 1000).toFixed(1)}s` : '—')

/** 智能体动态：每个智能体在做什么、排了多少任务、每次运行调用了哪些工具 */
export function ActivityPage() {
  const { pid = '' } = useParams()
  const proj = useProject(pid)
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all')
  const [agent, setAgent] = useState<string>('')
  const [open, setOpen] = useState<string | null>(null)
  const qc = useQueryClient()
  const runs = useQuery({
    queryKey: ['runs', pid, filter, agent],
    queryFn: () => api<{ runs: Run[] }>(`/api/projects/${pid}/runs?limit=120${filter !== 'all' ? `&status=${filter}` : ''}${agent ? `&agent=${agent}` : ''}`).then((r) => r.runs),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'running' || r.status === 'queued') ? 2500 : 15_000),
  })
  const all = useQuery({ queryKey: ['runs', pid, 'summary'], queryFn: () => api<{ runs: Run[] }>(`/api/projects/${pid}/runs?limit=200`).then((r) => r.runs), refetchInterval: 5000 })
  const streams = useStreams((s) => s.streams)
  const canWrite = proj.data?.me.perm !== 'readonly'
  const act = async (r: Run, a: 'cancel' | 'retry') => {
    await api(`/api/projects/${pid}/runs/${r.id}/${a}`, {})
    await qc.invalidateQueries({ queryKey: ['runs', pid] })
  }
  const dayAgo = Date.now() - 86400_000
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="智能体动态" desc="智能体的实时状态、任务队列和每次运行的步骤。失败的任务可以重试，排队或运行中的可以取消" />
      <div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2.5 border-b border-line2 px-[22px] py-3">
        {proj.data?.agents.map((a) => {
          const mine = (all.data ?? []).filter((r) => r.agentId === a.id)
          const running = mine.find((r) => r.status === 'running')
          const queued = mine.filter((r) => r.status === 'queued').length
          const today = mine.filter((r) => r.createdAt > dayAgo)
          const ok = today.filter((r) => r.status === 'succeeded').length
          const live = running ? Object.values(streams).find((s) => s.agentId === a.id) : undefined
          return (
            <button key={a.id} onClick={() => setAgent(agent === a.id ? '' : a.id)} className={cn('rounded-[10px] border border-line p-2.5 text-left hover:border-tx3', agent === a.id && 'border-tx shadow-[0_0_0_1px_var(--tx)]', !a.enabled && 'opacity-55')}>
              <div className="flex items-center gap-2">
                <span className="relative"><BotAvatar color={a.color} size={26} />{running && <i className="absolute -right-0.5 -top-0.5 size-2.5 animate-pulse rounded-full bg-ok ring-2 ring-panel" />}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold">{a.name}<span className="ml-1.5 text-[11.5px] font-normal text-tx3">{a.role}</span></div>
                  <div className="truncate text-[11.5px] text-tx3">{!a.enabled ? '已停用' : running ? `正在处理 ${running.req ? `REQ-${running.req.number}` : running.context ?? ''}` : queued ? '等待中' : '空闲'}</div>
                </div>
              </div>
              <div className="mt-2 flex gap-3 text-[11.5px] text-tx3">
                <span>排队 <b className="text-tx">{queued}</b></span>
                <span>24h 运行 <b className="text-tx">{today.length}</b></span>
                <span>成功 <b className="text-tx">{today.length ? Math.round((ok / today.length) * 100) : 0}%</b></span>
              </div>
              {live && <div className="mt-1.5 line-clamp-2 rounded-md bg-soft px-2 py-1 text-[11.5px] text-tx2">{live.text.slice(-120)}</div>}
            </button>
          )
        })}
      </div>
      <Tabs tabs={FILTERS} value={filter} onChange={setFilter} right={agent ? <Button size="sm" variant="ghost" onClick={() => setAgent('')}>清除智能体筛选</Button> : null} />
      <div className="scroll min-h-0 flex-1 overflow-auto px-[22px] py-3">
        {runs.isLoading && <Spinner />}
        {!runs.isLoading && !runs.data?.length && <div className="py-16 text-center text-[12.5px] text-tx3">没有运行记录</div>}
        <div className="overflow-hidden rounded-[10px] border border-line">
          {runs.data?.map((r) => (
            <div key={r.id} className="border-b border-line2 last:border-0">
              <div onClick={() => setOpen(open === r.id ? null : r.id)} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[12.5px] hover:bg-soft">
                <ChevronRight size={13} className={cn('shrink-0 text-tx3 transition', open === r.id && 'rotate-90')} />
                <BotAvatar color={r.agentColor} size={20} />
                <span className="w-[56px] shrink-0 font-medium">{r.agentName}</span>
                <Pill tone={ST[r.status][1]}>{r.status === 'running' && <Spinner size={9} />}{ST[r.status][0]}</Pill>
                <span className="w-[86px] shrink-0 text-tx2">{TRIGGER[r.trigger] ?? r.trigger}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.req ? <Link onClick={(e) => e.stopPropagation()} to={`/p/${pid}/r/${r.req.number}`} className="hover:underline"><span className="font-mono text-[11px] text-tx3">REQ-{r.req.number}</span> {r.req.title}</Link> : <span className="text-tx2">{r.context}</span>}
                  {r.input && <span className="ml-2 text-tx3">“{r.input.slice(0, 60)}”</span>}
                </span>
                <span className="flex shrink-0 gap-1">
                  {r.steps.slice(0, 6).map((s, i) => <span key={i} title={TOOL[s.tool] ?? s.tool} className="rounded bg-chip px-1 text-[10.5px] text-tx2">{(TOOL[s.tool] ?? s.tool).slice(0, 4)}</span>)}
                  {r.steps.length > 6 && <span className="text-[10.5px] text-tx3">+{r.steps.length - 6}</span>}
                </span>
                {r.proposals > 0 && <span className="shrink-0 text-[11.5px] text-tx2">提案 {r.proposals}</span>}
                <span className="w-[48px] shrink-0 text-right text-[11.5px] text-tx3">{dur(r)}</span>
                <span className="w-[86px] shrink-0 text-right text-[11.5px] text-tx3">{fmtTime(r.createdAt)}</span>
              </div>
              {open === r.id && (
                <div className="grid grid-cols-[1fr_260px] gap-4 bg-soft px-10 py-3 text-[12px]">
                  <div>
                    <div className="mb-1 font-medium text-tx2">运行步骤</div>
                    {!r.steps.length && <div className="text-tx3">{r.status === 'queued' ? '尚未开始' : '没有工具调用'}</div>}
                    <ol className="space-y-1">
                      {r.steps.map((s, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <span className="grid size-4 place-items-center rounded-full bg-chip text-[10px] text-tx2">{i + 1}</span>
                          <span>{TOOL[s.tool] ?? s.tool}</span><span className="font-mono text-[11px] text-tx3">{s.tool}</span>
                          <span className="ml-auto text-[11px] text-tx3">{r.startedAt ? `+${((s.at - r.startedAt) / 1000).toFixed(1)}s` : ''}</span>
                        </li>
                      ))}
                    </ol>
                    {r.input && <><div className="mb-1 mt-3 font-medium text-tx2">触发内容</div><div className="whitespace-pre-wrap rounded-md border border-line bg-panel px-2 py-1.5 text-tx2">{r.input}</div></>}
                    {r.error && <><div className="mb-1 mt-3 font-medium text-err">错误</div><div className="rounded-md bg-errbg px-2 py-1.5 text-err">{r.error}</div></>}
                  </div>
                  <div className="space-y-1 text-tx2">
                    <div>入队 {fmtTime(r.createdAt)}</div>
                    {r.startedAt && <div>开始 {fmtTime(r.startedAt)}</div>}
                    {r.finishedAt && <div>结束 {fmtTime(r.finishedAt)} · 用时 {dur(r)}</div>}
                    {r.usage && <div>Token 输入 {r.usage.input} · 输出 {r.usage.output}</div>}
                    <div className="flex gap-1.5 pt-2">
                      {canWrite && (r.status === 'queued' || r.status === 'running') && <Button size="sm" onClick={() => act(r, 'cancel')}><Square size={11} />取消</Button>}
                      {canWrite && (r.status === 'failed' || r.status === 'cancelled' || r.status === 'succeeded') && <Button size="sm" onClick={() => act(r, 'retry')}><RotateCw size={11} />{r.status === 'succeeded' ? '再运行一次' : '重试'}</Button>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
