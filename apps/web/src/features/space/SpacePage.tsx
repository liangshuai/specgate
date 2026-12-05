import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { PanelRight } from 'lucide-react'
import { REQ_STATUS_LABEL, type MessageDTO, type ProposalDTO, type QuoteRef, type SignoffKey } from '@specgate/shared'
import { Button, cn, IconButton, Pill, Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { useArtifacts, useFocusMap, useReqDoc } from '../../lib/collab'
import { useAppendMessage, useProject, useReq, useReqMessages, useSession } from '../../lib/queries'
import { useTopic } from '../../lib/realtime'
import { useUI } from '../../stores/ui'
import { ArtifactPane, type Tab } from './Artifacts'
import { Composer, MessageList } from './Chat'
import { AcceptanceView, DeliveryBar, HandoffButton, VersionsDialog } from './Delivery'
import { GateDetail } from './Gate'
import { ParticipantsButton, ReqMenu } from './ReqPanels'
import { useRefs } from './Refs'

export function SpacePage() {
  const { pid = '', num = '0' } = useParams()
  const n = Number(num)
  const detail = useReq(pid, n)
  const proj = useProject(pid)
  const session = useSession()
  const req = detail.data?.requirement
  const msgs = useReqMessages(pid, n, req?.id)
  useTopic(req ? `req:${req.id}` : null)
  const qc = useQueryClient()
  const append = useAppendMessage()

  const user = session.data?.user ?? null
  const rd = useReqDoc(pid, n, req && req.status !== 'backlog' ? req.docName : undefined, user ? { id: user.id, name: user.name } : null)
  const artifacts = useArtifacts(rd.doc)
  const focusMap = useFocusMap(rd.provider)

  const [tab, setTab] = useState<Tab>('spec')
  const [flashId, setFlashId] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [quotes, setQuotes] = useState<QuoteRef[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [view, setView] = useState<'split' | 'full' | 'chat'>('split')
  const [toastMsg, setToastMsg] = useState('')
  const [history, setHistory] = useState(false)
  const [gateOpen, setGateOpen] = useState(false)
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null)
  const refs = useRefs(pid, n)
  const toastTimer = useRef<number | undefined>(undefined)
  const toast = useCallback((s: string) => {
    setToastMsg(s)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 2000)
  }, [])
  const panelWidth = useUI((s) => s.panelWidth)
  const setPanelWidth = useUI((s) => s.setPanelWidth)
  const gridRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setQuotes([])
    setReplyTo(null)
    setView('split')
  }, [num])
  const delivered = ['implementing', 'accepting', 'done'].includes(detail.data?.requirement.status ?? '')
  useEffect(() => {
    if (detail.data?.requirement.status === 'accepting') setTab('accept')
  }, [detail.data?.requirement.status])

  const me = proj.data?.me
  const members = proj.data?.members ?? []
  const agents = (proj.data?.agents ?? []).filter((a) => a.enabled)
  const proposals = detail.data?.proposals ?? []

  const canDecide = (p: ProposalDTO) => {
    if (!me) return false
    if (me.perm === 'admin') return true
    if (me.perm !== 'member') return false
    return me.signoff === (p.artifact === 'questions' ? 'spec' : p.artifact)
  }
  const signable = (me?.perm === 'admin' ? ['spec', 'tech', 'ac', 'design'] : me?.perm === 'member' && me.signoff && me.signoff !== 'ux' ? [me.signoff] : []) as SignoffKey[]

  const refCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of msgs.data ?? []) for (const r of x.refs) m.set(r, (m.get(r) ?? 0) + 1)
    return m
  }, [msgs.data])

  const jumpRef = (ref: string) => {
    const no = Number(ref.replace(/^\D+/, ''))
    if (ref.startsWith('R')) {
      const r = artifacts.spec.rules.find((x) => x.no === no)
      setTab('spec')
      if (r) setFlashId(r.id + ':' + Date.now())
    } else if (ref.startsWith('AC')) {
      const x = artifacts.ac.find((y) => y.no === no)
      setTab('ac')
      if (x) setFlashId(x.id + ':' + Date.now())
    } else if (ref.startsWith('D')) {
      const x = artifacts.designs.find((y) => y.no === no)
      setTab('design')
      if (x) setFlashId(x.id + ':' + Date.now())
    } else {
      const q = artifacts.questions.find((y) => y.no === no)
      setTab('qs')
      if (q) setFlashId(q.id + ':' + Date.now())
    }
    if (view === 'chat') setView('split')
  }

  const decide = async (id: string, action: 'accept' | 'reject') => {
    setBusyId(id)
    try {
      const r = await api<{ proposal: ProposalDTO }>(`/api/projects/${pid}/proposals/${id}/${action}`, {})
      qc.setQueryData(['req', pid, n], (d: typeof detail.data) => (d ? { ...d, proposals: d.proposals.map((p) => (p.id === id ? r.proposal : p)) } : d))
      void qc.invalidateQueries({ queryKey: ['req', pid, n] })
      toast(action === 'accept' ? '已采纳，产物已更新' : '已驳回')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  const send = async (body: string, attachmentIds: string[], kbRefs: string[]) => {
    const r = await api<{ message: MessageDTO }>(`/api/projects/${pid}/reqs/${n}/messages`, { body, quotes, attachmentIds, kbRefs, replyTo: replyTo?.id ?? null })
    append(['msgs', req!.id], r.message)
    setQuotes([])
    setReplyTo(null)
  }
  const refOptions = useMemo(
    () => [
      ...artifacts.spec.rules.map((r) => ({ label: `R${r.no ?? '?'}`, text: r.text })),
      ...artifacts.ac.map((x) => ({ label: `AC${x.no ?? '?'}`, text: x.then })),
      ...artifacts.questions.map((q) => ({ label: `Q${q.no ?? '?'}`, text: q.text })),
      ...artifacts.designs.map((d) => ({ label: `D${d.no ?? '?'}`, text: d.title })),
    ],
    [artifacts],
  )

  const sign = async (a: SignoffKey) => {
    try {
      await api(`/api/projects/${pid}/reqs/${n}/signoffs`, { artifact: a })
      await qc.invalidateQueries({ queryKey: ['req', pid, n] })
      toast('已签核，内容变化后会自动失效')
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault()
    const move = (ev: MouseEvent) => {
      const b = gridRef.current?.getBoundingClientRect()
      if (!b) return
      setPanelWidth(Math.max(360, Math.min(b.width - 420, b.right - ev.clientX)))
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  if (detail.isLoading || !req) return <div className="grid h-full place-items-center">{detail.error ? <span className="text-tx3">{(detail.error as Error).message}</span> : <Spinner />}</div>

  const canWrite = me?.perm !== 'readonly'
  if (req.status === 'backlog' || (req.status === 'cancelled' && !detail.data?.versions.length))
    return (
      <div className="grid h-full place-items-center">
        <div className="max-w-[460px] text-center">
          <div className="mb-1 flex items-center justify-center gap-2 text-[15px] font-semibold">REQ-{req.number} {req.title}<Pill>{REQ_STATUS_LABEL[req.status]}</Pill></div>
          <div className="mb-4 text-tx3">{req.status === 'cancelled' ? '需求已关闭，可以在菜单中重新打开' : '需求还在待规划状态，开启讨论后进入需求空间'}</div>
          <div className="flex justify-center gap-2">
            {req.status === 'backlog' && canWrite && <Button variant="primary" onClick={async () => { await api(`/api/projects/${pid}/reqs/${n}/start`, {}); await qc.invalidateQueries({ queryKey: ['req', pid, n] }); await qc.invalidateQueries({ queryKey: ['pool', pid] }) }}>开启讨论</Button>}
            <ReqMenu pid={pid} req={req} isAdmin={me?.perm === 'admin'} canWrite={canWrite} />
          </div>
        </div>
      </div>
    )

  const readOnly = rd.readOnly || !rd.synced
  const statusLine = `${REQ_STATUS_LABEL[req.status]} · 分级 ${req.level} · 已有 ${detail.data?.versions.length ?? 0} 个版本`
  const cols = view === 'full' ? '1fr' : view === 'chat' ? '1fr' : `minmax(420px,1fr) 5px ${panelWidth}px`

  return (
    <div ref={gridRef} className="grid h-full min-h-0" style={{ gridTemplateColumns: cols }}>
      {view !== 'full' && (
        <section className="relative flex min-h-0 min-w-0 flex-col">
          <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line pl-[22px] pr-3.5">
            <div className="flex items-center gap-1.5 whitespace-nowrap text-[15px] font-semibold"><span className="text-[17px] font-normal text-tx3">#</span>REQ-{req.number} {req.title}</div>
            {['cancelled', 'done'].includes(req.status) && <Pill tone={req.status === 'done' ? 'ok' : 'gray'}>{REQ_STATUS_LABEL[req.status]}</Pill>}
            <div className="min-w-0 flex-1 truncate pl-1 text-[12px] text-tx3">{req.description}</div>
            <ParticipantsButton pid={pid} n={n} editable={canWrite && ['drafting', 'discussing', 'ready'].includes(req.status)} />
            <ReqMenu pid={pid} req={req} isAdmin={me?.perm === 'admin'} canWrite={canWrite} />
            <IconButton title="产物面板" active={view === 'split'} onClick={() => setView(view === 'split' ? 'chat' : 'split')}><PanelRight size={16} /></IconButton>
          </header>
          <MessageList messages={msgs.data ?? []} reqId={req.id} members={members} agents={agents} proposals={proposals} canDecide={canDecide} onAccept={(id) => decide(id, 'accept')} onReject={(id) => decide(id, 'reject')} busyId={busyId} onRef={jumpRef} highlight={highlight} onReply={canWrite ? setReplyTo : undefined} />
          <Composer onSend={send} quotes={quotes} removeQuote={(i) => setQuotes((q) => q.filter((_, j) => j !== i))} agents={agents} members={members} refOptions={refOptions} replyTo={replyTo} clearReply={() => setReplyTo(null)} disabled={!['drafting', 'discussing', 'ready'].includes(req.status)} />
        </section>
      )}
      {view === 'split' && <div onMouseDown={startDrag} className="relative cursor-col-resize after:absolute after:inset-y-0 after:left-0.5 after:w-px after:bg-line hover:after:bg-tx3" />}
      {view !== 'chat' && (
        <ArtifactPane
          pid={pid}
          n={n}
          userName={user?.name ?? ''}
          onSelection={() => {}}
          onGate={() => setGateOpen(true)}
          showDesign={artifacts.designs.length > 0 || me?.signoff === 'design' || req.level === 'L3' || members.some((m) => m.role === 'design')}
          refCount={refs.data?.length ?? 0}
          doc={rd.doc}
          a={artifacts}
          provider={rd.provider}
          readOnly={readOnly}
          focusMap={focusMap}
          refCounts={refCounts}
          onQuote={(label, text) => setQuotes((q) => (q.some((x) => x.label === label && x.text === text) ? q : [...q, { label, text }]))}
          onShowRefs={(ref) => setHighlight(`${ref}|${Date.now()}`)}
          flashId={flashId?.split(':')[0] ?? null}
          tab={tab}
          setTab={setTab}
          gate={req.gate}
          status={statusLine}
          synced={rd.synced}
          signable={signable}
          onSign={sign}
          full={view === 'full'}
          onFull={() => setView(view === 'full' ? 'split' : 'full')}
          toast={toast}
          showAccept={delivered}
          topBar={delivered ? <DeliveryBar req={req} /> : undefined}
          gateAction={req.status === 'ready' && req.gate?.passed && signable.includes('spec') ? <HandoffButton pid={pid} n={n} toast={toast} /> : undefined}
          acceptance={<AcceptanceView pid={pid} n={n} req={req} a={artifacts} canDecide={signable.includes('spec')} toast={toast} />}
          onHistory={() => setHistory(true)}
        />
      )}
      <GateDetail pid={pid} n={n} gate={req.gate} open={gateOpen} onOpenChange={setGateOpen} me={members.find((m) => m.userId === user?.id)} editable={['drafting', 'discussing', 'ready'].includes(req.status)} toast={toast} onTarget={(t, id) => { setTab(t); if (id) setFlashId(id + ':' + Date.now()); if (view === 'chat') setView('split') }} />
      <VersionsDialog pid={pid} n={n} open={history} onOpenChange={setHistory} canRestore={!delivered && me?.perm !== 'readonly'} toast={toast} />
      <div className={cn('pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-inv px-3.5 py-1.5 text-[12.5px] text-invtx transition', toastMsg ? 'opacity-100' : 'translate-y-3 opacity-0')}>{toastMsg}</div>
    </div>
  )
}
