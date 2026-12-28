/** How a member's numbers have changed. The member and staff see the same. */
import { unbroken } from '@libreclub/base/app/words';
import { Card, Group, Stack, Text, Title, Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Assessment } from '../server/assessments';
import { format, formatChange, measureKeys, measures, type Measure, type Unit } from '../server/measures';
import classes from './progress.module.css';

export const readDate = (date: string) =>
  Temporal.PlainDate.from(date).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

interface Point {
  id: number;
  date: string;
  value: number;
}

const dayNumber = (date: string) => Date.parse(date) / 86_400_000;

function Trend({ measure, points, unit }: { measure: Measure; points: Point[]; unit: Unit }) {
  const first = points[0]!;
  const last = points.at(-1)!;
  const { label, least } = measures[measure];
  const start = dayNumber(first.date);
  const span = dayNumber(last.date) - start;
  const lowest = Math.min(...points.map(point => point.value));
  const highest = Math.max(...points.map(point => point.value));
  const height = Math.max(highest - lowest, least);
  const middle = (lowest + highest) / 2;
  // In percent of the plot.
  const placed = points.map(point => ({
    ...point,
    x: ((dayNumber(point.date) - start) / span) * 100,
    y: 50 - ((point.value - middle) / height) * 100,
  }));
  return (
    <Card withBorder padding="sm" component="section" aria-label={label}>
      <Text size="sm">{label}</Text>
      <Text size="xl" fw={700}>
        {format(measure, last.value, unit)}
      </Text>
      {span === 0 ? (
        <Text size="sm">On {readDate(last.date)}</Text>
      ) : (
        <>
          <Text size="sm">
            {formatChange(measure, first.value, last.value, unit)} since {unbroken(readDate(first.date))}
          </Text>
          {/* The list below it has every number. */}
          <div className={classes.plot} aria-hidden>
            <svg className={classes.line} viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline points={placed.map(({ x, y }) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke" />
            </svg>
            {placed.map(({ id, date, value, x, y }) => (
              <Tooltip
                key={id}
                label={`${format(measure, value, unit)}, ${readDate(date)}`}
                // Never over the numbers above the plot.
                position={y < 50 ? 'bottom' : 'top'}
                middlewares={{ flip: false, shift: { padding: 8 } }}
                events={{ hover: true, focus: false, touch: true }}
              >
                <span className={classes.point} style={{ left: `${x}%`, top: `${y}%` }} />
              </Tooltip>
            ))}
          </div>
          <Group justify="space-between">
            {[first, last].map(({ id, date }) => (
              <Text key={id} size="xs" c="dimmed">
                {readDate(date)}
              </Text>
            ))}
          </Group>
        </>
      )}
    </Card>
  );
}

/** `assessments` are newest first. */
export function Trends({ assessments, unit }: { assessments: Assessment[]; unit: Unit }) {
  const oldestFirst = assessments.toReversed();
  const trends = measureKeys
    .map(measure => ({
      measure,
      points: oldestFirst.flatMap(({ id, localDate, values }) => {
        const value = values[measure];
        return value === undefined ? [] : [{ id, date: localDate, value }];
      }),
    }))
    .filter(({ points }) => points.length > 0);
  if (!trends.length) return null;
  return (
    <div className={classes.trends}>
      {trends.map(({ measure, points }) => (
        <Trend key={measure} measure={measure} points={points} unit={unit} />
      ))}
    </div>
  );
}

/** One day's numbers and note. */
export function AssessmentCard({
  assessment: { localDate, values, note, host, own },
  unit,
  mine,
  children,
}: {
  assessment: Assessment;
  unit: Unit;
  /** Whether the member is the one reading. */
  mine?: boolean;
  children?: ReactNode;
}) {
  const measured = measureKeys.filter(measure => values[measure] !== undefined);
  return (
    <Card withBorder padding="sm" component="li">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Title order={3} size="h5">
            {readDate(localDate)}
          </Title>
          {host && (
            <Text size="sm" c="dimmed">
              {own ? 'Added by' : 'With'} {own && mine ? 'you' : unbroken(host)}
            </Text>
          )}
        </div>
        {children}
      </Group>
      {measured.length > 0 && (
        <dl className={classes.numbers}>
          {measured.map(measure => (
            <div key={measure}>
              <dt>{measures[measure].label}</dt>
              <dd>{format(measure, values[measure]!, unit)}</dd>
            </div>
          ))}
        </dl>
      )}
      {note && (
        <Text mt="xs" style={{ whiteSpace: 'pre-wrap' }}>
          {note}
        </Text>
      )}
    </Card>
  );
}

export function PlainList({ children }: { children: ReactNode }) {
  return (
    <Stack component="ul" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
      {children}
    </Stack>
  );
}
