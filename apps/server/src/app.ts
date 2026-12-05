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

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>()
  app.onError(errorHandler)
  app.get('/healthz', (c) => c.json({ ok: true }))
  app.route('/internal', internalRoutes(deps))
  app.route('/hooks/impl', implHookRoutes(deps))
  app.route('/api/auth', authRoutes(deps))
  app.use('/api/*', auth(deps))
  app.get('/api/me', (c) => c.json({ user: c.get('user') && { id: c.get('user').id, email: c.get('user').email, name: c.get('user').name, initials: c.get('user').initials } }))
  app.route('/api/projects', projectRoutes(deps))
  app.route('/api/projects/:pid', reqRoutes(deps))
  app.route('/api/projects/:pid', adminRoutes(deps))
  app.route('/api/me', meRoutes(deps))
  return app
}
