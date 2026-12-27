import { useFormKey } from '@libreclub/base/app/form-key';
import { pageTitle } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { requireStaff } from '@libreclub/base/server/viewer';
import { Alert, Anchor, Button, Card, Group, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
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
import { addPart, changePart, partSchema, readId, removePart } from '../server/plan';
import { partsOn, type Exercise, type Part } from '../server/results';
import { measureNames, measures } from '../server/scoring';
import { dayLabels, DayPicker } from './day';
import { dateFrom } from './log';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Write workouts');

export async function loader({ context, url }: LoaderFunctionArgs) {
  requireStaff(context);
  const { club, d1 } = context.get(appContext);
  const today = clubToday(club.timeZone, new Date());
  const date = dateFrom(url, today);
  const [parts, exercises] = await Promise.all([
    partsOn(d1, date),
    d1.prepare(`SELECT id, name, measure, details FROM gym_exercise ORDER BY name COLLATE NOCASE`).all<Exercise>(),
  ]);
  return { day: dayLabels(date, today), parts, exercises: exercises.results };
}

interface Answer {
  problem?: string;
  added?: number;
  saved?: boolean;
}

const refuse = (problem: string) => data<Answer>({ problem }, { status: 400 });

export async function action({ context, request }: ActionFunctionArgs) {
  requireStaff(context);
  const { d1 } = context.get(appContext);
  const form = await request.formData();
  const intent = form.get('intent');
  const id = readId(form.get('id'));

  if (intent === 'remove' && id) {
    if (await removePart(d1, id)) return data<Answer>({ saved: true });
    return refuse('Someone has logged a result on this, so it has to stay.');
  }
  const parsed = partSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
  if (intent === 'change' && id) {
    if (await changePart(d1, id, parsed.data)) return data<Answer>({ saved: true });
    return refuse('Someone has logged a result on this, so what they log can’t change.');
  }
  const date = z.iso.date().safeParse(form.get('date'));
  if (intent !== 'add' || !date.success) throw data('Bad request', { status: 400 });
  const added = await addPart(d1, date.data, parsed.data);
  return added ? data<Answer>({ added }) : refuse('That exercise is gone. Pick another.');
}

function PartForm({
  fetcher,
  part,
  exercises,
  children,
}: {
  fetcher: FetcherWithComponents<Answer>;
  part?: Part;
  exercises: Exercise[];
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

function PartCard({ part, exercises }: { part: Part; exercises: Exercise[] }) {
  const fetcher = useFetcher<Answer>();
  const [editing, setEditing] = useState(false);
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.saved) setEditing(false);
  }
  const busy = fetcher.state !== 'idle';
  return (
    <Card withBorder component="section" aria-label={part.title}>
      {editing ? (
        <PartForm fetcher={fetcher} part={part} exercises={exercises}>
          <input type="hidden" name="id" value={part.id} />
          <Button type="submit" name="intent" value="change" loading={busy}>
            Save
          </Button>
          <Button variant="default" onClick={() => setEditing(false)}>
            Never mind
          </Button>
          <Button type="submit" name="intent" value="remove" variant="light" color="red" formNoValidate>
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
            </Text>
          </div>
          <Button
            variant="light"
            style={{ flexShrink: 0 }}
            onClick={() => setEditing(true)}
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
  const { day, parts, exercises } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<Answer>();
  const formKey = useFormKey(fetcher.data?.added);
  return (
    <Stack>
      <Title order={1}>Write workouts</Title>
      <Text>{day.label}</Text>
      <DayPicker path="/manage/workouts" day={day} />
      {parts.length === 0 && <Text>Nothing is written for this day yet.</Text>}
      {parts.map(part => (
        <PartCard key={part.id} part={part} exercises={exercises} />
      ))}
      <Title order={2} size="h3" mt="md">
        Add a part
      </Title>
      <PartForm key={`${day.date}-${formKey}`} fetcher={fetcher} exercises={exercises}>
        <input type="hidden" name="date" value={day.date} />
        <Button type="submit" name="intent" value="add" loading={fetcher.state !== 'idle'}>
          Add
        </Button>
      </PartForm>
      {parts.length > 0 && (
        <Anchor component={Link} to={`/workouts?date=${day.date}`}>
          See it as members do
        </Anchor>
      )}
    </Stack>
  );
}
