import type { ApiErrorBody, ErrorCode } from '@shiftcover/domain'

type Extra = Omit<ApiErrorBody['error'], 'code' | 'message'>

/** An expected failure with a stable code the client can act on. Throwing it rolls back the transaction. */
export class HttpError extends Error {
  readonly statusCode: number
  readonly code: ErrorCode
  readonly extra: Extra

  constructor(statusCode: number, code: ErrorCode, message: string, extra: Extra = {}) {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.extra = extra
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...this.extra } }
  }
}

export const badRequest = (message: string) => new HttpError(400, 'BAD_REQUEST', message)
export const forbidden = (message = 'You do not have permission to do that.') =>
  new HttpError(403, 'FORBIDDEN', message)
export const notFound = (message: string) => new HttpError(404, 'NOT_FOUND', message)
export const invalidTransition = (message: string, extra: Extra = {}) =>
  new HttpError(409, 'INVALID_TRANSITION', message, extra)
