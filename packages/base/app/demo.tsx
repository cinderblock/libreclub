import { Anchor, Box, Button, Container, Stack, Text, Title } from '@mantine/core';
import { Form, Link, useNavigation } from 'react-router';
import type { Role } from '../server/schema';
import { useClub } from './root';
import { capitalize } from './words';

function useRoleWord() {
  const { words } = useClub();
  return (role: Role) => (role === 'staff' ? words.host.one : role);
}

/** Replaces the sign-in page in demo mode. */
export function DemoSignIn() {
  const { name, words } = useClub();
  const word = useRoleWord();
  const navigation = useNavigation();
  const choices: { role: Role; about: string }[] = [
    { role: 'member', about: `Book ${words.session.many}, and join waitlists.` },
    { role: 'staff', about: `Set up ${words.session.many}, see who’s coming, and add members.` },
    { role: 'owner', about: `Everything a ${words.host.one} can do, and decide who the ${words.host.many} are.` },
  ];
  return (
    <Container component="main" size="xs" py="xl">
      <Form method="post">
        <Stack>
          <Title order={1}>{name}</Title>
          <Text>
            This is a demo with made-up people. Try anything: it all resets every night. Other visitors see what you
            change, so don’t enter real details.
          </Text>
          {choices.map(({ role, about }) => (
            <div key={role}>
              <Button
                type="submit"
                name="role"
                value={role}
                size="md"
                fullWidth
                variant={role === 'member' ? 'filled' : 'light'}
                loading={navigation.formData?.get('role') === role}
                disabled={navigation.state !== 'idle'}
              >
                Look around as {role === 'owner' ? 'the owner' : `a ${word(role)}`}
              </Button>
              <Text size="sm" c="dimmed" mt={4}>
                {about}
              </Text>
            </div>
          ))}
        </Stack>
      </Form>
    </Container>
  );
}

export function DemoBanner({ role }: { role: Role }) {
  const word = useRoleWord();
  return (
    <Box bg="var(--mantine-primary-color-light)" c="var(--mantine-primary-color-light-color)">
      <Container size="sm" py={6}>
        <Text size="sm">
          Demo, resets nightly. {capitalize(word(role))} view.{' '}
          <Anchor component={Link} to="/sign-in" size="sm" c="inherit" underline="always">
            Switch
          </Anchor>
        </Text>
      </Container>
    </Box>
  );
}
