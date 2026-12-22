import { Anchor, Box, Button, Container, Stack, Text, Title } from '@mantine/core';
import { Form, Link, useNavigation } from 'react-router';
import type { Role } from '../server/schema';
import { useClub } from './root';
import { capitalize, roleWord } from './words';

/** Replaces the sign-in page in demo mode. */
export function DemoSignIn() {
  const { name, words } = useClub();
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
            change, so don’t enter real details. No emails are sent.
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
                Look around as {role === 'owner' ? 'the owner' : `a ${roleWord(role, words)}`}
              </Button>
              <Text size="sm" c="dimmed" mt={4}>
                {about}
              </Text>
            </div>
          ))}
          <Anchor href="https://libreclub.tomsawyerlabs.com/">About LibreClub</Anchor>
        </Stack>
      </Form>
    </Container>
  );
}

export function DemoBanner({ role }: { role: Role }) {
  const { words } = useClub();
  return (
    <Box bg="var(--mantine-primary-color-light)" c="var(--mantine-primary-color-light-color)">
      <Container size="sm">
        <Text size="sm">
          Demo, resets nightly. {capitalize(roleWord(role, words))} view.{' '}
          <Anchor
            component={Link}
            to="/sign-in"
            size="sm"
            c="inherit"
            underline="always"
            display="inline-block"
            py="xs"
          >
            Switch role
          </Anchor>
        </Text>
      </Container>
    </Box>
  );
}
