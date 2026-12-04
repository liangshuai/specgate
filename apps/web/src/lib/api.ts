import type { ErrorBody } from '@specgate/shared'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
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
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `请求失败（${res.status}）`)
  }
  return data as T
}
