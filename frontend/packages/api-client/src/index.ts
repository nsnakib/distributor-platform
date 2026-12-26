export * from './generated/endpoints';
export * from './generated/model';

export { ApiError, isApiError } from './http/api-error';
export {
  fieldErrorsFromProblem,
  pointerToFieldPath,
  problemOf,
  toProblemDetails,
  PROBLEM_CONTENT_TYPE,
  type MappedFieldError,
} from './http/problem';
export { CSRF_COOKIE, CSRF_HEADER, getCsrfToken, readCookie } from './http/cookies';
export { apiFetch, configureApiClient, type ErrorType, type OperationMeta } from './http/fetcher';
export { getTenantSlug, parseTenantHost, TENANT_SLUG_PATTERN, type TenantSurface } from './tenant';
export {
  invalidateApiPath,
  tenantQueryKey,
  withTenantQueryKey,
} from './query/tenant-query-options';
export {
  AuthSession,
  type AuthSessionOptions,
  type AuthTransport,
  type SessionSnapshot,
  type SessionStatus,
  type SignOutReason,
} from './auth/session';
export { authSession } from './auth/instance';

/** `If-Match` value for a resource version (API design 5.7: `ETag: "<version>"`). */
export const ifMatch = (version: number): string => `"${version}"`;
