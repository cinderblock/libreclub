import { Alert, Button, Group, List, Select, Stack, Text, TextInput, Title, VisuallyHidden } from '@mantine/core';
import { useState } from 'react';
import { useFetcher, useParams } from 'react-router';
import type { Added } from '../server/attendance';
import { useClub } from './root';
import type { Moving, Named } from './optimistic';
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
  // Only until they're taken off again.
  if (fetcher.state === 'idle' && answer?.added && others.some(({ id }) => id === answer.added!.id))
    setAnswer(undefined);
  // What the server said about one of the two forms isn't about the other.
  const show = (visitor: boolean) => {
    setVisiting(visitor);
    setAnswer(undefined);
  };
  const intent = ahead ? 'add' : 'walk-in';
  const busy = fetcher.state !== 'idle';
  const problem = busy ? undefined : answer?.problem;
  const last = busy ? undefined : answer?.added;
  const added = last;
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
          {ahead && (
            <Group mt="xs">
              <Undo id={added.id} name={added.name} was="booked" onUndo={() => setAnswer(undefined)} />
            </Group>
          )}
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

/** What the server answers when staff take someone off, or put them back. */
export interface ListAnswer {
  problem?: string;
  changed?: Named & { to: 'off' | 'waitlist' | 'booked'; promoted: number; offered: number };
}

/** Shared by everyone on the page's lists, because whoever's button it was moves to another list. */
const useListChange = () => useFetcher<ListAnswer>({ key: `lists-${useParams().id}` });

/** Who is moving between the lists right now, so the page can show it before the server has answered. */
export function useMoving(): Moving | undefined {
  const { state, formData, data } = useListChange();
  // While submitting, `data` is still the answer to the time before.
  if (!formData || (state === 'loading' && data?.problem)) return undefined;
  return {
    id: String(formData.get('member')),
    name: String(formData.get('name')),
    off: formData.get('intent') === 'take-off',
  };
}

/** Takes back what staff just did to someone's spot. `was` is where that left them. */
function Undo({
  id,
  name,
  was,
  onUndo,
  children = 'Undo',
}: Named & { was: 'off' | 'waitlist' | 'booked'; onUndo?: () => void; children?: string }) {
  const fetcher = useListChange();
  const intent = was === 'booked' ? 'take-off' : 'put-back';
  return (
    <Button
      size="compact-sm"
      variant="default"
      disabled={fetcher.state !== 'idle'}
      onClick={() => {
        void fetcher.submit({ intent, member: id, name, was }, { method: 'post' });
        onUndo?.();
      }}
    >
      {children}
    </Button>
  );
}

/** What just happened to the lists, above them. */
export function ListNews({ takenOff, withSpot }: { takenOff: Named[]; withSpot: { id?: string }[] }) {
  const { state, data } = useListChange();
  if (state === 'idle' && data?.problem)
    return (
      <Alert color="red" role="alert">
        {data.problem}
      </Alert>
    );
  const last = state === 'idle' ? data?.changed : undefined;
  // Unless something else has happened to them since.
  const has = (people: { id?: string }[]) => people.some(({ id }) => id === last?.id);
  const where = has(takenOff) ? 'off' : has(withSpot) ? 'booked' : 'waitlist';
  const changed = last?.to === where ? last : undefined;
  const said = changed && [
    changed.to === 'booked'
      ? `${unbroken(changed.name)} is booked again.`
      : `Took ${unbroken(changed.name)} off.${changed.to === 'waitlist' ? ' They’re back on the waitlist.' : ''}`,
    changed.promoted > 0 &&
      `${changed.promoted} ${changed.promoted === 1 ? 'person' : 'people'} moved off the waitlist.`,
    changed.offered > 0 && 'Everyone waiting has been told there’s a spot.',
  ];
  const text = said?.filter(Boolean).join(' ');
  return (
    <>
      {text && (
        <Group gap="xs">
          <Text size="sm" aria-hidden>
            {text}
          </Text>
          <Undo id={changed!.id} name={changed!.name} was={changed!.to}>
            {/* It can't take back what others on the waitlist got. */}
            {changed!.promoted + changed!.offered > 0 ? 'Put back' : 'Undo'}
          </Undo>
        </Group>
      )}
      <VisuallyHidden role="status">{text}</VisuallyHidden>
    </>
  );
}

/** For staff, next to someone with a spot. It asks first, because other people hear about it right away. */
export function TakeOff({ id, name }: Named) {
  const fetcher = useListChange();
  const [asking, setAsking] = useState(false);
  const busy = fetcher.state !== 'idle';
  if (!asking)
    return (
      <Button
        size="compact-sm"
        variant="subtle"
        color="red"
        ml="xs"
        aria-label={`Take ${name} off`}
        disabled={busy}
        onClick={() => setAsking(true)}
      >
        Take off
      </Button>
    );
  return (
    <Stack gap="xs" w="100%" mb="sm">
      <Text size="sm">
        They’ll be told, and it won’t count against them. If anyone is waiting, the spot goes to the waitlist.
      </Text>
      <Group gap="xs">
        <Button
          size="xs"
          color="red"
          loading={busy && fetcher.formData?.get('member') === id}
          disabled={busy}
          onClick={() => void fetcher.submit({ intent: 'take-off', member: id, name }, { method: 'post' })}
        >
          Yes, take off
        </Button>
        <Button size="xs" variant="default" onClick={() => setAsking(false)}>
          Keep
        </Button>
      </Group>
    </Stack>
  );
}

function PutBack({ id, name }: Named) {
  const fetcher = useListChange();
  const busy = fetcher.state !== 'idle';
  return (
    <Button
      size="compact-sm"
      variant="subtle"
      ml="xs"
      aria-label={`Put ${name} back`}
      loading={busy && fetcher.formData?.get('member') === id}
      disabled={busy}
      onClick={() => void fetcher.submit({ intent: 'put-back', member: id, name }, { method: 'post' })}
    >
      Put back
    </Button>
  );
}

/** For staff, until the start: who was taken off, in case that was a mistake. */
export function TakenOff({ people }: { people: Named[] }) {
  if (people.length === 0) return null;
  return (
    <section data-motion="taken-off">
      <Title order={2} size="h4">
        Taken off ({people.length})
      </Title>
      <Text size="sm" c="dimmed">
        Only staff see this. You can put them back until it starts, even if it’s full.
      </Text>
      <List spacing="xs" mt="xs">
        {people.map(({ id, name }) => (
          <List.Item key={id}>
            <Text span c="dimmed" td="line-through">
              {unbroken(name)}
            </Text>
            <PutBack id={id} name={name} />
          </List.Item>
        ))}
      </List>
    </section>
  );
}
