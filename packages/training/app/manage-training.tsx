import { useFormKey } from '@libreclub/base/app/form-key';
import { pageTitle, useClub } from '@libreclub/base/app/root';
import { unbroken } from '@libreclub/base/app/words';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { zoneName } from '@libreclub/base/server/time';
import { requireStaff } from '@libreclub/base/server/viewer';
import {
  Alert,
  Button,
  Chip,
  Group,
  Input,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Title,
  VisuallyHidden,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import {
  data,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import { z } from 'zod';
import { tellTraining } from '../server/tell';
import {
  addDayOff,
  addHours,
  answer,
  cancel,
  coachSettings,
  daysOff,
  hoursOf,
  removeDayOff,
  removeHours,
  saveSettings,
  upcomingOf,
} from '../server/training';
import { BookedList, readId, toShown, type Answer } from './booked';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Training');

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const lengths = [30, 45, 60, 90];
const groups = [1, 2, 3, 4, 5, 6];
const notices = { 0: 'Any time', 2: '2 hours', 12: '12 hours', 24: '1 day', 48: '2 days' };

const clock = (minutes: number) =>
  Temporal.PlainTime.from({ hour: Math.floor(minutes / 60), minute: minutes % 60 }).toLocaleString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

export async function loader({ context }: LoaderFunctionArgs) {
  const viewer = requireStaff(context);
  const { club, d1 } = context.get(appContext);
  const now = new Date();
  const today = clubToday(club.timeZone, now);
  const [settings, hours, off, all] = await Promise.all([
    coachSettings(d1, viewer.id),
    hoursOf(d1, viewer.id),
    daysOff(d1, viewer.id, today),
    // Owners see everyone's.
    upcomingOf(d1, viewer.role === 'owner' ? null : viewer.id, club.timeZone, now),
  ]);
  const mine = all.filter(row => row.coachId === viewer.id);
  const shown = (rows: typeof all) => rows.map(row => toShown(row, club.timeZone));
  return {
    zone: zoneName(club.timeZone),
    today,
    settings,
    hours: hours.map(({ id, weekday, starts, ends }) => ({ id, weekday, text: `${clock(starts)} – ${clock(ends)}` })),
    off: off.map(date => ({
      date,
      text: Temporal.PlainDate.from(date).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
    })),
    requests: shown(mine.filter(row => row.status === 'asked')),
    upcoming: shown(mine.filter(row => row.status === 'booked')),
    others: viewer.role === 'owner' ? shown(all.filter(row => row.coachId !== viewer.id)) : [],
  };
}

const oneOf = (values: number[]) => z.coerce.number().refine(value => values.includes(value));

const settingsForm = z.object({
  offers: z
    .literal('on')
    .optional()
    .transform(value => value === 'on'),
  minutes: oneOf(lengths),
  mostPeople: oneOf(groups),
  asksFirst: z.enum(['yes', 'no']).transform(value => value === 'yes'),
  noticeHours: oneOf(Object.keys(notices).map(Number)),
  note: z.string().trim().max(500, 'Keep the note under 500 characters.'),
});

const time = (problem: string) =>
  z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, problem)
    .transform(text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3)));

const hoursForm = z
  .object({
    weekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1, 'Pick at least one day.'),
    starts: time('Enter a start time.'),
    ends: time('Enter an end time.'),
  })
  .refine(({ starts, ends }) => ends > starts, 'The end has to be after the start.');

interface Saved extends Answer {
  /** Changes with each success. */
  saved?: string;
}

const refuse = (problem: string) => data<Saved>({ problem }, { status: 400 });
/** For when the page is out of date. Not an error status, because that would leave it as it is. */
const outdated = (problem: string) => data<Saved>({ problem });
const saved = () => data<Saved>({ saved: crypto.randomUUID() });

export async function action({ context, request }: ActionFunctionArgs) {
  const viewer = requireStaff(context);
  const app = context.get(appContext);
  const { d1 } = app;
  const now = new Date();
  const form = await request.formData();
  const intent = form.get('intent');
  const id = readId(form.get('id'));

  switch (intent) {
    case 'accept':
    case 'decline': {
      if (!id) break;
      const yes = intent === 'accept';
      if (!(await answer(d1, id, viewer.id, yes, now))) return outdated('This request isn’t open anymore.');
      app.waitUntil(tellTraining(app, id, yes ? 'accepted' : 'declined', viewer.id));
      return saved();
    }
    case 'cancel':
      if (!id) break;
      if (!(await cancel(d1, id, viewer.id, now))) return outdated('It’s too late to cancel this.');
      app.waitUntil(tellTraining(app, id, 'cancelled', viewer.id));
      return saved();
    case 'settings': {
      const parsed = settingsForm.safeParse(Object.fromEntries(form));
      if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
      await saveSettings(d1, viewer.id, parsed.data);
      return saved();
    }
    case 'add-hours': {
      const parsed = hoursForm.safeParse({ ...Object.fromEntries(form), weekdays: form.getAll('weekdays') });
      if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
      const { weekdays: days, starts, ends } = parsed.data;
      const { minutes } = await coachSettings(d1, viewer.id);
      if (ends - starts < minutes) return refuse(`Your training takes ${minutes} min, so it wouldn’t fit.`);
      const added = await addHours(d1, viewer.id, days, starts, ends);
      if (added === days.length) return saved();
      return outdated(
        added === 0
          ? 'You already have hours then.'
          : 'Some of those days already had hours then, so only the others were added.',
      );
    }
    case 'remove-hours':
      if (!id) break;
      await removeHours(d1, viewer.id, id);
      return saved();
    case 'add-day-off':
    case 'remove-day-off': {
      const date = z.iso.date().safeParse(form.get('date'));
      if (!date.success) return refuse('Pick a day.');
      await (intent === 'add-day-off' ? addDayOff : removeDayOff)(d1, viewer.id, date.data);
      return saved();
    }
  }
  throw data('Bad request', { status: 400 });
}

function Problem({ children }: { children: string | undefined }) {
  return (
    children && (
      <Alert color="red" role="alert">
        {children}
      </Alert>
    )
  );
}

function Choice({
  label,
  name,
  value,
  options,
}: {
  label: string;
  name: string;
  value: string;
  options: [string, string][];
}) {
  return (
    <Input.Wrapper label={label} labelElement="div">
      <Chip.Group defaultValue={value}>
        <Group gap={6} mt={6} role="radiogroup" aria-label={label}>
          {options.map(([option, text]) => (
            <Chip key={option} name={name} value={option}>
              {text}
            </Chip>
          ))}
        </Group>
      </Chip.Group>
    </Input.Wrapper>
  );
}

type Loaded = ReturnType<typeof useLoaderData<typeof loader>>;

function Settings({ settings, noHours }: { settings: Loaded['settings']; noHours: boolean }) {
  const fetcher = useFetcher<Saved>();
  const { words } = useClub();
  const idle = fetcher.state === 'idle';
  return (
    <fetcher.Form method="post">
      <Stack align="flex-start">
        <Title order={2} size="h4">
          How you train people
        </Title>
        <Switch name="offers" defaultChecked={settings.offers} label="Members can book training with me" />
        {settings.offers && noHours && <Text size="sm">Add your hours below, so there’s something to book.</Text>}
        <Choice
          label="How long"
          name="minutes"
          value={String(settings.minutes)}
          options={lengths.map(value => [String(value), `${value}\u00a0min`])}
        />
        <Choice
          label="Most people at once"
          name="mostPeople"
          value={String(settings.mostPeople)}
          options={groups.map(value => [String(value), String(value)])}
        />
        <Choice
          label="When someone picks a time"
          name="asksFirst"
          value={settings.asksFirst ? 'yes' : 'no'}
          options={[
            ['yes', 'I confirm it first'],
            ['no', 'It’s booked right away'],
          ]}
        />
        <Choice
          label="How far ahead they have to book"
          name="noticeHours"
          value={String(settings.noticeHours)}
          options={Object.entries(notices)}
        />
        <Textarea
          label="What members should know"
          description={`Optional. They see it when they pick a ${words.host.one}.`}
          name="note"
          maxLength={500}
          autosize
          minRows={2}
          w="100%"
          defaultValue={settings.note}
        />
        <Problem>{fetcher.data?.problem}</Problem>
        <Group>
          <Button type="submit" name="intent" value="settings" loading={!idle}>
            Save
          </Button>
          {idle && fetcher.data?.saved && <Text role="status">Saved</Text>}
        </Group>
      </Stack>
    </fetcher.Form>
  );
}

/** Something in a list that can be removed. */
function Removable({
  intent,
  field,
  about,
  children,
}: {
  intent: string;
  field: ReactNode;
  about: string;
  children: ReactNode;
}) {
  const fetcher = useFetcher<Saved>();
  const [sure, setSure] = useState(false);
  return (
    <fetcher.Form method="post">
      {field}
      <Group gap="xs" wrap="nowrap">
        <Text size="sm">{children}</Text>
        {sure ? (
          <>
            <Button
              type="submit"
              name="intent"
              value={intent}
              size="compact-sm"
              color="red"
              loading={fetcher.state !== 'idle'}
            >
              Yes, remove
            </Button>
            <Button size="compact-sm" variant="default" onClick={() => setSure(false)}>
              Keep
            </Button>
          </>
        ) : (
          <Button size="compact-sm" variant="subtle" color="red" onClick={() => setSure(true)}>
            Remove<VisuallyHidden> {about}</VisuallyHidden>
          </Button>
        )}
      </Group>
    </fetcher.Form>
  );
}

function Hours({ hours, off }: { hours: Loaded['hours']; off: boolean }) {
  const { words } = useClub();
  const fetcher = useFetcher<Saved>();
  const formKey = useFormKey(fetcher.data?.saved);
  return (
    <Stack component="section" gap="sm">
      <Title order={2} size="h4">
        Your hours
      </Title>
      <Text size="sm">
        Members can book within these, every week. Your {words.session.many} and other training are left out.
      </Text>
      {off && (
        <Text size="sm" fw={600}>
          Booking is off. To turn it on, switch on “Members can book training with me” above, then save.
        </Text>
      )}
      {weekdays.map((name, i) => {
        const those = hours.filter(({ weekday }) => weekday === i + 1);
        if (those.length === 0) return null;
        return (
          <Group key={name} gap="xs" align="flex-start" wrap="nowrap">
            <Text size="sm" fw={600} w="6.5rem" style={{ flexShrink: 0 }}>
              {name}
            </Text>
            <Stack gap={2}>
              {those.map(({ id, text }) => (
                <Removable
                  key={id}
                  intent="remove-hours"
                  field={<input type="hidden" name="id" value={id} />}
                  about={`${name}, ${text}`}
                >
                  {unbroken(text)}
                </Removable>
              ))}
            </Stack>
          </Group>
        );
      })}
      <fetcher.Form method="post" key={formKey}>
        <Stack align="flex-start" gap="sm">
          <Input.Wrapper label="Add hours on" labelElement="div">
            <Chip.Group multiple>
              <Group gap={6} mt={6} role="group" aria-label="Add hours on">
                {weekdays.map((day, i) => (
                  <Chip key={day} name="weekdays" value={String(i + 1)} aria-label={day}>
                    {day.slice(0, 3)}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Group>
            <TextInput label="From" name="starts" type="time" required withAsterisk={false} />
            <TextInput label="Until" name="ends" type="time" required withAsterisk={false} />
          </Group>
          <Problem>{fetcher.data?.problem}</Problem>
          <Button type="submit" name="intent" value="add-hours" variant="light" loading={fetcher.state !== 'idle'}>
            Add hours
          </Button>
        </Stack>
      </fetcher.Form>
    </Stack>
  );
}

function DaysOff({ off, today }: { off: Loaded['off']; today: string }) {
  const fetcher = useFetcher<Saved>();
  const formKey = useFormKey(fetcher.data?.saved);
  return (
    <Stack component="section" gap="sm">
      <Title order={2} size="h4">
        Days off
      </Title>
      <Text size="sm">
        Add days when nobody can book training with you. What’s already booked stays until you cancel it.
      </Text>
      {off.map(({ date, text }) => (
        <Removable
          key={date}
          intent="remove-day-off"
          field={<input type="hidden" name="date" value={date} />}
          about={text}
        >
          {text}
        </Removable>
      ))}
      <fetcher.Form method="post" key={formKey}>
        <Group align="flex-end">
          <TextInput label="Day" name="date" type="date" min={today} required withAsterisk={false} />
          <Button type="submit" name="intent" value="add-day-off" variant="light" loading={fetcher.state !== 'idle'}>
            Add day off
          </Button>
        </Group>
        <Problem>{fetcher.data?.problem}</Problem>
      </fetcher.Form>
    </Stack>
  );
}

export default function ManageTraining() {
  const { zone, today, settings, hours, off, requests, upcoming, others } = useLoaderData<typeof loader>();
  const { words } = useClub();
  return (
    <Stack gap="xl">
      <div>
        <Title order={1}>Your training</Title>
        <Text size="sm" c="dimmed">
          Times are in {zone}
        </Text>
      </div>
      {requests.length > 0 && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            Waiting for your answer
          </Title>
          <BookedList rows={requests} giving />
        </Stack>
      )}
      {(settings.offers || upcoming.length > 0) && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            Coming up
          </Title>
          {upcoming.length === 0 && <Text>Nothing booked with you.</Text>}
          <BookedList rows={upcoming} giving />
        </Stack>
      )}
      {others.length > 0 && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            Training with other {words.host.many}
          </Title>
          <BookedList rows={others} giving others />
        </Stack>
      )}
      <Settings settings={settings} noHours={hours.length === 0} />
      <Hours hours={hours} off={!settings.offers} />
      <DaysOff off={off} today={today} />
    </Stack>
  );
}
