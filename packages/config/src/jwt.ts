import { createHmac, timingSafeEqual } from 'node:crypto'

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

/** 最小 HS256 JWT 实现（server 与 collab 共用，避免两个进程依赖不同 JWT 库） */
export function signJwt(payload: Record<string, unknown>, secret: string, ttlSec: number): string {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec }))
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

export function verifyJwt<T = Record<string, unknown>>(token: string, secret: string): (T & { exp: number }) | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [head, body, sig] = parts as [string, string, string]
  const expect = createHmac('sha256', secret).update(`${head}.${body}`).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { exp: number }
    if (typeof p.exp !== 'number' || p.exp < Date.now() / 1000) return null
    return p
  } catch {
    return null
  }
}
