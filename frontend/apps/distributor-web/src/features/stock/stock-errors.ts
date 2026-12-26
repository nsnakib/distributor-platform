import { isApiError } from '@distributor/api-client';
import { useErrorMessage, useProblemHandler } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useCallback } from 'react';
import { get, type FieldValues, type UseFormSetError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/** A react-hook-form field error as `useFieldErrorText` reads it. */
export type FieldErrorLike = { type?: unknown; message?: string | undefined } | undefined;

/** The error of the field at `path` in a form's `formState.errors`. */
export const read = (errors: object, path: string): FieldErrorLike => {
  const error: unknown = get(errors, path);
  return error as FieldErrorLike;
};

/** Business refusals of the stock module (API design 8.x) that carry their own wording here. */
export const STOCK_ERROR_CODES = [
  'ADJUSTMENT_SELF_APPROVAL',
  'ADJUSTMENT_INVALID_TRANSITION',
  'STOCK_INSUFFICIENT',
  'STOCK_COUNT_INVALID',
  'OPENING_IMPORT_AFTER_GO_LIVE',
  'OPENING_IMPORT_ALREADY_APPLIED',
] as const;
export type StockErrorCode = (typeof STOCK_ERROR_CODES)[number];

export const stockErrorCode = (error: unknown): StockErrorCode | undefined =>
  isApiError(error) ? STOCK_ERROR_CODES.find((code) => code === error.code) : undefined;

/** Smallest `availableBase` the API reported in `errors[].data` of a STOCK_INSUFFICIENT problem. */
export const availableOf = (error: unknown): number | undefined => {
  if (!isApiError(error)) return undefined;
  const values = error.fieldErrors
    .map((entry) => entry.data?.availableBase)
    .filter((value): value is number => typeof value === 'number');
  return values.length > 0 ? Math.max(0, Math.min(...values)) : undefined;
};

/** User-facing text of any error: the stock wording for stock refusals, the shared one otherwise. */
export const useStockErrorMessage = () => {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  return useCallback(
    (error: unknown): string => {
      const code = stockErrorCode(error);
      if (!code) return describe(error);
      const available = code === 'STOCK_INSUFFICIENT' ? availableOf(error) : undefined;
      return available === undefined
        ? t(`stock.errors.${code}`)
        : t('stock.errors.STOCK_INSUFFICIENT_AVAILABLE', {
            available: formatters.number(available),
          });
    },
    [t, formatters, describe],
  );
};

/**
 * Show a failed save on a form: field errors go to the fields, stock refusals become the form-level
 * message with the stock wording, everything else follows the shared handler.
 */
export const useStockFormProblem = () => {
  const handleProblem = useProblemHandler();
  const message = useStockErrorMessage();
  return useCallback(
    <T extends FieldValues>(error: unknown, setError: UseFormSetError<T>) => {
      const code = stockErrorCode(error);
      if (code) {
        setError('root.server', { type: code, message: message(error) });
        return;
      }
      handleProblem(error, { setError });
    },
    [handleProblem, message],
  );
};
