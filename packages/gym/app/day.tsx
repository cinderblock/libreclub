import { Anchor, Group, Stack, TextInput } from '@mantine/core';
import { Link, useNavigate } from 'react-router';

export function dayLabels(date: string, today: string) {
  const day = Temporal.PlainDate.from(date);
  return {
    date,
    today,
    label: day.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
    before: day.subtract({ days: 1 }).toString(),
    after: day.add({ days: 1 }).toString(),
  };
}

export const shortDate = (date: string, today: string) =>
  Temporal.PlainDate.from(date).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  });

/** Moves between days on the page at `path`. */
export function DayPicker({ path, day }: { path: string; day: ReturnType<typeof dayLabels> }) {
  const navigate = useNavigate();
  return (
    <Stack gap="xs">
      <Group justify="space-between" gap="xs">
        <Anchor component={Link} to={`${path}?date=${day.before}`}>
          Day before
        </Anchor>
        <TextInput
          type="date"
          aria-label="Go to a day"
          key={day.date}
          defaultValue={day.date}
          onChange={event => {
            const picked = event.currentTarget.value;
            // Half-typed years count as dates too, such as 0002.
            if (picked > '2000') void navigate(`${path}?date=${picked}`);
          }}
        />
        <Anchor component={Link} to={`${path}?date=${day.after}`}>
          Day after
        </Anchor>
      </Group>
      {day.date !== day.today && (
        <Anchor component={Link} to={path} ta="center">
          Back to today
        </Anchor>
      )}
    </Stack>
  );
}
