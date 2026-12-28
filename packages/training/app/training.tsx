import { pageTitle, useClub } from '@libreclub/base/app/root';
import { MyPacks } from '@libreclub/base/app/packs';
import { capitalize, hoursLong, unbroken } from '@libreclub/base/app/words';
import { cancelTerms, pastCutoffAt } from '@libreclub/base/server/allowance';
import { GRACE_MINUTES } from '@libreclub/base/server/grace';
import { appContext } from '@libreclub/base/server/context';
import { isUsable, needsPack, packFor, usablePacks } from '@libreclub/base/server/packs';
import { clubToday } from '@libreclub/base/server/schedule';
import { sessionTime, zoneName } from '@libreclub/base/server/time';
import { viewerContext } from '@libreclub/base/server/viewer';
import { Alert, Button, Card, Chip, Group, Input, Stack, Text, Textarea, Title } from '@mantine/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { tellTraining } from '../server/tell';
import { ask, cancel, coachesFor, openings, trainingPacks, upcomingOf } from '../server/training';
import { BookedList, readId, toShown, type Answer } from './booked';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Training');

export async function loader({ context, url }: LoaderFunctionArgs) {
  const { club, d1 } = context.get(appContext);
  const viewer = context.get(viewerContext);
  const now = new Date();
  const about = { words: club.words, today: clubToday(club.timeZone, now) };
  const [packs, required, coaches, upcoming] = await Promise.all([
    usablePacks(d1, viewer.id, trainingPacks.kind, about, now),
    d1.prepare(`SELECT ${needsPack(trainingPacks.kind)} AS required`).first<number>('required'),
    coachesFor(d1, viewer.id),
    upcomingOf(d1, viewer.id, club.timeZone, now),
  ]);
  const chosen = coaches.length === 1 ? coaches[0] : coaches.find(({ id }) => id === url.searchParams.get('with'));
  /** The one a booking on that day would come from. */
  const packOn = (date: string) => packs.find(pack => isUsable(pack, date))?.name ?? null;
  const days = chosen ? await openings(d1, chosen, viewer.id, club.timeZone, now) : [];
  const covered = days.filter(({ date }) => !required || packOn(date));
  return {
    zone: zoneName(club.timeZone),
    packs,
    needsPack: Boolean(required) && packs.length === 0,
    cancelHours: club.cancelHours,
    coaches,
    chosen,
    upcoming: upcoming
      .filter(row => row.memberId === viewer.id)
      .map(row => ({
        ...toShown(row, club.timeZone),
        // A request can be taken back any time before it's confirmed.
        cancelBy:
          row.status === 'booked' && row.pack !== null
            ? cancelTerms(
                viewer,
                club,
                { ...row, mine: 'booked', counted: 0, freeCancel: null, fromPack: true },
                now.getTime(),
              ).cancelBy
            : null,
      })),
    /** Whether there are open times, but only after their packs end. */
    packsEndFirst: days.length > 0 && covered.length === 0,
    days: covered.map(({ date, times }) => {
      const shown = times.map(({ minutes, startsAt }) => ({
        minutes,
        late: pastCutoffAt(startsAt, club, now.getTime()),
        ...sessionTime(new Date(startsAt), new Date(startsAt + chosen!.minutes * 60_000), club.timeZone),
      }));
      return { date, day: shown[0]!.day, times: shown, pack: packOn(date) };
    }),
  };
}

interface AskAnswer extends Answer {
  done?: { id: number; status: 'asked' | 'booked' };
  /** Why not: someone else got there first or the hours changed, or their pack ran out. */
  refused?: 'taken' | 'no-pack';
}

const wanted = z.object({
  coach: z.string().min(1),
  date: z.iso.date(),
  minutes: z.coerce.number().int().min(0).max(1439),
  people: z.coerce.number().int().min(1).max(100),
  note: z.string().trim().max(500, 'Keep the note under 500 characters.'),
});

export async function action({ context, request }: ActionFunctionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const now = new Date();
  const form = await request.formData();
  if (form.get('intent') === 'cancel') {
    const id = readId(form.get('id'));
    if (!id) throw data('Bad request', { status: 400 });
    if (!(await cancel(app.d1, id, viewer.id, now)))
      // Not an error status, because that would leave the old list on the page.
      return data<AskAnswer>({ problem: 'It’s too late to cancel this.' });
    app.waitUntil(tellTraining(app, id, 'cancelled', viewer.id));
    return data<AskAnswer>({});
  }
  const parsed = wanted.safeParse(Object.fromEntries(form));
  if (!parsed.success) return data<AskAnswer>({ problem: parsed.error.issues[0]!.message }, { status: 400 });
  const done = await ask(app.d1, { ...parsed.data, member: viewer.id }, app.club.timeZone, now);
  if (!done) {
    // Only to say why. The statement above has already decided.
    const lacksPack = await app.d1
      .prepare(
        `SELECT ${needsPack(trainingPacks.kind)} AND ${packFor(trainingPacks, '?1', '?2', '?3')} IS NULL AS lacks
         WHERE ?3 IS NOT NULL`,
      )
      .bind(viewer.id, parsed.data.date, now.getTime())
      .first<number>('lacks');
    return data<AskAnswer>({ refused: lacksPack ? 'no-pack' : 'taken' });
  }
  app.waitUntil(tellTraining(app, done.id, done.status, viewer.id));
  return data<AskAnswer>({ done });
}

type Loaded = ReturnType<typeof useLoaderData<typeof loader>>;
type Coach = Loaded['coaches'][number];
type Time = Loaded['days'][number]['times'][number];

function About({ coach, children }: { coach: Coach; children: ReactNode }) {
  const facts = [
    `${coach.minutes} min`,
    coach.mostPeople > 1 ? `Up to ${coach.mostPeople} people` : 'One person',
    coach.asksFirst ? 'Confirms each request' : 'Booked right away',
    coach.noticeHours > 0 && `At least ${hoursLong(coach.noticeHours)} ahead`,
  ].filter(fact => fact !== false);
  return (
    <>
      <Group justify="space-between" wrap="nowrap" mb={4}>
        <Text fw={600}>{unbroken(coach.name)}</Text>
        {children}
      </Group>
      <Text size="sm">{facts.map(unbroken).join(' · ')}</Text>
      {coach.note && (
        <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
          {coach.note}
        </Text>
      )}
    </>
  );
}

interface AskProps {
  fetcher: ReturnType<typeof useFetcher<AskAnswer>>;
  coach: Coach;
  date: string;
  time: Time;
  /** The pack it would come from. */
  pack: string | null;
  cancelHours: number;
  close: () => void;
}

/** Opens right below the day it's for. */
function Ask({ fetcher, coach, date, time, pack, cancelHours, close }: AskProps) {
  const problem = fetcher.state === 'idle' && fetcher.data?.problem;
  const rule = time.late
    ? `you have ${GRACE_MINUTES} minutes to cancel and get it back`
    : cancelHours === 0
      ? 'cancel any time before it starts to get it back'
      : `cancel at least ${hoursLong(cancelHours)} ahead to get it back`;
  return (
    <Card withBorder mt="xs">
      <fetcher.Form method="post">
        <input type="hidden" name="coach" value={coach.id} />
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="minutes" value={time.minutes} />
        <Stack align="flex-start" gap="sm">
          <Text fw={600}>
            {time.day}, {unbroken(time.start)} – {unbroken(time.end)}, with {unbroken(coach.name)}
          </Text>
          {coach.mostPeople > 1 ? (
            <Input.Wrapper label="How many people?" description="Including you" labelElement="div">
              <Chip.Group defaultValue="1">
                <Group gap={6} mt={6} role="radiogroup" aria-label="How many people?">
                  {Array.from({ length: coach.mostPeople }, (_, i) => (
                    <Chip key={i} name="people" value={String(i + 1)}>
                      {i + 1}
                    </Chip>
                  ))}
                </Group>
              </Chip.Group>
            </Input.Wrapper>
          ) : (
            <input type="hidden" name="people" value="1" />
          )}
          <Textarea
            label="What do you want to work on?"
            description="Optional"
            name="note"
            maxLength={500}
            autosize
            minRows={2}
            w="100%"
          />
          {pack && (
            <Text size="sm">
              {coach.asksFirst ? 'Holds' : 'Uses'} one from your pack: {pack}
              {coach.mostPeople > 1 && ', however many people come'}.{' '}
              {coach.asksFirst
                ? `You get it back if they decline, or if you cancel before they confirm. Once confirmed, ${rule}.`
                : `${capitalize(rule)}.`}
            </Text>
          )}
          {problem && (
            <Alert color="red" role="alert">
              {problem}
            </Alert>
          )}
          <Group gap="xs">
            <Button type="submit" name="intent" value="ask" loading={fetcher.state !== 'idle'}>
              {coach.asksFirst ? 'Ask for this time' : 'Book'}
            </Button>
            <Button variant="default" onClick={close}>
              Never mind
            </Button>
          </Group>
        </Stack>
      </fetcher.Form>
    </Card>
  );
}

/** How many days with open times to start with, and to add with each press. */
const DAYS = 6;

interface TimesProps extends Pick<AskProps, 'fetcher' | 'coach' | 'cancelHours'> {
  days: Loaded['days'];
  packsEndFirst: boolean;
}

function Times({ coach, days, packsEndFirst, cancelHours, fetcher }: TimesProps) {
  const [shown, setShown] = useState(DAYS);
  const [picked, setPicked] = useState<{ date: string; minutes: number }>();
  if (packsEndFirst) {
    return (
      <Text>
        Your pack ends before {unbroken(coach.name)}’s next open time. Ask the club for one that’s good for longer.
      </Text>
    );
  }
  if (days.length === 0) return <Text>{unbroken(coach.name)} has no open times right now.</Text>;
  return (
    <Stack>
      {days.slice(0, shown).map(({ date, day, times, pack }) => {
        const time = picked?.date === date && times.find(({ minutes }) => minutes === picked.minutes);
        return (
          <section key={date}>
            <Title order={3} size="h5" mb={6}>
              {day}
            </Title>
            <Group gap="xs">
              {times.map(({ minutes, start }) => (
                <Button
                  key={minutes}
                  variant={time && time.minutes === minutes ? 'filled' : 'default'}
                  aria-pressed={time ? time.minutes === minutes : false}
                  aria-label={`${start}, ${day}`}
                  onClick={() => setPicked({ date, minutes })}
                >
                  {unbroken(start)}
                </Button>
              ))}
            </Group>
            {time && (
              <Ask
                key={time.minutes}
                fetcher={fetcher}
                coach={coach}
                date={date}
                time={time}
                pack={pack}
                cancelHours={cancelHours}
                close={() => setPicked(undefined)}
              />
            )}
          </section>
        );
      })}
      {days.length > shown && (
        <Button variant="default" style={{ alignSelf: 'flex-start' }} onClick={() => setShown(shown + DAYS)}>
          More days
        </Button>
      )}
    </Stack>
  );
}

export default function Training() {
  const { zone, packs, needsPack, packsEndFirst, cancelHours, coaches, chosen, upcoming, days } =
    useLoaderData<typeof loader>();
  const { words } = useClub();
  const fetcher = useFetcher<AskAnswer>();
  const { done, refused } = fetcher.data ?? {};
  const result = useRef<HTMLDivElement>(null);
  // It's at the top of the page, away from the button that was pressed.
  useEffect(() => {
    if (done || refused) result.current!.focus();
  }, [done, refused]);
  return (
    <Stack gap="xl">
      <div>
        <Title order={1}>Training</Title>
        <Text size="sm" c="dimmed">
          Times are in {zone}
        </Text>
      </div>
      {packs.length > 0 && <MyPacks packs={packs} needed={false} />}
      {(done || refused) && (
        <Alert ref={result} tabIndex={-1} role="status" color={refused ? 'red' : undefined}>
          {!done
            ? refused === 'no-pack'
              ? 'You don’t have a pack left for that date. Ask the club for one.'
              : 'That time isn’t open anymore. Pick another.'
            : done.status === 'booked'
              ? 'You’re booked. It’s on your schedule too.'
              : 'Request sent. The time is held for you until they answer, and you’ll hear either way.'}
        </Alert>
      )}
      {upcoming.length > 0 && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            Coming up
          </Title>
          <BookedList rows={upcoming} giving={false} />
        </Stack>
      )}
      <Stack component="section" gap="sm">
        <Title order={2} size="h4">
          Book a time
        </Title>
        {coaches.length === 0 && <Text>Nobody offers training right now.</Text>}
        {needsPack && coaches.length > 0 && <Text>You need a pack to book training. Ask the club for one.</Text>}
        {coaches.length > 1 && !chosen && !needsPack && <Text>Pick a {words.host.one} to see their open times.</Text>}
        {coaches.map(coach => (
          <Card
            key={coach.id}
            withBorder
            padding="sm"
            style={
              coach.id === chosen?.id && coaches.length > 1
                ? { borderColor: 'var(--mantine-primary-color-filled)' }
                : {}
            }
          >
            <About coach={coach}>
              {!needsPack && coach.id === chosen?.id && coaches.length > 1 && (
                <Text size="sm" c="dimmed">
                  Showing times
                </Text>
              )}
              {!needsPack && coach.id !== chosen?.id && (
                <Button
                  component={Link}
                  to={`?with=${encodeURIComponent(coach.id)}#times`}
                  replace
                  variant="light"
                  aria-label={`See times with ${coach.name}`}
                  style={{ flexShrink: 0 }}
                >
                  See times
                </Button>
              )}
            </About>
          </Card>
        ))}
        {chosen && !needsPack && (
          <Stack id="times" gap="sm" mt="xs">
            {coaches.length > 1 && (
              <Title order={2} size="h4">
                Open times with {unbroken(chosen.name)}
              </Title>
            )}
            <Times
              key={`${chosen.id} ${done?.id}`}
              coach={chosen}
              days={days}
              packsEndFirst={packsEndFirst}
              cancelHours={cancelHours}
              fetcher={fetcher}
            />
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}
