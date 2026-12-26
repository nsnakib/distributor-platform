import { ApiError, fieldErrorsFromProblem } from '@distributor/api-client';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { notifyError } from '../components/toaster';
import { useFormatters } from '../i18n/format-context';
import { describeError, describeFieldError } from './messages';

/** Key of the form-level server error in react-hook-form (`formState.errors.root.server`). */
export const SERVER_ERROR = 'root.server' as const;

export interface ProblemHandlerOptions<T extends FieldValues> {
  setError?: UseFormSetError<T>;
  /** Form fields that can receive server errors; others go to the form-level summary. */
  fields?: readonly Path<T>[];
  /**
   * Where a non-field error goes when a form is given: `form` (inline, default) or `toast`.
   * Without a form, errors are always toasts.
   */
  fallback?: 'form' | 'toast';
}

export type ProblemOutcome = 'fields' | 'form' | 'toast';

/**
 * FE-1.04: map Problem Details to form fields (JSON Pointer → field) and to translated messages.
 * Field errors are set with the first one focused; everything else becomes an inline form error or
 * a toast (errors persist until dismissed). Unknown codes fall back by HTTP status.
 */
export const useProblemHandler = () => {
  const { t } = useTranslation();
  const formatters = useFormatters();

  return useCallback(
    <T extends FieldValues>(
      error: unknown,
      options: ProblemHandlerOptions<T> = {},
    ): ProblemOutcome => {
      const message = describeError(t, formatters, error);
      const { setError, fields, fallback = 'form' } = options;

      if (error instanceof ApiError && setError) {
        const allowed = fields ? new Set<string>(fields) : null;
        const mapped = fieldErrorsFromProblem(error.problem).filter(
          (fieldError) => !allowed || allowed.has(fieldError.field),
        );
        if (mapped.length > 0) {
          mapped.forEach((fieldError, index) => {
            setError(
              fieldError.field as Path<T>,
              {
                type: fieldError.code,
                message: describeFieldError(t, formatters, error, fieldError),
              },
              { shouldFocus: index === 0 },
            );
          });
          setError(SERVER_ERROR, { type: error.code, message: t('errors.summary') });
          return 'fields';
        }
        if (fallback === 'form') {
          setError(SERVER_ERROR, { type: error.code, message });
          return 'form';
        }
      }

      const requestId = error instanceof ApiError ? error.requestId : undefined;
      notifyError(message, requestId ? t('states.error.requestId', { id: requestId }) : undefined);
      return 'toast';
    },
    [t, formatters],
  );
};

const SERVER_CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * Text for a react-hook-form field error: client (Zod) messages are i18n keys and get translated;
 * server messages (type = API code) are already translated by `useProblemHandler`.
 */
export const useFieldErrorText = () => {
  const { t } = useTranslation();
  return useCallback(
    (error: { type?: unknown; message?: string | undefined } | undefined): string | undefined => {
      if (!error?.message) return undefined;
      return typeof error.type === 'string' && SERVER_CODE.test(error.type)
        ? error.message
        : t(error.message);
    },
    [t],
  );
};
