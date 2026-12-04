import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { MessageDTO, ProjectDTO, UserDTO } from '@specgate/shared'
import { api } from './api'
import type { InboxItem, PoolData, ProjectBundle, ReqDetail } from './types'

export const useSession = () => useQuery({ queryKey: ['session'], queryFn: () => api<{ user: UserDTO | null }>('/api/auth/session'), staleTime: Infinity })
export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: () => api<{ projects: ProjectDTO[]; inbox: number }>('/api/projects') })
export const useProject = (pid: string) => useQuery({ queryKey: ['project', pid], queryFn: () => api<ProjectBundle>(`/api/projects/${pid}`) })
export const usePool = (pid: string) => useQuery({ queryKey: ['pool', pid], queryFn: () => api<PoolData>(`/api/projects/${pid}/pool`) })
export const useReq = (pid: string, num: number) => useQuery({ queryKey: ['req', pid, num], queryFn: () => api<ReqDetail>(`/api/projects/${pid}/reqs/${num}`) })
export const useReqMessages = (pid: string, num: number, reqId: string | undefined) =>
  useQuery({ queryKey: ['msgs', reqId], enabled: Boolean(reqId), queryFn: () => api<{ messages: MessageDTO[] }>(`/api/projects/${pid}/reqs/${num}/messages`).then((r) => r.messages) })
export const useChannelMessages = (pid: string, cid: string | null | undefined) =>
  useQuery({ queryKey: ['chan', cid], enabled: Boolean(cid), queryFn: () => api<{ messages: MessageDTO[] }>(`/api/projects/${pid}/channels/${cid}/messages`).then((r) => r.messages) })
export const useInbox = (pid: string) => useQuery({ queryKey: ['inbox', pid], queryFn: () => api<{ items: InboxItem[] }>(`/api/projects/${pid}/inbox`).then((r) => r.items) })

export function useAppendMessage() {
  const qc = useQueryClient()
  return (key: unknown[], m: MessageDTO) =>
    qc.setQueryData<MessageDTO[]>(key, (old) => {
      if (!old) return old
      if (old.some((x) => x.id === m.id)) return old
      return [...old, m]
    })
}
