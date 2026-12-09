import { Hono } from 'hono'
import { desc, outbox } from '@specgate/db'
import type { Deps } from '../deps.js'
import { randomToken } from '../auth/crypto.js'
import { devGrants } from '../auth/providers.js'

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

/** 开发工具：模拟身份提供方 + 邮件查看器。仅在 AUTH_DEV_TOOLS 且非生产环境挂载 */
export function devRoutes(deps: Deps) {
  const r = new Hono()
  const base = deps.env.PUBLIC_URL.replace(/\/$/, '')

  r.get('/idp/authorize', (c) => {
    const q = c.req.query()
    if (!q.redirect_uri?.startsWith(`${base}/api/auth/oauth/`)) return c.text('invalid redirect_uri', 400)
    const hidden = ['state', 'redirect_uri', 'code_challenge'].map((k) => `<input type="hidden" name="${k}" value="${esc(q[k] ?? '')}">`).join('')
    return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>模拟登录</title>
<style>body{font:13px -apple-system,'PingFang SC',sans-serif;background:#f6f7f8;display:grid;place-items:center;min-height:100vh;margin:0;color:#16181d}
form{background:#fff;border-radius:14px;padding:28px;width:320px;box-shadow:0 1px 2px rgba(0,0,0,.04)}h1{font-size:15px;margin:0 0 4px}p{color:#8a9099;margin:0 0 18px;font-size:12px}
label{display:block;font-size:12px;color:#5b616b;margin:12px 0 4px}input[type=text],input[type=email]{width:100%;box-sizing:border-box;border:1px solid #e3e5e8;border-radius:8px;padding:8px 10px;font-size:13px}
.row{display:flex;gap:6px;align-items:center;margin-top:12px;font-size:12px;color:#5b616b}button{margin-top:18px;width:100%;border:0;border-radius:8px;background:#F05A23;color:#fff;font-weight:600;padding:9px;font-size:13px;cursor:pointer}</style>
<form method="post">${hidden}<h1>模拟身份提供方</h1><p>仅用于本地开发与自动化测试</p>
<label>邮箱</label><input type="email" name="email" required value="dev.user@example.com">
<label>姓名</label><input type="text" name="name" required value="开发者">
<div class="row"><input type="checkbox" name="verified" id="v" checked><label for="v" style="margin:0">提供方已验证邮箱</label></div>
<button type="submit">授权并返回</button></form>`)
  })

  r.post('/idp/authorize', async (c) => {
    const f = await c.req.parseBody()
    const redirect = String(f.redirect_uri ?? '')
    if (!redirect.startsWith(`${base}/api/auth/oauth/`)) return c.text('invalid redirect_uri', 400)
    const code = randomToken(24)
    devGrants.set(code, { email: String(f.email).toLowerCase(), name: String(f.name), verified: f.verified === 'on' || f.verified === 'true', codeChallenge: String(f.code_challenge), exp: Date.now() + 60_000 })
    return c.redirect(`${redirect}?${new URLSearchParams({ code, state: String(f.state) })}`)
  })

  r.get('/mail', (c) => c.json({ mails: deps.db.select().from(outbox).orderBy(desc(outbox.id)).limit(50).all() }))
  return r
}
