import { pageTitle, useClub } from '@libreclub/base/app/root';
import { capitalize, unbroken } from '@libreclub/base/app/words';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { isStaff, viewerContext } from '@libreclub/base/server/viewer';
import { Anchor, Badge, Button, Card, Group, Stack, Switch, Text, Title } from '@mantine/core';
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
import { readId } from '../server/plan';
import { cyclesOn, partsOn, profile, setSharing, standings, type Cycle, type Standing } from '../server/results';
import { estimate, estimateNote, format, type Unit } from '../server/scoring';
import { dayLabels, DayPicker } from './day';
import { dateFrom, deleteResult, saveResult, type LogAnswer } from './log';
import { LogMessage, ResultForm } from './result-form';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Workouts');

export async function loader({ context, url }: LoaderFunctionArgs) {
  const { club, d1 } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const today = clubToday(club.timeZone, new Date());
  const date = dateFrom(url, today);
  const staff = isStaff(viewer);
  const [parts, cycles, { shown, hidden }, { unit, shareResults }] = await Promise.all([
    partsOn(d1, date),
    cyclesOn(d1, date, viewer.id),
    standings(d1, date, { id: viewer.id, staff }),
    profile(d1, viewer.id),
  ]);
  return {
    day: dayLabels(date, today),
    parts: parts.map(part => ({
      ...part,
      cycle: cycles[part.id],
      results: shown.filter(row => row.partId === part.id),
      hidden: hidden[part.id] ?? 0,
    })),
    unit,
    shareResults,
    staff,
  };
}

export async function action({ context, request }: ActionFunctionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const form = await request.formData();
  switch (form.get('intent')) {
    case 'log': {
      const part = readId(form.get('part'));
      if (!part) throw data('Bad request', { status: 400 });
      return saveResult(app, viewer, form, { part });
    }
    case 'remove':
      return deleteResult(app, viewer, form);
    case 'share':
      await setSharing(app.d1, viewer.id, form.get('share') === 'on');
      return data<LogAnswer>({});
    default:
      throw data('Bad request', { status: 400 });
  }
}

type LoadedPart = ReturnType<typeof useLoaderData<typeof loader>>['parts'][number];

/** Who sees a member's result, which depends on their sharing switch. */
function useAudience(shared: boolean) {
  const { words } = useClub();
  return shared
    ? 'Other members see your result and note, with your name.'
    : `Only you, ${words.host.many}, and owners see your result and note.`;
}

function Leaderboard({ results, hidden, unit }: { results: Standing[]; hidden: number; unit: Unit }) {
  const audience = useAudience(false);
  if (!results.length && !hidden) return null;
  // Equal results share a place. The ones that are hidden aren't counted, or places would give them away.
  const place = (row: Standing) =>
    results.findIndex(other => other.scaled === row.scaled && other.score === row.score) + 1;
  return (
    <div>
      <Title order={3} size="h5">
        Leaderboard
      </Title>
      <Stack component="ol" gap={6} m={0} p={0} mt="xs" style={{ listStyle: 'none' }}>
        {results.map(row => (
          <Group key={row.id} component="li" justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
            <div style={{ minWidth: 0 }}>
              <Text fw={row.mine ? 700 : undefined}>
                {place(row)}. {row.mine ? 'You' : unbroken(row.name)}
              </Text>
              {row.note && (
                <Text size="sm" c="dimmed">
                  {row.note}
                </Text>
              )}
              {row.hidden && (
                <Badge variant="light" color="gray">
                  Private
                </Badge>
              )}
              {row.hidden && row.mine && (
                <Text size="sm" c="dimmed">
                  {audience}
                </Text>
              )}
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <Text>{format(row, unit)}</Text>
              {estimate(row, unit) && (
                <Text size="sm" c="dimmed">
                  {estimate(row, unit)}
                </Text>
              )}
              {row.scaled && (
                <Text size="sm" c="dimmed">
                  Scaled
                </Text>
              )}
            </div>
          </Group>
        ))}
      </Stack>
      {results.some(row => estimate(row, unit)) && (
        <Text size="sm" c="dimmed" mt="xs">
          {estimateNote}
        </Text>
      )}
      {hidden > 0 && (
        <Text size="sm" c="dimmed" mt="xs">
          {hidden} more {hidden === 1 ? 'person keeps their result' : 'people keep their results'} private.
        </Text>
      )}
    </div>
  );
}

/** What the viewer did in the weeks before, to beat this time. */
function EarlierWeeks({ earlier, unit }: { earlier: Cycle['earlier']; unit: Unit }) {
  if (!earlier.length) return null;
  return (
    <div>
      <Title order={3} size="h5">
        My earlier weeks
      </Title>
      <Stack component="ul" gap={4} m={0} p={0} mt={4} style={{ listStyle: 'none' }}>
        {earlier.map(({ week, result }) => (
          <Group key={week} component="li" justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
            <div style={{ minWidth: 0 }}>
              <Text>Week {week}</Text>
              {result.note && (
                <Text size="sm" c="dimmed">
                  {result.note}
                </Text>
              )}
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <Text>{format(result, unit)}</Text>
              {result.scaled && (
                <Text size="sm" c="dimmed">
                  Scaled
                </Text>
              )}
            </div>
          </Group>
        ))}
      </Stack>
    </div>
  );
}

function PartCard({ part, unit, future, shared }: { part: LoadedPart; unit: Unit; future: boolean; shared: boolean }) {
  const fetcher = useFetcher<LogAnswer>();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const audience = useAudience(shared);
  // Closes the form once what it sent is saved.
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data && !fetcher.data.problem) {
      setOpen(false);
      setRemoving(false);
    }
  }
  const mine = part.results.find(row => row.mine);
  return (
    <Card withBorder component="section" aria-label={part.title}>
      <Stack gap="sm">
        <div>
          <Title order={2} size="h4">
            {part.title}
          </Title>
          {part.exercise && (
            <Anchor component={Link} to={`/workouts/records/${part.exerciseId}`}>
              {part.exercise}
            </Anchor>
          )}
          {part.cycle && part.cycle.weeks > 1 && (
            <Text size="sm" c="dimmed">
              Week {part.cycle.week} of {part.cycle.weeks}
            </Text>
          )}
        </div>
        {[part.exerciseDetails, part.details].map(
          (text, i) =>
            text && (
              <Text key={i} style={{ whiteSpace: 'pre-wrap' }}>
                {text}
              </Text>
            ),
        )}
        {part.cycle && <EarlierWeeks earlier={part.cycle.earlier} unit={unit} />}
        {!open && <LogMessage answer={fetcher.data} />}
        {part.measure && !future && !open && (
          <Button
            variant={mine ? 'default' : 'filled'}
            onClick={() => setOpen(true)}
            style={{ alignSelf: 'flex-start' }}
            aria-label={`${mine ? 'Change my result' : 'Log my result'}: ${part.title}`}
          >
            {mine ? 'Change my result' : 'Log my result'}
          </Button>
        )}
        {open && mine && removing && (
          <fetcher.Form method="post">
            <input type="hidden" name="id" value={mine.id} />
            <Text>Remove your result, {format(mine, unit)}?</Text>
            <Group mt="xs">
              <Button type="submit" name="intent" value="remove" color="red" loading={fetcher.state !== 'idle'}>
                Yes, remove it
              </Button>
              <Button variant="default" onClick={() => setRemoving(false)}>
                Keep it
              </Button>
            </Group>
          </fetcher.Form>
        )}
        {part.measure && open && !removing && (
          <ResultForm
            fetcher={fetcher}
            measure={part.measure}
            unit={unit}
            mine={mine}
            audience={audience}
            buttons={
              <>
                <Button variant="default" onClick={() => setOpen(false)}>
                  Never mind
                </Button>
                {mine && (
                  <Button variant="subtle" color="red" ml="auto" onClick={() => setRemoving(true)}>
                    Remove
                  </Button>
                )}
              </>
            }
          >
            <input type="hidden" name="part" value={part.id} />
          </ResultForm>
        )}
        <Leaderboard results={part.results} hidden={part.hidden} unit={unit} />
      </Stack>
    </Card>
  );
}

function Sharing({ share }: { share: boolean }) {
  const fetcher = useFetcher();
  const { words } = useClub();
  const checked = fetcher.formData ? fetcher.formData.get('share') === 'on' : share;
  return (
    <Switch
      checked={checked}
      onChange={event =>
        void fetcher.submit({ intent: 'share', share: event.currentTarget.checked ? 'on' : '' }, { method: 'post' })
      }
      label="Show my results to other members"
      description={`With your name, on every day’s leaderboard. ${capitalize(words.host.many)} and owners always see them.`}
    />
  );
}

export default function Workouts() {
  const { day, parts, unit, shareResults, staff } = useLoaderData<typeof loader>();
  return (
    <Stack>
      <Title order={1}>{day.date === day.today ? 'Today’s workout' : 'Workout'}</Title>
      <Group justify="space-between" align="baseline" gap="xs">
        <Text>{day.label}</Text>
        <Anchor component={Link} to="/workouts/records">
          My records
        </Anchor>
      </Group>
      <DayPicker path="/workouts" day={day} />
      {parts.length === 0 && <Text>Nothing is planned for this day{day.date >= day.today && ' yet'}.</Text>}
      {parts.map(part => (
        <PartCard key={part.id} part={part} unit={unit} future={day.date > day.today} shared={shareResults} />
      ))}
      {staff && (
        <Anchor component={Link} to={`/manage/workouts?date=${day.date}`}>
          {parts.length ? 'Edit this day' : 'Write this day’s workout'}
        </Anchor>
      )}
      {parts.some(part => part.measure) && <Sharing share={shareResults} />}
    </Stack>
  );
}
