/**
 * Intl formatters (FE-0.05, UX 8.2). Never hard-code currency, time zone or digits: everything
 * comes from the UI language and the tenant settings (`timeZone`, `currency`).
 */
export interface FormatSettings {
  /** UI language: `en` or `bn`. */
  language: string;
  /** Tenant country for the locale region (default BD gives 1,00,000 grouping). */
  region?: string;
  timeZone?: string;
  currency?: string;
}

export const intlLocale = (language: string, region = 'BD'): string => `${language}-${region}`;

const relativeUnits: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
];

export const createFormatters = ({ language, region, timeZone, currency }: FormatSettings) => {
  const locale = intlLocale(language, region);
  const tz = timeZone ? { timeZone } : {};
  return {
    locale,
    number: (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(locale, options).format(value),
    /** Money in minor units (API design 5.11), e.g. 125000 BDT → ৳1,250.00. */
    money: (amountMinor: number, currencyCode = currency) => {
      if (!currencyCode) throw new Error('A currency is required to format money');
      const formatter = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyCode,
      });
      const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
      return formatter.format(amountMinor / 10 ** digits);
    },
    /** Basis points as a percentage: 500 → "5%", 1250 → "12.5%", 5 → "0.05%". */
    percentFromBps: (bps: number) =>
      new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(bps / 10_000),
    dateTime: (value: string | Date) =>
      new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', ...tz }).format(
        new Date(value),
      ),
    date: (value: string | Date) =>
      new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...tz }).format(new Date(value)),
    /** "10 minutes ago"; pair with `dateTime` in a title for the absolute time. */
    relative: (value: string | Date, now: number = Date.now()) => {
      const seconds = Math.round((new Date(value).getTime() - now) / 1000);
      const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      for (const [unit, size] of relativeUnits) {
        if (Math.abs(seconds) >= size || unit === 'second') {
          return formatter.format(Math.round(seconds / size), unit);
        }
      }
      return formatter.format(0, 'second');
    },
    /** A duration in seconds, e.g. 125 → "2 min 5 sec" / "২ মিনিট ৫ সেকেন্ড". */
    duration: (totalSeconds: number) => {
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = Math.max(0, totalSeconds % 60);
      const unit = (value: number, kind: 'minute' | 'second') =>
        new Intl.NumberFormat(locale, { style: 'unit', unit: kind, unitDisplay: 'short' }).format(
          value,
        );
      return minutes > 0
        ? `${unit(minutes, 'minute')}${seconds ? ` ${unit(seconds, 'second')}` : ''}`
        : unit(seconds, 'second');
    },
    list: (items: string[]) =>
      new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items),
  };
};

export type Formatters = ReturnType<typeof createFormatters>;
