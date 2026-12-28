import { Alert, Anchor, Box, Button, Checkbox, Select, Stack, Text, Title } from '@mantine/core';
import { Link, useFetcher } from 'react-router';
import type { WalkIn } from '../server/attendance';
import { useClub } from './root';
import { unbroken } from './words';

export interface Expected {
  id: string;
  name: string;
  came: boolean;
  /** Came without a spot. */
  walkIn: boolean;
}

/** A member without a spot. */
export interface Other {
  id: string;
  name: string;
  email: string;
}

type Answer = { problem?: string; walkIn?: WalkIn };

function PersonCheck({ person }: { person: Expected }) {
  const fetcher = useFetcher<Answer>();
  const sent = fetcher.formData?.get('came');
  return (
    <Checkbox
      size="md"
      py={10}
      // The whole row is something to tap.
      styles={{ labelWrapper: { flex: 1 }, label: { display: 'block' } }}
      label={`${unbroken(person.name)}${person.walkIn ? ' (didn’t book)' : ''}`}
      checked={sent ? sent === 'yes' : person.came}
      error={fetcher.state === 'idle' && fetcher.data?.problem}
      onChange={event =>
        void fetcher.submit(
          { intent: 'check-in', member: person.id, came: event.currentTarget.checked ? 'yes' : 'no' },
          { method: 'post' },
        )
      }
    />
  );
}

/** People with the same name are told apart by email. */
function options(others: Other[]) {
  const named = Map.groupBy(others, ({ name }) => name);
  return others.map(({ id, name, email }) => ({
    value: id,
    label: named.get(name)!.length > 1 ? `${name} (${email})` : name,
  }));
}

/** Checks in someone who came without a spot. */
function AddPerson({ others }: { others: Other[] }) {
  const fetcher = useFetcher<Answer>();
  const { words } = useClub();
  const busy = fetcher.state !== 'idle';
  const last = busy ? undefined : fetcher.data?.walkIn;
  // Until they're unchecked again.
  const added = others.some(({ id }) => id === last?.id) ? undefined : last;
  return (
    <Box mt="md">
      <Select
        label="Someone who didn’t book"
        description="Pick their name to check them in, even if it’s full."
        placeholder="Find a member"
        searchable
        nothingFoundMessage="Nobody else is called that"
        data={options(others)}
        value={null}
        disabled={busy}
        error={!busy && fetcher.data?.problem}
        onChange={member => member && void fetcher.submit({ intent: 'walk-in', member }, { method: 'post' })}
      />
      {added && (
        <Alert role="status" color={added.over ? 'yellow' : undefined} mt="xs">
          Checked in {unbroken(added.name)}.{added.pack && ` Used one from their pack: ${added.pack}.`}
          {added.over === 'no-pack' && ` They have no pack to cover this ${words.session.one}.`}
          {added.over === 'unpaid' && ' They aren’t paid through this day.'}
          {added.over === 'week-used' && ` They had already used up their ${words.session.many} for the week.`}
        </Alert>
      )}
      <Text size="sm" mt="xs">
        Not a member yet?{' '}
        <Anchor component={Link} to="/manage/members" inherit>
          Add them first
        </Anchor>
      </Text>
    </Box>
  );
}

/** For staff, instead of the list of who booked, from shortly before the start. Each tap saves. */
export function CheckIn({
  people,
  others,
  nobody,
  started,
}: {
  people: Expected[];
  others: Other[];
  nobody: boolean;
  started: boolean;
}) {
  const fetcher = useFetcher<Answer>();
  const came = people.filter(person => person.came).length;
  return (
    <section>
      <Title order={2} size="h4" data-motion="check-in">
        Who’s here?{people.length > 0 && ` (${came} of ${people.length})`}
      </Title>
      <Text size="sm" c="dimmed">
        {people.length === 0
          ? 'Nobody booked.'
          : nobody
            ? 'Marked as nobody came.'
            : came === 0
              ? 'Tap each person who came. It saves right away.'
              : people.some(person => person.walkIn)
                ? 'It saves as you tap. Anyone who booked and is unchecked counts as a no-show. Unchecking someone who didn’t book takes them off.'
                : 'It saves as you tap. Anyone unchecked counts as a no-show.'}
      </Text>
      <Stack gap={0} my="xs">
        {people.map(person => (
          <PersonCheck key={person.id} person={person} />
        ))}
      </Stack>
      <AddPerson others={others} />
      {started && came === 0 && people.length > 0 && (
        <fetcher.Form method="post" style={{ marginTop: 'var(--mantine-spacing-md)' }}>
          <input type="hidden" name="nobody" value={nobody ? 'no' : 'yes'} />
          <Button type="submit" name="intent" value="nobody-came" variant="default" loading={fetcher.state !== 'idle'}>
            {nobody ? 'Undo' : 'Nobody came'}
          </Button>
        </fetcher.Form>
      )}
    </section>
  );
}
