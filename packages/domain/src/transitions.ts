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

const TABLE: Partial<Record<ReqStatus, Partial<Record<ReqEvent, ReqStatus>>>> = {
  backlog: { start_discussion: 'drafting' },
  drafting: { first_rule_accepted: 'discussing', all_gates_passed: 'ready' },
  discussing: { all_gates_passed: 'ready' },
  ready: { content_changed: 'discussing', handoff: 'implementing' },
  implementing: { implementation_done: 'accepting' },
  accepting: { accept: 'done', reject: 'implementing' },
}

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
