import { pageTitle } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { viewerContext } from '@libreclub/base/server/viewer';
import { Anchor, Badge, Button, Card, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import {
  data,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import { z } from 'zod';
import { readId } from '../server/plan';
import { beats, heaviestSets, history, profile, recordIds, type Exercise } from '../server/results';
import { estimate, ESTIMATE_REPS, format, formatEstimate, formatWeight, oneRepMax, type Unit } from '../server/scoring';
import { shortDate } from './day';
import { deleteResult, saveResult, type LogAnswer } from './log';
import { LogMessage, ResultForm } from './result-form';

export const meta: MetaFunction<typeof loader> = ({ matches, loaderData }) =>
  pageTitle(matches, loaderData?.exercise.name ?? 'My records');

export async function loader({ context, params }: LoaderFunctionArgs) {
  const { club, d1 } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const id = readId(params.exercise);
  const exercise =
    id &&
    (await d1.prepare(`SELECT id, name, measure, details FROM gym_exercise WHERE id = ?`).bind(id).first<Exercise>());
  if (!exercise) throw data(null, { status: 404 });
  const today = clubToday(club.timeZone, new Date());
  const [results, { unit }] = await Promise.all([history(d1, viewer.id, exercise.id), profile(d1, viewer.id)]);
  const records = recordIds(results);
  const state = (id: number) => (id === records.at(-1) ? 'now' : records.includes(id) ? 'then' : undefined);
  return {
    exercise,
    unit,
    today,
    results: results.map(row => ({ ...row, date: shortDate(row.localDate, today), record: state(row.id) })),
  };
}

export async function action({ context, request, params }: ActionFunctionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const form = await request.formData();
  switch (form.get('intent')) {
    case 'log': {
      const exercise = readId(params.exercise);
      if (!exercise) throw data(null, { status: 404 });
      const date = z.iso.date().safeParse(form.get('date'));
      const today = clubToday(app.club.timeZone, new Date());
      if (!date.success || date.data > today)
        return data<LogAnswer>({ problem: 'Pick today or an earlier day.' }, { status: 400 });
      return saveResult(app, viewer, form, { exercise, date: date.data });
    }
    case 'remove':
      return deleteResult(app, viewer, form);
    default:
      throw data('Bad request', { status: 400 });
  }
}

type LoadedResult = ReturnType<typeof useLoaderData<typeof loader>>['results'][number];

function Best({ results, unit }: { results: LoadedResult[]; unit: Unit }) {
  if (!results.length) return null;
  const best = results.reduce((a, b) => (beats(a, b) ? a : b));
  const lift = best.measure === 'load';
  const max = lift && oneRepMax(best.grams!, best.reps!);
  return (
    <Card withBorder>
      <Text size="sm" c="dimmed">
        {best.scaled ? 'My best, scaled' : 'My best'}
      </Text>
      <Text size="xl" fw={700}>
        {format(best, unit)}
      </Text>
      <Text size="sm">{best.date}</Text>
      {max && best.reps! > 1 && (
        <Text size="sm" mt="xs">
          That’s about {formatEstimate(max, unit)} for a single rep, which is how sets of different sizes are compared.
          {best.reps! > ESTIMATE_REPS && ` Reps past ${ESTIMATE_REPS} don’t raise the estimate.`}
        </Text>
      )}
      {lift && (
        <>
          <Title order={2} size="h5" mt="md">
            Heaviest sets
          </Title>
          <Stack component="ul" gap={4} m={0} p={0} mt={4} style={{ listStyle: 'none' }}>
            {heaviestSets(results).map(set => (
              <Group key={set.id} component="li" justify="space-between">
                <Text>
                  {set.reps} {set.reps === 1 ? 'rep' : 'reps'}
                </Text>
                <Text>{formatWeight(set.grams!, unit)}</Text>
              </Group>
            ))}
          </Stack>
        </>
      )}
    </Card>
  );
}

function HistoryRow({ result, unit }: { result: LoadedResult; unit: Unit }) {
  const fetcher = useFetcher();
  const [removing, setRemoving] = useState(false);
  const text = format(result, unit);
  const about = estimate(result, unit);
  if (fetcher.formData) return null;
  return (
    <Card withBorder padding="sm" component="li">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div style={{ minWidth: 0 }}>
          <Group gap="xs">
            <Text fw={600}>{text}</Text>
            {result.record && (
              <Badge variant="light" color={result.record === 'now' ? 'green' : 'gray'}>
                {result.record === 'now' ? 'Personal record' : 'Best at the time'}
              </Badge>
            )}
          </Group>
          <Text size="sm" c="dimmed">
            {result.date}
            {result.scaled && ' · Scaled'}
            {about && ` · ${about}`}
          </Text>
          {result.note && <Text size="sm">{result.note}</Text>}
        </div>
        {!removing && (
          <Button
            variant="subtle"
            color="red"
            style={{ flexShrink: 0 }}
            onClick={() => setRemoving(true)}
            aria-label={`Remove ${text}, ${result.date}`}
          >
            Remove
          </Button>
        )}
      </Group>
      {removing && (
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={result.id} />
          <Group mt="xs">
            <Button type="submit" name="intent" value="remove" color="red">
              Yes, remove it
            </Button>
            <Button variant="default" onClick={() => setRemoving(false)}>
              Keep it
            </Button>
          </Group>
        </fetcher.Form>
      )}
    </Card>
  );
}

export default function Record() {
  const { exercise, results, today, unit } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<LogAnswer>();
  // A new form after each save, so it's empty again.
  const [saved, setSaved] = useState({ answer: fetcher.data, times: 0 });
  if (fetcher.data !== saved.answer)
    setSaved({ answer: fetcher.data, times: saved.times + (fetcher.data?.logged ? 1 : 0) });
  return (
    <Stack>
      <Anchor component={Link} to="/workouts/records">
        Back to my records
      </Anchor>
      <Title order={1}>{exercise.name}</Title>
      {exercise.details && <Text style={{ whiteSpace: 'pre-wrap' }}>{exercise.details}</Text>}
      <LogMessage answer={fetcher.data} />
      <Best results={results} unit={unit} />
      <Title order={2} size="h3">
        Log a result
      </Title>
      <ResultForm key={`${saved.times}-${unit}`} fetcher={fetcher} measure={exercise.measure} unit={unit}>
        <TextInput label="Day" name="date" type="date" max={today} defaultValue={today} required withAsterisk={false} />
      </ResultForm>
      {results.length > 0 && (
        <>
          <Title order={2} size="h3" mt="md">
            History
          </Title>
          <Stack component="ul" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
            {results.map(result => (
              <HistoryRow key={result.id} result={result} unit={unit} />
            ))}
          </Stack>
        </>
      )}
    </Stack>
  );
}
