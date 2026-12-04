import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import './index.css'
import { applyTheme, useUI } from './stores/ui'
import { LoginPage } from './features/auth/LoginPage'
import { HomeRedirect, Shell } from './features/shell/Shell'
import { PoolPage } from './features/pool/PoolPage'
import { SpacePage } from './features/space/SpacePage'
import { InboxPage } from './features/inbox/InboxPage'
import { ChannelPage } from './features/channel/ChannelPage'
import { TeamPage } from './features/team/TeamPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { KbPage } from './features/kb/KbPage'
import { InvitePage } from './features/auth/InvitePage'

applyTheme(useUI.getState().theme)
useUI.subscribe((s) => applyTheme(s.theme))
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(useUI.getState().theme))

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } } })

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/', element: <HomeRedirect /> },
  {
    path: '/p/:pid',
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="pool" replace /> },
      { path: 'pool', element: <PoolPage /> },
      { path: 'r/:num', element: <SpacePage /> },
      { path: 'inbox', element: <InboxPage /> },
      { path: 'c/general', element: <ChannelPage /> },
      { path: 'team', element: <TeamPage /> },
      { path: 'kb', element: <KbPage /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
