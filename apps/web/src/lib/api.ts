import type { ErrorBody } from '@specgate/shared'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { reason?: string; [k: string]: unknown }) {
    super(message)
  }
}

export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'include',
  })
  const ct = res.headers.get('content-type') ?? ''
  const data = ct.includes('json') ? await res.json() : await res.text()
  if (!res.ok) {
    const e = (data as ErrorBody)?.error
    if (res.status === 401 && !path.startsWith('/api/auth')) window.dispatchEvent(new Event('sg:unauthorized'))
    const details = e?.details as ApiError['details']
    // 邮箱未验证 / 组织要求两步验证：交给全局处理跳转
    if (res.status === 403 && details?.reason) window.dispatchEvent(new CustomEvent('sg:blocked', { detail: details.reason }))
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `请求失败（${res.status}）`, details)
  }
  return data as T
}
