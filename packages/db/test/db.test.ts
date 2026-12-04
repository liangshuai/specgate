import { describe, expect, it } from 'vitest'
import { hashPassword, openTestDb, users, verifyPassword, eq } from '../src/index.js'

describe('db', () => {
  it('迁移后可读写', () => {
    const db = openTestDb()
    db.insert(users).values({ id: 'u1', email: 'a@b.c', name: '黄晴', initials: '黄晴', passwordHash: hashPassword('x'), createdAt: 1 }).run()
    const u = db.select().from(users).where(eq(users.id, 'u1')).get()
    expect(u?.name).toBe('黄晴')
    expect(verifyPassword('x', u!.passwordHash)).toBe(true)
    expect(verifyPassword('y', u!.passwordHash)).toBe(false)
  })
})
