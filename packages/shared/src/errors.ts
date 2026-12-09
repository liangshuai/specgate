export const ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'INVALID_TRANSITION',
  'GATE_NOT_PASSED',
  'PROPOSAL_CONFLICT',
  'PROPOSAL_STALE',
  'COLLAB_UNAVAILABLE',
  'LLM_ERROR',
  'CONFLICT',
  'RATE_LIMITED',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: unknown }
}

export class DomainError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown) {
    super(message)
    this.name = 'DomainError'
  }
}

export const ERROR_STATUS: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INVALID_TRANSITION: 409,
  GATE_NOT_PASSED: 409,
  PROPOSAL_CONFLICT: 409,
  PROPOSAL_STALE: 409,
  COLLAB_UNAVAILABLE: 503,
  LLM_ERROR: 502,
}
