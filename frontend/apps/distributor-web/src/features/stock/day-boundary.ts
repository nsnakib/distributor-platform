const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Start or end of a calendar day (browser time zone) as the ISO instant the API expects. */
export const dayBoundary = (date: string, end: boolean): string | undefined =>
  DATE.test(date)
    ? new Date(`${date}T${end ? '23:59:59.999' : '00:00:00.000'}`).toISOString()
    : undefined;
