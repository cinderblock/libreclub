import { Anchor, Badge, Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { data, isRouteErrorResponse, Link } from 'react-router';
import { book, cancelBooking, promotes, reachedMinimum, type BookResult } from '../../server/booking';
import { appContext, type App } from '../../server/context';
import { tellMinimum, tellMoved } from '../../server/notify';
import { clubToday, DAYS_AHEAD } from '../../server/schedule';
import { sessionTime, zoneName } from '../../server/time';
import { isStaff, viewerContext } from '../../server/viewer';
import { BookButton, BookingStatus, Places, useBooking } from '../booking';
import type { BookingAnswer } from '../optimistic';
import { pageTitle, useClub } from '../root';
import { unbroken } from '../words';
import type { Route } from './+types/schedule';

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
}

type Listed = Omit<Row, 'hosting' | 'promotes'> & {
  hosting: boolean;
  promotes: boolean;
  day: string;
  start: string;
  end: string;
  started: boolean;
};

export { shouldRevalidate } from '../optimistic';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Schedule');

export async function loader({ context, request }: Route.LoaderArgs) {
  const { club, d1 } = context.get(appContext);
  const now = new Date();
  const today = Temporal.PlainDate.from(clubToday(club.timeZone, now));
  const lastWeek = Math.floor(DAYS_AHEAD / 7) - 1;
  const week = Math.min(lastWeek, Math.max(0, Math.trunc(Number(new URL(request.url).searchParams.get('week')) || 0)));
  const from = today.add({ weeks: week });

  const { results } = await d1
    .prepare(
      `SELECT s.id, s.title, u.name AS host, s.capacity, s.starts_at AS startsAt, s.ends_at AS endsAt, s.status,
         count(CASE WHEN b.status = 'booked' THEN 1 END) AS booked,
         count(CASE WHEN b.status = 'waitlisted' THEN 1 END) AS waiting,
         max(CASE WHEN b.member_id = ?3 THEN b.status END) AS mine,
         s.host_id IS ?3 AS hosting, ${promotes('s', '?4')} AS promotes
       FROM session s
       LEFT JOIN auth_user u ON u.id = s.host_id
       LEFT JOIN booking b ON b.session_id = s.id AND b.status <> 'cancelled'
       WHERE s.local_date >= ?1 AND s.local_date < ?2 AND s.ends_at > ?4
       GROUP BY s.id ORDER BY s.starts_at, s.title`,
    )
    .bind(from.toString(), from.add({ weeks: 1 }).toString(), context.get(viewerContext).id, now.getTime())
    .all<Row>();

  const days: { day: string; sessions: Listed[] }[] = [];
  for (const row of results) {
    const { day, start, end } = sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, sessions: [] });
    days.at(-1)!.sessions.push({
      ...row,
      hosting: Boolean(row.hosting),
      promotes: Boolean(row.promotes),
      day,
      start,
      end,
      started: row.startsAt <= now.getTime(),
    });
  }
  const range = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).formatRange(
    new Date(from.toString()),
    new Date(from.add({ days: 6 }).toString()),
  );
  const staff = isStaff(context.get(viewerContext));
  return { days, week, lastWeek, range, staff, zone: zoneName(club.timeZone) };
}

const problems: Record<Exclude<Extract<BookResult, { ok: false }>['reason'], 'hosting'>, string> = {
  'already-booked': 'You already have a spot.',
  'not-found': 'This is no longer on the schedule.',
  cancelled: 'This has been cancelled.',
  started: 'This has already started.',
};

const wouldLoseSpot = (d1: D1Database, session: number, viewer: string, now: Date) =>
  d1
    .prepare(
      `SELECT 1 FROM booking mine JOIN session s ON s.id = mine.session_id AND ${promotes('s', '?3')}
       JOIN booking other ON other.session_id = mine.session_id AND other.status = 'waitlisted'
       WHERE mine.session_id = ?1 AND mine.member_id = ?2 AND mine.status = 'booked' LIMIT 1`,
    )
    .bind(session, viewer, now.getTime())
    .first();

async function tellIfEnough(app: App, session: number, now: Date) {
  const reached = await reachedMinimum(app.d1, session, now);
  if (reached) await tellMinimum(app, session, reached.hostId, reached.minimum);
}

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
      return { problem: problems[result.reason] };
    }
    case 'cancel': {
      // Someone waiting gets the spot right away, so there's no taking it back. Checked here because the page may be old.
      if (!form.has('sure') && (await wouldLoseSpot(app.d1, id, viewer.id, now))) return { ask: true };
      const { cancelled, ...moved } = await cancelBooking(app.d1, id, viewer.id, now);
      app.waitUntil(tellMoved(app, id, moved));
      return cancelled ? { mine: null } : { problem: 'It’s too late to give up this spot.' };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

/** Turns a lost connection into an answer, so the page takes back its guess instead of turning into an error. */
export async function clientAction({ serverAction }: Route.ClientActionArgs): Promise<BookingAnswer> {
  try {
    return await serverAction();
  } catch (error) {
    // The demo's limit on changes.
    if (isRouteErrorResponse(error) && error.status === 429) return { problem: String(error.data), unreachable: true };
    // A redirect to sign in, or an error the server meant to send.
    if (error instanceof Response || isRouteErrorResponse(error)) throw error;
    return { problem: 'Couldn’t connect. Check your connection and try again.', unreachable: true };
  }
}

/** A disabled link still answers the keyboard, so at either end this is a disabled button instead. */
function WeekButton({ week, disabled, children }: { week: number; disabled: boolean; children: string }) {
  if (disabled) {
    return (
      <Button variant="default" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="default" component={Link} to={week > 0 ? `/schedule?week=${week}` : '/schedule'}>
      {children}
    </Button>
  );
}

function SessionCard({ session }: { session: Listed }) {
  const booking = useBooking(session);
  const scheduled = session.status === 'scheduled';
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Anchor fw={600} component={Link} to={`/sessions/${session.id}`} td={scheduled ? undefined : 'line-through'}>
            {session.title}
          </Anchor>
          <Text size="sm">
            {unbroken(session.start)} – {unbroken(session.end)}
            {session.host && ` · ${unbroken(session.host)}`}
          </Text>
          {scheduled && <Places session={booking.shown} />}
          {scheduled && <BookingStatus booking={booking} />}
        </div>
        {!scheduled && (
          <Badge color="red" variant="light" style={{ flexShrink: 0 }}>
            Cancelled
          </Badge>
        )}
        {scheduled && !session.started && <BookButton booking={booking} />}
      </Group>
    </Card>
  );
}

export default function Schedule({ loaderData }: Route.ComponentProps) {
  const { days, week, lastWeek, range, staff, zone } = loaderData;
  const { words } = useClub();
  return (
    <Stack>
      <Group justify="space-between" align="flex-end" wrap="nowrap">
        <div>
          <Title order={1}>Schedule</Title>
          <Text size="sm" c="dimmed">
            {range}, {zone}
          </Text>
        </div>
        <Button.Group>
          <WeekButton week={week - 1} disabled={week === 0}>
            Earlier
          </WeekButton>
          <WeekButton week={week + 1} disabled={week === lastWeek}>
            Later
          </WeekButton>
        </Button.Group>
      </Group>
      {days.length === 0 && (
        <Text>
          No {words.session.many} these seven days.{' '}
          {staff && (
            <Anchor component={Link} to="/manage/series">
              Add a weekly {words.session.one}
            </Anchor>
          )}
        </Text>
      )}
      {days.map(({ day, sessions }) => (
        <Stack key={day} component="section" gap="xs">
          <Title order={2} size="h4" mt="sm">
            {day}
          </Title>
          {sessions.map(session => (
            <SessionCard key={session.id} session={session} />
          ))}
        </Stack>
      ))}
      <Text size="sm" mt="md">
        Something broken, dirty, or run out?{' '}
        <Anchor component={Link} to="/report" inherit>
          Report a problem
        </Anchor>
      </Text>
    </Stack>
  );
}
