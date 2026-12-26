import type { ProblemDetails } from '../generated/model';
import { ApiError } from './api-error';

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Narrow an unknown JSON body to Problem Details; tolerate missing optional members. */
export const toProblemDetails = (body: unknown, status: number): ProblemDetails | null => {
  if (!isRecord(body) || typeof body.code !== 'string') return null;
  return {
    type: typeof body.type === 'string' ? body.type : 'about:blank',
    title: typeof body.title === 'string' ? body.title : '',
    status: typeof body.status === 'number' ? body.status : status,
    code: body.code,
    requestId: typeof body.requestId === 'string' ? body.requestId : '',
    ...(typeof body.detail === 'string' ? { detail: body.detail } : {}),
    ...(typeof body.instance === 'string' ? { instance: body.instance } : {}),
    ...(isRecord(body.data) ? { data: body.data } : {}),
    ...(Array.isArray(body.errors)
      ? {
          errors: body.errors.filter(isRecord).flatMap((e) =>
            typeof e.code === 'string'
              ? [
                  {
                    code: e.code,
                    ...(typeof e.pointer === 'string' ? { pointer: e.pointer } : {}),
                    ...(typeof e.parameter === 'string' ? { parameter: e.parameter } : {}),
                    ...(typeof e.detail === 'string' ? { detail: e.detail } : {}),
                    ...(isRecord(e.data) ? { data: e.data } : {}),
                  },
                ]
              : [],
          ),
        }
      : {}),
  };
};

/**
 * Convert an RFC 6901 JSON Pointer into a dotted form-field path:
 * `/phone` → `phone`, `/lines/0/quantity` → `lines.0.quantity`, `/a~1b` → `a/b`.
 */
export const pointerToFieldPath = (pointer: string): string | null => {
  if (pointer === '' || pointer === '/') return null;
  const normalized = pointer.startsWith('#') ? pointer.slice(1) : pointer;
  if (!normalized.startsWith('/')) return null;
  return normalized
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .join('.');
};

export interface MappedFieldError {
  /** Dotted field path, e.g. `phone` or `lines.0.quantity`. */
  field: string;
  /** Stable field-level code, e.g. `REQUIRED`, `PHONE_INVALID`, `CONFLICT_DUPLICATE`. */
  code: string;
  detail?: string;
  data?: Record<string, unknown>;
}

/**
 * Field errors carried by a problem: every `errors[]` entry with a pointer (or a parameter name),
 * plus `CONFLICT_DUPLICATE` whose field is named in `data.field` (API design 8.1).
 */
export const fieldErrorsFromProblem = (problem: ProblemDetails | null): MappedFieldError[] => {
  if (!problem) return [];
  const mapped: MappedFieldError[] = [];
  for (const error of problem.errors ?? []) {
    const field = error.pointer ? pointerToFieldPath(error.pointer) : (error.parameter ?? null);
    if (!field) continue;
    mapped.push({
      field,
      code: error.code,
      ...(error.detail ? { detail: error.detail } : {}),
      ...(error.data ? { data: error.data } : {}),
    });
  }
  const duplicateField = problem.data?.field;
  if (problem.code === 'CONFLICT_DUPLICATE' && typeof duplicateField === 'string') {
    mapped.push({ field: duplicateField, code: 'CONFLICT_DUPLICATE', data: problem.data ?? {} });
  }
  return mapped;
};

export const problemOf = (error: unknown): ProblemDetails | null =>
  error instanceof ApiError ? error.problem : null;
