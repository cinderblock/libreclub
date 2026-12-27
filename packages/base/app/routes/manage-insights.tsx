import { Card, Group, SegmentedControl, Stack, Text, Title, VisuallyHidden } from '@mantine/core';
import { Fragment, type ReactNode } from 'react';
import { useNavigate, useNavigation } from 'react-router';
import { appContext } from '../../server/context';
import { fill } from '../../server/fill';
import { insights, type Idea, type Slot, type Totals } from '../../server/insights';
import { requireOwner } from '../../server/viewer';
import { pageTitle, useClub } from '../root';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/manage-insights';
import styles from './manage-insights.module.css';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Insights');

const ranges = { 4: '4 weeks', 12: '12 weeks', 26: '6 months' };

export async function loader({ context, request }: Route.LoaderArgs) {
  requireOwner(context);
  const { club, d1 } = context.get(appContext);
  const asked = Number(new URL(request.url).searchParams.get('weeks'));
  const weeks = asked in ranges ? asked : 12;
  return { weeks, cancelHours: club.cancelHours, ...(await insights(d1, club.timeZone, weeks, new Date())) };
}

type Loaded = Route.ComponentProps['loaderData'];

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayName = (weekday: number) => weekdays[weekday - 1]!;

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const at = (minutes: number) => unbroken(clock.format(minutes * 60_000).replace('\u202f', ' '));
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const share = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
const percent = (totals: Totals) => `${Math.round(fill(totals) * 100)}%`;
const each = (total: number, times: number) => {
  const average = total / times;
  return average < 10 ? String(Math.round(average * 10) / 10) : String(Math.round(average));
};
const count = (n: number) => n.toLocaleString('en-US');

/** A number, what it means, and how it was over as many weeks before. */
function Stat({ value, label, before }: { value: string; label: string; before: string | null }) {
  return (
    <Card withBorder padding="sm">
      <Text fz={28} fw={700} lh={1.2}>
        {value}
      </Text>
      <Text size="sm">{label}</Text>
      {before && (
        <Text size="sm" c="dimmed">
          {before}
        </Text>
      )}
    </Card>
  );
}

const when = ({ weekday, minutes }: Slot) => `${dayName(weekday)} at ${at(minutes)}`;

function IdeaCard({ idea }: { idea: Idea }) {
  const { words } = useClub();
  const { slot } = idea;
  const times = `${slot.sessions} times`;
  const advice: Record<Idea['kind'], { sign: string; label: string; fact: string; idea: ReactNode }> = {
    full: {
      sign: '↑',
      label: 'More want in',
      fact: `Full ${slot.full} of ${times}. On average, ${each(slot.waiting, slot.sessions)} people were still waiting when it started.`,
      idea:
        idea.kind === 'full' && idea.room
          ? `Add spots or another ${words.session.one}, or point people to ${idea.room.title} at ${at(idea.room.minutes)} that day, which has about ${each(idea.room.spots - idea.room.booked, idea.room.sessions)} spots free.`
          : `Add spots, or another ${words.session.one} close to this time.`,
    },
    short: {
      sign: '↓',
      label: 'Too few to run',
      fact: `Fewer than the ${slot.minimum} it needs, ${slot.short} of ${times}.`,
      idea: 'Try another time, or drop it.',
    },
    quiet: {
      sign: '↓',
      label: 'Mostly empty',
      fact: `On average, ${each(slot.booked, slot.sessions)} of ${each(slot.spots, slot.sessions)} spots booked.`,
      idea: 'Try another time, or drop it.',
    },
    missed: {
      sign: '!',
      label: 'Many no-shows',
      fact: `${share(slot.missed, slot.expected)} of people who booked didn’t come.`,
      idea: 'Ask your regulars why. Their spots could have gone to someone else.',
    },
  };
  const { sign, label, fact, idea: next } = advice[idea.kind];
  return (
    <Card withBorder padding="sm" component="li">
      <Text size="sm" c="dimmed">
        <span aria-hidden>{sign}</span> {label}
      </Text>
      <Text fw={600}>
        {slot.title}, {when(slot)}
      </Text>
      <Text size="sm">{fact}</Text>
      <Text size="sm">{next}</Text>
    </Card>
  );
}

/** Which of the five shades. */
const shade = (totals: Totals) => Math.min(4, Math.floor(fill(totals) * 5));

/** How full each time is, laid out like the calendar. */
function Grid({ slots, days }: Pick<Loaded, 'slots' | 'days'>) {
  const times = [...new Set(slots.map(slot => slot.minutes))].sort((a, b) => a - b);
  return (
    <table className={styles.grid}>
      <thead>
        <tr>
          <th scope="col">
            <VisuallyHidden>Time</VisuallyHidden>
          </th>
          {days.map(({ weekday }) => (
            <th key={weekday} scope="col">
              <abbr aria-label={dayName(weekday)}>{dayName(weekday).slice(0, 3)}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {times.map(minutes => (
          <tr key={minutes}>
            <th scope="row">{at(minutes)}</th>
            {days.map(({ weekday }) => {
              // More than one can start at the same time.
              const here = slots.filter(slot => slot.weekday === weekday && slot.minutes === minutes);
              if (here.length === 0)
                return (
                  <td key={weekday}>
                    <VisuallyHidden>Nothing</VisuallyHidden>
                  </td>
                );
              const totals = {
                booked: here.reduce((total, slot) => total + slot.booked, 0),
                spots: here.reduce((total, slot) => total + slot.spots, 0),
              } as Totals;
              return (
                <td key={weekday} className={styles.cell} data-shade={shade(totals)}>
                  {percent(totals)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Days({ days }: Pick<Loaded, 'days'>) {
  const most = Math.max(...days.map(day => day.booked / day.dates));
  return (
    <ul className={styles.days}>
      {days.map(day => (
        <li key={day.weekday}>
          <Text size="sm">{dayName(day.weekday)}</Text>
          <div aria-hidden className={styles.track}>
            <div className={styles.bar} style={{ width: `${(day.booked / day.dates / (most || 1)) * 100}%` }} />
          </div>
          <Text size="sm">
            {each(day.booked, day.dates)} booked, {unbroken(`${percent(day)} full`)}
          </Text>
        </li>
      ))}
    </ul>
  );
}

function Trend({ trend }: Pick<Loaded, 'trend'>) {
  const most = Math.max(1, ...trend.map(week => week.booked));
  return (
    <ol className={styles.trend}>
      {trend.map(({ first, last, booked }, i) => (
        <li key={first} aria-label={`${monthDay.formatRange(new Date(first), new Date(last))}: ${booked} booked`}>
          <span aria-hidden className={styles.value}>
            {count(booked)}
          </span>
          <span aria-hidden className={styles.column} style={{ height: `${(booked / most) * 7}rem` }} />
          {/* Only every third one of many, so they fit on a phone. */}
          <span aria-hidden className={styles.date}>
            {(trend.length <= 6 || (trend.length - 1 - i) % 3 === 0) && monthDay.format(new Date(first))}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <Title order={2} size="h3">
        {title}
      </Title>
      <Text size="sm" c="dimmed">
        {children}
      </Text>
    </div>
  );
}

export default function ManageInsights({ loaderData }: Route.ComponentProps) {
  const { weeks, totals, before, cancelled, slots, days, hosts, trend, ideas, cancelHours } = loaderData;
  const { words } = useClub();
  const navigate = useNavigate();
  const { state, location } = useNavigation();
  const loading = state === 'loading' && location.pathname === '/manage/insights';
  const than = (value: (totals: Totals) => string) =>
    before && `${value(before)} the ${ranges[weeks as keyof typeof ranges]} before`;
  const { session, host } = words;
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Title order={1}>Insights</Title>
        <Text size="sm" c="dimmed">
          Up to yesterday. People who booked but didn’t come still count as booked.
        </Text>
        <Group>
          <SegmentedControl
            aria-label="How far back"
            value={String(weeks)}
            onChange={value => void navigate(`?weeks=${value}`, { replace: true, preventScrollReset: true })}
            data={Object.entries(ranges).map(([value, label]) => ({ value, label }))}
          />
        </Group>
      </Stack>
      {totals.sessions === 0 ? (
        <Text>
          No {session.many} in these weeks yet. Once some have happened, this shows which are full, and which are quiet.
        </Text>
      ) : (
        <Stack gap="xl" className={styles.results} data-loading={loading || undefined}>
          <div className={styles.stats}>
            <Stat value={percent(totals)} label="of spots booked" before={than(percent)} />
            <Stat value={count(totals.booked)} label="bookings" before={than(({ booked }) => count(booked))} />
            <Stat
              value={count(totals.waiting)}
              label="times someone was left waiting"
              before={than(({ waiting }) => count(waiting))}
            />
            <Stat
              value={count(totals.late)}
              label={
                cancelHours > 0
                  ? `cancelled within ${cancelHours} ${cancelHours === 1 ? 'hour' : 'hours'} of the start`
                  : 'cancelled late'
              }
              before={than(({ late }) => count(late))}
            />
            {totals.expected > 0 && (
              <Stat
                value={share(totals.missed, totals.expected)}
                label="of people booked didn’t come"
                before={than(({ missed, expected }) => (expected ? share(missed, expected) : 'Unknown'))}
              />
            )}
          </div>

          {totals.expected === 0 && (
            <Text size="sm">
              To see no-shows too, have {host.many} check people in. On the schedule, open a {session.one} from 30
              minutes before it starts.
            </Text>
          )}

          <Stack gap="sm">
            <Heading title="Worth a look">
              The weekly {session.many} that stand out most: full with people waiting, mostly empty, short of their
              minimum, or with many no-shows.
            </Heading>
            {ideas.length === 0 ? (
              <Text>Nothing stands out.</Text>
            ) : (
              <ul className={styles.ideas}>
                {ideas.map(idea => (
                  <IdeaCard key={idea.slot.key} idea={idea} />
                ))}
              </ul>
            )}
          </Stack>

          <Stack gap="sm">
            <Heading title="Popular days">
              Bars show bookings on an average day. The percentage is how full its {session.many} were.
            </Heading>
            <Days days={days} />
          </Stack>

          <Stack gap="sm">
            <Heading title="Popular times">How full each start time was.</Heading>
            <Grid slots={slots} days={days} />
          </Stack>

          <Stack gap="sm">
            <Heading title={weeks > 13 ? 'Every two weeks' : 'Week by week'}>
              All bookings, from the date shown.
            </Heading>
            <Trend trend={trend} />
          </Stack>

          <Stack gap="sm">
            <Heading title={capitalize(host.many)}>
              How full a {session.one} gets depends on its time as much as on its {host.one}.
            </Heading>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">{capitalize(session.many)}</th>
                    <th scope="col">Hours</th>
                    <th scope="col">Spots booked</th>
                  </tr>
                </thead>
                <tbody>
                  {hosts.map(row => (
                    <tr key={row.id}>
                      <th scope="row">{row.name ?? `No ${host.one}`}</th>
                      <td>{row.sessions}</td>
                      <td>{Math.round(row.hours * 10) / 10}</td>
                      <td>{percent(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Stack>

          <Stack gap="sm">
            <Heading title={`Every weekly ${session.one}`}>
              The average {session.one}, and how many times it was full.
              {cancelled > 0 && ` Leaves out ${cancelled} that the club cancelled.`}
            </Heading>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{capitalize(session.one)}</th>
                    <th scope="col">Booked</th>
                    <th scope="col">Times full</th>
                    <th scope="col">Left waiting</th>
                    {totals.expected > 0 && <th scope="col">No-shows</th>}
                  </tr>
                </thead>
                <tbody>
                  {slots.map((slot, i) => (
                    <Fragment key={slot.key}>
                      {slots[i - 1]?.weekday !== slot.weekday && (
                        <tr>
                          <th scope="colgroup" colSpan={5} className={styles.group}>
                            {dayName(slot.weekday)}
                          </th>
                        </tr>
                      )}
                      <tr>
                        <th scope="row">
                          {slot.title}{' '}
                          <Text span size="sm" c="dimmed">
                            {at(slot.minutes)}
                            {!slot.current && ', ended'}
                          </Text>
                        </th>
                        <td>
                          {each(slot.booked, slot.sessions)} of {each(slot.spots, slot.sessions)}
                        </td>
                        <td>
                          {slot.full} of {slot.sessions}
                        </td>
                        <td>{slot.waiting ? each(slot.waiting, slot.sessions) : '–'}</td>
                        {totals.expected > 0 && <td>{slot.expected ? share(slot.missed, slot.expected) : '–'}</td>}
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}
