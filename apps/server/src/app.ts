import { Hono } from 'hono'
import type { Deps } from './deps.js'
import type { AppEnv } from './context.js'
import { auth, errorHandler } from './middleware.js'
import { authRoutes } from './routes/auth.js'
import { projectRoutes } from './routes/projects.js'
import { reqRoutes } from './routes/reqs.js'
import { internalRoutes } from './routes/internal.js'
import { adminRoutes, implHookRoutes } from './routes/admin.js'
import { meRoutes } from './routes/me.js'
import { accountRoutes } from './routes/account.js'
import { orgInviteAcceptRoute, orgRoutes } from './routes/orgs.js'
import { notificationRoutes } from './routes/notifications.js'
import { devRoutes } from './routes/dev.js'
import { sessionView } from './auth/view.js'

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>()
  app.onError(errorHandler)
  app.get('/healthz', (c) => c.json({ ok: true }))
  app.route('/internal', internalRoutes(deps))
  app.route('/hooks/impl', implHookRoutes(deps))
  app.route('/api/auth', authRoutes(deps))
  if (deps.env.AUTH_DEV_TOOLS && deps.env.NODE_ENV !== 'production') app.route('/api/dev', devRoutes(deps))
  app.use('/api/*', auth(deps))
  app.get('/api/me', (c) => {
    const via = c.get('via')
    return c.json(sessionView(deps, { user: c.get('user'), sessionId: via.kind === 'session' ? via.sessionId : null }))
  })
  app.route('/api/account', accountRoutes(deps))
  app.route('/api/notifications', notificationRoutes(deps))
  app.route('/api/orgs', orgRoutes(deps))
  app.route('/api/org-invites', orgInviteAcceptRoute(deps))
  app.route('/api/projects', projectRoutes(deps))
  app.route('/api/projects/:pid', reqRoutes(deps))
  app.route('/api/projects/:pid', adminRoutes(deps))
  app.route('/api/me', meRoutes(deps))
  return app
}
