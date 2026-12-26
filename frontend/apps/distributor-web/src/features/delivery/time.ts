import type { Formatters } from '@distributor/ui/i18n';

/** "14:05" in the person's locale and the phone's own time zone (it is their wall clock). */
export const formatClock = (formatters: Pick<Formatters, 'locale'>, value: string): string =>
  new Intl.DateTimeFormat(formatters.locale, { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  );
