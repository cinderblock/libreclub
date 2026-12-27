import { Button, Checkbox, Stack, Text, Title } from '@mantine/core';
import { useFetcher } from 'react-router';
import { unbroken } from './words';

export interface Expected {
  id: string;
  name: string;
  came: boolean;
}

type Answer = { problem?: string };

function PersonCheck({ person }: { person: Expected }) {
  const fetcher = useFetcher<Answer>();
  const sent = fetcher.formData?.get('came');
  return (
    <Checkbox
      size="md"
      py={10}
      // The whole row is something to tap.
      styles={{ labelWrapper: { flex: 1 }, label: { display: 'block' } }}
      label={unbroken(person.name)}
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

/** For staff, instead of the list of who booked, from shortly before the start. Each tap saves. */
export function CheckIn({ people, nobody, started }: { people: Expected[]; nobody: boolean; started: boolean }) {
  const fetcher = useFetcher<Answer>();
  if (people.length === 0) return null;
  const came = people.filter(person => person.came).length;
  return (
    <section>
      <Title order={2} size="h4" data-motion="check-in">
        Who’s here? ({came} of {people.length})
      </Title>
      <Text size="sm" c="dimmed">
        {nobody
          ? 'Marked as nobody came.'
          : came === 0
            ? 'Tap each person who came. It saves right away.'
            : 'It saves as you tap. Anyone unchecked counts as a no-show.'}
      </Text>
      <Stack gap={0} my="xs">
        {people.map(person => (
          <PersonCheck key={person.id} person={person} />
        ))}
      </Stack>
      {started && came === 0 && (
        <fetcher.Form method="post">
          <input type="hidden" name="nobody" value={nobody ? 'no' : 'yes'} />
          <Button type="submit" name="intent" value="nobody-came" variant="default" loading={fetcher.state !== 'idle'}>
            {nobody ? 'Undo' : 'Nobody came'}
          </Button>
        </fetcher.Form>
      )}
    </section>
  );
}
