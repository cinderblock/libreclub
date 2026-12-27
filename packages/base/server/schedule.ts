/** How far ahead sessions exist and can be booked. */
export const DAYS_AHEAD = 28;

export interface Series {
  id: number;
  weekdays: number[];
  startTime: string;
  durationMinutes: number;
  startsOn: string;
  endsOn: string | null;
}

export function clubToday(timeZone: string, now: Date): string {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

/** The dates and exact times of a series between two club-local dates, inclusive. */
export function occurrences(series: Series, timeZone: string, from: string, to: string) {
  const later = (a: string, b: string) => (a > b ? a : b);
  const last = Temporal.PlainDate.from(series.endsOn && series.endsOn < to ? series.endsOn : to);
  const found: { localDate: string; startsAt: number; endsAt: number }[] = [];
  let date = Temporal.PlainDate.from(later(from, series.startsOn));
  for (; Temporal.PlainDate.compare(date, last) <= 0; date = date.add({ days: 1 })) {
    if (!series.weekdays.includes(date.dayOfWeek)) continue;
    // Wall-clock time in the club's zone, so 6:00 AM stays 6:00 AM when the clocks change.
    const start = date.toZonedDateTime({ timeZone, plainTime: series.startTime });
    found.push({
      localDate: date.toString(),
      startsAt: start.epochMilliseconds,
      endsAt: start.add({ minutes: series.durationMinutes }).epochMilliseconds,
    });
  }
  return found;
}

/** Creates any missing sessions for the coming weeks. Safe to run again at any time. */
export async function extendSchedule(db: D1Database, timeZone: string, now: Date): Promise<number> {
  const today = clubToday(timeZone, now);
  const until = Temporal.PlainDate.from(today).add({ days: DAYS_AHEAD }).toString();
  const { results } = await db
    .prepare(
      `SELECT id, weekdays, start_time AS startTime, duration_minutes AS durationMinutes, starts_on AS startsOn,
         ends_on AS endsOn
       FROM session_template WHERE starts_on <= ?2 AND (ends_on IS NULL OR ends_on >= ?1)`,
    )
    .bind(today, until)
    .all<Omit<Series, 'weekdays'> & { weekdays: string }>();

  const rows = results.flatMap(row => {
    const series: Series = { ...row, weekdays: JSON.parse(row.weekdays) as number[] };
    return occurrences(series, timeZone, today, until)
      .filter(o => o.startsAt > now.getTime())
      .map(o => ({ templateId: series.id, ...o }));
  });
  if (rows.length === 0) return 0;

  // One JSON parameter, because D1 allows only 100 bound parameters per statement.
  const result = await db
    .prepare(
      `INSERT INTO session (template_id, title, host_id, capacity, minimum, local_date, starts_at, ends_at)
       SELECT t.id, t.title, t.host_id, t.capacity, t.minimum, r.value ->> 'localDate', r.value ->> 'startsAt', r.value ->> 'endsAt'
       FROM json_each(?) r JOIN session_template t ON t.id = r.value ->> 'templateId'
       WHERE true
       ON CONFLICT (template_id, local_date) DO NOTHING`,
    )
    .bind(JSON.stringify(rows))
    .run();
  return result.meta.changes;
}

export interface Planned {
  /** Of the series, because the session doesn't exist yet. */
  templateId: number;
  title: string;
  host: string | null;
  localDate: string;
  startsAt: number;
  endsAt: number;
}

/**
 * What the series will add before `until`, past the sessions that exist and can be booked. `more` says whether
 * anything comes after that.
 */
export async function planned(db: D1Database, timeZone: string, until: string, now: Date) {
  const horizon = Temporal.PlainDate.from(clubToday(timeZone, now)).add({ days: DAYS_AHEAD }).toString();
  const [series, made] = await db.batch([
    db
      .prepare(
        `SELECT t.id, t.title, u.name AS host, t.weekdays, t.start_time AS startTime,
           t.duration_minutes AS durationMinutes, t.starts_on AS startsOn, t.ends_on AS endsOn
         FROM session_template t LEFT JOIN auth_user u ON u.id = t.host_id
         WHERE t.ends_on IS NULL OR t.ends_on >= ?`,
      )
      .bind(horizon),
    // The last bookable day has none until the daily run adds them.
    db
      .prepare(`SELECT template_id AS templateId, local_date AS localDate FROM session WHERE local_date >= ?`)
      .bind(horizon),
  ]);
  const existing = made!.results as { templateId: number | null; localDate: string }[];
  const exists = new Set(existing.map(({ templateId, localDate }) => `${templateId} ${localDate}`));
  const rows = series!.results as (Omit<Series, 'weekdays'> & Pick<Planned, 'title' | 'host'> & { weekdays: string })[];
  const last = Temporal.PlainDate.from(until).subtract({ days: 1 }).toString();
  const sessions = rows
    .flatMap(({ title, host, weekdays, ...row }): Planned[] =>
      occurrences({ ...row, weekdays: JSON.parse(weekdays) as number[] }, timeZone, horizon, last).map(times => ({
        templateId: row.id,
        title,
        host,
        ...times,
      })),
    )
    .filter(({ templateId, localDate }) => !exists.has(`${templateId} ${localDate}`))
    .sort((a, b) => a.startsAt - b.startsAt || a.title.localeCompare(b.title));
  const more =
    rows.some(({ endsOn }) => endsOn === null || endsOn >= until) ||
    existing.some(({ localDate }) => localDate >= until);
  return { sessions, more };
}

/**
 * The weekdays (Monday = 1) that nothing is ever on, from these dates on: `from` for sessions, `today` for series.
 * None for a club without a schedule, because it isn't closed, only new.
 */
export async function closedWeekdays(db: D1Database, from: string, today: string): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT d.value AS weekday FROM session_template t, json_each(t.weekdays) d
       WHERE t.ends_on IS NULL OR t.ends_on >= ?2
       UNION SELECT (strftime('%w', local_date) + 6) % 7 + 1 FROM session WHERE local_date >= ?1`,
    )
    .bind(from, today)
    .all<{ weekday: number }>();
  const open = new Set(results.map(({ weekday }) => weekday));
  return open.size === 0 ? [] : [1, 2, 3, 4, 5, 6, 7].filter(weekday => !open.has(weekday));
}

export interface Upcoming {
  id: number;
  title: string;
  startsAt: number;
  endsAt: number;
  /** Free spots. */
  left: number;
}

/** What anyone may see: the sessions on the next few days that have any. */
export async function upcoming(db: D1Database, now: Date, days: number): Promise<Upcoming[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.title, s.starts_at AS startsAt, s.ends_at AS endsAt, max(0, s.capacity - count(b.id)) AS left
       FROM session s LEFT JOIN booking b ON b.session_id = s.id AND b.status = 'booked'
       WHERE s.status = 'scheduled' AND s.starts_at > ?1 AND s.local_date IN (
         SELECT DISTINCT local_date FROM session WHERE status = 'scheduled' AND starts_at > ?1
         ORDER BY local_date LIMIT ?2
       )
       GROUP BY s.id ORDER BY s.starts_at, s.title`,
    )
    .bind(now.getTime(), days)
    .all<Upcoming>();
  return results;
}

/** Stops a series today and cancels its sessions that haven't started. Returns everyone with a place, and the hosts. */
export async function endSeries(db: D1Database, templateId: number, today: string, now: Date) {
  const [affected] = await db.batch([
    db
      .prepare(
        `SELECT DISTINCT b.member_id AS memberId FROM booking b JOIN session s ON s.id = b.session_id
         WHERE s.template_id = ?1 AND s.starts_at > ?2 AND s.status = 'scheduled' AND b.status <> 'cancelled'
         UNION
         SELECT host_id FROM session
         WHERE template_id = ?1 AND starts_at > ?2 AND status = 'scheduled' AND host_id IS NOT NULL`,
      )
      .bind(templateId, now.getTime()),
    db.prepare(`UPDATE session_template SET ends_on = ?2 WHERE id = ?1`).bind(templateId, today),
    db
      .prepare(`UPDATE session SET status = 'cancelled' WHERE template_id = ?1 AND starts_at > ?2`)
      .bind(templateId, now.getTime()),
  ]);
  return ((affected?.results ?? []) as { memberId: string }[]).map(row => row.memberId);
}
