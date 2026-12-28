import { Button, Checkbox, Group, Stack, Text, Title } from '@mantine/core';
import { useFetcher } from 'react-router';
import { AddPerson, TakeOff, type Other } from './add-person';
import { unbroken } from './words';

export interface Expected {
  id: string;
  name: string;
  came: boolean;
  /** Came without a spot. */
  walkIn: boolean;
}

type Answer = { problem?: string };

function PersonCheck({ person, started }: { person: Expected; started: boolean }) {
  const fetcher = useFetcher<Answer>();
  const sent = fetcher.formData?.get('came');
  const box = (
    <Checkbox
      flex={1}
      miw="10rem"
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
  return (
    <Group gap="xs">
      {box}
      {!started && !person.came && <TakeOff id={person.id} name={person.name} />}
    </Group>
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
          <PersonCheck key={person.id} person={person} started={started} />
        ))}
      </Stack>
      <AddPerson others={others} ahead={false} />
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
