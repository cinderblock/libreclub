import { Alert, Button, Container, Divider, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { authClient } from '../auth-client';
import { useClub } from '../root';

/** Only paths on this site, so a crafted link can't send people elsewhere after they sign in. */
export function safeNext(next: string | null): string {
  if (!next) return '/';
  const url = new URL(next, 'https://here.invalid');
  return url.origin === 'https://here.invalid' && next.startsWith('/') ? url.pathname + url.search : '/';
}

export default function SignIn() {
  const club = useClub();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'link' | 'passkey'>();
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState(
    params.has('error') ? 'That link has expired or was already used. Ask for a new one.' : undefined,
  );

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setBusy('link');
    setProblem(undefined);
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: next,
      errorCallbackURL: `/sign-in?${new URLSearchParams({ next })}`,
    });
    setBusy(undefined);
    if (error)
      setProblem(
        error.status === 429
          ? 'Too many tries. Wait a minute, then try again.'
          : 'That didn’t work. Check the address and try again.',
      );
    else setSent(true);
  }

  async function usePasskey() {
    setBusy('passkey');
    setProblem(undefined);
    const { error } = await authClient.signIn.passkey();
    if (error) {
      setBusy(undefined);
      setProblem('No passkey was used. Try again, or get a link by email.');
    } else window.location.assign(next);
  }

  return (
    <Container component="main" size="xs" py="xl">
      <Stack>
        <Title order={1}>{club.name}</Title>
        {problem && (
          <Alert color="red" role="alert">
            {problem}
          </Alert>
        )}
        {sent ? (
          <Alert role="status" title="Check your email">
            If {email} belongs to a member, a sign-in link is on its way. It works for 15 minutes.
            <Button variant="subtle" size="compact-sm" mt="xs" display="block" onClick={() => setSent(false)}>
              Use a different address
            </Button>
          </Alert>
        ) : (
          <>
            <Button size="md" onClick={usePasskey} loading={busy === 'passkey'} disabled={busy === 'link'}>
              Sign in with a passkey
            </Button>
            <Divider label="or" />
            <form onSubmit={sendLink}>
              <Stack>
                <TextInput
                  label="Email"
                  type="email"
                  autoComplete="email webauthn"
                  required
                  size="md"
                  value={email}
                  onChange={event => setEmail(event.currentTarget.value)}
                />
                <Button type="submit" variant="light" size="md" loading={busy === 'link'} disabled={busy === 'passkey'}>
                  Email me a sign-in link
                </Button>
              </Stack>
            </form>
            <Text size="sm" c="dimmed">
              First time here? Use the email address you gave {club.name}, then add a passkey.
            </Text>
          </>
        )}
      </Stack>
    </Container>
  );
}
