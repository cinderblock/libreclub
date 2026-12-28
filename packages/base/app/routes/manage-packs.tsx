import {
  Alert,
  Anchor,
  Button,
  Card,
  Chip,
  Group,
  Input,
  NumberInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { data, Link, useFetcher } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { changePack, givePack, packKinds, packTypes, removePack, type PackType } from '../../server/packs';
import { requireOwner, requireStaff } from '../../server/viewer';
import { useFormKey } from '../form-key';
import { pageTitle, useClub } from '../root';
import { capitalize } from '../words';
import type { Route } from './+types/manage-packs';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Packs');

export async function loader({ context }: Route.LoaderArgs) {
  requireOwner(context);
  const { club, d1 } = context.get(appContext);
  const { results: rules } = await d1.prepare(`SELECT kind FROM pack_rule`).all<{ kind: string }>();
  return {
    types: await packTypes(d1),
    kinds: packKinds().map(({ kind, words }) => ({
      kind,
      ...words(club.words),
      required: rules.some(rule => rule.kind === kind),
    })),
  };
}

export interface PackAnswer {
  problem?: string;
  /** Changes with each success. */
  saved?: string;
}

const wholeNumber = z.coerce.number('Enter a whole number.').int('Enter a whole number.');
const uses = wholeNumber.min(1, 'Enter at least 1.').max(1000, 'Enter 1,000 or less.');
const empty = z.literal('').transform(() => null);
const endsOn = empty.or(z.iso.date('Enter a date.'));

const newType = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(40, 'Keep the name under 40 characters.'),
  kind: z.string(),
  uses,
  days: empty.or(wholeNumber.min(1, 'Enter at least 1 day.').max(3650, 'Enter 3,650 days or less.')),
});
const given = z.object({ type: z.coerce.number().int(), member: z.string(), endsOn });
const changed = z.object({ id: z.coerce.number().int(), uses, endsOn });

const saved = () => data<PackAnswer>({ saved: crypto.randomUUID() });
const refuse = (error: z.ZodError) => data<PackAnswer>({ problem: error.issues[0]!.message }, { status: 400 });
/** For when the page is out of date. Not an error status, because that would leave it as it is. */
const outdated = (problem: string) => data<PackAnswer>({ problem });

/** Staff give packs to members, from the page with the members. Owners decide which ones there are. */
export async function action({ context, request }: Route.ActionArgs) {
  requireStaff(context);
  const { d1 } = context.get(appContext);
  const now = new Date();
  const form = await request.formData();
  const fields = Object.fromEntries(form);
  const kind = packKinds().find(each => each.kind === form.get('kind'))?.kind;

  switch (form.get('intent')) {
    case 'give': {
      const parsed = given.safeParse(fields);
      if (!parsed.success) return refuse(parsed.error);
      const { type, member, endsOn } = parsed.data;
      return (await givePack(d1, type, member, endsOn, now)) ? saved() : outdated('That pack isn’t offered anymore.');
    }
    case 'change': {
      const parsed = changed.safeParse(fields);
      if (!parsed.success) return refuse(parsed.error);
      const { id, uses, endsOn } = parsed.data;
      return (await changePack(d1, id, uses, endsOn, now))
        ? saved()
        : outdated('That’s fewer than they’ve used, or the pack is gone.');
    }
    case 'remove':
      return (await removePack(d1, Number(form.get('id')), now))
        ? saved()
        : outdated('Some of it has been used, so it can’t be removed. Change its end date instead.');
    case 'add-type': {
      requireOwner(context);
      const parsed = newType.safeParse(fields);
      if (!parsed.success) return refuse(parsed.error);
      if (!kind) break;
      const { name, uses, days } = parsed.data;
      await d1
        .prepare(`INSERT INTO pack_type (name, kind, uses, days) VALUES (?, ?, ?, ?)`)
        .bind(name, kind, uses, days)
        .run();
      return saved();
    }
    case 'remove-type':
      requireOwner(context);
      await d1
        .prepare(`DELETE FROM pack_type WHERE id = ?`)
        .bind(Number(form.get('id')))
        .run();
      return saved();
    case 'rule':
      requireOwner(context);
      if (!kind) break;
      await d1
        .prepare(
          form.get('required') === 'yes'
            ? `INSERT INTO pack_rule (kind) VALUES (?) ON CONFLICT DO NOTHING`
            : `DELETE FROM pack_rule WHERE kind = ?`,
        )
        .bind(kind)
        .run();
      return saved();
  }
  throw data('Bad request', { status: 400 });
}

type Kind = Route.ComponentProps['loaderData']['kinds'][number];

function TypeCard({ type, kind }: { type: PackType; kind: Kind }) {
  const fetcher = useFetcher<PackAnswer>();
  const [sure, setSure] = useState(false);
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" wrap={sure ? 'wrap' : 'nowrap'}>
        <div>
          <Text fw={600}>{type.name}</Text>
          <Text size="sm">
            {type.uses} {type.uses === 1 ? kind.one : kind.many},{' '}
            {type.days === null ? 'no end date' : `good for ${type.days} ${type.days === 1 ? 'day' : 'days'}`}
          </Text>
        </div>
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={type.id} />
          {sure ? (
            <Group gap="xs">
              <Button
                type="submit"
                name="intent"
                value="remove-type"
                size="compact-sm"
                color="red"
                loading={fetcher.state !== 'idle'}
              >
                Yes, stop offering it
              </Button>
              <Button size="compact-sm" variant="default" onClick={() => setSure(false)}>
                Keep it
              </Button>
            </Group>
          ) : (
            <Button
              size="compact-sm"
              variant="subtle"
              color="red"
              onClick={() => setSure(true)}
              aria-label={`Stop offering ${type.name}`}
            >
              Stop offering
            </Button>
          )}
        </fetcher.Form>
      </Group>
      {sure && (
        <Text size="sm" mt="xs">
          Members who have one keep it.
        </Text>
      )}
    </Card>
  );
}

function AddType({ kinds }: { kinds: Kind[] }) {
  const fetcher = useFetcher<PackAnswer>();
  const formKey = useFormKey(fetcher.data?.saved);
  const [kind, setKind] = useState(kinds[0]!.kind);
  const busy = fetcher.state !== 'idle';
  return (
    <fetcher.Form method="post" key={formKey}>
      <Stack gap="sm" align="flex-start">
        <Title order={2} size="h4">
          Add a pack
        </Title>
        <TextInput
          label="Name"
          description="Members see it, such as “10-pack”."
          name="name"
          required
          withAsterisk={false}
          maxLength={40}
        />
        {kinds.length > 1 ? (
          <Input.Wrapper label="What it’s for" labelElement="div">
            <Chip.Group value={kind} onChange={value => setKind(value as string)}>
              <Group gap={6} mt={6} role="radiogroup" aria-label="What it’s for">
                {kinds.map(({ kind, many }) => (
                  <Chip key={kind} name="kind" value={kind}>
                    {capitalize(many)}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
        ) : (
          <input type="hidden" name="kind" value={kinds[0]!.kind} />
        )}
        <Group align="flex-end">
          <NumberInput
            label={`How many ${kinds.find(each => each.kind === kind)!.many}`}
            name="uses"
            min={1}
            max={1000}
            allowDecimal={false}
            required
            withAsterisk={false}
          />
          <NumberInput
            label="Good for (days)"
            description="Starts the day you give it. Leave empty for no end date."
            name="days"
            min={1}
            max={3650}
            allowDecimal={false}
          />
        </Group>
        {!busy && fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Button type="submit" name="intent" value="add-type" loading={busy}>
          Add pack
        </Button>
      </Stack>
    </fetcher.Form>
  );
}

function Rule({ kind }: { kind: Kind }) {
  const fetcher = useFetcher<PackAnswer>();
  const sent = fetcher.formData?.get('required');
  return (
    <Switch
      label={`Members need a pack to book ${kind.many}`}
      description="When it’s off, a booking still comes from a pack if they have one."
      checked={sent ? sent === 'yes' : kind.required}
      onChange={event =>
        void fetcher.submit(
          { intent: 'rule', kind: kind.kind, required: event.currentTarget.checked ? 'yes' : 'no' },
          { method: 'post' },
        )
      }
    />
  );
}

export default function ManagePacks({ loaderData }: Route.ComponentProps) {
  const { types, kinds } = loaderData;
  const { words } = useClub();
  return (
    <Stack gap="xl">
      <Stack gap="sm">
        <Title order={1}>Packs</Title>
        <Text>
          A pack gives a member a set number of bookings, with an optional end date. Take payment the way you do now,
          then give members their packs on the{' '}
          <Anchor component={Link} to="/manage/members" inherit>
            Members page
          </Anchor>
          .
        </Text>
        {types.length === 0 && <Text>You don’t offer any yet.</Text>}
        {types.map(type => (
          <TypeCard key={type.id} type={type} kind={kinds.find(({ kind }) => kind === type.kind)!} />
        ))}
      </Stack>
      <AddType kinds={kinds} />
      <Stack gap="sm">
        <Title order={2} size="h4">
          Who needs one
        </Title>
        <Text>
          For {words.session.many}, you decide for each member on the Members page: unlimited, a weekly limit, or packs
          only. Someone with a weekly limit uses a pack only once their week is used up.
        </Text>
        {kinds
          .filter(({ kind }) => kind !== 'session')
          .map(kind => (
            <Rule key={kind.kind} kind={kind} />
          ))}
      </Stack>
    </Stack>
  );
}
