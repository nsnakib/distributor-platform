const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a calendar date written `YYYY-MM-DD` that exists. */
export const isIsoDate = (value: string): boolean =>
  DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** Today's calendar date (`YYYY-MM-DD`) in the given IANA time zone (the tenant's). */
export const todayIn = (timeZone: string | undefined, now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

/** A calendar date moved by whole days (`2026-12-01`, -30 → `2026-11-01`). */
export const addDays = (date: string, days: number): string => {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
};
