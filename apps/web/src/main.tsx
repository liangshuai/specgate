import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import './index.css'
import { applyTheme, useUI } from './stores/ui'
import { LoginPage, MfaPage } from './features/auth/LoginPage'
import { ForgotPage, JoinOrgPage, OnboardingPage, RegisterPage, ResetPage, SignupCompletePage, VerifyEmailPage } from './features/auth/AccountFlows'
import { OrgSettingsPage } from './features/org/OrgSettings'
import { HomeRedirect, Shell } from './features/shell/Shell'
import { PoolPage } from './features/pool/PoolPage'
import { SpacePage } from './features/space/SpacePage'
import { InboxPage } from './features/inbox/InboxPage'
import { ChannelPage } from './features/channel/ChannelPage'
import { TeamPage } from './features/team/TeamPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { KbPage } from './features/kb/KbPage'
import { InvitePage } from './features/auth/InvitePage'
import { IterationsPage } from './features/iterations/IterationsPage'
import { SpecsPage } from './features/specs/SpecsPage'
import { ReposPage } from './features/repos/ReposPage'
import { ActivityPage } from './features/activity/ActivityPage'
import { AccountPage } from './features/account/AccountPage'
import { LandingPage } from './features/landing/LandingPage'

applyTheme(useUI.getState().theme)
useUI.subscribe((s) => applyTheme(s.theme))
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(useUI.getState().theme))

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } } })

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/login/mfa', element: <MfaPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/forgot', element: <ForgotPage /> },
  { path: '/reset-password', element: <ResetPage /> },
  { path: '/verify-email', element: <VerifyEmailPage /> },
  { path: '/signup/complete', element: <SignupCompletePage /> },
  { path: '/onboarding', element: <OnboardingPage /> },
  { path: '/invite/:token', element: <InvitePage /> },
  { path: '/join/:token', element: <JoinOrgPage /> },
  { path: '/', element: <LandingPage /> },
  { path: '/app', element: <HomeRedirect /> },
  { path: '/settings', element: <Navigate to="/settings/profile" replace /> },
  { path: '/settings/:tab', element: <AccountPage /> },
  { path: '/org/:oid', element: <Navigate to="general" replace /> },
  { path: '/org/:oid/:tab', element: <OrgSettingsPage /> },
  {
    path: '/p/:pid',
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="pool" replace /> },
      { path: 'pool', element: <PoolPage /> },
      { path: 'r/:num', element: <SpacePage /> },
      { path: 'inbox', element: <InboxPage /> },
      { path: 'c/general', element: <ChannelPage /> },
      { path: 'c/:cid', element: <ChannelPage /> },
      { path: 'iterations', element: <IterationsPage /> },
      { path: 'specs', element: <SpecsPage /> },
      { path: 'repos', element: <ReposPage /> },
      { path: 'agents', element: <ActivityPage /> },
      { path: 'team', element: <TeamPage /> },
      { path: 'kb', element: <KbPage /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/app" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
