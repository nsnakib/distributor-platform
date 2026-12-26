import type { FieldError, ProblemDetails } from '../generated/model';

/**
 * Error thrown by the API client for every non-2xx response (RFC 9457 Problem Details) and for
 * network failures (status 0, code NETWORK_ERROR). Clients branch on `code`, never on `title`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problem: ProblemDetails | null;
  readonly headers: Headers | null;

  constructor(
    status: number,
    problem: ProblemDetails | null,
    headers: Headers | null,
    cause?: unknown,
  ) {
    super(problem?.title ?? (status === 0 ? 'Network error' : `HTTP ${status}`), { cause });
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
    this.headers = headers;
    this.code = problem?.code ?? (status === 0 ? 'NETWORK_ERROR' : `HTTP_${status}`);
  }

  static network(cause: unknown): ApiError {
    return new ApiError(0, null, null, cause);
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }

  get requestId(): string | undefined {
    return this.problem?.requestId ?? this.headers?.get('X-Request-Id') ?? undefined;
  }

  get fieldErrors(): FieldError[] {
    return this.problem?.errors ?? [];
  }

  /** Seconds from a `Retry-After` header (delta-seconds or HTTP date), if present. */
  get retryAfterSeconds(): number | undefined {
    const raw = this.headers?.get('Retry-After');
    if (!raw) return undefined;
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
    const date = Date.parse(raw);
    return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;
