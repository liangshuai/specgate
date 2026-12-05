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
  streams: Record<string, { agentId: string; text: string; topic: string }>
  /** agentId → { topic, tool }：只在对应讨论区显示“正在调用” */
  tools: Record<string, { topic: string; tool: string } | null>
  push: (topic: string, messageId: string, agentId: string, delta: string) => void
  done: (messageId: string) => void
  setTool: (agentId: string, v: { topic: string; tool: string } | null) => void
}
export const useStreams = create<StreamState>((set) => ({
  streams: {},
  tools: {},
  push: (topic, messageId, agentId, delta) =>
    set((s) => ({ streams: { ...s.streams, [messageId]: { topic, agentId, text: (s.streams[messageId]?.text ?? '') + delta } } })),
  done: (messageId) =>
    set((s) => {
      const { [messageId]: _, ...rest } = s.streams
      return { streams: rest }
    }),
  setTool: (agentId, v) => set((s) => ({ tools: { ...s.tools, [agentId]: v } })),
}))
