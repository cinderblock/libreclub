import { useFormKey } from '@libreclub/base/app/form-key';
import { pageTitle } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { requireStaff } from '@libreclub/base/server/viewer';
import { Alert, Button, Card, Chip, Group, Input, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import {
  data,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import { addExercise, changeExercise, exerciseSchema, newExerciseSchema, readId, removeExercise } from '../server/plan';
import type { Exercise } from '../server/results';
import { measureNames, measures } from '../server/scoring';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Exercises');

type Row = Exercise & { used: number };

export async function loader({ context }: LoaderFunctionArgs) {
  requireStaff(context);
  const { results } = await context
    .get(appContext)
    .d1.prepare(
      `SELECT e.id, e.name, e.measure, e.details,
         EXISTS (SELECT 1 FROM gym_part WHERE exercise_id = e.id)
           OR EXISTS (SELECT 1 FROM gym_result WHERE exercise_id = e.id) AS used
       FROM gym_exercise e ORDER BY e.name COLLATE NOCASE`,
    )
    .all<Row>();
  return { exercises: results };
}

interface Answer {
  problem?: string;
  added?: { id: number; name: string };
  saved?: boolean;
}

const refuse = (problem: string) => data<Answer>({ problem }, { status: 400 });
const taken = 'There’s already an exercise with that name.';

export async function action({ context, request }: ActionFunctionArgs) {
  requireStaff(context);
  const { d1 } = context.get(appContext);
  const fields = Object.fromEntries(await request.formData());
  const id = readId(fields.id);

  if (fields.intent === 'add') {
    const parsed = newExerciseSchema.safeParse(fields);
    if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
    const added = await addExercise(d1, parsed.data);
    return added ? data<Answer>({ added: { id: added, name: parsed.data.name } }) : refuse(taken);
  }
  if (fields.intent === 'change' && id) {
    const parsed = exerciseSchema.safeParse(fields);
    if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
    return (await changeExercise(d1, id, parsed.data)) ? data<Answer>({ saved: true }) : refuse(taken);
  }
  if (fields.intent === 'remove' && id) {
    return (await removeExercise(d1, id))
      ? data<Answer>({ saved: true })
      : refuse('A workout or someone’s record uses this, so it has to stay.');
  }
  throw data('Bad request', { status: 400 });
}

function Words({ exercise }: { exercise?: Exercise }) {
  return (
    <>
      <TextInput
        label="Name"
        placeholder="Deadlift"
        name="name"
        required
        withAsterisk={false}
        maxLength={80}
        autoComplete="off"
        w="100%"
        defaultValue={exercise?.name}
      />
      <Textarea
        label="What to do (optional)"
        description="For a whole workout you repeat to see how members improve."
        name="details"
        maxLength={4000}
        autosize
        minRows={2}
        w="100%"
        defaultValue={exercise?.details}
      />
    </>
  );
}

const Problem = ({ children }: { children?: string }) =>
  children ? (
    <Alert color="red" role="alert">
      {children}
    </Alert>
  ) : null;

function ExerciseCard({ exercise }: { exercise: Row }) {
  const fetcher = useFetcher<Answer>();
  const [editing, setEditing] = useState(false);
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.saved) setEditing(false);
  }
  return (
    <Card withBorder padding="sm" component="li">
      {editing ? (
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={exercise.id} />
          <Stack align="flex-start" gap="sm">
            <Words exercise={exercise} />
            <Problem>{fetcher.data?.problem}</Problem>
            <Group>
              <Button type="submit" name="intent" value="change" loading={fetcher.state !== 'idle'}>
                Save
              </Button>
              <Button variant="default" onClick={() => setEditing(false)}>
                Never mind
              </Button>
              {!exercise.used && (
                <Button type="submit" name="intent" value="remove" variant="light" color="red" formNoValidate>
                  Remove
                </Button>
              )}
            </Group>
          </Stack>
        </fetcher.Form>
      ) : (
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div style={{ minWidth: 0 }}>
            <Text fw={600}>{exercise.name}</Text>
            <Text size="sm" c="dimmed">
              {measureNames[exercise.measure]}
            </Text>
          </div>
          <Button
            variant="light"
            style={{ flexShrink: 0 }}
            onClick={() => setEditing(true)}
            aria-label={`Edit ${exercise.name}`}
          >
            Edit
          </Button>
        </Group>
      )}
    </Card>
  );
}

export default function ManageExercises() {
  const { exercises } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<Answer>();
  const formKey = useFormKey(fetcher.data?.added?.id);
  return (
    <Stack>
      <Title order={1}>Exercises</Title>
      <Text>Members keep a record for each of these: a lift, a run, or a whole workout you repeat.</Text>
      {exercises.length === 0 && <Text>There are none yet. Add the first one below.</Text>}
      <Stack component="ul" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
        {exercises.map(exercise => (
          <ExerciseCard key={exercise.id} exercise={exercise} />
        ))}
      </Stack>
      <Title order={2} size="h3" mt="md">
        Add an exercise
      </Title>
      {fetcher.data?.added && <Alert role="status">{fetcher.data.added.name} is added.</Alert>}
      <fetcher.Form method="post" key={formKey}>
        <Stack align="flex-start">
          <Words />
          <Input.Wrapper
            label="What counts?"
            description="This can’t change later."
            labelElement="div"
            role="radiogroup"
            aria-label="What counts?"
          >
            <Chip.Group>
              <Group gap="xs" mt="xs">
                {measures.map(measure => (
                  <Chip key={measure} name="measure" value={measure}>
                    {measureNames[measure]}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Problem>{fetcher.data?.problem}</Problem>
          <Button type="submit" name="intent" value="add" loading={fetcher.state !== 'idle'}>
            Add
          </Button>
        </Stack>
      </fetcher.Form>
    </Stack>
  );
}
