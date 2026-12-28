import { Alert, Button, Chip, Group, Input, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useFetcher } from 'react-router';
import type { PackType, ShownPack } from '../server/packs';
import { useClub } from './root';
import type { PackAnswer } from './routes/manage-packs';
import { unbroken } from './words';

/** Such as "7 of 10 classes left, good through March 28". */
const standing = ({ left, uses, unit, until }: ShownPack) =>
  `${left} of ${uses} ${unit} left${until ? `, good through ${unbroken(until)}` : ''}`;

/** What the viewer can still use. `needed` is when they can't book without one, and have none. */
export function MyPacks({ packs, needed }: { packs: ShownPack[]; needed: boolean }) {
  const { words } = useClub();
  return (
    <div aria-live="polite" data-packs>
      {packs.map(pack => (
        <Text key={pack.id}>
          <strong>{pack.name}</strong>: {standing(pack)}
        </Text>
      ))}
      {needed && <Text>You need a pack to book {words.session.many}. Ask the club for one.</Text>}
    </div>
  );
}

/** Closes a form once what it sent was saved. */
function useSaved(onSaved: () => void) {
  const fetcher = useFetcher<PackAnswer>();
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.saved) onSaved();
  }
  return fetcher;
}

function Problem({ children }: { children: string | undefined }) {
  return (
    children && (
      <Alert color="red" role="alert">
        {children}
      </Alert>
    )
  );
}

function LastDay({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <TextInput
      type="date"
      label="Good through"
      description="Leave empty for no end date."
      name="endsOn"
      value={value}
      onChange={event => onChange(event.currentTarget.value)}
    />
  );
}

interface Person {
  id: string;
  name: string;
}

function EditPack({ pack, person, close }: { pack: ShownPack; person: Person; close: () => void }) {
  const fetcher = useSaved(close);
  const [endsOn, setEndsOn] = useState(pack.endsOn ?? '');
  const [removing, setRemoving] = useState(false);
  const busy = fetcher.state !== 'idle';
  return (
    <fetcher.Form method="post" action="/manage/packs" aria-label={`${pack.name} for ${person.name}`}>
      <input type="hidden" name="id" value={pack.id} />
      <Stack gap="sm" align="flex-start">
        <NumberInput
          label={`Total ${pack.many}`}
          description={`${pack.used} used so far.`}
          name="uses"
          defaultValue={pack.uses}
          min={Math.max(1, pack.used)}
          max={1000}
          allowDecimal={false}
          required
          withAsterisk={false}
        />
        <LastDay value={endsOn} onChange={setEndsOn} />
        <Problem>{busy ? undefined : fetcher.data?.problem}</Problem>
        {removing ? (
          <Group gap="xs">
            <Button type="submit" name="intent" value="remove" color="red" loading={busy}>
              Yes, remove it
            </Button>
            <Button variant="default" onClick={() => setRemoving(false)}>
              Keep it
            </Button>
          </Group>
        ) : (
          <Group gap="xs">
            <Button type="submit" name="intent" value="change" loading={busy}>
              Save
            </Button>
            <Button variant="default" onClick={close}>
              Cancel
            </Button>
            {pack.used === 0 && (
              <Button variant="subtle" color="red" onClick={() => setRemoving(true)}>
                Remove
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </fetcher.Form>
  );
}

function PackRow({ pack, person }: { pack: ShownPack; person: Person }) {
  const [open, setOpen] = useState(false);
  if (open) return <EditPack pack={pack} person={person} close={() => setOpen(false)} />;
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start">
      <Text size="sm">
        <strong>{pack.name}</strong>: {standing(pack)}
      </Text>
      <Button
        size="compact-sm"
        variant="subtle"
        style={{ flexShrink: 0 }}
        onClick={() => setOpen(true)}
        aria-label={`Edit ${pack.name} for ${person.name}`}
      >
        Edit
      </Button>
    </Group>
  );
}

export interface Offered extends PackType {
  unit: string;
  /** The last day if it's given today. */
  endsOn: string | null;
}

interface GiveProps {
  person: Person;
  types: Offered[];
  /** They can book any number of sessions, so a pack for those would never be used. */
  unlimited: boolean;
  close: () => void;
}

function GivePack({ person, types, unlimited, close }: GiveProps) {
  const { words } = useClub();
  const fetcher = useSaved(close);
  const [type, setType] = useState(types[0]!);
  const [endsOn, setEndsOn] = useState(type.endsOn ?? '');
  const busy = fetcher.state !== 'idle';
  return (
    <fetcher.Form method="post" action="/manage/packs" aria-label={`Give ${person.name} a pack`}>
      <input type="hidden" name="member" value={person.id} />
      <Stack gap="sm" align="flex-start">
        <Input.Wrapper label="Which pack?" labelElement="div">
          <Chip.Group
            value={String(type.id)}
            onChange={value => {
              const next = types.find(({ id }) => String(id) === value)!;
              setType(next);
              setEndsOn(next.endsOn ?? '');
            }}
          >
            <Group gap={6} mt={6} role="radiogroup" aria-label="Which pack?">
              {types.map(({ id, name }) => (
                <Chip key={id} name="type" value={String(id)}>
                  {name}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
          <Text size="sm" mt={6} aria-live="polite">
            Includes {type.uses} {type.unit}.
          </Text>
        </Input.Wrapper>
        <LastDay value={endsOn} onChange={setEndsOn} />
        {unlimited && type.kind === 'session' && (
          <Text size="sm">
            {unbroken(person.name)} currently has unlimited {words.session.many}, so this pack won’t be used unless you
            change their membership above.
          </Text>
        )}
        <Problem>{busy ? undefined : fetcher.data?.problem}</Problem>
        <Group gap="xs">
          <Button type="submit" name="intent" value="give" loading={busy}>
            Give pack
          </Button>
          <Button variant="default" onClick={close}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </fetcher.Form>
  );
}

interface MemberPacksProps extends Omit<GiveProps, 'close'> {
  /** With the ones they can still use first. */
  packs: ShownPack[];
  finished: ShownPack[];
}

/** For staff: what someone has, and a way to give them more. */
export function MemberPacks({ packs, finished, ...about }: MemberPacksProps) {
  const { person, types } = about;
  const [giving, setGiving] = useState(false);
  const [all, setAll] = useState(false);
  const rows = (some: ShownPack[]): ReactNode =>
    some.map(pack => <PackRow key={pack.id} pack={pack} person={person} />);
  if (packs.length + finished.length + types.length === 0) return null;
  return (
    <Stack gap={4} align="flex-start" mt={4}>
      {rows(packs)}
      {all && rows(finished)}
      {giving ? (
        <GivePack {...about} close={() => setGiving(false)} />
      ) : (
        <Group gap="xs" ml={-8}>
          {types.length > 0 && (
            <Button
              size="compact-sm"
              variant="subtle"
              onClick={() => setGiving(true)}
              aria-label={`Give ${person.name} a pack`}
            >
              Give a pack
            </Button>
          )}
          {finished.length > 0 && (
            <Button
              size="compact-sm"
              variant="subtle"
              onClick={() => setAll(!all)}
              aria-expanded={all}
              aria-label={`${all ? 'Hide' : 'Show'} finished packs for ${person.name}`}
            >
              {all ? 'Hide finished' : `Finished (${finished.length})`}
            </Button>
          )}
        </Group>
      )}
    </Stack>
  );
}
