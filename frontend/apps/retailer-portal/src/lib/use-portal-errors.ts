import { ApiError, fieldErrorsFromProblem } from '@distributor/api-client';
import { describeFieldError, useErrorMessage } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Plain-words error text for the portal. Codes go through the shared catalogue; a few get their
 * data in (the return window length). Field errors are mapped by field name, first one wins.
 */
export const usePortalErrors = () => {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();

  const message = useCallback(
    (error: unknown): string => {
      if (error instanceof ApiError && error.code === 'RETURN_WINDOW_EXPIRED') {
        const days = error.problem?.data?.returnWindowDays;
        if (typeof days === 'number') return t('portal.returns.windowClosedDays', { days });
      }
      return describe(error);
    },
    [t, describe],
  );

  /** `{ reference: 'This reference is already recorded…' }` from a 400/422 with `errors[]`. */
  const fieldErrors = useCallback(
    (error: unknown): Record<string, string> => {
      if (!(error instanceof ApiError)) return {};
      const result: Record<string, string> = {};
      for (const fieldError of fieldErrorsFromProblem(error.problem)) {
        result[fieldError.field] ??=
          fieldError.code === 'DUPLICATE' && fieldError.field === 'reference'
            ? t('portal.payments.duplicateReference')
            : describeFieldError(t, formatters, error, fieldError);
      }
      return result;
    },
    [t, formatters],
  );

  return { message, fieldErrors };
};
