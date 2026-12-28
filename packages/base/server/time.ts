/** Session times are always shown in the club's time zone, because that is where people have to be. */
export function sessionTime(startsAt: Date, endsAt: Date, timeZone: string) {
  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { timeZone, ...options }).format(date);
  return {
    day: format(startsAt, { weekday: 'long', month: 'long', day: 'numeric' }),
    start: format(startsAt, { hour: 'numeric', minute: '2-digit' }),
    end: format(endsAt, { hour: 'numeric', minute: '2-digit' }),
  };
}

/** Minutes past midnight on the club's clock. */
export function minutesOf(at: number, timeZone: string) {
  const { hour, minute } = Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(timeZone);
  return hour * 60 + minute;
}

/** For example "Pacific Time". */
export function zoneName(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longGeneric' }).formatToParts();
  return parts.find(part => part.type === 'timeZoneName')?.value ?? timeZone;
}

/** Without the weekday, such as "January 5". */
export const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    // Only when it could be mistaken for another year's.
    ...(Math.abs(Date.parse(date) - Date.now()) > 180 * 86_400_000 && { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(date));
