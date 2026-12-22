import { Anchor, Alert, Button, Card, Group, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { desc, eq } from 'drizzle-orm';
import { useState } from 'react';
import { data, Form, Link, useNavigation, useRevalidator } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { authPasskey, authUser, member } from '../../server/schema';
import { sessionTime } from '../../server/time';
import { viewerContext } from '../../server/viewer';
import { authClient } from '../auth-client';
import { pageTitle, useClub } from '../root';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/me';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Me');

export async function loader({ context }: Route.LoaderArgs) {
  const { club, d1, db } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const passkeys = await db
    .select({ id: authPasskey.id, name: authPasskey.name, createdAt: authPasskey.createdAt })
    .from(authPasskey)
    .where(eq(authPasskey.userId, viewer.id))
    .orderBy(desc(authPasskey.createdAt));
  const { results } = await d1
    .prepare(
      `SELECT s.id, s.title, s.starts_at AS startsAt, s.ends_at AS endsAt, b.status
       FROM booking b JOIN session s ON s.id = b.session_id
       WHERE b.member_id = ? AND b.status <> 'cancelled' AND s.status = 'scheduled' AND s.ends_at > ?
       ORDER BY s.starts_at`,
    )
    .bind(viewer.id, Date.now())
    .all<{ id: number; title: string; startsAt: number; endsAt: number; status: string }>();
  const added = new Intl.DateTimeFormat('en-US', { timeZone: club.timeZone, dateStyle: 'medium' });
  return {
    viewer,
    passkeys: passkeys.map(({ id, name, createdAt }) => ({
      id,
      name: name || 'Passkey',
      added: createdAt && added.format(createdAt),
    })),
    upcoming: results.map(row => ({
      ...row,
      ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), club.timeZone),
    })),
  };
}

const profile = z.object({ name: z.string().trim().min(1).max(80), showOnLists: z.literal('on').optional() });

export async function action({ context, request }: Route.ActionArgs) {
  const { db } = context.get(appContext);
  const { id } = context.get(viewerContext);
  const parsed = profile.safeParse(Object.fromEntries(await request.formData()));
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
  const { viewer, passkeys, upcoming } = loaderData;
  const { words, demo } = useClub();
  const busy = useNavigation().state !== 'idle';
  return (
    <Stack gap="xl">
      <Title order={1}>{unbroken(viewer.name)}</Title>
      <Stack component="section" gap="xs">
        <Title order={2} size="h4">
          Your {words.session.many}
        </Title>
        {upcoming.length === 0 && <Text>Nothing booked.</Text>}
        {upcoming.map(row => (
          <Card key={row.id} withBorder padding="sm">
            <Anchor fw={600} component={Link} to={`/sessions/${row.id}`}>
              {row.title}
            </Anchor>
            <Text size="sm">
              {row.day}, {row.start}
              {row.status === 'waitlisted' && ' · On the waitlist'}
            </Text>
          </Card>
        ))}
      </Stack>
      {!demo && <Passkeys passkeys={passkeys} />}
      <Form method="post">
        <Stack align="flex-start">
          <Title order={2} size="h4">
            Profile and privacy
          </Title>
          <TextInput label="Name" name="name" autoComplete="name" defaultValue={viewer.name} required maxLength={80} />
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
      {/* The demo's banner has a link to switch roles instead. */}
      {!demo && (
        <div>
          <Button
            variant="default"
            onClick={async () => {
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
