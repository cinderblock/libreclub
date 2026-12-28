import { Alert, Button, Group, Select, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import type { Added } from '../server/attendance';
import { useClub } from './root';
import { unbroken } from './words';

/** Someone without a spot. */
export interface Other {
  id: string;
  name: string;
  /** Null when staff don't know it. */
  email: string | null;
  visitor: boolean;
  /** The day they were added to the club, for reading. */
  since: string;
}

/** What the server answers. `known` is when a visitor's email address was already someone's. */
export interface AddAnswer {
  problem?: string;
  added?: Added & { known: boolean };
}

/** People with the same name are told apart by email, or by when they were added. */
function options(others: Other[]) {
  const named = Map.groupBy(others, ({ name }) => name);
  return others.map(({ id, name, email, visitor, since }) => {
    const more = [visitor && 'visitor', named.get(name)!.length > 1 && (email ?? `added ${since}`)].filter(Boolean);
    return { value: id, label: more.length > 0 ? `${name} (${more.join(', ')})` : name };
  });
}

/** The form opens when staff ask for it, so they can type right away. */
const focus = (input: HTMLInputElement | null) => input?.focus();

/** For staff: gives someone a spot `ahead` of time, or checks in someone who came without one. */
export function AddPerson({ others, ahead }: { others: Other[]; ahead: boolean }) {
  const fetcher = useFetcher<AddAnswer>();
  const { words } = useClub();
  const [visiting, setVisiting] = useState(false);
  const [seen, setSeen] = useState(fetcher.data);
  const [answer, setAnswer] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    setAnswer(fetcher.data);
    if (fetcher.data?.added) setVisiting(false);
  }
  // What the server said about one of the two forms isn't about the other.
  const show = (visitor: boolean) => {
    setVisiting(visitor);
    setAnswer(undefined);
  };
  const intent = ahead ? 'add' : 'walk-in';
  const busy = fetcher.state !== 'idle';
  const problem = busy ? undefined : answer?.problem;
  const last = busy ? undefined : answer?.added;
  // Until they're taken off again.
  const added = others.some(({ id }) => id === last?.id) ? undefined : last;
  return (
    <Stack gap="xs" mt="md" align="flex-start" data-motion="add-person">
      <Select
        w="100%"
        label={ahead ? 'Add someone' : 'Someone who didn’t book'}
        description={
          ahead
            ? 'Pick their name to give them a spot, even if it’s full. Members are notified, unless they turned that off.'
            : 'Pick their name to check them in, even if it’s full.'
        }
        placeholder="Find a person"
        searchable
        nothingFoundMessage="Nobody else is called that"
        data={options(others)}
        value={null}
        disabled={busy}
        error={!visiting && problem}
        onChange={member => member && void fetcher.submit({ intent, member }, { method: 'post' })}
      />
      {added && (
        <Alert role="status" color={added.over ? 'yellow' : undefined} w="100%">
          {added.known && `That email address belongs to ${unbroken(added.name)}, who was already on your list. `}
          {ahead ? 'Added' : 'Checked in'} {unbroken(added.name)}.
          {added.pack && ` Used one from their pack: ${added.pack}.`}
          {added.over === 'no-pack' && ` They have no pack to cover this ${words.session.one}.`}
          {added.over === 'unpaid' && ' They aren’t paid through this day.'}
          {added.over === 'week-used' && ` They had already used up their ${words.session.many} for the week.`}
        </Alert>
      )}
      {visiting ? (
        <fetcher.Form method="post" aria-label="Add a visitor" style={{ width: '100%' }}>
          <Stack gap="sm" align="flex-start">
            <Text size="sm">
              For a new visitor who isn’t on the list above. Next time, you can pick their name there.
            </Text>
            <TextInput
              label="Visitor’s name"
              name="name"
              required
              withAsterisk={false}
              maxLength={80}
              autoComplete="off"
              ref={focus}
              w="100%"
            />
            <TextInput
              label="Their email (optional)"
              description={ahead ? 'We’ll send them the time, and a link to cancel.' : 'So they can sign in later.'}
              name="email"
              type="email"
              autoComplete="off"
              w="100%"
            />
            {problem && (
              <Alert color="red" role="alert" w="100%">
                {problem}
              </Alert>
            )}
            <Group gap="xs">
              <Button type="submit" name="intent" value={intent} loading={busy}>
                {ahead ? 'Add visitor' : 'Check in visitor'}
              </Button>
              <Button variant="default" onClick={() => show(false)}>
                Cancel
              </Button>
            </Group>
          </Stack>
        </fetcher.Form>
      ) : (
        <Button variant="default" onClick={() => show(true)}>
          Add a visitor
        </Button>
      )}
    </Stack>
  );
}

/** For staff, next to someone they added. */
export function TakeOff({ id, name }: { id: string; name: string }) {
  const fetcher = useFetcher<AddAnswer>();
  return (
    <>
      <Button
        size="compact-sm"
        variant="subtle"
        ml="xs"
        aria-label={`Take ${name} off`}
        loading={fetcher.state !== 'idle'}
        onClick={() => void fetcher.submit({ intent: 'take-off', member: id }, { method: 'post' })}
      >
        Take off
      </Button>
      {fetcher.state === 'idle' && fetcher.data?.problem && (
        <Text span size="sm" c="red" role="alert" ml="xs">
          {fetcher.data.problem}
        </Text>
      )}
    </>
  );
}
