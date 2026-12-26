import { authSession } from '../auth/instance';
import { ApiError } from './api-error';
import { CSRF_HEADER, getCsrfToken } from './cookies';
import { PROBLEM_CONTENT_TYPE, toProblemDetails } from './problem';

/** Error type of the generated hooks (`TError`); orval reads this export from the mutator. */
export type ErrorType<E> = E extends unknown ? ApiError : never;

/** Per-operation metadata passed by the generated client (`includeSecurity`). */
export interface OperationMeta {
  security?: readonly Record<string, readonly string[]>[];
}

interface ClientConfig {
  /** Value for `Accept-Language` (API design 5.13). */
  language: () => string | undefined;
}

const config: ClientConfig = { language: () => undefined };

export const configureApiClient = (next: Partial<ClientConfig>): void => {
  Object.assign(config, next);
};

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** 401 codes meaning the session is gone for good; the UI must sign in again. */
const SESSION_ENDED = new Set(['AUTH_TOKEN_INVALID', 'AUTH_REQUIRED', 'TENANT_MISMATCH']);

const resolveUrl = (url: string): string =>
  new URL(url, typeof location === 'undefined' ? 'http://localhost' : location.href).toString();

const readBody = async (response: Response): Promise<unknown> => {
  if (response.status === 204 || response.status === 205) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  const type = response.headers.get('Content-Type') ?? '';
  if (type.includes('json')) return JSON.parse(text) as unknown;
  return text;
};

const toApiError = async (response: Response): Promise<ApiError> => {
  let body: unknown = undefined;
  try {
    body = await readBody(response);
  } catch {
    body = undefined;
  }
  const type = response.headers.get('Content-Type') ?? '';
  const problem =
    type.includes(PROBLEM_CONTENT_TYPE) || type.includes('json')
      ? toProblemDetails(body, response.status)
      : null;
  return new ApiError(response.status, problem, response.headers);
};

const isAbort = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');

/**
 * The single place in the frontend that calls `fetch` for `/api/v1` (orval mutator).
 *
 * - Bearer token from the in-memory session for operations secured by `bearer`.
 * - `X-CSRF-Token` from the `__Host-csrf` cookie on every mutation (API design 3.3).
 * - Cookies only for the same origin (`credentials: 'same-origin'`).
 * - On `401 AUTH_TOKEN_EXPIRED`: one refresh (shared with concurrent callers), then one retry.
 * - Non-2xx responses throw `ApiError` carrying the Problem Details.
 * - Resolves to `{ data, status, headers }` as declared by the generated client.
 */
export const apiFetch = async <T>(
  url: string,
  init: RequestInit = {},
  meta: OperationMeta = {},
): Promise<T> => {
  const security = meta.security;
  const usesBearer =
    security === undefined || security.some((requirement) => 'bearer' in requirement);

  const send = async (retried: boolean): Promise<T> => {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', `application/json, ${PROBLEM_CONTENT_TYPE}`);
    const language = config.language();
    if (language) headers.set('Accept-Language', language);
    if (MUTATING.has(method) && !headers.has(CSRF_HEADER)) {
      const csrf = getCsrfToken();
      if (csrf) headers.set(CSRF_HEADER, csrf);
    }
    if (usesBearer) {
      const token = await authSession.getAccessToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try {
      response = await fetch(resolveUrl(url), {
        ...init,
        method,
        headers,
        credentials: 'same-origin',
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw ApiError.network(error);
    }

    if (response.ok) {
      const data = await readBody(response);
      return { data, status: response.status, headers: response.headers } as T;
    }

    const error = await toApiError(response);
    if (usesBearer && response.status === 401) {
      if (error.code === 'AUTH_TOKEN_EXPIRED' && !retried) {
        const refreshed = await authSession.refresh();
        if (refreshed) return send(true);
      } else if (SESSION_ENDED.has(error.code)) {
        authSession.invalidate();
      }
    }
    throw error;
  };

  return send(false);
};
