import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, Bot, Hash, Info, ListPlus, MessagesSquare, Settings2, Trash2 } from 'lucide-react'
import type { ChannelDTO, MessageDTO } from '@specgate/shared'
import { Button, Field, Input, Modal, Select, Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { useAppendMessage, useChannelMessages, usePool, useProject, useSession } from '../../lib/queries'
import { useTopic } from '../../lib/realtime'
import { Composer, MessageList } from '../space/Chat'

/**
 * 项目频道：跨需求的交流场所——公告、技术选型、口径讨论、@智能体基于知识库答疑。
 * 频道不产生规约；讨论出新需求时，用消息上的「转为需求」放进需求池。
 */
export function ChannelPage() {
  const { pid = '', cid: cidParam } = useParams()
  const proj = useProject(pid)
  const me = useSession().data?.user
  const ch = cidParam ? proj.data?.channels.find((c) => c.id === cidParam) : proj.data?.channels.find((c) => c.name === 'general')
  const cid = ch?.id
  const msgs = useChannelMessages(pid, cid)
  const append = useAppendMessage()
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null)
  const [toReq, setToReq] = useState<MessageDTO | null>(null)
  const [settings, setSettings] = useState(false)
  const [about, setAbout] = useState(false)
  useTopic(cid ? `channel:${cid}` : null)
  if (!proj.data) return <div className="grid h-full place-items-center"><Spinner /></div>
  if (!ch) return <div className="grid h-full place-items-center text-tx3">频道不存在或已删除</div>
  const isAdmin = proj.data.me.perm === 'admin'
  const canManage = isAdmin || ch.createdBy === me?.id
  const canWrite = proj.data.me.perm !== 'readonly'
  const agents = proj.data.agents.filter((a) => a.enabled)
  const empty = (msgs.data ?? []).filter((m) => m.authorKind !== 'system').length === 0
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line pl-[22px] pr-3.5">
        <div className="flex items-center text-[15px] font-semibold"><span className="mr-1 font-normal text-tx3">#</span>{ch.name}</div>
        <div className="min-w-0 flex-1 truncate text-[12px] text-tx3">{ch.description || '项目频道'}</div>
        {ch.archivedAt && <span className="rounded bg-warnbg px-1.5 text-[11.5px] text-warn">已归档</span>}
        <button title="频道说明" onClick={() => setAbout(true)} className="grid size-7 place-items-center rounded-[7px] text-tx2 hover:bg-hover"><Info size={15} /></button>
        {canManage && <button title="频道设置" onClick={() => setSettings(true)} className="grid size-7 place-items-center rounded-[7px] text-tx2 hover:bg-hover"><Settings2 size={15} /></button>}
      </header>
      {empty && !msgs.isLoading && <ChannelIntro ch={ch} agentNames={agents.map((a) => a.name)} />}
      <MessageList
        messages={msgs.data ?? []}
        channelId={cid}
        members={proj.data.members}
        agents={proj.data.agents}
        proposals={[]}
        canDecide={() => false}
        onAccept={() => {}}
        onReject={() => {}}
        busyId={null}
        onRef={() => {}}
        highlight={null}
        onReply={canWrite && !ch.archivedAt ? setReplyTo : undefined}
        onToRequirement={canWrite ? setToReq : undefined}
      />
      <Composer
        agents={agents}
        members={proj.data.members}
        quotes={[]}
        removeQuote={() => {}}
        replyTo={replyTo}
        clearReply={() => setReplyTo(null)}
        disabled={Boolean(ch.archivedAt) || !canWrite}
        placeholder={`在 #${ch.name} 里讨论 · @${agents[0]?.name ?? '智能体'} 会检索知识库回答 · 回复智能体的消息可以追问`}
        onSend={async (body, attachmentIds, kbRefs) => {
          const r = await api<{ message: MessageDTO }>(`/api/projects/${pid}/channels/${cid}/messages`, { body, quotes: [], attachmentIds, kbRefs, replyTo: replyTo?.id ?? null })
          append(['chan', cid], r.message)
        }}
      />
      <ToRequirementDialog pid={pid} msg={toReq} onClose={() => setToReq(null)} />
      <ChannelSettings pid={pid} ch={ch} open={settings} onOpenChange={setSettings} />
      <Modal open={about} onOpenChange={setAbout} title={`#${ch.name}`}>
        <ChannelIntro ch={ch} agentNames={agents.map((a) => a.name)} inline />
      </Modal>
    </div>
  )
}

function ChannelIntro({ ch, agentNames, inline }: { ch: ChannelDTO; agentNames: string[]; inline?: boolean }) {
  const items = [
    [MessagesSquare, '跨需求交流', '公告、技术选型、业务口径等不属于单个需求的讨论放在这里；单个需求的讨论去需求空间，那里的结论会沉淀成规约。'],
    [Bot, '@智能体答疑', `@${agentNames.join(' / @') || '智能体'} 会先检索知识库再回答，并注明出处；回复它的消息可以继续追问。点输入框下方的书本图标可以附上指定文档。`],
    [ListPlus, '转为需求', '讨论中冒出的新需求，鼠标移到消息上点「转为需求」，消息原文会成为需求描述并进入需求池。'],
    [Archive, '管理', '频道创建者和管理员可以改名、归档或删除频道；general 是默认频道，不能删除。'],
  ] as const
  return (
    <div className={inline ? '' : 'mx-[22px] mt-4 rounded-[12px] border border-line bg-soft p-4'}>
      {!inline && <div className="mb-3 text-[14px] font-semibold">欢迎来到 #{ch.name}</div>}
      {ch.description && <div className="mb-3 text-[12.5px] text-tx2">{ch.description}</div>}
      <div className="grid grid-cols-2 gap-3">
        {items.map(([Icon, t, d]) => (
          <div key={t} className="flex gap-2.5">
            <Icon size={15} className="mt-0.5 shrink-0 text-tx3" />
            <div><div className="text-[12.5px] font-medium">{t}</div><div className="text-[12px] leading-relaxed text-tx3">{d}</div></div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ToRequirementDialog({ pid, msg, onClose }: { pid: string; msg: MessageDTO | null; onClose: () => void }) {
  const pool = usePool(pid)
  const [title, setTitle] = useState('')
  const [featureId, setFeatureId] = useState('')
  const [err, setErr] = useState('')
  const nav = useNavigate()
  const qc = useQueryClient()
  const [seen, setSeen] = useState<string | null>(null)
  if (msg && msg.id !== seen) {
    setSeen(msg.id)
    setTitle(msg.body.split('\n')[0]!.replace(/@\S+\s?/g, '').slice(0, 40))
    setErr('')
  }
  const submit = async () => {
    try {
      const r = await api<{ requirement: { number: number } }>(`/api/projects/${pid}/messages/${msg!.id}/to-requirement`, { title, featureId: featureId || null })
      await qc.invalidateQueries({ queryKey: ['pool', pid] })
      onClose()
      nav(`/p/${pid}/pool?highlight=${r.requirement.number}`)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={Boolean(msg)} onOpenChange={(v) => !v && onClose()} title="转为需求" footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!title.trim()} onClick={submit}>放入需求池</Button></>}>
      <div className="rounded-lg bg-soft px-3 py-2 text-[12.5px] text-tx2">{msg?.body}</div>
      <Field label="需求标题" required><Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></Field>
      <Field label="所属特性"><Select value={featureId} onChange={(e) => setFeatureId(e.target.value)}><option value="">无</option>{pool.data?.features.filter((f) => f.status !== 'closed').map((f) => <option key={f.id} value={f.id}>F{f.number} {f.name}</option>)}</Select></Field>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}

function ChannelSettings({ pid, ch, open, onOpenChange }: { pid: string; ch: ChannelDTO; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [name, setName] = useState(ch.name)
  const [desc, setDesc] = useState(ch.description)
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const isGeneral = ch.name === 'general'
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setErr('')
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: ['project', pid] })
      after?.()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={(v) => { if (v) { setName(ch.name); setDesc(ch.description) } onOpenChange(v) }} title="频道设置" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" onClick={() => run(() => api(`/api/projects/${pid}/channels/${ch.id}`, { name, description: desc }, 'PATCH'), () => onOpenChange(false))}>保存</Button></>}>
      <Field label="名称" hint="文字、数字、- 和 _"><Input disabled={isGeneral} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="用途"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="这个频道讨论什么" /></Field>
      {!isGeneral && (
        <div className="flex gap-2 border-t border-line2 pt-3">
          <Button onClick={() => run(() => api(`/api/projects/${pid}/channels/${ch.id}`, { archived: !ch.archivedAt }, 'PATCH'), () => onOpenChange(false))}><Archive size={12} />{ch.archivedAt ? '取消归档' : '归档频道'}</Button>
          <Button variant="danger" onClick={() => confirm(`删除 #${ch.name} 及其全部消息？此操作无法撤销。`) && run(() => api(`/api/projects/${pid}/channels/${ch.id}`, undefined, 'DELETE'), () => { onOpenChange(false); nav(`/p/${pid}/c/general`) })}><Trash2 size={12} />删除频道</Button>
        </div>
      )}
      <div className="text-[11.5px] text-tx3">归档后频道只读、从侧边栏收起，消息保留；删除会同时删除全部消息。</div>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}

export function NewChannelDialog({ pid, open, onOpenChange }: { pid: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const submit = async () => {
    try {
      const r = await api<{ channel: ChannelDTO }>(`/api/projects/${pid}/channels`, { name: name.trim(), description: desc })
      await qc.invalidateQueries({ queryKey: ['project', pid] })
      onOpenChange(false)
      setName('')
      setDesc('')
      nav(`/p/${pid}/c/${r.channel.id}`)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="新建频道" footer={<><Button onClick={() => onOpenChange(false)}>取消</Button><Button variant="primary" disabled={!name.trim()} onClick={submit}>创建</Button></>}>
      <div className="rounded-lg bg-soft px-3 py-2 text-[12px] leading-relaxed text-tx2">频道用于跨需求的交流：技术选型、业务口径、发布公告、向智能体提问。单个需求的讨论请在需求空间进行。</div>
      <Field label="名称" required hint="例如：技术选型、招聘口径、发布通知">
        <div className="flex items-center gap-1"><Hash size={14} className="text-tx3" /><Input value={name} onChange={(e) => setName(e.target.value.replace(/\s/g, '-'))} autoFocus /></div>
      </Field>
      <Field label="用途"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="这个频道讨论什么" /></Field>
      {err && <div className="text-[12.5px] text-err">{err}</div>}
    </Modal>
  )
}
