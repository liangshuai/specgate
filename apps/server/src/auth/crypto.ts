import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const keys = new Map<string, Buffer>()
const keyOf = (secret: string) => {
  let k = keys.get(secret)
  if (!k) keys.set(secret, (k = scryptSync(secret, 'specgate.v1', 32)))
  return k
}

/** AES-256-GCM：v1.<iv>.<tag>.<cipher> */
export function encrypt(secret: string, plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.')
}

export function decrypt(secret: string, box: string): string {
  const [v, iv, tag, enc] = box.split('.')
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('bad ciphertext')
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8')
}

/* ---------- TOTP（RFC 6238，SHA-1，30 秒，6 位） ---------- */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const b of buf) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}
export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, '').replace(/\s/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const i = B32.indexOf(ch)
    if (i < 0) continue
    value = (value << 5) | i
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function totpCode(secretB32: string, counter: number): string {
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const h = createHmac('sha1', base32Decode(secretB32)).update(buf).digest()
  const o = h[h.length - 1]! & 15
  const n = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!
  return String(n % 1_000_000).padStart(6, '0')
}

/** 允许前后各一个时间窗；返回匹配的计数器用于防重放 */
export function verifyTotp(secretB32: string, code: string, now = Date.now()): number | null {
  const c = Math.floor(now / 30_000)
  const v = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(v)) return null
  for (const d of [0, -1, 1]) if (safeEqual(totpCode(secretB32, c + d), v)) return c + d
  return null
}

export const newTotpSecret = () => base32Encode(randomBytes(20))
export const recoveryCode = () => {
  const s = randomBytes(5).toString('hex')
  return `${s.slice(0, 5)}-${s.slice(5)}`
}
