import { useParams } from 'react-router'
import type { MessageDTO } from '@specgate/shared'
import { Spinner } from '@specgate/ui'
import { api } from '../../lib/api'
import { useAppendMessage, useChannelMessages, useProject } from '../../lib/queries'
import { useTopic } from '../../lib/realtime'
import { Composer, MessageList } from '../space/Chat'

export function ChannelPage() {
  const { pid = '' } = useParams()
  const proj = useProject(pid)
  const cid = proj.data?.generalChannelId
  const msgs = useChannelMessages(pid, cid)
  const append = useAppendMessage()
  useTopic(cid ? `channel:${cid}` : null)
  if (!proj.data || !cid) return <div className="grid h-full place-items-center"><Spinner /></div>
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line px-[22px]">
        <div className="text-[15px] font-semibold"><span className="mr-1 font-normal text-tx3">#</span>general</div>
        <div className="text-[12px] text-tx3">{proj.data.project.name} 项目公共频道</div>
      </header>
      <MessageList messages={msgs.data ?? []} reqId="" members={proj.data.members} agents={proj.data.agents} proposals={[]} canDecide={() => false} onAccept={() => {}} onReject={() => {}} busyId={null} onRef={() => {}} highlight={null} />
      <Composer
        agents={proj.data.agents}
        quotes={[]}
        removeQuote={() => {}}
        onSend={async (body, attachmentIds) => {
          const r = await api<{ message: MessageDTO }>(`/api/projects/${pid}/channels/${cid}/messages`, { body, quotes: [], attachmentIds })
          append(['chan', cid], r.message)
        }}
      />
    </div>
  )
}
