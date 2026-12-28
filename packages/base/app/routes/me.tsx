import { Anchor, Alert, Button, Card, Group, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { desc, eq } from 'drizzle-orm';
import { useState } from 'react';
import modules from '#modules';
import { data, Form, Link, useNavigation, useRevalidator } from 'react-router';
import { z } from 'zod';
import { cancelTerms, takenAt, weeksBetween } from '../../server/allowance';
import { appContext } from '../../server/context';
import { noticeKinds, reminderTimes, type NoticeRule } from '../../server/notices';
import { FEEDBACK_DAYS } from '../../server/reports';
import { authPasskey, authUser, member, noticeChoice } from '../../server/schema';
import { clubToday } from '../../server/schedule';
import { usablePacks } from '../../server/packs';
import { longDate, sessionTime } from '../../server/time';
import { isStaff, viewerContext, type Viewer } from '../../server/viewer';
import { authClient } from '../auth-client';
import { forgetDevice } from '../device';
import { Notifications } from '../notifications';
import { MyPacks } from '../packs';
import { pageTitle, useClub } from '../root';
import { CancelRule, Lock, useWeeks, WeekCounter } from '../week';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/me';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Me');

/** The kinds of notice this person can get. */
const kindsFor = (viewer: Viewer) =>
  [
    ...Object.entries<NoticeRule & { label?: string }>(noticeKinds),
    ...modules.flatMap(module => Object.entries(module.notices ?? {})),
  ].filter(([, { for: audience }]) => {
    return audience === 'member' || (audience === 'staff' ? isStaff(viewer) : viewer.role === 'owner');
  });

export async function loader({ context }: Route.LoaderArgs) {
  const app = context.get(appContext);
  const { club, d1, db, push } = app;
  const viewer = context.get(viewerContext);
  const passkeys = await db
    .select({ id: authPasskey.id, name: authPasskey.name, createdAt: authPasskey.createdAt })
    .from(authPasskey)
    .where(eq(authPasskey.userId, viewer.id))
    .orderBy(desc(authPasskey.createdAt));
  const now = Date.now();
  const chosen = await db.select().from(noticeChoice).where(eq(noticeChoice.memberId, viewer.id));
  const { results: past } = await d1
    .prepare(
      `SELECT s.id, s.title, s.starts_at AS startsAt, s.ends_at AS endsAt FROM booking b JOIN session s ON s.id = b.session_id
       WHERE b.member_id = ?1 AND b.status = 'booked' AND s.status = 'scheduled'
         AND s.ends_at <= ?2 AND s.ends_at > ?2 - ?3 * 86400000
         AND NOT EXISTS (SELECT 1 FROM report r WHERE r.session_id = s.id AND r.member_id = ?1)
       ORDER BY s.starts_at DESC LIMIT 3`,
    )
    .bind(viewer.id, now, FEEDBACK_DAYS)
    .all<{ id: number; title: string; startsAt: number; endsAt: number }>();
  const { results } = await d1
    .prepare(
      `SELECT s.id, s.title, s.starts_at AS startsAt, s.ends_at AS endsAt, b.status, s.local_date AS localDate,
         b.free_cancel AS freeCancel, ${takenAt('b')} AS takenAt, b.came_at IS NOT NULL AS here, p.name AS pack,
         EXISTS (SELECT 1 FROM booking c WHERE c.session_id = s.id AND c.member_id = b.member_id AND c.counts = 1) AS counted
       FROM booking b JOIN session s ON s.id = b.session_id LEFT JOIN pack p ON p.id = b.pack_id
       WHERE b.member_id = ? AND b.status <> 'cancelled' AND s.status = 'scheduled' AND s.ends_at > ?
       ORDER BY s.starts_at`,
    )
    .bind(viewer.id, now)
    .all<{
      id: number;
      title: string;
      startsAt: number;
      endsAt: number;
      status: string;
      localDate: string;
      freeCancel: number;
      takenAt: number;
      here: number;
      counted: number;
      pack: string | null;
    }>();
  const today = clubToday(club.timeZone, new Date(now));
  const added = new Intl.DateTimeFormat('en-US', { timeZone: club.timeZone, dateStyle: 'medium' });
  const { name, email, showOnLists, reminderMinutes } = viewer;
  const entries = await Promise.all(
    modules.map(module => module.scheduleEntries?.(app, viewer, today, '9999-12-31') ?? []),
  );
  const links = await Promise.all(modules.map(module => module.personalLinks?.(app, viewer) ?? []));
  return {
    links: links.flat(),
    viewer: { name, email, showOnLists, reminderMinutes },
    pushKey: (await push?.publicKey()) ?? null,
    choices: kindsFor(viewer).map(([kind, { email: emailed, label }]) => {
      const { push = true, email = emailed } = chosen.find(row => row.kind === kind) ?? {};
      return { kind, label, push, email };
    }),
    past: past.map(({ id, title, startsAt, endsAt }) => ({
      id,
      title,
      ...sessionTime(new Date(startsAt), new Date(endsAt), club.timeZone),
    })),
    passkeys: passkeys.map(({ id, name, createdAt }) => ({
      id,
      name: name || 'Passkey',
      added: createdAt && added.format(createdAt),
    })),
    allowance: await weeksBetween(d1, viewer, today, today),
    packs: await usablePacks(d1, viewer.id, null, { words: club.words, today }, new Date(now)),
    packsOnly: viewer.weeklyLimit === 0,
    paidThrough: viewer.weeklyLimit !== 0 && viewer.paidThrough && longDate(viewer.paidThrough),
    cancelHours: club.cancelHours,
    entries: entries
      .flat()
      .filter(entry => entry.endsAt > now)
      .map(entry => ({
        ...entry,
        ...sessionTime(new Date(entry.startsAt), new Date(entry.endsAt), club.timeZone),
      })),
    upcoming: results.map(row => ({
      ...row,
      ...cancelTerms(viewer, club, { ...row, mine: row.status, fromPack: row.pack !== null }, now),
      ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone),
    })),
  };
}

const profile = z.object({ name: z.string().trim().min(1).max(80), showOnLists: z.literal('on').optional() });

export async function action({ context, request }: Route.ActionArgs) {
  const { db } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const { id } = viewer;
  const form = await request.formData();

  if (form.get('intent') === 'notice') {
    const [kind] = kindsFor(viewer).find(([each]) => each === form.get('kind')) ?? [];
    if (!kind) throw data('Bad request', { status: 400 });
    const choice = { push: form.has('push'), email: form.has('email') };
    await db
      .insert(noticeChoice)
      .values({ memberId: id, kind, ...choice })
      .onConflictDoUpdate({ target: [noticeChoice.memberId, noticeChoice.kind], set: choice });
    return { saved: true, problem: undefined };
  }
  if (form.get('intent') === 'reminder') {
    const minutes = reminderTimes.find(time => String(time) === form.get('minutes'));
    if (!minutes) throw data('Bad request', { status: 400 });
    await db.update(member).set({ reminderMinutes: minutes }).where(eq(member.id, id));
    return { saved: true, problem: undefined };
  }

  const parsed = profile.safeParse(Object.fromEntries(form));
  if (!parsed.success) return data({ saved: false, problem: 'Enter your name.' }, { status: 400 });
  const { name, showOnLists } = parsed.data;
  await db.batch([
    db.update(authUser).set({ name, updatedAt: new Date() }).where(eq(authUser.id, id)),
    db
      .update(member)
      .set({ showOnLists: showOnLists === 'on' })
      .where(eq(member.id, id)),
  ]);
  return { saved: true, problem: undefined };
}

function Passkeys({ passkeys }: { passkeys: Route.ComponentProps['loaderData']['passkeys'] }) {
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [problem, setProblem] = useState<string>();

  async function run(work: () => Promise<{ error: unknown }>, failure: string) {
    setBusy(true);
    setProblem(undefined);
    const { error } = await work();
    if (error) setProblem(failure);
    await revalidator.revalidate();
    setRemoving(undefined);
    setBusy(false);
  }

  return (
    <Stack component="section" gap="xs" align="flex-start">
      <Title order={2} size="h4">
        Passkeys
      </Title>
      <Text size="sm">Sign in with your face, fingerprint, or device PIN instead of an emailed link.</Text>
      {passkeys.map(key => (
        <Group key={key.id}>
          <Text>
            {key.name}
            {key.added && `, added ${key.added}`}
          </Text>
          {removing === key.id ? (
            <Group gap="xs" wrap="nowrap">
              <Button
                size="xs"
                color="red"
                loading={busy}
                onClick={() =>
                  run(() => authClient.passkey.deletePasskey({ id: key.id }), 'It couldn’t be removed. Try again.')
                }
              >
                Yes, remove
              </Button>
              <Button size="xs" variant="default" onClick={() => setRemoving(undefined)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button
              size="xs"
              variant="light"
              color="red"
              onClick={() => setRemoving(key.id)}
              aria-label={`Remove ${key.name}`}
            >
              Remove
            </Button>
          )}
        </Group>
      ))}
      {problem && (
        <Alert color="red" role="alert">
          {problem}
        </Alert>
      )}
      <Button
        variant={passkeys.length ? 'default' : 'filled'}
        loading={busy && !removing}
        onClick={() => run(() => authClient.passkey.addPasskey(), 'No passkey was added.')}
      >
        Add a passkey
      </Button>
    </Stack>
  );
}

export default function Me({ loaderData, actionData }: Route.ComponentProps) {
  const { packs, packsOnly } = loaderData;
  const needed = packsOnly && !packs.some(pack => pack.kind === 'session');
  const { viewer, passkeys, upcoming, entries, past, links, choices, pushKey, allowance, cancelHours, paidThrough } =
    loaderData;
  const [week] = useWeeks(allowance, []);
  const { words, demo } = useClub();
  const busy = useNavigation().state !== 'idle';
  return (
    <Stack gap="xl">
      <Title order={1}>{unbroken(viewer.name)}</Title>
      {week && (
        <Stack component="section" gap="xs">
          <WeekCounter week={week} />
          <CancelRule hours={cancelHours} />
        </Stack>
      )}
      {(packs.length > 0 || needed) && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            {packs.length === 1 ? 'Your pack' : 'Your packs'}
          </Title>
          <MyPacks packs={packs} needed={needed} />
          {!week && packs.length > 0 && (
            <CancelRule
              hours={cancelHours}
              thing={packs.every(pack => pack.kind === 'session') ? undefined : 'booking'}
            />
          )}
        </Stack>
      )}
      {paidThrough && <Text>Paid through {unbroken(paidThrough)}.</Text>}
      {links.map(({ to, label }) => (
        <Anchor key={to} component={Link} to={to}>
          {label}
        </Anchor>
      ))}
      <Stack component="section" gap="xs">
        <Title order={2} size="h4">
          Your {words.session.many}
        </Title>
        {upcoming.length + entries.length === 0 && <Text>Nothing booked.</Text>}
        {upcoming.map(row => (
          <Card key={row.id} withBorder padding="sm">
            <Anchor fw={600} component={Link} to={`/sessions/${row.id}`}>
              {row.title}
            </Anchor>
            <Text size="sm">
              {row.day}, {row.start}
              {row.status === 'waitlisted' && ' · On the waitlist'}
              {row.pack && ` · From your pack: ${row.pack}`}
              {Boolean(row.here) && ' · You’re checked in'}
            </Text>
            {row.status === 'booked' && !row.here && row.msLeft !== null && (
              <Lock late={row.late} cancelBy={row.cancelBy} msLeft={row.msLeft} />
            )}
          </Card>
        ))}
        {entries.map(entry => (
          <Card key={entry.key} withBorder padding="sm">
            <Anchor fw={600} component={Link} to={entry.to}>
              {entry.title}
            </Anchor>
            <Text size="sm">
              {entry.day}, {entry.start} · {unbroken(entry.detail)}
            </Text>
            {!entry.settled && (
              <Text size="sm" c="dimmed">
                {entry.standing}
              </Text>
            )}
          </Card>
        ))}
      </Stack>
      {past.length > 0 && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            How was it?
          </Title>
          {past.map(row => (
            <Text key={row.id}>
              <Anchor component={Link} to={`/sessions/${row.id}`}>
                Give feedback on {row.title}
              </Anchor>
              , {row.day}
            </Text>
          ))}
        </Stack>
      )}
      <Notifications choices={choices} reminderMinutes={viewer.reminderMinutes} pushKey={pushKey} />
      {!demo && <Passkeys passkeys={passkeys} />}
      <Form method="post">
        <Stack align="flex-start">
          <Title order={2} size="h4">
            Profile and privacy
          </Title>
          <TextInput
            label="Name"
            name="name"
            autoComplete="name"
            defaultValue={viewer.name}
            required
            withAsterisk={false}
            maxLength={80}
          />
          <Text size="sm">Signed in as {viewer.email}</Text>
          <Switch
            name="showOnLists"
            defaultChecked={viewer.showOnLists}
            label={`Show my name to other members in ${words.session.many} I book`}
            description={`${capitalize(words.host.many)} and owners always see it.`}
          />
          <Group>
            <Button type="submit" loading={busy}>
              Save
            </Button>
            {actionData && !busy && (
              <Text role="status" c={actionData.saved ? undefined : 'red'}>
                {actionData.saved ? 'Saved' : actionData.problem}
              </Text>
            )}
          </Group>
        </Stack>
      </Form>
      <Anchor component={Link} to="/report">
        Report a problem
      </Anchor>
      {/* The demo's banner has a link to switch roles instead. */}
      {!demo && (
        <div>
          <Button
            variant="default"
            onClick={async () => {
              // First, while the server still knows who this is. Failing to reach it mustn't keep anyone signed in.
              await forgetDevice().catch((error: unknown) => console.error(error));
              await authClient.signOut();
              window.location.assign('/sign-in');
            }}
          >
            Sign out
          </Button>
        </div>
      )}
    </Stack>
  );
}
