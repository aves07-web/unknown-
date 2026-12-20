export enum DomainErrorCode {
  UNAUTHENTICATED = 'UNAUTHENTICATED',
  AGE_VERIFICATION_REQUIRED = 'AGE_VERIFICATION_REQUIRED',
  CONSENT_REQUIRED = 'CONSENT_REQUIRED',
  PROFILE_INCOMPLETE = 'PROFILE_INCOMPLETE',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  NOT_FOUND = 'NOT_FOUND',
  FORBIDDEN = 'FORBIDDEN',
  BLOCKED_USER = 'BLOCKED_USER',
  DUPLICATE_ACTION = 'DUPLICATE_ACTION',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  SESSION_ALREADY_ENDED = 'SESSION_ALREADY_ENDED',
  REVEAL_ALREADY_COMMITTED = 'REVEAL_ALREADY_COMMITTED',
  QUOTA_EXCEEDED = 'QUOTA_EXCEEDED',
  RATE_LIMITED = 'RATE_LIMITED',
  NETWORK_ERROR = 'NETWORK_ERROR',
}

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly field?: string;
  public readonly retryAfterSeconds?: number;

  constructor(
    code: DomainErrorCode,
    message: string,
    options?: {
      field?: string;
      retryAfterSeconds?: number;
      cause?: unknown;
    }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = 'DomainError';
    this.code = code;
    this.field = options?.field;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}
