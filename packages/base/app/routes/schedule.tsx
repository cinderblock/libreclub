import { Anchor, Badge, Button, Card, Group, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { data, isRouteErrorResponse, Link, useNavigate, useNavigation } from 'react-router';
import modules from '#modules';
import {
  cancelTerms,
  takenAt,
  packTerms,
  weekOf,
  weeksBetween,
  type Barred,
  type CancelTerms,
  type PackTerms,
} from '../../server/allowance';
import { CHECK_IN_EARLY, CHECK_IN_LATE, keptTrack } from '../../server/attendance';
import { beforeCancelling, book, cancelBooking, promotes, type BookResult } from '../../server/booking';
import { appContext } from '../../server/context';
import type { ScheduleEntry } from '../../server/module';
import { tellIfEnough, tellMoved } from '../../server/notify';
import { sessionPacks, usablePacks } from '../../server/packs';
import { closedWeekdays, clubToday, DAYS_AHEAD, planned } from '../../server/schedule';
import { longDate, minutesOf, sessionTime, zoneName } from '../../server/time';
import { isStaff, viewerContext } from '../../server/viewer';
import { BookButton, Standing, useBooking } from '../booking';
import type { BookingAnswer } from '../optimistic';
import { MyPacks } from '../packs';
import { pageTitle, useClub } from '../root';
import {
  afterPaid,
  CancelBy,
  CancelRule,
  Lock,
  StopBar,
  useWeeks,
  WeekBar,
  WeekCounter,
  WeekHeading,
  type ShownWeek,
} from '../week';
import { unbroken } from '../words';
import type { Route } from './+types/schedule';
import styles from './schedule.module.css';

interface Row {
  id: number;
  title: string;
  host: string | null;
  capacity: number;
  startsAt: number;
  endsAt: number;
  status: 'scheduled' | 'cancelled';
  booked: number;
  waiting: number;
  mine: 'booked' | 'waitlisted' | null;
  hosting: number;
  promotes: number;
  localDate: string;
  counted: number;
  freeCancel: number | null;
  /** Whether the viewer has been checked in. */
  here: number | null;
  /** When the viewer got their spot. */
  takenAt: number | null;
  /** The pack it came from, while it counts. */
  packId: number | null;
  /** How many were checked in. Null if nobody kept track. */
  came: number | null;
}

interface Listed extends Omit<Row, 'hosting' | 'promotes' | 'counted' | 'here'>, CancelTerms, PackTerms {
  hosting: boolean;
  promotes: boolean;
  counted: boolean;
  here: boolean;
  day: string;
  start: string;
  end: string;
  /** The start as minutes on the club's clock, to line up the days. */
  minutes: number;
  started: boolean;
  ended: boolean;
  /** For staff, from when people arrive until a while after, if nobody was checked in by then. */
  checkIn: boolean;
}

/** Further ahead than anyone can book. */
interface Later {
  key: string;
  title: string;
  host: string | null;
  start: string;
  end: string;
  minutes: number;
  opens: string;
}

/** The viewer's own, from a module. */
interface Entry extends ScheduleEntry {
  start: string;
  end: string;
  minutes: number;
  ended: boolean;
}

interface Day {
  date: string;
  /** For the list, such as "Monday, December 28". */
  long: string;
  /** For the calendar, such as "Mon 28". */
  short: string;
  when: 'past' | 'today' | 'future';
  sessions: Listed[];
  later: Later[];
  entries: Entry[];
}

const views = ['calendar', 'compact', 'list'] as const;
type View = (typeof views)[number];

/** Kept by the browser, and sent along so that the page arrives in the right view. */
const VIEW_COOKIE = 'schedule-view';
/** `wide` for whoever wants the days without anything as wide as the others. */
const CLOSED_COOKIE = 'schedule-closed-days';

const remember = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
};

/** How many weeks to start with, and to add each time the end comes near. */
const STEP = 2;
const MOST_WEEKS = 52;
/** How many earlier weeks each press adds. */
const STEP_BACK = 4;

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
const monthDay = formatter({ month: 'short', day: 'numeric' });
const longDay = formatter({ weekday: 'long', month: 'long', day: 'numeric' });
const weekday = formatter({ weekday: 'short' });
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const listed = new Intl.ListFormat('en-US');

const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

export { shouldRevalidate } from '../optimistic';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Schedule');

export async function loader({ context, request }: Route.LoaderArgs) {
  const app = context.get(appContext);
  const { club, d1 } = app;
  const viewer = context.get(viewerContext);
  const now = new Date();
  const today = clubToday(club.timeZone, now);
  const packs = await usablePacks(d1, viewer.id, sessionPacks.kind, { words: club.words, today }, now);
  const { searchParams } = new URL(request.url);
  const asked = (name: string) => Math.trunc(Number(searchParams.get(name)) || 0);
  const ahead = Math.min(MOST_WEEKS, Math.max(STEP, asked('weeks')));
  const mayLookBack = isStaff(viewer) || club.showPast;
  const back = mayLookBack ? Math.min(MOST_WEEKS, Math.max(0, asked('back'))) : 0;
  const count = back + ahead;
  // Always from a Monday. A member's own week may start on another day, so it's drawn across the rows instead.
  const thisWeek = Temporal.PlainDate.from(weekOf(today, 1).first);
  const first = thisWeek.subtract({ weeks: back });
  const until = first.add({ weeks: count }).toString();

  const { results } = await d1
    .prepare(
      `SELECT s.id, s.title, u.name AS host, s.capacity, s.starts_at AS startsAt, s.ends_at AS endsAt, s.status,
         count(CASE WHEN b.status = 'booked' THEN 1 END) AS booked,
         count(CASE WHEN b.status = 'waitlisted' THEN 1 END) AS waiting,
         max(CASE WHEN b.member_id = ?3 THEN b.status END) AS mine,
         max(CASE WHEN b.member_id = ?3 THEN b.free_cancel END) AS freeCancel,
         max(CASE WHEN b.member_id = ?3 THEN ${takenAt('b')} END) AS takenAt,
         max(CASE WHEN b.member_id = ?3 THEN b.came_at IS NOT NULL END) AS here,
         EXISTS (SELECT 1 FROM booking c WHERE c.session_id = s.id AND c.member_id = ?3 AND c.counts = 1) AS counted,
         (SELECT pack_id FROM booking c WHERE c.session_id = s.id AND c.member_id = ?3
            AND (c.status = 'booked' OR c.counts = 1) ORDER BY c.counts DESC LIMIT 1) AS packId,
         iif(${keptTrack('s')}, count(b.came_at), NULL) AS came,
         s.host_id IS ?3 AS hosting, ${promotes('s', '?4')} AS promotes, s.local_date AS localDate
       FROM session s
       LEFT JOIN auth_user u ON u.id = s.host_id
       LEFT JOIN booking b ON b.session_id = s.id AND b.status <> 'cancelled'
       WHERE s.local_date >= ?1 AND s.local_date < ?2
       GROUP BY s.id ORDER BY s.starts_at, s.title`,
    )
    .bind(first.toString(), until, viewer.id, now.getTime())
    .all<Row>();

  const weeks = Array.from({ length: count }, (_, i) => {
    const start = first.add({ weeks: i });
    return {
      first: start.toString(),
      range: monthDay.formatRange(new Date(start.toString()), new Date(start.add({ days: 6 }).toString())),
      days: Array.from({ length: 7 }, (_, j): Day => {
        const plain = start.add({ days: j });
        const date = plain.toString();
        return {
          date,
          long: longDay.format(new Date(date)),
          short: `${weekday.format(new Date(date))} ${plain.day}`,
          when: date < today ? 'past' : date === today ? 'today' : 'future',
          sessions: [],
          later: [],
          entries: [],
        };
      }),
    };
  });
  const days = new Map(weeks.flatMap(week => week.days).map(day => [day.date, day]));

  for (const row of results) {
    const terms = packTerms(viewer, packs, row);
    days.get(row.localDate)!.sessions.push({
      ...row,
      hosting: Boolean(row.hosting),
      promotes: Boolean(row.promotes),
      counted: Boolean(row.counted),
      here: Boolean(row.here),
      ...terms,
      ...cancelTerms(viewer, club, { ...row, ...terms }, now.getTime()),
      ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone),
      minutes: minutesOf(row.startsAt, club.timeZone),
      started: row.startsAt <= now.getTime(),
      ended: row.endsAt <= now.getTime(),
      came: isStaff(viewer) ? row.came : null,
      checkIn:
        isStaff(viewer) &&
        row.status === 'scheduled' &&
        row.booked > 0 &&
        row.startsAt - CHECK_IN_EARLY <= now.getTime() &&
        (row.endsAt > now.getTime() || (row.came === null && row.endsAt + CHECK_IN_LATE > now.getTime())),
    });
  }
  const { sessions: later, more } = await planned(d1, club.timeZone, until, now);
  for (const { templateId, title, host, localDate, startsAt, endsAt } of later) {
    const { start, end } = sessionTime(new Date(startsAt), new Date(endsAt), club.timeZone);
    const opens = Temporal.PlainDate.from(localDate).subtract({ days: DAYS_AHEAD }).toString();
    days.get(localDate)!.later.push({
      key: `${templateId} ${localDate}`,
      title,
      host,
      start,
      end,
      minutes: minutesOf(startsAt, club.timeZone),
      opens: monthDay.format(new Date(opens)),
    });
  }
  const [links, entries] = await Promise.all([
    Promise.all(modules.map(module => module.scheduleLinks?.(app, viewer) ?? [])),
    Promise.all(modules.map(module => module.scheduleEntries?.(app, viewer, first.toString(), until) ?? [])),
  ]);
  for (const entry of entries.flat()) {
    const { start, end } = sessionTime(new Date(entry.startsAt), new Date(entry.endsAt), club.timeZone);
    days.get(entry.localDate)!.entries.push({
      ...entry,
      start,
      end,
      minutes: minutesOf(entry.startsAt, club.timeZone),
      ended: entry.endsAt <= now.getTime(),
    });
  }
  const cookies = (request.headers.get('cookie') ?? '').split(/;\s*/);
  const view = views.find(name => cookies.includes(`${VIEW_COOKIE}=${name}`)) ?? 'calendar';
  const lastDay = Temporal.PlainDate.from(until).subtract({ days: 1 }).toString();
  const lastBookable = Temporal.PlainDate.from(today).add({ days: DAYS_AHEAD }).toString();
  const allowance = await weeksBetween(d1, viewer, thisWeek.toString(), lastDay);
  const earlier =
    mayLookBack && back < MOST_WEEKS
      ? await d1.prepare(`SELECT 1 FROM session WHERE local_date < ? LIMIT 1`).bind(first.toString()).first()
      : null;
  return {
    weeks,
    links: links.flat(),
    back,
    earlier: Boolean(earlier),
    more: more && ahead < MOST_WEEKS,
    view,
    closed: await closedWeekdays(d1, first.toString(), today),
    wide: cookies.includes(`${CLOSED_COOKIE}=wide`),
    staff: isStaff(viewer),
    zone: zoneName(club.timeZone),
    allowance: allowance
      .filter(week => week.last >= today)
      .map(week => ({
        ...week,
        bookable: week.first <= lastBookable && (viewer.paidThrough === null || week.first <= viewer.paidThrough),
      })),
    paidThrough:
      viewer.paidThrough && viewer.weeklyLimit !== 0
        ? { date: viewer.paidThrough, long: longDate(viewer.paidThrough) }
        : null,
    packs,
    /** Whether they can't book anything until the club gives them a pack. */
    needsPack: viewer.weeklyLimit === 0 && packs.length === 0,
    cancelHours: club.cancelHours,
    weeksAhead: DAYS_AHEAD / 7,
  };
}

type Loaded = Awaited<ReturnType<typeof loader>> & { failed?: boolean };
let lastLoaded: Loaded | undefined;

/** Weeks load by themselves while scrolling, so a lost connection must not replace the ones already here. */
export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs): Promise<Loaded> {
  try {
    return (lastLoaded = await serverLoader());
  } catch (error) {
    // A redirect to sign in, or an error the server meant to send.
    if (error instanceof Response || isRouteErrorResponse(error) || !lastLoaded) throw error;
    return { ...lastLoaded, failed: true };
  }
}
// Also for the page the server sent, so there's always something to fall back on.
clientLoader.hydrate = true as const;

const problems: Record<Exclude<Extract<BookResult, { ok: false }>['reason'], 'hosting' | Barred>, string> = {
  'already-booked': 'You already have a spot.',
  'not-found': 'This is no longer on the schedule.',
  cancelled: 'This has been cancelled.',
  started: 'This has already started.',
};

export async function action({ context, request }: Route.ActionArgs): Promise<BookingAnswer> {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const now = new Date();
  const form = await request.formData();
  const id = Number(form.get('session'));
  if (!Number.isInteger(id)) throw data('Bad request', { status: 400 });

  switch (form.get('intent')) {
    case 'book': {
      const result = await book(app.d1, id, viewer.id, now);
      if (result.ok) {
        if (result.status === 'booked') app.waitUntil(tellIfEnough(app, id, now));
        return { mine: result.status };
      }
      const { host, session } = app.club.words;
      if (result.reason === 'hosting') return { problem: `You’re the ${host.one} for this ${session.one}.` };
      if (result.reason === 'week-used') return { problem: `You’ve used all your ${session.many} for that week.` };
      if (result.reason === 'no-pack') return { problem: 'You need a pack to book this. Ask the club for one.' };
      if (result.reason === 'unpaid')
        return { problem: `Paid through ${longDate(viewer.paidThrough!)}. Renew with the club to book after that.` };
      return { problem: problems[result.reason] };
    }
    case 'cancel': {
      // There may be no taking it back. Checked here because the page may be old.
      const ask = form.has('sure') ? null : await beforeCancelling(app.d1, id, viewer.id, now);
      if (ask) return { ask };
      const { cancelled, here, ...moved } = await cancelBooking(app.d1, id, viewer.id, now);
      app.waitUntil(tellMoved(app, id, moved));
      if (cancelled) return { mine: null };
      return { problem: here ? 'You’re checked in, so you can’t cancel.' : 'It’s too late to give up this spot.' };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

/** Longer than any answer should take. On a bad connection, some never come. */
const PATIENCE_MS = 20_000;

/** Turns a lost connection into an answer, so the page takes back its guess instead of turning into an error. */
export async function clientAction({ serverAction }: Route.ClientActionArgs): Promise<BookingAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<BookingAnswer>(resolve => {
    const problem = 'No answer yet, so this may not have worked. Reload to check.';
    timer = setTimeout(() => resolve({ problem, unreachable: true, unsure: true }), PATIENCE_MS);
  });
  try {
    return await Promise.race([serverAction(), silence]);
  } catch (error) {
    // The demo's limit on changes.
    if (isRouteErrorResponse(error) && error.status === 429) return { problem: String(error.data), unreachable: true };
    // A redirect to sign in, or an error the server meant to send.
    if (error instanceof Response || isRouteErrorResponse(error)) throw error;
    return { problem: 'Couldn’t connect. Check your connection and try again.', unreachable: true };
  } finally {
    clearTimeout(timer);
  }
}

/** Adds weeks before the end of the page comes into view. Without scripts, or after a failure, it's a link. */
function MoreWeeks({ to, failed }: { to: string; failed: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { state } = useNavigation();
  useEffect(() => {
    // Never while another page is loading, because this would cancel it.
    if (failed || state !== 'idle') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry!.isIntersecting) void navigate(to, { replace: true, preventScrollReset: true });
      },
      { rootMargin: '400px' },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [to, failed, state, navigate]);
  return (
    <Group ref={end} justify="center" mt="md">
      {failed && (
        <Text size="sm" role="alert">
          Couldn’t load more weeks. Spots may be out of date.
        </Text>
      )}
      <Button component={Link} to={to} replace preventScrollReset variant="default" loading={state === 'loading'}>
        {failed ? 'Try again' : 'More weeks'}
      </Button>
    </Group>
  );
}

/** Adds weeks above, for whoever may look back. */
function EarlierWeeks({ back, ahead, failed }: { back: number; ahead: number; failed: boolean }) {
  const { state, location } = useNavigation();
  const search = `?weeks=${ahead}&back=${Math.min(MOST_WEEKS, back + STEP_BACK)}`;
  return (
    <Group justify="center">
      {failed && <Text size="sm">Couldn’t load.</Text>}
      <Button
        component={Link}
        to={`/schedule${search}`}
        replace
        preventScrollReset
        variant="default"
        loading={state === 'loading' && location.search === search}
      >
        Earlier weeks
      </Button>
    </Group>
  );
}

/** Goes to the newest of the weeks that were just added above, because people look back from there. */
function useLookBack(back: number) {
  const weeks = useRef<HTMLDivElement>(null);
  const before = useRef(back);
  useLayoutEffect(() => {
    const added = back - before.current;
    before.current = back;
    // Its heading, because the list draws no box for a week.
    if (added <= 0) return;
    const heading = weeks.current!.querySelectorAll('[data-row]')[added - 1]!.firstElementChild!;
    // To the very top, because `scrollIntoView` leaves room for a heading that would stay there from the week before.
    scrollTo(0, heading.getBoundingClientRect().top + scrollY);
  }, [back]);
  return weeks;
}

function Times({ start, end, host }: { start: string; end: string; host: string | null }) {
  // "6:00 – 7:00 AM", when both are in the same half of the day.
  const from = start.slice(-3) === end.slice(-3) ? start.slice(0, -3) : start;
  return (
    <Text size="sm">
      {unbroken(from)} – {unbroken(end)}
      {host && (
        <>
          <span className={styles.dot}> · </span>
          <span className={styles.host}>{unbroken(host)}</span>
        </>
      )}
    </Text>
  );
}

/** Whether there's nothing more to do with it. */
const isPast = (session: Listed) => session.ended && !session.checkIn;

function SessionCard({ session, usedUp, staff }: { session: Listed; usedUp: boolean; staff: boolean }) {
  const booking = useBooking(session);
  const scheduled = session.status === 'scheduled';
  const open = scheduled && !session.ended;
  const barred = session.barred && !session.mine && !session.started;
  return (
    <Card
      withBorder
      className={`${styles.card} ${barred ? styles.later : ''}`}
      data-ended={isPast(session) || undefined}
    >
      <div className={styles.about}>
        <Anchor fw={600} component={Link} to={`/sessions/${session.id}`} td={scheduled ? undefined : 'line-through'}>
          {session.title}
        </Anchor>
        <Times start={session.start} end={session.end} host={session.host} />
        {open && <Standing booking={booking} />}
        {open && !session.started && !session.hosting && !barred && <CancelBy session={booking.shown} roomy />}
        {scheduled && session.ended && session.mine === 'booked' && (
          <Text size="sm" c="dimmed">
            You had a spot
          </Text>
        )}
        {staff && scheduled && session.ended && (
          <Text size="sm" c="dimmed">
            {session.booked} of {session.capacity} booked
            {session.came !== null && `, ${session.came} came`}
            {session.waiting > 0 && `, ${session.waiting} left waiting`}
          </Text>
        )}
        {session.checkIn && (
          <Anchor
            component={Link}
            to={`/sessions/${session.id}`}
            size="sm"
            aria-label={`Check people in: ${session.title}`}
          >
            Check people in
          </Anchor>
        )}
      </div>
      {!scheduled && (
        <Badge color="red" variant="light" style={{ flexShrink: 0 }}>
          Cancelled
        </Badge>
      )}
      {scheduled && !session.started && !barred && (
        <BookButton
          booking={booking}
          blocked={session.barred ?? (usedUp && !session.hasPack && !session.counted ? 'week-used' : undefined)}
          withPack={session.usesPack || (usedUp && !session.counted)}
        />
      )}
    </Card>
  );
}

function LaterCard({ session, unpaid }: { session: Later; unpaid: boolean }) {
  return (
    <Card withBorder className={`${styles.card} ${styles.later}`}>
      <div className={styles.about}>
        <Text fw={600}>{session.title}</Text>
        <Times start={session.start} end={session.end} host={session.host} />
        {!unpaid && (
          <Text size="sm" c="dimmed">
            Booking opens {unbroken(session.opens)}
          </Text>
        )}
      </div>
    </Card>
  );
}

function EntryCard({ entry }: { entry: Entry }) {
  return (
    <Card withBorder className={`${styles.card} ${styles.entry}`} data-ended={entry.ended || undefined}>
      <div className={styles.about}>
        <Anchor fw={600} component={Link} to={entry.to}>
          {entry.title}
        </Anchor>
        <Times start={entry.start} end={entry.end} host={entry.detail} />
        {!entry.ended && (
          <Badge mt={4} variant="light" color={entry.settled ? 'green' : 'yellow'}>
            {entry.standing}
          </Badge>
        )}
        {!entry.ended && entry.lock && <Lock {...entry.lock} />}
      </div>
    </Card>
  );
}

/** Whether nothing is still to come on it. */
const isOver = (day: Day) =>
  day.later.length === 0 && day.sessions.every(isPast) && day.entries.every(({ ended }) => ended);

const isEmpty = (day: Day) => day.later.length + day.sessions.length + day.entries.length === 0;

interface DayProps {
  day: Day;
  column: number;
  /** When anything starts that week, in order. Each has its own row in the calendar. */
  times: number[];
  shown: ShownWeek | undefined;
  /** Only a strip in the calendar, because nothing is ever on that weekday. */
  narrow: boolean;
  staff: boolean;
  /** After the day the viewer is paid through, without a pack. */
  unpaid: boolean;
}

function DaySection({ day, column, times, shown, narrow, staff, unpaid }: DayProps) {
  return (
    <section
      className={styles.day}
      style={{ gridColumn: column }}
      data-when={day.when}
      data-over={isOver(day) || undefined}
      data-empty={isEmpty(day) || undefined}
      data-counts-in={shown?.first}
      data-first={column === 1 || undefined}
      data-narrow={narrow || undefined}
    >
      <Title order={3} size="h4" className={styles.date} aria-current={day.when === 'today' ? 'date' : undefined}>
        <span className={styles.long}>{day.long}</span>
        <span className={styles.short}>
          {day.when === 'today' && <span className={styles.today}>Today · </span>}
          {day.short}
        </span>
      </Title>
      {times.map((minutes, i) => {
        const sessions = day.sessions.filter(session => session.minutes === minutes);
        const later = day.later.filter(session => session.minutes === minutes);
        const entries = day.entries.filter(entry => entry.minutes === minutes);
        if (sessions.length + later.length + entries.length === 0) return null;
        return (
          // After the row with the day's name.
          <div key={minutes} className={styles.slot} style={{ gridRow: i + 2 }}>
            {entries.map(entry => (
              <EntryCard key={entry.key} entry={entry} />
            ))}
            {sessions.map(session => (
              <SessionCard
                key={session.id}
                session={session}
                usedUp={shown?.left === 0 && !shown.costs.get(session.id)}
                staff={staff}
              />
            ))}
            {later.map(session => (
              <LaterCard key={session.key} session={session} unpaid={unpaid} />
            ))}
          </div>
        );
      })}
    </section>
  );
}

/** For the list, which would otherwise show a week with nothing in it. */
function NothingLeft({ days, past }: { days: Day[]; past: boolean }) {
  const { words } = useClub();
  if (!days.every(past ? isEmpty : isOver)) return null;
  return (
    <Text className={styles.nothing} mt="sm">
      {days.some(day => day.sessions.length > 0)
        ? `No more ${words.session.many} this week.`
        : `No ${words.session.many} this week.`}
    </Text>
  );
}

export default function Schedule({ loaderData }: Route.ComponentProps) {
  const { weeks, links, back, earlier, more, staff, zone, allowance, cancelHours, weeksAhead }: Loaded = loaderData;
  const { packs, needsPack, paidThrough, failed = false }: Loaded = loaderData;
  const closed = loaderData.closed.filter(day => weeks.every(week => week.days[day - 1]!.entries.length === 0));
  const unpaid = (date: string) => paidThrough !== null && date > paidThrough.date;
  const { words } = useClub();
  const [view, setView] = useState<View>(loaderData.view);
  const [wide, setWide] = useState(loaderData.wide);
  const isNarrow = (column: number) => !wide && closed.includes(column);
  const columns = [1, 2, 3, 4, 5, 6, 7].map(day => (isNarrow(day) ? '3.5rem' : 'minmax(0, 1fr)')).join(' ');
  const limits = useWeeks(
    allowance,
    weeks.flatMap(week => week.days.flatMap(day => day.sessions)),
  );
  const all = weeks.flatMap(week => week.days);
  const lastDay = all.at(-1)!.date;
  /** Whether a pack still works after the day they're paid through. */
  const goesOn = packs.some(({ endsOn }) => endsOn === null || (paidThrough !== null && endsOn > paidThrough.date));
  const firstUnpaid = all.find(day => unpaid(day.date) && day.when !== 'past' && !isOver(day));
  const ahead = weeks.length - back;
  const lookBack = useLookBack(back);
  const limitFor = (date: string) => limits.find(week => week.first <= date && date <= week.last);
  const bookable = new Set(allowance.filter(week => week.bookable).map(week => week.first));
  const empty = !more && weeks.every(week => week.days.every(isEmpty));

  function choose(next: View) {
    setView(next);
    remember(VIEW_COOKIE, next);
  }

  return (
    <Stack
      className={`${styles.page} ${view === 'list' ? '' : styles.calendar} ${view === 'calendar' ? styles.aligned : ''}`}
      data-icons={view !== 'list' || undefined}
    >
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1}>Schedule</Title>
          <Text size="sm" c="dimmed">
            Times are in {zone} · {/* Up here, because the end of the page keeps moving away. */}
            <Anchor component={Link} to="/report" inherit style={{ whiteSpace: 'nowrap' }}>
              Report a problem
            </Anchor>
          </Text>
        </div>
        {links.map(({ to, label }) => (
          <Button key={to} component={Link} to={to} variant="light" className={styles.link}>
            {label}
          </Button>
        ))}
        <Group className={styles.views} gap="sm">
          {closed.length > 0 && view !== 'list' && (
            <Button
              variant="subtle"
              size="compact-sm"
              onClick={() => {
                setWide(!wide);
                remember(CLOSED_COOKIE, wide ? 'narrow' : 'wide');
              }}
            >
              {wide ? 'Shrink' : 'Widen'} {listed.format(closed.map(day => weekdayNames[day - 1]!))}
            </Button>
          )}
          <SegmentedControl
            aria-label="View"
            value={view}
            onChange={value => choose(value as View)}
            data={[
              { value: 'calendar', label: 'Calendar' },
              { value: 'compact', label: 'Compact' },
              { value: 'list', label: 'List' },
            ]}
          />
        </Group>
      </Group>
      {(packs.length > 0 || needsPack) && <MyPacks packs={packs} needed={needsPack} />}
      {allowance.length + packs.length > 0 && <CancelRule hours={cancelHours} />}
      {earlier && <EarlierWeeks back={back} ahead={ahead} failed={failed} />}
      {empty ? (
        <Text>
          No {words.session.many} on the schedule yet.{' '}
          {staff && (
            <Anchor component={Link} to="/manage/series">
              Add a weekly {words.session.one}
            </Anchor>
          )}
        </Text>
      ) : (
        <div className={styles.weeks} ref={lookBack} data-past={back > 0 || undefined}>
          {weeks.map(({ first, range, days }, i) => {
            const times = [
              ...new Set(
                days.flatMap(day => [...day.sessions, ...day.later, ...day.entries]).map(({ minutes }) => minutes),
              ),
            ].sort((a, b) => a - b);
            // Where the member can't book, or can't yet. The bars stop there, so another one says why.
            const stops = days.findIndex(day => {
              const week = limitFor(day.date);
              return unpaid(day.date) || (week && !bookable.has(week.first));
            });
            const stopsUnpaid = stops >= 0 && unpaid(days[stops]!.date);
            const barred = stops >= 0 || days.some(day => bookable.has(limitFor(day.date)?.first ?? ''));
            return (
              <div key={first} className={styles.week} data-row data-bars={barred || undefined}>
                <WeekHeading
                  // With a weekly limit, the list is divided by the member's own weeks instead.
                  className={`${styles.row} ${limits.length > 0 && i >= back ? styles.calendarOnly : ''}`}
                  title={{ [-1]: 'Last week', 0: 'This week', 1: 'Next week' }[i - back]}
                  range={range}
                />
                {(limits.length === 0 || i < back) && <NothingLeft days={days} past={back > 0} />}
                <div
                  className={styles.days}
                  style={{ '--slots': Math.max(1, times.length), '--columns': columns } as CSSProperties}
                >
                  {days.map((day, column) => {
                    const shown = limitFor(day.date);
                    const starts = shown && (column === 0 || shown.first === day.date);
                    // Its first day on the page. In a later row, it only goes on.
                    const begins = starts && (i === 0 || shown.first === day.date);
                    const counted = shown && bookable.has(shown.first);
                    return (
                      <Fragment key={day.date}>
                        {begins &&
                          (counted ? (
                            <WeekCounter
                              className={styles.listOnly}
                              week={shown}
                              follows={shown !== limits[0]}
                              sticky
                            />
                          ) : (
                            <WeekHeading
                              className={`${styles.row} ${styles.listOnly}`}
                              range={`${shown.firstDay} – ${shown.lastDay}`}
                              note={unpaid(shown.first) ? undefined : 'Not open yet'}
                            />
                          ))}
                        {begins && (shown.last <= lastDay || !more) && (
                          <NothingLeft days={all.filter(other => limitFor(other.date) === shown)} past={back > 0} />
                        )}
                        {starts && counted && !unpaid(day.date) && (
                          <WeekBar
                            className={styles.bar}
                            week={shown}
                            column={column + 1}
                            days={days.filter(other => limitFor(other.date) === shown && !unpaid(other.date)).length}
                            continued={!begins}
                            startsHere={shown.first >= first}
                            endsHere={
                              shown.last <= days[6]!.date || (unpaid(shown.last) && paidThrough!.date <= days[6]!.date)
                            }
                          />
                        )}
                        {column === stops && (
                          <StopBar
                            className={styles.bar}
                            column={column + 1}
                            startsHere={
                              stopsUnpaid
                                ? !unpaid(dayBefore(day.date))
                                : shown?.first === day.date && bookable.has(limitFor(dayBefore(day.date))?.first ?? '')
                            }
                            weeksAhead={weeksAhead}
                            paidThrough={stopsUnpaid ? paidThrough!.long : null}
                            pack={goesOn}
                          />
                        )}
                        {day === firstUnpaid && (
                          <Text size="sm" mt="lg" className={styles.listOnly} data-unpaid>
                            Paid through {unbroken(paidThrough!.long)}. {afterPaid(goesOn)}
                          </Text>
                        )}
                        <DaySection
                          day={day}
                          column={column + 1}
                          times={times}
                          shown={shown}
                          narrow={isNarrow(column + 1)}
                          staff={staff}
                          unpaid={
                            unpaid(day.date) && !packs.some(({ endsOn }) => endsOn === null || day.date <= endsOn)
                          }
                        />
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {(more || failed) && (
        <MoreWeeks to={`/schedule?weeks=${ahead + (more ? STEP : 0)}${back ? `&back=${back}` : ''}`} failed={failed} />
      )}
    </Stack>
  );
}
