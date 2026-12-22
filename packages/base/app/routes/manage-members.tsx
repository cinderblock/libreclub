import { Alert, Button, Card, Group, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import { eq } from 'drizzle-orm';
import { data, Form, useFetcher, useNavigation } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { authUser, member, roles, type Role } from '../../server/schema';
import { requireStaff, viewerContext } from '../../server/viewer';
import { useClub } from '../root';
import { capitalize, unbroken } from '../words';
import type { Route } from './+types/manage-members';

export async function loader({ context }: Route.LoaderArgs) {
  const viewer = requireStaff(context);
  const people = await context
    .get(appContext)
    .db.select({ id: member.id, name: authUser.name, email: authUser.email, role: member.role })
    .from(member)
    .innerJoin(authUser, eq(authUser.id, member.id))
    .orderBy(authUser.name);
  return { people, viewer: { id: viewer.id, owner: viewer.role === 'owner' } };
}

const newMember = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')),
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
      const [taken] = await app.db.select({ id: authUser.id }).from(authUser).where(eq(authUser.email, email));
      if (taken) return data({ problem: `${email} is already a member.`, added: undefined }, { status: 400 });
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
    default:
      throw data('Bad request', { status: 400 });
  }
}

function RolePicker({ id, name, role }: { id: string; name: string; role: Role }) {
  const fetcher = useFetcher();
  return (
    <SegmentedControl
      size="xs"
      aria-label={`Role for ${name}`}
      data={roles.toReversed().map(value => ({ value, label: capitalize(value) }))}
      value={(fetcher.formData?.get('role') as Role | undefined) ?? role}
      onChange={value => fetcher.submit({ intent: 'role', id, role: value }, { method: 'post' })}
    />
  );
}

export default function ManageMembers({ loaderData, actionData }: Route.ComponentProps) {
  const { people, viewer } = loaderData;
  const club = useClub();
  const busy = useNavigation().state !== 'idle';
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
          {unbroken(actionData.added.name)} can now sign in to {club.name} with their email address.
        </Alert>
      )}
      <Form method="post" key={actionData?.added?.id}>
        <Group align="flex-end">
          <TextInput label="Name" name="name" required maxLength={80} />
          <TextInput label="Email" name="email" type="email" required />
          <Button type="submit" name="intent" value="add" loading={busy}>
            Add member
          </Button>
        </Group>
      </Form>
      {people.map(person => (
        <Card key={person.id} withBorder padding="sm">
          <Group justify="space-between">
            <div>
              <Text fw={600}>{unbroken(person.name)}</Text>
              <Text size="sm" c="dimmed">
                {person.email}
              </Text>
            </div>
            {viewer.owner && person.id !== viewer.id ? (
              <RolePicker id={person.id} name={person.name} role={person.role} />
            ) : (
              <Text size="sm">{capitalize(person.role)}</Text>
            )}
          </Group>
        </Card>
      ))}
    </Stack>
  );
}
