import { DomainError, type ReqStatus } from '@specgate/shared'

export type ReqEvent =
  | 'start_discussion'
  | 'first_rule_accepted'
  | 'all_gates_passed'
  | 'content_changed'
  | 'handoff'
  | 'implementation_done'
  | 'accept'
  | 'reject'
  | 'cancel'
  | 'reopen'
  | 'shelve'
  | 'force_done'

const TABLE: Partial<Record<ReqStatus, Partial<Record<ReqEvent, ReqStatus>>>> = {
  backlog: { start_discussion: 'drafting' },
  drafting: { first_rule_accepted: 'discussing', all_gates_passed: 'ready' },
  discussing: { all_gates_passed: 'ready' },
  ready: { content_changed: 'discussing', handoff: 'implementing' },
  implementing: { implementation_done: 'accepting' },
  accepting: { accept: 'done', reject: 'implementing', force_done: 'done' },
  cancelled: { reopen: 'backlog' },
}
// 退回需求池：讨论阶段可以搁置
for (const s of ['drafting', 'discussing', 'ready'] as const) TABLE[s] = { ...TABLE[s], shelve: 'backlog' }
TABLE.implementing = { ...TABLE.implementing, force_done: 'done' }

/** 人工可执行的状态操作（菜单用） */
export const MANUAL_ACTIONS: { ev: 'cancel' | 'reopen' | 'shelve' | 'force_done'; label: string; desc: string; admin: boolean }[] = [
  { ev: 'shelve', label: '退回需求池', desc: '暂停讨论，产物保留，之后可以重新开启', admin: false },
  { ev: 'force_done', label: '直接完成', desc: '跳过剩余的实现 / 验收步骤，直接标记为已完成', admin: true },
  { ev: 'cancel', label: '关闭需求', desc: '不再做，保留全部记录，可以重新打开', admin: false },
  { ev: 'reopen', label: '重新打开', desc: '回到需求池，状态为待规划', admin: false },
]

export function canTransition(from: ReqStatus, ev: ReqEvent): boolean {
  if (ev === 'cancel') return from !== 'done' && from !== 'cancelled'
  return Boolean(TABLE[from]?.[ev])
}

/** 唯一的状态转换入口；非法转换抛 INVALID_TRANSITION */
export function transition(from: ReqStatus, ev: ReqEvent): ReqStatus {
  if (ev === 'cancel' && canTransition(from, ev)) return 'cancelled'
  const to = TABLE[from]?.[ev]
  if (!to) throw new DomainError('INVALID_TRANSITION', `不能在「${from}」状态执行 ${ev}`)
  return to
}

/** 产物是否还允许编辑 */
export function isEditable(status: ReqStatus): boolean {
  return status === 'drafting' || status === 'discussing' || status === 'ready'
}
