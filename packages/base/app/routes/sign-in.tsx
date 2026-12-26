import { Alert, Button, Container, Divider, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { data, redirect, useSearchParams } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { demoRoles } from '../../server/demo';
import { authClient } from '../auth-client';
import { ClubName } from '../club-name';
import { DemoSignIn } from '../demo';
import { useInstalled } from '../device';
import { pageTitle, useClub } from '../root';
import type { Route } from './+types/sign-in';

/** Only paths on this site, so a crafted link can't send people elsewhere after they sign in. */
export function safeNext(next: string | null): string {
  if (!next) return '/schedule';
  const url = new URL(next, 'https://here.invalid');
  return url.origin === 'https://here.invalid' && next.startsWith('/') ? url.pathname + url.search : '/schedule';
}

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Sign in');

/** Only demo visitors sign in here. Everyone else goes through better-auth. */
export async function action({ context, request }: Route.ActionArgs) {
  const { auth, club } = context.get(appContext);
  if (!club.demo) throw data(null, { status: 404 });
  const role = z.enum(demoRoles).safeParse((await request.formData()).get('role'));
  if (!role.success) throw data('Bad request', { status: 400 });
  const { headers } = await auth.api.signInDemo({ body: { role: role.data }, returnHeaders: true });
  return redirect(safeNext(new URL(request.url).searchParams.get('next')), { headers });
}

export default function SignIn() {
  return useClub().demo ? <DemoSignIn /> : <MemberSignIn />;
}

function MemberSignIn() {
  const club = useClub();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'email' | 'passkey'>();
  // A link from an email opens in the phone's browser, which can't sign in to the installed app. A code can.
  const byCode = useInstalled();
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState(
    params.has('error') ? 'That link has expired or was already used. Ask for a new one.' : undefined,
  );

  async function sendEmail(event: FormEvent) {
    event.preventDefault();
    setBusy('email');
    setProblem(undefined);
    const { error } = byCode
      ? await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })
      : await authClient.signIn.magicLink({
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

  async function useCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const otp = String(new FormData(event.currentTarget).get('code')).replace(/\s/g, '');
    setBusy('email');
    setProblem(undefined);
    const { error } = await authClient.signIn.emailOtp({ email, otp });
    if (error) {
      setBusy(undefined);
      setProblem(
        error.status === 429
          ? 'Too many tries. Wait a minute, then try again.'
          : 'That code is wrong or has expired. Check it, or ask for a new one.',
      );
    } else window.location.assign(next);
  }

  async function usePasskey() {
    setBusy('passkey');
    setProblem(undefined);
    const { error } = await authClient.signIn.passkey();
    if (error) {
      setBusy(undefined);
      setProblem(`No passkey was used. Try again, or get a ${byCode ? 'code' : 'link'} by email.`);
    } else window.location.assign(next);
  }

  return (
    <Container component="main" size="xs" py="xl">
      <Stack>
        <Title order={1}>
          <ClubName height={96} />
        </Title>
        {problem && (
          <Alert color="red" role="alert">
            {problem}
          </Alert>
        )}
        {sent ? (
          <Alert role="status" title="Check your email">
            If {email} belongs to a member, a sign-in {byCode ? 'code' : 'link'} is on its way. It works for 15 minutes.
            {byCode && (
              <form onSubmit={useCode}>
                <Stack gap="xs" mt="sm" align="flex-start">
                  <TextInput
                    label="Code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    withAsterisk={false}
                    size="md"
                    w={160}
                  />
                  <Button type="submit" loading={busy === 'email'}>
                    Sign in
                  </Button>
                </Stack>
              </form>
            )}
            <Button variant="subtle" size="compact-sm" px={0} mt="xs" display="block" onClick={() => setSent(false)}>
              Use a different address
            </Button>
          </Alert>
        ) : (
          <>
            <Text>First time here? Use the email address you gave {club.name}.</Text>
            <Button size="md" onClick={usePasskey} loading={busy === 'passkey'} disabled={busy === 'email'}>
              Sign in with a passkey
            </Button>
            <Text size="sm" c="dimmed">
              Uses your face, fingerprint, or device PIN. You can add one on your Me page.
            </Text>
            <Divider label="or" />
            <form onSubmit={sendEmail}>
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
                <Button
                  type="submit"
                  variant="light"
                  size="md"
                  loading={busy === 'email'}
                  disabled={busy === 'passkey'}
                >
                  Email me a sign-in {byCode ? 'code' : 'link'}
                </Button>
              </Stack>
            </form>
          </>
        )}
      </Stack>
    </Container>
  );
}
