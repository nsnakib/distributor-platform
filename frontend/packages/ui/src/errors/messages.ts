import { ApiError, type MappedFieldError } from '@distributor/api-client';
import type { TFunction } from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { Formatters } from '../i18n/format';
import { useFormatters } from '../i18n/format-context';
import { errorMessageKey, isFieldErrorCode, isKnownErrorCode } from './catalogue';

const numberFrom = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const fieldName = (t: TFunction, field: unknown): string =>
  typeof field === 'string'
    ? t(`errors.fieldNames.${field}`, { defaultValue: field })
    : t('errors.fieldNames.default');

/** Values available to every error message (ICU variables). */
const messageValues = (t: TFunction, f: Formatters, error: ApiError) => {
  const data = error.problem?.data ?? {};
  const retryAfter = error.retryAfterSeconds;
  return {
    n: numberFrom(data.attemptsRemaining) ?? 0,
    seconds: retryAfter ?? 60,
    time: retryAfter !== undefined ? f.duration(retryAfter) : t('errors.time.unknown'),
    field: fieldName(t, data.field),
    resource: fieldName(t, data.resource),
  };
};

/** Translate any thrown value into a user-facing message (never a raw code, UX 8.3). */
export const describeError = (t: TFunction, f: Formatters, error: unknown): string => {
  if (!(error instanceof ApiError)) return t('errors.status.default');
  return t(errorMessageKey(error.code, error.status), messageValues(t, f, error));
};

/** Message for one field error: field codes (8.7) first, then problem codes, then the detail. */
export const describeFieldError = (
  t: TFunction,
  f: Formatters,
  error: ApiError,
  fieldError: MappedFieldError,
): string => {
  if (isFieldErrorCode(fieldError.code)) return t(`errors.fields.${fieldError.code}`);
  if (isKnownErrorCode(fieldError.code)) {
    return t(`errors.codes.${fieldError.code}`, {
      ...messageValues(t, f, error),
      field: fieldName(t, fieldError.data?.field ?? fieldError.field),
    });
  }
  return t('errors.status.400');
};

export const useErrorMessage = () => {
  const { t } = useTranslation();
  const formatters = useFormatters();
  return useCallback((error: unknown) => describeError(t, formatters, error), [t, formatters]);
};
