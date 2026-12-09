/** 内存滑动窗口限流（单实例）；多实例部署时替换为 Redis 实现 */
const hits = new Map<string, number[]>()

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfter: number } {
  const arr = (hits.get(key) ?? []).filter((t) => t > now - windowMs)
  if (arr.length >= limit) {
    hits.set(key, arr)
    return { ok: false, retryAfter: Math.ceil((arr[0]! + windowMs - now) / 1000) }
  }
  arr.push(now)
  hits.set(key, arr)
  if (hits.size > 50_000) for (const [k, v] of hits) if (!v.some((t) => t > now - windowMs)) hits.delete(k)
  return { ok: true, retryAfter: 0 }
}

export function resetRateLimit(prefix: string) {
  for (const k of hits.keys()) if (k.startsWith(prefix)) hits.delete(k)
}
