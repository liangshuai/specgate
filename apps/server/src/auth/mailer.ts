import nodemailer, { type Transporter } from 'nodemailer'
import { outbox, eq } from '@specgate/db'
import type { Deps } from '../deps.js'

export interface Mail {
  to: string
  subject: string
  /** 正文段落；action 为主按钮 */
  lines: string[]
  action?: { label: string; url: string }
  footer?: string
}

let transport: Transporter | null | undefined
function getTransport(deps: Deps) {
  if (transport === undefined) transport = deps.env.SMTP_URL ? nodemailer.createTransport(deps.env.SMTP_URL) : null
  return transport
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function renderMail(m: Mail): { text: string; html: string } {
  const text = [...m.lines, m.action ? `${m.action.label}：${m.action.url}` : '', m.footer ?? ''].filter(Boolean).join('\n\n')
  const html = `<!doctype html><html><body style="margin:0;background:#f6f7f8;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#16181d">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;padding:32px;text-align:left">
<tr><td style="padding-bottom:20px"><span style="display:inline-block;width:26px;height:26px;border-radius:7px;background:#F05A23;vertical-align:middle"></span><b style="margin-left:8px;font-size:15px;vertical-align:middle">SpecGate</b></td></tr>
${m.lines.map((l) => `<tr><td style="font-size:14px;line-height:1.75;padding:4px 0">${esc(l)}</td></tr>`).join('')}
${m.action ? `<tr><td style="padding:20px 0 8px"><a href="${esc(m.action.url)}" style="display:inline-block;background:#F05A23;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 22px;border-radius:9px">${esc(m.action.label)}</a></td></tr><tr><td style="font-size:12px;color:#9aa0aa;word-break:break-all">如果按钮无法点击，复制链接到浏览器打开：${esc(m.action.url)}</td></tr>` : ''}
${m.footer ? `<tr><td style="font-size:12px;color:#9aa0aa;padding-top:20px;border-top:1px solid #ebedf0;margin-top:20px">${esc(m.footer)}</td></tr>` : ''}
</table></td></tr></table></body></html>`
  return { text, html }
}

/** 写入 outbox 后异步投递；未配置 SMTP 时只记录（开发环境在 /dev/mail 查看） */
export function sendMail(deps: Deps, m: Mail) {
  const { text, html } = renderMail(m)
  const t = getTransport(deps)
  const row = deps.db.insert(outbox).values({ to: m.to, subject: m.subject, text, html, status: t ? 'pending' : 'logged', createdAt: deps.clock() }).returning({ id: outbox.id }).get()
  if (!t) {
    if (deps.env.NODE_ENV === 'development') deps.log.info(`[mail] to=${m.to} subject=${m.subject}${m.action ? ` link=${m.action.url}` : ''}`)
    return
  }
  t.sendMail({ from: deps.env.MAIL_FROM, to: m.to, subject: m.subject, text, html })
    .then(() => deps.db.update(outbox).set({ status: 'sent', sentAt: deps.clock() }).where(eq(outbox.id, row.id)).run())
    .catch((e: Error) => {
      deps.log.error('[mail] send failed', e.message)
      deps.db.update(outbox).set({ status: 'failed', error: e.message.slice(0, 300) }).where(eq(outbox.id, row.id)).run()
    })
}
