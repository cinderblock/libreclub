import { Alert, Anchor, Button, Card, Group, List, NumberInput, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import { setCapacity } from '../../server/booking';
import { appContext } from '../../server/context';
import { tellCancelled, tellPromoted } from '../../server/notify';
import { sessionTime, zoneName } from '../../server/time';
import { isStaff, requireStaff, viewerContext } from '../../server/viewer';
import { pageTitle, useClub } from '../root';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/session';
import { BookButton, Places } from './schedule';

interface Place {
  memberId: string;
  name: string;
  status: 'booked' | 'waitlisted';
  showOnLists: number;
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageTitle(matches, loaderData?.session.title ?? 'Not found');

export async function loader({ context, params }: Route.LoaderArgs) {
  const { club, d1 } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const row = await d1
    .prepare(
      `SELECT s.id, s.title, u.name AS host, s.capacity, s.starts_at AS startsAt, s.ends_at AS endsAt, s.status
       FROM session s LEFT JOIN auth_user u ON u.id = s.host_id WHERE s.id = ?`,
    )
    .bind(params.id)
    .first<{
      id: number;
      title: string;
      host: string | null;
      capacity: number;
      startsAt: number;
      endsAt: number;
      status: 'scheduled' | 'cancelled';
    }>();
  if (!row) throw data(null, { status: 404 });

  const { results: places } = await d1
    .prepare(
      `SELECT b.member_id AS memberId, u.name, b.status, m.show_on_lists AS showOnLists
       FROM booking b JOIN auth_user u ON u.id = b.member_id JOIN member m ON m.id = b.member_id
       WHERE b.session_id = ? AND b.status <> 'cancelled' ORDER BY b.id`,
    )
    .bind(row.id)
    .all<Place>();

  const staff = isStaff(viewer);
  // Names of people who chose to be private never leave the server, except to staff and themselves.
  const list = (status: Place['status']) =>
    places
      .filter(place => place.status === status)
      .map(place => (staff || place.memberId === viewer.id || place.showOnLists ? place.name : null));
  return {
    session: {
      ...row,
      ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone),
      booked: places.filter(place => place.status === 'booked').length,
      waiting: places.filter(place => place.status === 'waitlisted').length,
      mine: places.find(place => place.memberId === viewer.id)?.status ?? null,
    },
    open: row.status === 'scheduled' && row.startsAt > Date.now(),
    booked: list('booked'),
    waitlisted: list('waitlisted'),
    staff,
    zone: zoneName(club.timeZone),
  };
}

export async function action({ context, params, request }: Route.ActionArgs) {
  requireStaff(context);
  const app = context.get(appContext);
  const id = Number(params.id);
  const form = await request.formData();
  const now = new Date();

  switch (form.get('intent')) {
    case 'capacity': {
      const capacity = Number(form.get('capacity'));
      if (!Number.isInteger(capacity) || capacity < 1) return { problem: 'Enter at least 1 spot.', saved: undefined };
      const { promoted } = await setCapacity(app.d1, id, capacity, now);
      app.waitUntil(tellPromoted(app, id, promoted));
      return { problem: undefined, saved: { promoted: promoted.length } };
    }
    case 'cancel-session': {
      const [cancelled, affected] = await app.d1.batch<{ memberId: string }>([
        app.d1
          .prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?1 AND status = 'scheduled' AND starts_at > ?2`)
          .bind(id, now.getTime()),
        app.d1
          .prepare(`SELECT member_id AS memberId FROM booking WHERE session_id = ? AND status <> 'cancelled'`)
          .bind(id),
      ]);
      if (cancelled!.meta.changes === 0)
        return { problem: 'It has already started or been cancelled.', saved: undefined };
      app.waitUntil(
        tellCancelled(
          app,
          id,
          affected!.results.map(person => person.memberId),
        ),
      );
      return { problem: undefined, saved: undefined };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

/** People in order. A null is someone who chose not to share their name. */
function Booked({ people }: { people: (string | null)[] }) {
  if (people.length === 0) return null;
  const names = people.filter(name => name !== null);
  const hidden = people.length - names.length;
  return (
    <section>
      <Title order={2} size="h4">
        Booked ({people.length})
      </Title>
      <List>
        {names.map((name, i) => (
          <List.Item key={i}>{unbroken(name)}</List.Item>
        ))}
      </List>
      {hidden > 0 && (
        <Text size="sm" c="dimmed">
          {names.length > 0 ? `And ${hidden} more` : `${hidden} ${hidden === 1 ? 'person' : 'people'}`} not sharing
          their name
        </Text>
      )}
    </section>
  );
}

/** Numbered, with a line for each hidden name, so everyone can see their place in line. */
function Waitlist({ people }: { people: (string | null)[] }) {
  if (people.length === 0) return null;
  return (
    <section>
      <Title order={2} size="h4">
        Waitlist ({people.length})
      </Title>
      <List type="ordered">
        {people.map((name, i) => (
          <List.Item key={i}>{name === null ? 'Name not shared' : unbroken(name)}</List.Item>
        ))}
      </List>
    </section>
  );
}

export default function Session({ loaderData, actionData }: Route.ComponentProps) {
  const { session, open, booked, waitlisted, staff, zone } = loaderData;
  const { words } = useClub();
  const [confirming, setConfirming] = useState(false);
  const busy = useNavigation().state !== 'idle';
  return (
    <Stack>
      <Anchor component={Link} to="/">
        Back to the schedule
      </Anchor>
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={1}>{session.title}</Title>
          <Text>
            {session.day}, {unbroken(session.start)} – {unbroken(session.end)} {unbroken(zone)}
          </Text>
          {session.host && (
            <Text>
              {capitalize(words.host.one)}: {unbroken(session.host)}
            </Text>
          )}
          {session.status === 'scheduled' && <Places session={session} />}
        </div>
        {open && <BookButton session={session} />}
      </Group>
      {session.status === 'cancelled' && <Alert color="red">This {words.session.one} is cancelled.</Alert>}
      {actionData?.problem && (
        <Alert color="red" role="alert">
          {actionData.problem}
        </Alert>
      )}
      <Booked people={booked} />
      <Waitlist people={waitlisted} />
      {staff && open && (
        <Card withBorder>
          <Stack align="flex-start">
            <Form method="post">
              <Group align="flex-end">
                <NumberInput
                  label="Spots"
                  name="capacity"
                  min={1}
                  allowDecimal={false}
                  defaultValue={session.capacity}
                  key={session.capacity}
                  w={100}
                />
                <Button type="submit" name="intent" value="capacity" variant="default" loading={busy}>
                  Save
                </Button>
              </Group>
              {actionData?.saved && !busy && (
                <Text size="sm" role="status" mt="xs">
                  Saved.
                  {actionData.saved.promoted > 0 &&
                    ` ${actionData.saved.promoted} ${actionData.saved.promoted === 1 ? 'person' : 'people'} moved off the waitlist.`}
                </Text>
              )}
            </Form>
            {confirming ? (
              <Form method="post" onSubmit={() => setConfirming(false)}>
                <Text mb="xs">Cancel this {words.session.one}? Everyone booked or waiting gets an email.</Text>
                <Group>
                  <Button type="submit" name="intent" value="cancel-session" color="red">
                    Yes, cancel it
                  </Button>
                  <Button variant="default" onClick={() => setConfirming(false)}>
                    Keep it
                  </Button>
                </Group>
              </Form>
            ) : (
              <Button color="red" variant="light" onClick={() => setConfirming(true)}>
                Cancel this {words.session.one}
              </Button>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
