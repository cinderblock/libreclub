import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  List,
  NumberInput,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import modules from '#modules';
import { useState } from 'react';
import { data, Form, Link, useNavigation } from 'react-router';
import { cancelTerms, packTerms, takenAt, weeksBetween } from '../../server/allowance';
import { addWalkIn, CHECK_IN_EARLY, checkIn, setNobodyCame } from '../../server/attendance';
import { addAhead, isTakenOff, promotes, putBack, setCapacity, takeOff } from '../../server/booking';
import { appContext } from '../../server/context';
import { realEmail } from '../../server/no-email';
import { tellAdded, tellCancelled, tellFeedback, tellIfEnough, tellMoved, tellTakenOff } from '../../server/notify';
import { sessionPacks, usablePacks } from '../../server/packs';
import { FEEDBACK_DAYS, feedbackSchema, giveFeedback } from '../../server/reports';
import { clubToday } from '../../server/schedule';
import { longDate, sessionTime, zoneName } from '../../server/time';
import { isStaff, requireStaff, viewerContext } from '../../server/viewer';
import { addVisitor, visitorSchema } from '../../server/visitors';
import {
  AddPerson,
  ListNews,
  TakenOff,
  TakeOff,
  useMoving,
  type AddAnswer,
  type ListAnswer,
  type Other,
} from '../add-person';
import { BookButton, Standing, useBooking } from '../booking';
import { CheckIn } from '../check-in';
import { ListMotion } from '../list-motion';
import { afterMoving, peopleAfter, type Person } from '../optimistic';
import { MyPacks } from '../packs';
import { pageTitle, useClub } from '../root';
import { afterPaid, CancelBy, CancelRule, useWeeks, WeekCounter } from '../week';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/session';

export { shouldRevalidate } from '../optimistic';

interface Place {
  key: number;
  memberId: string;
  name: string;
  status: 'booked' | 'waitlisted';
  showOnLists: number;
  came: number;
  walkIn: number;
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageTitle(matches, loaderData?.session.title ?? 'Not found');

export async function loader({ context, params }: Route.LoaderArgs) {
  const app = context.get(appContext);
  const { club, d1 } = app;
  const viewer = context.get(viewerContext);
  const now = Date.now();
  const row = await d1
    .prepare(
      `SELECT s.id, s.title, u.name AS host, s.capacity, s.starts_at AS startsAt, s.ends_at AS endsAt, s.status,
         s.host_id IS ?2 AS hosting, s.minimum, s.cancel_reason AS cancelReason, s.nobody_came AS nobodyCame, ${promotes('s', '?3')} AS promotes,
         s.local_date AS localDate,
         EXISTS (SELECT 1 FROM booking WHERE session_id = s.id AND member_id = ?2 AND counts = 1) AS counted,
         (SELECT free_cancel FROM booking WHERE session_id = s.id AND member_id = ?2 AND status = 'booked') AS freeCancel,
         (SELECT ${takenAt('booking')} FROM booking
          WHERE session_id = s.id AND member_id = ?2 AND status = 'booked') AS takenAt,
         (SELECT pack_id FROM booking WHERE session_id = s.id AND member_id = ?2 AND (status = 'booked' OR counts = 1)
          ORDER BY counts DESC LIMIT 1) AS packId
       FROM session s LEFT JOIN auth_user u ON u.id = s.host_id WHERE s.id = ?1`,
    )
    .bind(params.id, viewer.id, now)
    .first<{
      id: number;
      title: string;
      host: string | null;
      capacity: number;
      startsAt: number;
      endsAt: number;
      status: 'scheduled' | 'cancelled';
      hosting: number;
      minimum: number | null;
      cancelReason: string | null;
      nobodyCame: number;
      promotes: number;
      localDate: string;
      counted: number;
      freeCancel: number | null;
      takenAt: number | null;
      packId: number | null;
    }>();
  if (!row) throw data(null, { status: 404 });

  const { results: places } = await d1
    .prepare(
      `SELECT b.key, b.member_id AS memberId, u.name, b.status, m.show_on_lists AS showOnLists,
         b.came_at IS NOT NULL AS came, b.walk_in AS walkIn
       FROM (SELECT *, row_number() OVER (ORDER BY id) AS key FROM booking WHERE session_id = ?) b
         JOIN auth_user u ON u.id = b.member_id JOIN member m ON m.id = b.member_id
       WHERE b.status <> 'cancelled' ORDER BY b.key`,
    )
    .bind(row.id)
    .all<Place>();

  const staff = isStaff(viewer);
  const open = row.status === 'scheduled' && row.startsAt > now;
  // Names of people who chose to be private never leave the server, except to staff and themselves.
  const list = (status: Place['status']): Person[] =>
    places
      .filter(place => place.status === status)
      .map(place => {
        const you = place.memberId === viewer.id;
        return {
          key: place.key,
          name: staff || you || place.showOnLists ? place.name : null,
          you,
          ...(staff && open && status === 'booked' && { id: place.memberId }),
        };
      });
  const booked = list('booked');
  const own = places.find(place => place.memberId === viewer.id);
  const mine = own?.status ?? null;
  const links = await Promise.all(modules.map(module => module.sessionLinks(app, row)));
  const bookable = open && !row.hosting;
  const about = { words: club.words, today: clubToday(club.timeZone, new Date(now)) };
  const packs = bookable ? await usablePacks(d1, viewer.id, sessionPacks.kind, about, new Date(now)) : [];
  const terms = packTerms(viewer, packs, { ...row, mine });
  const checkingIn = staff && row.status === 'scheduled' && row.startsAt - CHECK_IN_EARLY <= now;
  const pack =
    row.packId === null
      ? null
      : await d1.prepare(`SELECT name FROM pack WHERE id = ?`).bind(row.packId).first<string>('name');
  return {
    links: links.flat(),
    session: {
      ...row,
      ...terms,
      ...cancelTerms(viewer, club, { ...row, ...terms, mine }, now),
      counted: Boolean(row.counted),
      here: Boolean(own?.came),
      ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone),
      hosting: Boolean(row.hosting),
      promotes: Boolean(row.promotes),
      booked: booked.length,
      waiting: places.filter(place => place.status === 'waitlisted').length,
      mine,
    },
    /** The pack that the viewer's spot came from. */
    pack,
    open,
    ended: row.endsAt <= now,
    packs,
    allowance: bookable ? await weeksBetween(d1, viewer, row.localDate, row.localDate) : [],
    cancelHours: club.cancelHours,
    /** The day the viewer is paid through, if that's before this. */
    paidThrough:
      bookable && viewer.weeklyLimit !== 0 && viewer.paidThrough !== null && row.localDate > viewer.paidThrough
        ? longDate(viewer.paidThrough)
        : null,
    /** Whether the viewer was there, recently enough to say how it was. */
    attended:
      mine === 'booked' &&
      row.status === 'scheduled' &&
      row.startsAt <= now &&
      row.endsAt > now - FEEDBACK_DAYS * 86_400_000,
    people: {
      booked: booked.filter(person => person.name !== null),
      hidden: booked.filter(person => person.name === null).length,
      waitlisted: list('waitlisted'),
    },
    /** For staff, once people can be checked in. */
    checkIn: checkingIn
      ? {
          people: places
            .filter(place => place.status === 'booked')
            .map(({ memberId, name, came, walkIn }) => ({
              id: memberId,
              name,
              came: Boolean(came),
              walkIn: Boolean(walkIn),
            })),
          nobody: Boolean(row.nobodyCame),
          started: row.startsAt <= now,
        }
      : null,
    /** For staff, who they can put back. */
    takenOff: staff && open ? await takenOff(d1, row.id) : [],
    /** For staff, who they can add. */
    others: checkingIn || (staff && open) ? await withoutSpot(d1, row.id, club.timeZone) : [],
    viewerName: viewer.name,
    staff,
    zone: zoneName(club.timeZone),
  };
}

async function takenOff(db: D1Database, sessionId: number) {
  const { results } = await db
    .prepare(
      `SELECT m.id, u.name FROM booking b JOIN member m ON m.id = b.member_id JOIN auth_user u ON u.id = m.id
       WHERE b.session_id = ? AND ${isTakenOff('b')} AND NOT m.removed ORDER BY b.taken_off_at`,
    )
    .bind(sessionId)
    .all<{ id: string; name: string }>();
  return results;
}

/** Everyone who could get a spot from staff. */
async function withoutSpot(db: D1Database, sessionId: number, timeZone: string): Promise<Other[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, u.name, u.email, m.visitor, m.created_at AS createdAt FROM member m JOIN auth_user u ON u.id = m.id
       WHERE m.id NOT IN (SELECT member_id FROM booking WHERE session_id = ?1 AND status = 'booked')
         AND m.id IS NOT (SELECT host_id FROM session WHERE id = ?1) AND NOT m.removed
       ORDER BY u.name COLLATE NOCASE`,
    )
    .bind(sessionId)
    .all<{ id: string; name: string; email: string; visitor: number; createdAt: number }>();
  const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone });
  return results.map(({ id, name, email, visitor, createdAt }) => ({
    id,
    name,
    email: realEmail(email),
    visitor: Boolean(visitor),
    since: day.format(createdAt),
  }));
}

const answer = (part: AddAnswer & ListAnswer & { saved?: { promoted: number; offered: number }; thanked?: boolean }) =>
  part;

export async function action({ context, params, request }: Route.ActionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const id = Number(params.id);
  const form = await request.formData();
  const now = new Date();

  if (form.get('intent') === 'feedback') {
    const parsed = feedbackSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return answer({ problem: parsed.error.issues[0]!.message });
    if (!(await giveFeedback(app.d1, id, viewer.id, parsed.data.text, now)))
      return answer({ problem: 'It’s too late to send feedback on this.' });
    app.waitUntil(tellFeedback(app, id, viewer, parsed.data.text));
    return answer({ thanked: true });
  }

  requireStaff(context);

  switch (form.get('intent')) {
    case 'capacity': {
      const capacity = Number(form.get('capacity'));
      if (!Number.isInteger(capacity) || capacity < 1) return answer({ problem: 'Enter at least 1 spot.' });
      const moved = await setCapacity(app.d1, id, capacity, now);
      app.waitUntil(tellMoved(app, id, moved));
      return answer({ saved: { promoted: moved.promoted.length, offered: moved.offered.length } });
    }
    case 'check-in': {
      const done = await checkIn(app.d1, id, String(form.get('member')), form.get('came') === 'yes', now);
      return answer(done ? {} : { problem: 'They no longer have a spot.' });
    }
    // From half an hour before the start, whoever is added is there already.
    case 'add':
    case 'walk-in': {
      const ahead = form.get('intent') === 'add';
      const verb = ahead ? 'added' : 'checked in';
      let person: { id: string; known: boolean } | null;
      if (form.has('member')) person = { id: String(form.get('member')), known: false };
      else {
        const parsed = visitorSchema.safeParse(Object.fromEntries(form));
        if (!parsed.success) return answer({ problem: parsed.error.issues[0]!.message });
        person = await addVisitor(app.d1, id, parsed.data);
      }
      const added = person && (await (ahead ? addAhead : addWalkIn)(app.d1, id, person.id, now));
      if (!added)
        return answer({
          problem: person?.known
            ? `Someone with that email address already has a spot, or can’t be ${verb}.`
            : `They can’t be ${verb}. Reload the page and look again.`,
        });
      if (ahead) app.waitUntil(Promise.all([tellAdded(app, id, added.id, viewer), tellIfEnough(app, id, now)]));
      return answer({ added: { ...added, known: person!.known } });
    }
    case 'take-off': {
      const member = String(form.get('member'));
      const { done, waiting, ...moved } = await takeOff(app.d1, id, member, now);
      if (!done) return answer({ problem: 'They can’t be taken off any more. Reload the page and look again.' });
      app.waitUntil(Promise.all([tellTakenOff(app, id, member, { by: viewer, waiting }), tellMoved(app, id, moved)]));
      return answer({
        changed: {
          id: member,
          name: String(form.get('name')),
          to: waiting ? 'waitlist' : 'off',
          promoted: moved.promoted.length,
          offered: moved.offered.length,
        },
      });
    }
    case 'put-back': {
      const member = String(form.get('member'));
      // Undoing it for someone who went back to the waitlist, and is still on it.
      const again = form.get('was') === 'waitlist' ? addAhead : putBack;
      if (!(await again(app.d1, id, member, now)))
        return answer({ problem: 'They can’t be put back any more. Reload the page and look again.' });
      app.waitUntil(Promise.all([tellAdded(app, id, member, viewer), tellIfEnough(app, id, now)]));
      return answer({ changed: { id: member, name: String(form.get('name')), to: 'booked', promoted: 0, offered: 0 } });
    }
    case 'nobody-came': {
      const done = await setNobodyCame(app.d1, id, form.get('nobody') === 'yes', now);
      return answer(done ? {} : { problem: 'Someone has been checked in.' });
    }
    case 'cancel-session': {
      const reason = String(form.get('reason') ?? '')
        .trim()
        .slice(0, 200);
      const [cancelled, affected] = await app.d1.batch<{ memberId: string }>([
        app.d1
          .prepare(
            `UPDATE session SET status = 'cancelled', cancel_reason = ?3
             WHERE id = ?1 AND status = 'scheduled' AND starts_at > ?2`,
          )
          .bind(id, now.getTime(), reason || null),
        app.d1
          .prepare(
            `SELECT member_id AS memberId FROM booking WHERE session_id = ?1 AND status <> 'cancelled'
             UNION SELECT host_id FROM session WHERE id = ?1 AND host_id IS NOT NULL`,
          )
          .bind(id),
      ]);
      if (cancelled!.meta.changes === 0) return answer({ problem: 'It has already started or been cancelled.' });
      // Whoever cancelled it already knows.
      const others = affected!.results.map(person => person.memberId).filter(person => person !== viewer.id);
      app.waitUntil(tellCancelled(app, id, others));
      return answer({});
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

/** The viewer's own row appears before the server has given it a number, so it has a fixed mark. */
const mark = (person: Person) => (person.you ? 'you' : `person-${person.key}`);

function PersonItem({ person, pending }: { person: Person; pending: boolean }) {
  return (
    <List.Item
      data-motion={mark(person)}
      opacity={person.you && pending ? 0.65 : 1}
      style={{ transition: 'opacity 150ms' }}
    >
      <span>{person.name === null ? 'Name not shared' : unbroken(person.name)}</span>
      {person.id && <TakeOff id={person.id} name={person.name!} />}
    </List.Item>
  );
}

/** Everyone with a spot, in the order they joined. */
function Booked({ people, hidden, pending }: { people: Person[]; hidden: number; pending: boolean }) {
  const total = people.length + hidden;
  if (total === 0) return null;
  return (
    <section>
      <Title order={2} size="h4" data-motion="booked">
        Booked ({total})
      </Title>
      <List spacing={people.some(person => person.id) ? 'xs' : undefined}>
        {people.map(person => (
          <PersonItem key={mark(person)} person={person} pending={pending} />
        ))}
      </List>
      {hidden > 0 && (
        <Text size="sm" c="dimmed" data-motion="hidden">
          {people.length > 0 ? `And ${hidden} more` : `${hidden} ${hidden === 1 ? 'person' : 'people'}`} not sharing
          their name
        </Text>
      )}
    </section>
  );
}

/** Numbered, with a line for each hidden name, so everyone can see their place in line. */
function Waitlist({ people, pending }: { people: Person[]; pending: boolean }) {
  if (people.length === 0) return null;
  return (
    <section>
      <Title order={2} size="h4" data-motion="waitlist">
        Waitlist ({people.length})
      </Title>
      <List type="ordered">
        {people.map(person => (
          <PersonItem key={mark(person)} person={person} pending={pending} />
        ))}
      </List>
    </section>
  );
}

/** After it's over, for people who were there. */
function Feedback({ thanked }: { thanked: boolean }) {
  const { words } = useClub();
  const busy = useNavigation().state !== 'idle';
  if (thanked) return <Alert role="status">Sent. Thank you!</Alert>;
  return (
    <Form method="post">
      <Stack align="flex-start" gap="xs">
        <Textarea
          label="How was it?"
          description={`Goes to the ${words.host.one} and the owners, with your name.`}
          name="text"
          required
          withAsterisk={false}
          maxLength={1000}
          autosize
          minRows={3}
          w="100%"
        />
        <Button type="submit" name="intent" value="feedback" loading={busy}>
          Send feedback
        </Button>
      </Stack>
    </Form>
  );
}

export default function Session({ loaderData, actionData }: Route.ComponentProps) {
  const { session, open, ended, attended, links, staff, zone, allowance, cancelHours, paidThrough, packs, pack } =
    loaderData;
  const [week] = useWeeks(allowance, [session]);
  const booking = useBooking(session);
  const people = peopleAfter(loaderData.people, session, booking.shown, loaderData.viewerName);
  const lists = { booked: people.booked, takenOff: loaderData.takenOff, expected: loaderData.checkIn?.people ?? [] };
  const { booked, takenOff, expected } = afterMoving(lists, useMoving());
  const { words } = useClub();
  const [confirming, setConfirming] = useState(false);
  const busy = useNavigation().state !== 'idle';
  const usedUp = week?.left === 0 && !week.costs.get(session.id) && !session.counted;
  const barred = open && !session.hosting ? session.barred : null;
  return (
    <ListMotion>
      <Anchor component={Link} to="/schedule">
        Back to the schedule
      </Anchor>
      {week && <WeekCounter week={week} />}
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div style={{ minWidth: 0 }}>
          <Title order={1}>{session.title}</Title>
          <Text>
            {session.day}, {unbroken(session.start)} – {unbroken(session.end)} {unbroken(zone)}
          </Text>
          {session.host && (
            <Text>
              {capitalize(words.host.one)}: {unbroken(session.host)}
            </Text>
          )}
          {session.status === 'scheduled' &&
            (ended && !session.mine ? (
              <Text size="sm" c="dimmed">
                {session.booked} of {session.capacity} booked
              </Text>
            ) : (
              <Standing booking={booking} />
            ))}
          {pack && booking.shown.mine === 'booked' && <Text size="sm">From your pack: {pack}</Text>}
          {staff && open && session.minimum && (
            <Text size="sm" c="dimmed">
              Needs {session.minimum} to run
            </Text>
          )}
          {open && !session.hosting && !(barred && !session.mine) && <CancelBy session={booking.shown} />}
        </div>
        {open && !(barred && !session.mine) && (
          <BookButton
            booking={booking}
            blocked={barred ?? (usedUp && !session.hasPack ? 'week-used' : undefined)}
            withPack={session.usesPack || (usedUp && !session.counted)}
          />
        )}
      </Group>
      {(packs.length > 0 || barred === 'no-pack') && <MyPacks packs={packs} needed={barred === 'no-pack'} />}
      {(week || packs.length > 0) && <CancelRule hours={cancelHours} />}
      {paidThrough && (
        <Text>
          Paid through {unbroken(paidThrough)}. {afterPaid(session.hasPack)}
        </Text>
      )}
      {session.status === 'cancelled' && (
        <Alert color="red">
          This {words.session.one} is cancelled.{session.cancelReason && ` Reason: ${session.cancelReason}`}
        </Alert>
      )}
      {actionData?.problem && (
        <Alert color="red" role="alert">
          {actionData.problem}
        </Alert>
      )}
      {links.map(({ to, label }) => (
        <Anchor key={to} component={Link} to={to}>
          {label}
        </Anchor>
      ))}
      {attended && <Feedback thanked={Boolean(actionData?.thanked)} />}
      {staff && open && (
        <ListNews takenOff={loaderData.takenOff} withSpot={loaderData.checkIn?.people ?? loaderData.people.booked} />
      )}
      {loaderData.checkIn ? (
        <CheckIn {...loaderData.checkIn} people={expected} others={loaderData.others} />
      ) : (
        <Booked people={booked} hidden={people.hidden} pending={booking.pending} />
      )}
      <Waitlist people={people.waitlisted} pending={booking.pending} />
      <TakenOff people={takenOff} />
      {staff && open && !loaderData.checkIn && <AddPerson others={loaderData.others} ahead />}
      {staff && open && (
        <Card withBorder data-motion="staff">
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
                  {actionData.saved.offered > 0 && ' Everyone waiting has been told there’s a spot.'}
                </Text>
              )}
            </Form>
            {confirming ? (
              <Form method="post" onSubmit={() => setConfirming(false)}>
                <Text mb="xs">Cancel this {words.session.one}? Everyone booked or waiting is told.</Text>
                <TextInput label="Reason (optional)" name="reason" maxLength={200} mb="sm" />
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
    </ListMotion>
  );
}
