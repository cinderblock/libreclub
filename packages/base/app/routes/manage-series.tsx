import { Alert, Button, Card, Chip, Group, Input, NumberInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { eq, ne } from 'drizzle-orm';
import { useState } from 'react';
import { data, Form, useNavigation } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { tellSeriesEnded } from '../../server/notify';
import { clubToday, endSeries, extendSchedule } from '../../server/schedule';
import { authUser, member, sessionTemplate } from '../../server/schema';
import { requireStaff } from '../../server/viewer';
import { useFormKey } from '../form-key';
import { pageTitle, useClub } from '../root';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/manage-series';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Weekly schedule');

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export async function loader({ context }: Route.LoaderArgs) {
  requireStaff(context);
  const { club, db } = context.get(appContext);
  const today = clubToday(club.timeZone, new Date());
  const hosts = await db
    .select({ id: member.id, name: authUser.name })
    .from(member)
    .innerJoin(authUser, eq(authUser.id, member.id))
    .where(ne(member.role, 'member'))
    .orderBy(authUser.name);
  const all = await db.select().from(sessionTemplate).orderBy(sessionTemplate.startTime, sessionTemplate.title);
  return {
    today,
    hosts,
    series: all
      .filter(row => !row.endsOn || row.endsOn > today)
      .map(row => ({
        id: row.id,
        title: row.title,
        capacity: row.capacity,
        minimum: row.minimum,
        days: row.weekdays.map(day => DAYS[day - 1]).join(', '),
        time: Temporal.PlainTime.from(row.startTime).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' }),
        durationMinutes: row.durationMinutes,
        host: hosts.find(host => host.id === row.hostId)?.name,
        startsOn:
          row.startsOn > today
            ? Temporal.PlainDate.from(row.startsOn).toLocaleString('en-US', { month: 'short', day: 'numeric' })
            : undefined,
      })),
  };
}

const series = z
  .object({
    title: z.string().trim().min(1, 'Enter a name.').max(80),
    hostId: z.string().transform(id => id || null),
    weekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1, 'Pick at least one day.'),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a start time.'),
    durationMinutes: z.coerce.number().int().min(5, 'Enter a length of 5 minutes or more.').max(1440),
    capacity: z.coerce.number().int().min(1, 'Enter at least 1 spot.'),
    minimum: z
      .literal('')
      .transform(() => null)
      .or(z.coerce.number().int().min(1, 'Enter at least 1 person.')),
    startsOn: z.iso.date('Enter a start date.'),
  })
  .refine(
    ({ minimum, capacity }) => minimum === null || minimum <= capacity,
    'It can’t need more people than it has spots.',
  );

export async function action({ context, request }: Route.ActionArgs) {
  const viewer = requireStaff(context);
  const app = context.get(appContext);
  const now = new Date();
  const form = await request.formData();

  switch (form.get('intent')) {
    case 'add': {
      const parsed = series.safeParse({ ...Object.fromEntries(form), weekdays: form.getAll('weekdays') });
      if (!parsed.success) return data({ problem: parsed.error.issues[0]!.message, added: undefined }, { status: 400 });
      const { hostId } = parsed.data;
      if (hostId) {
        const [host] = await app.db.select({ role: member.role }).from(member).where(eq(member.id, hostId));
        if (!host || host.role === 'member') throw data('Bad request', { status: 400 });
      }
      const [row] = await app.db.insert(sessionTemplate).values(parsed.data).returning({ id: sessionTemplate.id });
      await extendSchedule(app.d1, app.club.timeZone, now);
      return { problem: undefined, added: { id: row!.id, title: parsed.data.title } };
    }
    case 'end': {
      const id = Number(form.get('id'));
      const [row] = await app.db.select().from(sessionTemplate).where(eq(sessionTemplate.id, id));
      if (!row) throw data(null, { status: 404 });
      const affected = await endSeries(app.d1, id, clubToday(app.club.timeZone, now), now);
      app.waitUntil(
        tellSeriesEnded(
          app,
          row.title,
          affected.filter(person => person !== viewer.id),
        ),
      );
      return { problem: undefined, added: undefined };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

export default function ManageSeries({ loaderData, actionData }: Route.ComponentProps) {
  const { series, hosts, today } = loaderData;
  const { words } = useClub();
  const [ending, setEnding] = useState<number>();
  const formKey = useFormKey(actionData?.added?.id);
  const busy = useNavigation().state !== 'idle';
  return (
    <Stack>
      <Title order={1}>Weekly {words.session.many}</Title>
      {series.length === 0 && <Text>Nothing repeats yet. Add the first one below.</Text>}
      {series.map(row => (
        <Card key={row.id} withBorder padding="sm">
          <Group justify="space-between" align="flex-start" wrap="nowrap">
            <div>
              <Text fw={600}>{row.title}</Text>
              <Text size="sm">
                {row.days} at {unbroken(row.time)}, {unbroken(`${row.durationMinutes} min`)}
              </Text>
              <Text size="sm" c="dimmed">
                {row.capacity} {row.capacity === 1 ? 'spot' : 'spots'}
                {row.minimum && `, needs ${row.minimum}`}
                {row.host && ` · ${unbroken(row.host)}`}
                {row.startsOn && ` · Starts ${row.startsOn}`}
              </Text>
            </div>
            {ending !== row.id && (
              <Button
                variant="light"
                color="red"
                style={{ flexShrink: 0 }}
                onClick={() => setEnding(row.id)}
                aria-label={`End ${row.title}, ${row.days} at ${row.time}`}
              >
                End
              </Button>
            )}
          </Group>
          {ending === row.id && (
            <Form method="post" onSubmit={() => setEnding(undefined)}>
              <input type="hidden" name="id" value={row.id} />
              <Text size="sm" my="xs">
                This cancels every upcoming {words.session.one} and tells everyone booked or waiting.
              </Text>
              <Group>
                <Button type="submit" name="intent" value="end" color="red">
                  Yes, end it
                </Button>
                <Button variant="default" onClick={() => setEnding(undefined)}>
                  Keep it
                </Button>
              </Group>
            </Form>
          )}
        </Card>
      ))}

      <Title order={2} size="h3" mt="md">
        Add a weekly {words.session.one}
      </Title>
      {actionData?.problem && (
        <Alert color="red" role="alert">
          {actionData.problem}
        </Alert>
      )}
      {actionData?.added && <Alert role="status">{actionData.added.title} is on the schedule.</Alert>}
      <Form method="post" key={formKey}>
        <Stack align="flex-start">
          <TextInput label="Name" name="title" required maxLength={80} />
          <Input.Wrapper withAsterisk label="Days" labelElement="div" role="group" aria-label="Days">
            <Chip.Group multiple>
              <Group gap="xs">
                {DAYS.map((day, i) => (
                  <Chip key={day} name="weekdays" value={String(i + 1)}>
                    {day}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Group>
            <TextInput label="Starts at" name="startTime" type="time" required />
            <NumberInput
              label="Minutes"
              name="durationMinutes"
              min={5}
              max={1440}
              allowDecimal={false}
              defaultValue={60}
              required
              w={110}
            />
            <NumberInput label="Spots" name="capacity" min={1} allowDecimal={false} required w={110} />
          </Group>
          <NumberInput
            label="Fewest people it needs"
            description={`Optional. The ${words.host.one} is told once enough have booked.`}
            name="minimum"
            min={1}
            allowDecimal={false}
          />
          <TextInput label="First day" name="startsOn" type="date" min={today} defaultValue={today} required />
          <Input.Wrapper
            label={capitalize(words.host.one)}
            labelElement="div"
            role="radiogroup"
            aria-label={capitalize(words.host.one)}
          >
            <Chip.Group defaultValue="">
              <Group gap="xs">
                <Chip name="hostId" value="">
                  Not set
                </Chip>
                {hosts.map(host => (
                  <Chip key={host.id} name="hostId" value={host.id}>
                    {unbroken(host.name)}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Button type="submit" name="intent" value="add" loading={busy}>
            Add
          </Button>
        </Stack>
      </Form>
    </Stack>
  );
}
