import { pageTitle } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { viewerContext } from '@libreclub/base/server/viewer';
import { Anchor, Card, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from 'react-router';
import { bestFirst, profile, resultColumns, toResult, type Result } from '../server/results';
import { estimate, estimateNote, format } from '../server/scoring';
import { shortDate } from './day';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'My records');

/** Below this many, finding one is easier than searching. */
const SEARCHABLE = 8;

export async function loader({ context }: LoaderFunctionArgs) {
  const { club, d1 } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const today = clubToday(club.timeZone, new Date());
  const [{ unit }, best, exercises] = await Promise.all([
    profile(d1, viewer.id),
    d1
      .prepare(
        `SELECT * FROM (
           SELECT ${resultColumns}, r.exercise_id AS exerciseId,
             row_number() OVER (PARTITION BY r.exercise_id ORDER BY ${bestFirst}, r.local_date, r.id) AS place
           FROM gym_result r WHERE r.member_id = ? AND r.exercise_id IS NOT NULL
         ) WHERE place = 1`,
      )
      .bind(viewer.id)
      .all<Result & { exerciseId: number }>(),
    d1.prepare(`SELECT id, name FROM gym_exercise ORDER BY name COLLATE NOCASE`).all<{ id: number; name: string }>(),
  ]);
  const bests = new Map(best.results.map(row => [row.exerciseId, toResult(row)]));
  return {
    exercises: exercises.results.map(({ id, name }) => {
      const result = bests.get(id);
      if (!result) return { id, name, best: undefined };
      const { scaled, localDate } = result;
      const best = {
        text: format(result, unit),
        about: estimate(result, unit),
        scaled,
        date: shortDate(localDate, today),
      };
      return { id, name, best };
    }),
  };
}

type Row = ReturnType<typeof useLoaderData<typeof loader>>['exercises'][number];

function Exercise({ id, name, best }: Row) {
  return (
    <Card withBorder padding="sm" component="li">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Anchor component={Link} to={`/workouts/records/${id}`} fw={600} style={{ minWidth: 0 }}>
          {name}
        </Anchor>
        {best && (
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <Text>{best.text}</Text>
            <Text size="sm" c="dimmed">
              {best.about ?? (best.scaled ? 'Scaled' : '')}
              {(best.about || best.scaled) && ' · '}
              {best.date}
            </Text>
          </div>
        )}
      </Group>
    </Card>
  );
}

function List({ title, rows }: { title: string; rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <>
      <Title order={2} size="h3">
        {title}
      </Title>
      <Stack component="ul" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
        {rows.map(row => (
          <Exercise key={row.id} {...row} />
        ))}
      </Stack>
    </>
  );
}

export default function Records() {
  const { exercises } = useLoaderData<typeof loader>();
  const [search, setSearch] = useState('');
  const found = exercises.filter(row => row.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Stack>
      <Anchor component={Link} to="/workouts">
        Back to workouts
      </Anchor>
      <Title order={1}>My records</Title>
      <Text>Only you see this page. Pick anything to see its history or log a new result.</Text>
      {exercises.length > SEARCHABLE && (
        <TextInput label="Find" type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} />
      )}
      {exercises.length === 0 && <Text>There’s nothing to log yet.</Text>}
      {exercises.length > 0 && found.length === 0 && <Text role="status">Nothing called that.</Text>}
      <List title="My bests" rows={found.filter(row => row.best)} />
      {found.some(row => row.best?.about) && (
        <Text size="sm" c="dimmed">
          {estimateNote}
        </Text>
      )}
      <List title="Not logged yet" rows={found.filter(row => !row.best)} />
    </Stack>
  );
}
