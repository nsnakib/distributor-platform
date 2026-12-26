import { useFormatters } from '@distributor/ui/i18n';
import { useMemo } from 'react';

/** `1 = Monday ... 7 = Sunday` (contract), labelled in the UI language. */
export const useWeekdays = () => {
  const { locale } = useFormatters();
  return useMemo(() => {
    const monday = Date.UTC(2026, 11, 14); // a Monday
    const label = (day: number, weekday: 'short' | 'long') =>
      new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(
        new Date(monday + (day - 1) * 86_400_000),
      );
    return Array.from({ length: 7 }, (_, index) => ({
      value: String(index + 1),
      short: label(index + 1, 'short'),
      long: label(index + 1, 'long'),
    }));
  }, [locale]);
};
