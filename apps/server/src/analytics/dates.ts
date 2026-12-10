const DEFAULT_TIMEZONE = 'America/New_York';

/**
 * Converts an ISO timestamp (or YYYY-MM-DD) into a local calendar YYYY-MM-DD
 * in the rider's canonical timezone (default America/New_York).
 */
export function toLocalIsoDate(
  isoTimestampOrDate: string,
  timezone: string | null | undefined = DEFAULT_TIMEZONE
): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoTimestampOrDate)) {
    return isoTimestampOrDate;
  }
  const tz = timezone?.trim() || DEFAULT_TIMEZONE;
  const date = new Date(isoTimestampOrDate);
  if (!Number.isFinite(date.getTime())) {
    return isoTimestampOrDate.slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
}

export function todayInTimezone(
  timezone: string | null | undefined = DEFAULT_TIMEZONE,
  now: Date = new Date()
): string {
  return toLocalIsoDate(now.toISOString(), timezone);
}
