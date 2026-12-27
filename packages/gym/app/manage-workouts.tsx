import { useFormKey } from '@libreclub/base/app/form-key';
import { pageTitle } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { requireStaff } from '@libreclub/base/server/viewer';
import {
  Alert,
  Anchor,
  Button,
  Card,
  Checkbox,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import {
  data,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type FetcherWithComponents,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import { z } from 'zod';
import { addPart, changePart, partSchema, readId, removePart, weeksLeft, weeksSchema } from '../server/plan';
import { cyclesOn, partsOn, type Cycle, type Exercise, type Part } from '../server/results';
import { measureNames, measures } from '../server/scoring';
import { dayLabels, DayPicker } from './day';
import { dateFrom } from './log';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Write workouts');

export async function loader({ context, url }: LoaderFunctionArgs) {
  const viewer = requireStaff(context);
  const { club, d1 } = context.get(appContext);
  const today = clubToday(club.timeZone, new Date());
  const date = dateFrom(url, today);
  const [parts, cycles, weeks, exercises] = await Promise.all([
    partsOn(d1, date),
    cyclesOn(d1, date, viewer.id),
    weeksLeft(d1, date),
    d1.prepare(`SELECT id, name, measure, details FROM gym_exercise ORDER BY name COLLATE NOCASE`).all<Exercise>(),
  ]);
  return {
    day: dayLabels(date, today),
    weekday: Temporal.PlainDate.from(date).toLocaleString('en-US', { weekday: 'long' }),
    parts: parts.map(part => ({ ...part, cycle: cycles[part.id] })),
    weeks,
    exercises: exercises.results,
  };
}

interface Answer {
  problem?: string;
  added?: number;
  /** How many weeks it was added to. */
  weeks?: number;
  saved?: boolean;
}

const refuse = (problem: string) => data<Answer>({ problem }, { status: 400 });

export async function action({ context, request }: ActionFunctionArgs) {
  requireStaff(context);
  const { d1 } = context.get(appContext);
  const form = await request.formData();
  const intent = form.get('intent');
  const id = readId(form.get('id'));
  const later = form.has('later');

  if (intent === 'remove' && id) {
    if (await removePart(d1, id, later)) return data<Answer>({ saved: true });
    return refuse(
      later
        ? 'Someone has logged a result on this week or a later one, so they can’t all be removed.'
        : 'Someone has logged a result on this, so it has to stay.',
    );
  }
  const parsed = partSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
  if (intent === 'change' && id) {
    if (await changePart(d1, id, parsed.data, later)) return data<Answer>({ saved: true });
    return refuse(
      later
        ? 'Someone has logged a result on this week or a later one, so what members log can’t change.'
        : 'Someone has logged a result on this, so what members log can’t change.',
    );
  }
  const date = z.iso.date().safeParse(form.get('date'));
  if (intent !== 'add' || !date.success) throw data('Bad request', { status: 400 });
  const weeks = weeksSchema.safeParse(form.get('weeks'));
  if (!weeks.success) return refuse(weeks.error.issues[0]!.message);
  const added = await addPart(d1, date.data, parsed.data, weeks.data);
  return added ? data<Answer>({ added, weeks: weeks.data }) : refuse('That exercise is gone. Pick another.');
}

function PartForm({
  fetcher,
  part,
  exercises,
  repeat,
  children,
}: {
  fetcher: FetcherWithComponents<Answer>;
  part?: Part;
  exercises: Exercise[];
  /** Which weeks it's for. */
  repeat?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fetcher.Form method="post">
      <Stack align="flex-start" gap="sm">
        <TextInput
          label="Title"
          placeholder="Strength"
          name="title"
          required
          withAsterisk={false}
          maxLength={80}
          autoComplete="off"
          w="100%"
          defaultValue={part?.title}
        />
        <Textarea
          label="What to do"
          placeholder="Work up to a heavy set of 5"
          name="details"
          maxLength={4000}
          autosize
          minRows={3}
          w="100%"
          defaultValue={part?.details}
        />
        <Select
          label="What members log"
          description="Pick an exercise to save results to members’ records, or a kind of score to rank just this day."
          name="scoring"
          searchable
          allowDeselect={false}
          nothingFoundMessage="Nothing called that"
          w="100%"
          defaultValue={part?.exerciseId ? `exercise:${part.exerciseId}` : (part?.measure ?? 'none')}
          data={[
            { value: 'none', label: 'Nothing' },
            { group: 'Just this day', items: measures.map(value => ({ value, label: measureNames[value] })) },
            {
              group: 'An exercise',
              items: exercises.map(({ id, name }) => ({ value: `exercise:${id}`, label: name })),
            },
          ]}
        />
        {repeat}
        {fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group>{children}</Group>
      </Stack>
    </fetcher.Form>
  );
}

function PartCard({
  part,
  weekday,
  exercises,
}: {
  part: Part & { cycle?: Cycle };
  weekday: string;
  exercises: Exercise[];
}) {
  const fetcher = useFetcher<Answer>();
  const [mode, setMode] = useState<'read' | 'edit' | 'remove'>('read');
  const [later, setLater] = useState(true);
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.saved) setMode('read');
  }
  const busy = fetcher.state !== 'idle';
  const { cycle } = part;
  const left = cycle ? cycle.weeks - cycle.week : 0;
  const count = left > 0 && later ? left + 1 : 1;
  const all = count === 2 ? 'both' : `all ${count}`;
  const week = cycle && cycle.weeks > 1 && `Week ${cycle.week} of ${cycle.weeks}`;
  return (
    <Card withBorder component="section" aria-label={part.title}>
      {week && mode === 'edit' && (
        <Text size="sm" c="dimmed" mb="xs">
          {week}
        </Text>
      )}
      {mode === 'remove' ? (
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={part.id} />
          {count > 1 && <input type="hidden" name="later" value="on" />}
          <Text>
            {count > 1
              ? `Remove ${part.title} from this ${weekday} and the ${left === 1 ? 'one' : left} after?`
              : `Remove ${part.title} from this ${weekday}?`}
          </Text>
          {fetcher.data?.problem && (
            <Alert color="red" role="alert" mt="xs">
              {fetcher.data.problem}
            </Alert>
          )}
          <Group mt="xs">
            <Button type="submit" name="intent" value="remove" color="red" loading={busy}>
              {count > 1 ? `Yes, remove ${all}` : 'Yes, remove it'}
            </Button>
            <Button variant="default" onClick={() => setMode('edit')}>
              Keep {count > 1 ? 'them' : 'it'}
            </Button>
          </Group>
        </fetcher.Form>
      ) : mode === 'edit' ? (
        <PartForm
          fetcher={fetcher}
          part={part}
          exercises={exercises}
          repeat={
            left > 0 && (
              <Checkbox
                name="later"
                checked={later}
                onChange={event => setLater(event.currentTarget.checked)}
                label={left === 1 ? `Also the ${weekday} after` : `Also the ${left} ${weekday}s after`}
                description={cycle!.week > 1 && 'Earlier weeks stay as they are.'}
              />
            )
          }
        >
          <input type="hidden" name="id" value={part.id} />
          <Button type="submit" name="intent" value="change" loading={busy}>
            {left === 0 ? 'Save' : count > 1 ? `Save ${all}` : 'Save this week'}
          </Button>
          <Button variant="default" onClick={() => setMode('read')}>
            Never mind
          </Button>
          <Button variant="light" color="red" onClick={() => setMode('remove')}>
            Remove
          </Button>
        </PartForm>
      ) : (
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Text fw={600}>{part.title}</Text>
            {part.details && <Text style={{ whiteSpace: 'pre-wrap' }}>{part.details}</Text>}
            <Text size="sm" c="dimmed">
              {part.measure ? `Members log: ${part.exercise ?? measureNames[part.measure]}` : 'Nothing to log'}
              {week && ` · ${week}`}
            </Text>
          </div>
          <Button
            variant="light"
            style={{ flexShrink: 0 }}
            onClick={() => {
              setLater(true);
              setMode('edit');
            }}
            aria-label={`Edit ${part.title}`}
          >
            Edit
          </Button>
        </Group>
      )}
    </Card>
  );
}

export default function ManageWorkouts() {
  const { day, weekday, parts, weeks, exercises } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<Answer>();
  const formKey = useFormKey(fetcher.data?.added);
  return (
    <Stack>
      <Title order={1}>Write workouts</Title>
      <Text>{day.label}</Text>
      <DayPicker path="/manage/workouts" day={day} />
      {parts.length === 0 && <Text>Nothing is written for this day yet.</Text>}
      {parts.map(part => (
        <PartCard key={part.id} part={part} weekday={weekday} exercises={exercises} />
      ))}
      <Title order={2} size="h3" mt="md">
        Add a part
      </Title>
      <PartForm
        key={`${day.date}-${formKey}`}
        fetcher={fetcher}
        exercises={exercises}
        repeat={
          <NumberInput
            // The part just added may have changed how many are left.
            key={weeks}
            label="Weeks"
            description={
              weeks > 1
                ? `It starts at ${weeks} to match what already repeats this week. Enter 1 for only this ${weekday}.`
                : `How many ${weekday}s in a row to do this. With 2 or more, members see how they did in earlier weeks.`
            }
            name="weeks"
            min={1}
            max={26}
            w="100%"
            styles={{ wrapper: { width: 120 } }}
            allowDecimal={false}
            required
            withAsterisk={false}
            defaultValue={weeks}
          />
        }
      >
        <input type="hidden" name="date" value={day.date} />
        <Button type="submit" name="intent" value="add" loading={fetcher.state !== 'idle'}>
          Add
        </Button>
        {fetcher.data?.added && fetcher.state === 'idle' && (
          <Text role="status">
            {fetcher.data.weeks === 1 ? 'Added.' : `Added to ${fetcher.data.weeks} ${weekday}s.`}
          </Text>
        )}
      </PartForm>
      {parts.length > 0 && (
        <Anchor component={Link} to={`/workouts?date=${day.date}`}>
          See it as members do
        </Anchor>
      )}
    </Stack>
  );
}
