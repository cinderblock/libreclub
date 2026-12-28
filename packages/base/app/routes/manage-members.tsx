import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Group,
  Input,
  NumberInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { asc, eq } from 'drizzle-orm';
import { Fragment, useState } from 'react';
import { data, Form, useFetcher, useNavigation } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { realEmail } from '../../server/no-email';
import { isUsable, packsOf, packTypes, packKinds, showPack } from '../../server/packs';
import { clubToday } from '../../server/schedule';
import { authUser, member, roles, type Role } from '../../server/schema';
import { requireStaff, viewerContext } from '../../server/viewer';
import { emailAddress, giveEmail, personName, removeVisitor } from '../../server/visitors';
import { useFormKey } from '../form-key';
import { MemberPacks } from '../packs';
import { pageTitle, useClub } from '../root';
import { capitalize, roleWord, unbroken } from '../words';
import type { Route } from './+types/manage-members';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Members');

export async function loader({ context }: Route.LoaderArgs) {
  const viewer = requireStaff(context);
  const { club, d1, db } = context.get(appContext);
  const now = new Date();
  const people = await db
    .select({
      id: member.id,
      name: authUser.name,
      email: authUser.email,
      role: member.role,
      weeklyLimit: member.weeklyLimit,
      weekStart: member.weekStart,
      paidThrough: member.paidThrough,
      visitor: member.visitor,
    })
    .from(member)
    .innerJoin(authUser, eq(authUser.id, member.id))
    .where(eq(member.removed, false))
    .orderBy(asc(member.visitor), authUser.name);
  const today = clubToday(club.timeZone, now);
  const packs = Map.groupBy(await packsOf(d1, null, now), pack => pack.memberId);
  const kinds = packKinds().map(({ kind, words }) => ({ kind, ...words(club.words) }));
  const types = (await packTypes(d1)).map(type => {
    const { one, many } = kinds.find(({ kind }) => kind === type.kind)!;
    return {
      ...type,
      unit: type.uses === 1 ? one : many,
      endsOn: type.days === null ? null : Temporal.PlainDate.from(today).add({ days: type.days }).toString(),
    };
  });
  return {
    people: people.map(person => {
      const [packed = [], finished = []] = [true, false].map(usable =>
        packs
          .get(person.id)
          ?.filter(pack => isUsable(pack, today) === usable)
          .map(pack => showPack(pack, club.words)),
      );
      return { ...person, email: realEmail(person.email), packs: packed, finished };
    }),
    types,
    today,
    viewer: { id: viewer.id, owner: viewer.role === 'owner' },
  };
}

const newMember = z.object({ name: personName, email: emailAddress });

const week = z.object({
  id: z.string(),
  /** Empty for no limit, 0 for packs only. */
  weeklyLimit: z
    .literal('')
    .transform(() => null)
    .or(z.coerce.number().int('Enter a whole number.').min(0, 'Enter at least 1.').max(50, 'Enter 50 or less.')),
  weekStart: z.coerce.number().int().min(1).max(7),
  paidThrough: z
    .literal('')
    .transform(() => null)
    .or(z.iso.date('Enter a date.')),
});

export async function action({ context, request }: Route.ActionArgs) {
  requireStaff(context);
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const form = await request.formData();

  switch (form.get('intent')) {
    case 'add': {
      const parsed = newMember.safeParse(Object.fromEntries(form));
      if (!parsed.success) return data({ problem: parsed.error.issues[0]!.message, added: undefined }, { status: 400 });
      const { name, email } = parsed.data;
      const [taken] = await app.db
        .select({ name: authUser.name, visitor: member.visitor })
        .from(authUser)
        .leftJoin(member, eq(member.id, authUser.id))
        .where(eq(authUser.email, email));
      if (taken) {
        const problem = taken.visitor
          ? `${email} belongs to ${taken.name}, a visitor. Find them below, and select “Edit membership”.`
          : `${email} is already a member.`;
        return data({ problem, added: undefined }, { status: 400 });
      }
      const id = crypto.randomUUID();
      await app.db.batch([app.db.insert(authUser).values({ id, name, email }), app.db.insert(member).values({ id })]);
      return { problem: undefined, added: { id, name } };
    }
    case 'role': {
      if (viewer.role !== 'owner') throw data('Only an owner can change roles.', { status: 403 });
      const parsed = z.object({ id: z.string(), role: z.enum(roles) }).safeParse(Object.fromEntries(form));
      // Not your own role, so a club can't end up without an owner.
      if (!parsed.success || parsed.data.id === viewer.id) throw data('Bad request', { status: 400 });
      await app.db.update(member).set({ role: parsed.data.role }).where(eq(member.id, parsed.data.id));
      return { problem: undefined, added: undefined };
    }
    case 'email': {
      const parsed = z.object({ id: z.string(), email: emailAddress }).safeParse(Object.fromEntries(form));
      if (!parsed.success) return data({ problem: parsed.error.issues[0]!.message, added: undefined }, { status: 400 });
      const { id, email } = parsed.data;
      if (!(await giveEmail(app.d1, id, email)))
        return data({ problem: `${email} already belongs to someone.`, added: undefined }, { status: 400 });
      return { problem: undefined, added: undefined };
    }
    case 'remove': {
      if (!(await removeVisitor(app.d1, String(form.get('id')), new Date()))) {
        const problem = 'They still have something coming up. Take them off it, or try again once it’s over.';
        return data({ problem, added: undefined }, { status: 400 });
      }
      return { problem: undefined, added: undefined };
    }
    case 'week': {
      const parsed = week.safeParse(Object.fromEntries(form));
      if (!parsed.success) return data({ problem: parsed.error.issues[0]!.message, added: undefined }, { status: 400 });
      const { id, ...change } = parsed.data;
      // Now they have a membership.
      await app.db
        .update(member)
        .set({ ...change, visitor: false })
        .where(eq(member.id, id));
      return { problem: undefined, added: undefined };
    }
    default:
      throw data('Bad request', { status: 400 });
  }
}

function RolePicker({ id, name, role }: { id: string; name: string; role: Role }) {
  const fetcher = useFetcher();
  const { words } = useClub();
  const [asking, setAsking] = useState<Role>();
  const save = (value: Role) => {
    setAsking(undefined);
    void fetcher.submit({ intent: 'role', id, role: value }, { method: 'post' });
  };
  return (
    <Stack gap="xs">
      <Group gap="xs">
        <SegmentedControl
          aria-label={`Role for ${name}`}
          data={roles.toReversed().map(value => ({ value, label: capitalize(roleWord(value, words)) }))}
          value={asking ?? (fetcher.formData?.get('role') as Role | undefined) ?? role}
          onChange={value => (value === 'owner' || role === 'owner' ? setAsking(value) : save(value))}
        />
        {fetcher.state === 'idle' && fetcher.data && !asking && (
          <Text size="sm" role="status">
            Saved
          </Text>
        )}
      </Group>
      {asking && asking !== role && (
        <div>
          <Text size="sm" mb="xs">
            {asking === 'owner'
              ? `Make ${unbroken(name)} an owner? Owners can change everyone’s role, including yours.`
              : `Stop ${unbroken(name)} being an owner?`}
          </Text>
          <Group gap="xs">
            <Button color="red" onClick={() => save(asking)}>
              {asking === 'owner' ? 'Yes, make owner' : 'Yes, change it'}
            </Button>
            <Button variant="default" onClick={() => setAsking(undefined)}>
              Keep it
            </Button>
          </Group>
        </div>
      )}
    </Stack>
  );
}

const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface WeekProps {
  id: string;
  name: string;
  weeklyLimit: number | null;
  weekStart: number;
  paidThrough: string | null;
  visitor: boolean;
  today: string;
}

type Covers = 'any' | 'week' | 'packs';
const coverOf = (weeklyLimit: number | null): Covers =>
  weeklyLimit === null ? 'any' : weeklyLimit === 0 ? 'packs' : 'week';

/** How many sessions someone gets each week, the day their week starts, and until when. */
function WeekLimit({ id, name, weeklyLimit, weekStart, paidThrough, visitor, today }: WeekProps) {
  const fetcher = useFetcher<typeof action>();
  const { words } = useClub();
  const [open, setOpen] = useState(false);
  const [covers, setCovers] = useState(coverOf(weeklyLimit));
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data && !fetcher.data.problem) setOpen(false);
  }
  const saved = fetcher.state === 'idle' && fetcher.data && !fetcher.data.problem;
  if (!open) {
    return (
      <Group gap="xs">
        <Text size="sm">
          {weeklyLimit === 0
            ? visitor
              ? 'No membership'
              : 'Packs only'
            : weeklyLimit === null
              ? 'Unlimited'
              : `${weeklyLimit} ${weeklyLimit === 1 ? words.session.one : words.session.many} a week, starting ${weekdays[weekStart - 1]}`}
          {weeklyLimit === 0
            ? ''
            : paidThrough
              ? `. ${paidThrough < today ? 'Was paid' : 'Paid'} through ${unbroken(fullDate.format(new Date(paidThrough)))}`
              : ', no end date'}
        </Text>
        <Button
          size="compact-sm"
          variant="subtle"
          onClick={() => {
            setCovers(coverOf(weeklyLimit));
            setOpen(true);
          }}
          aria-label={`Edit membership for ${name}`}
        >
          Edit membership
        </Button>
        {saved && (
          <Text size="sm" role="status">
            Saved
          </Text>
        )}
      </Group>
    );
  }
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="week" />
      <input type="hidden" name="id" value={id} />
      <Stack gap="sm" align="flex-start">
        <Input.Wrapper label="Their membership covers" labelElement="div">
          <Chip.Group value={covers} onChange={value => setCovers(value as Covers)}>
            <Group gap={6} mt={4} role="radiogroup" aria-label={`What ${name}’s membership covers`}>
              <Chip value="any">Unlimited</Chip>
              <Chip value="week">Weekly limit</Chip>
              <Chip value="packs">Packs only</Chip>
            </Group>
          </Chip.Group>
        </Input.Wrapper>
        {covers === 'week' ? (
          <NumberInput
            label={`${capitalize(words.session.many)} a week`}
            name="weeklyLimit"
            defaultValue={weeklyLimit || undefined}
            min={1}
            max={50}
            allowDecimal={false}
            required
            withAsterisk={false}
          />
        ) : (
          <input type="hidden" name="weeklyLimit" value={covers === 'packs' ? 0 : ''} />
        )}
        {/* Hidden instead of left out, so that it's still sent. */}
        <Input.Wrapper label="Their week starts on" labelElement="div" display={covers === 'week' ? undefined : 'none'}>
          <Chip.Group defaultValue={String(weekStart)}>
            <Group gap={6} mt={4} role="radiogroup" aria-label={`The day ${name}’s week starts`}>
              {weekdays.map((day, i) => (
                <Chip key={day} name="weekStart" value={String(i + 1)} aria-label={day}>
                  {day.slice(0, 3)}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </Input.Wrapper>
        <TextInput
          type="date"
          label="Paid through"
          description={`After this day, they need a pack to book ${words.session.many}. Leave empty for no end date.`}
          // A pack has its own last day.
          display={covers === 'packs' ? 'none' : undefined}
          name="paidThrough"
          defaultValue={paidThrough ?? ''}
        />
        {fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group gap="xs">
          <Button type="submit" loading={fetcher.state !== 'idle'}>
            Save
          </Button>
          <Button variant="default" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </fetcher.Form>
  );
}

/** For someone staff added without an email address. */
function AddEmail({ id, name }: { id: string; name: string }) {
  const fetcher = useFetcher<typeof action>();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          No email, so they can’t sign in
        </Text>
        <Button size="compact-sm" variant="subtle" aria-label={`Add email for ${name}`} onClick={() => setOpen(true)}>
          Add email
        </Button>
      </Group>
    );
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="id" value={id} />
      <Stack gap="sm" mt="xs">
        <TextInput
          label={`Email for ${unbroken(name)}`}
          name="email"
          type="email"
          required
          withAsterisk={false}
          autoComplete="off"
          error={fetcher.state === 'idle' && fetcher.data?.problem}
        />
        <Group gap="xs">
          <Button type="submit" name="intent" value="email" loading={fetcher.state !== 'idle'}>
            Save
          </Button>
          <Button variant="default" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </fetcher.Form>
  );
}

function RemoveVisitor({ id, name }: { id: string; name: string }) {
  const fetcher = useFetcher<typeof action>();
  const { words } = useClub();
  const [asking, setAsking] = useState(false);
  /** The answer from before it was closed. */
  const [seen, setSeen] = useState(fetcher.data);
  if (!asking)
    return (
      <Button
        size="compact-sm"
        variant="subtle"
        color="red"
        aria-label={`Remove ${name}`}
        onClick={() => setAsking(true)}
      >
        Remove visitor
      </Button>
    );
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="id" value={id} />
      <Stack gap="xs" mt="xs">
        <Text size="sm">
          Remove {unbroken(name)}? This erases their name and email for good. Past {words.session.many} still count
          them, as “Former visitor”.
        </Text>
        {fetcher.state === 'idle' && fetcher.data !== seen && fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group gap="xs">
          <Button type="submit" name="intent" value="remove" color="red" loading={fetcher.state !== 'idle'}>
            Yes, remove
          </Button>
          <Button
            variant="default"
            onClick={() => {
              setAsking(false);
              setSeen(fetcher.data);
            }}
          >
            Keep them
          </Button>
        </Group>
      </Stack>
    </fetcher.Form>
  );
}

export default function ManageMembers({ loaderData, actionData }: Route.ComponentProps) {
  const { people, types, today, viewer } = loaderData;
  const { words } = useClub();
  const formKey = useFormKey(actionData?.added?.id);
  const busy = useNavigation().state !== 'idle';
  const firstVisitor = people.find(person => person.visitor);
  return (
    <Stack>
      <Title order={1}>Members</Title>
      {actionData?.problem && (
        <Alert color="red" role="alert">
          {actionData.problem}
        </Alert>
      )}
      {actionData?.added && (
        <Alert role="status">
          {unbroken(actionData.added.name)} can now sign in. No email was sent, so tell them to come to this site and
          use their email address.
        </Alert>
      )}
      <Form method="post" key={formKey}>
        <Group align="flex-end">
          <TextInput label="Name" name="name" required maxLength={80} flex={{ base: '1 0 100%', xs: 1 }} />
          <TextInput label="Email" name="email" type="email" required flex={{ base: '1 0 100%', xs: 1 }} />
          <Button type="submit" name="intent" value="add" loading={busy}>
            Add member
          </Button>
        </Group>
      </Form>
      {people.map(person => (
        <Fragment key={person.id}>
          {person === firstVisitor && (
            <div>
              <Title order={2} size="h3">
                Visitors
              </Title>
              <Text size="sm">
                People you added to a {words.session.one} who aren’t members. To make someone a member, select “Edit
                membership”.
              </Text>
            </div>
          )}
          <Card withBorder padding="sm">
            <Group justify="space-between">
              <Text fw={600}>{unbroken(person.name)}</Text>
              {person.visitor ? (
                <Text size="sm">Visitor</Text>
              ) : viewer.owner && person.id !== viewer.id ? (
                <RolePicker id={person.id} name={person.name} role={person.role} />
              ) : (
                <Text size="sm">{capitalize(roleWord(person.role, words))}</Text>
              )}
            </Group>
            {person.email ? (
              <Text size="sm" c="dimmed">
                {person.email}
              </Text>
            ) : (
              <AddEmail id={person.id} name={person.name} />
            )}
            <Box mt="sm">
              <WeekLimit {...person} today={today} />
              <MemberPacks
                person={person}
                types={types}
                packs={person.packs}
                finished={person.finished}
                unlimited={person.weeklyLimit === null && person.paidThrough === null}
              />
              {person.visitor && <RemoveVisitor id={person.id} name={person.name} />}
            </Box>
          </Card>
        </Fragment>
      ))}
    </Stack>
  );
}
