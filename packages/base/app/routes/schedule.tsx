import { Anchor, Badge, Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { data, Link, useFetcher } from 'react-router';
import { book, cancelBooking } from '../../server/booking';
import { appContext } from '../../server/context';
import { tellPromoted } from '../../server/notify';
import { clubToday, DAYS_AHEAD } from '../../server/schedule';
import { sessionTime, zoneName } from '../../server/time';
import { isStaff, viewerContext } from '../../server/viewer';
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
}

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
         max(CASE WHEN b.member_id = ?3 THEN b.status END) AS mine
       FROM session s
       LEFT JOIN auth_user u ON u.id = s.host_id
       LEFT JOIN booking b ON b.session_id = s.id AND b.status <> 'cancelled'
       WHERE s.local_date >= ?1 AND s.local_date < ?2 AND s.ends_at > ?4
       GROUP BY s.id ORDER BY s.starts_at, s.title`,
    )
    .bind(from.toString(), from.add({ weeks: 1 }).toString(), context.get(viewerContext).id, now.getTime())
    .all<Row>();

  const days: { day: string; sessions: (Row & { start: string; end: string; started: boolean })[] }[] = [];
  for (const row of results) {
    const { day, start, end } = sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, sessions: [] });
    days.at(-1)!.sessions.push({ ...row, start, end, started: row.startsAt <= now.getTime() });
  }
  const range = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).formatRange(
    new Date(from.toString()),
    new Date(from.add({ days: 6 }).toString()),
  );
  const staff = isStaff(context.get(viewerContext));
  return { days, week, lastWeek, range, staff, zone: zoneName(club.timeZone) };
}

const problems = {
  'already-booked': 'You already have a spot.',
  'not-found': 'This is no longer on the schedule.',
  cancelled: 'This has been cancelled.',
  started: 'This has already started.',
};

const wouldLoseSpot = (d1: D1Database, session: number, viewer: string) =>
  d1
    .prepare(
      `SELECT 1 FROM booking mine JOIN booking other ON other.session_id = mine.session_id AND other.status = 'waitlisted'
       WHERE mine.session_id = ? AND mine.member_id = ? AND mine.status = 'booked' LIMIT 1`,
    )
    .bind(session, viewer)
    .first();

export async function action({ context, request }: Route.ActionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const form = await request.formData();
  const id = Number(form.get('session'));
  if (!Number.isInteger(id)) throw data('Bad request', { status: 400 });

  switch (form.get('intent')) {
    case 'book': {
      const result = await book(app.d1, id, viewer.id, new Date());
      return { problem: result.ok ? undefined : problems[result.reason], ask: false };
    }
    case 'cancel': {
      // Someone waiting gets the spot right away, so there's no taking it back. Checked here because the page may be old.
      if (!form.has('sure') && (await wouldLoseSpot(app.d1, id, viewer.id))) return { problem: undefined, ask: true };
      const { cancelled, promoted } = await cancelBooking(app.d1, id, viewer.id, new Date());
      app.waitUntil(tellPromoted(app, id, promoted));
      return { problem: cancelled ? undefined : 'It’s too late to give up this spot.', ask: false };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

export function BookButton({
  session,
}: {
  session: Pick<Row, 'id' | 'title' | 'capacity' | 'booked' | 'waiting' | 'mine'> & { start: string };
}) {
  const fetcher = useFetcher<typeof action>();
  const full = session.booked + session.waiting >= session.capacity;
  const label =
    session.mine === 'booked' ? 'Cancel' : session.mine ? 'Leave waitlist' : full ? 'Join waitlist' : 'Book';
  if (fetcher.data?.ask) {
    return (
      <fetcher.Form method="post" action="/?index">
        <input type="hidden" name="session" value={session.id} />
        <input type="hidden" name="sure" value="yes" />
        <Stack gap="xs" w={150}>
          <Text size="sm">Someone is waiting, so your spot goes to them.</Text>
          <Button type="submit" name="intent" value="cancel" color="red" loading={fetcher.state !== 'idle'}>
            Yes, cancel
          </Button>
          <Button variant="default" onClick={() => fetcher.reset()}>
            Keep my spot
          </Button>
        </Stack>
      </fetcher.Form>
    );
  }
  return (
    <fetcher.Form method="post" action="/?index" style={{ flexShrink: 0 }}>
      <input type="hidden" name="session" value={session.id} />
      <Button
        type="submit"
        name="intent"
        value={session.mine ? 'cancel' : 'book'}
        variant={session.mine ? 'default' : full ? 'light' : 'filled'}
        loading={fetcher.state !== 'idle'}
        aria-label={`${label}: ${session.title}, ${session.start}`}
      >
        {label}
      </Button>
      {fetcher.data?.problem && (
        <Text size="sm" c="red" role="alert" mt={4}>
          {fetcher.data.problem}
        </Text>
      )}
    </fetcher.Form>
  );
}

export function Places({ session }: { session: Pick<Row, 'capacity' | 'booked' | 'waiting'> }) {
  const left = Math.max(0, session.capacity - session.booked);
  return (
    <Text size="sm" c="dimmed">
      {left > 0
        ? `${left} of ${session.capacity} ${session.capacity === 1 ? 'spot' : 'spots'} left`
        : `Full${session.waiting ? `, ${session.waiting} waiting` : ''}`}
    </Text>
  );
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
    <Button variant="default" component={Link} to={week > 0 ? `/?week=${week}` : '/'}>
      {children}
    </Button>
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
            <Card key={session.id} withBorder padding="sm">
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <div style={{ minWidth: 0 }}>
                  <Anchor
                    fw={600}
                    component={Link}
                    to={`/sessions/${session.id}`}
                    td={session.status === 'cancelled' ? 'line-through' : undefined}
                  >
                    {session.title}
                  </Anchor>
                  <Text size="sm">
                    {unbroken(session.start)} – {unbroken(session.end)}
                    {session.host && ` · ${unbroken(session.host)}`}
                  </Text>
                  {session.status === 'scheduled' && <Places session={session} />}
                  {session.status === 'scheduled' && session.mine && (
                    <Badge mt={4} variant="light" color={session.mine === 'booked' ? 'green' : 'yellow'}>
                      {session.mine === 'booked' ? 'You’re booked' : 'On the waitlist'}
                    </Badge>
                  )}
                </div>
                {session.status === 'cancelled' ? (
                  <Badge color="red" variant="light" style={{ flexShrink: 0 }}>
                    Cancelled
                  </Badge>
                ) : (
                  !session.started && <BookButton session={session} />
                )}
              </Group>
            </Card>
          ))}
        </Stack>
      ))}
    </Stack>
  );
}
