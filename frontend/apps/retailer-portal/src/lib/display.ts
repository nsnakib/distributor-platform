import type { Money } from '@distributor/api-client';
import { useFormatters } from '@distributor/ui/i18n';
import { useMemo } from 'react';

const NOON = 'T12:00:00Z';

/** Locale-aware display helpers (Bengali digits in Bangla, tenant time zone, API currency). */
export const useDisplay = () => {
  const formatters = useFormatters();
  return useMemo(
    () => ({
      money: (value: Money) => formatters.money(value.amountMinor, value.currency),
      number: (value: number) => formatters.number(value),
      /** A calendar date (`YYYY-MM-DD`): noon UTC keeps it on the same day in any time zone. */
      day: (value: string) => formatters.date(`${value}${NOON}`),
      dateTime: (value: string) => formatters.dateTime(value),
      date: (value: string) => formatters.date(value),
      percent: (bps: number) => formatters.percentFromBps(bps),
    }),
    [formatters],
  );
};
