import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'system'

interface UIState {
  theme: Theme
  panelWidth: number
  setTheme: (t: Theme) => void
  setPanelWidth: (w: number) => void
}

export const useUI = create<UIState>()(
  persist(
    (set) => ({
      theme: 'light',
      panelWidth: 560,
      setTheme: (theme) => set({ theme }),
      setPanelWidth: (panelWidth) => set({ panelWidth }),
    }),
    { name: 'sg-ui' },
  ),
)

export function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** 智能体流式输出：messageId → 已到达的文字 */
interface StreamState {
  streams: Record<string, { agentId: string; text: string; reqId: string }>
  tools: Record<string, string | null>
  push: (reqId: string, messageId: string, agentId: string, delta: string) => void
  done: (messageId: string) => void
  setTool: (agentId: string, tool: string | null) => void
}
export const useStreams = create<StreamState>((set) => ({
  streams: {},
  tools: {},
  push: (reqId, messageId, agentId, delta) =>
    set((s) => ({ streams: { ...s.streams, [messageId]: { reqId, agentId, text: (s.streams[messageId]?.text ?? '') + delta } } })),
  done: (messageId) =>
    set((s) => {
      const { [messageId]: _, ...rest } = s.streams
      return { streams: rest }
    }),
  setTool: (agentId, tool) => set((s) => ({ tools: { ...s.tools, [agentId]: tool } })),
}))
