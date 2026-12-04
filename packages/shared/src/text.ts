/** 短哈希：FNV-1a 64 位的 12 位十六进制，前后端同步计算（不依赖 node:crypto） */
export function shortHash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2 ^ c, 2246822519)
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 12)
}

/** 解析消息正文中的 #R2 / #AC3 / #Q1 引用 */
export function parseRefs(body: string): string[] {
  return [...new Set([...body.matchAll(/#((?:R|AC|Q)\d+)/g)].map((m) => m[1]!))]
}

/** 解析 @名字 提及 */
export function parseMentions(body: string, names: string[]): string[] {
  return names.filter((n) => body.includes('@' + n))
}

export function initials(name: string): string {
  const t = name.trim()
  if (/^[一-龥]/.test(t)) return t.slice(-2)
  return t.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
}
