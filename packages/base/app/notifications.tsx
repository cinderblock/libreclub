import { Alert, Button, Chip, Group, List, Stack, Text, Title } from '@mantine/core';
import { useFetcher } from 'react-router';
import { reminderTimes, type NoticeKind } from '../server/notices';
import { useDevice, type DeviceState } from './device';
import { useClub } from './root';

export interface NoticeChoice {
  kind: string;
  /** For a module's own kinds. */
  label?: string;
  push: boolean;
  email: boolean;
}

function noticeLabels({ session }: ReturnType<typeof useClub>['words']): Record<NoticeKind, string> {
  return {
    promoted: 'I get a spot from the waitlist',
    offered: `A last-minute spot opens in a ${session.one} I’m waiting for`,
    added: `The club adds me to a ${session.one}, or takes me off`,
    cancelled: `Cancelled ${session.many}`,
    reminder: `Reminders for ${session.many} I booked`,
    fixed: 'A problem I reported is fixed',
    minimum: `Enough people booked one of my ${session.many}`,
    feedback: `Feedback on my ${session.many}`,
    problem: 'Someone reports a problem',
  };
}

const span = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`;

/** Saves on each tap. `pushOff` when this device gets none, so a chosen "Push" shouldn’t look like it works here. */
function Choice({ choice, label, pushOff }: { choice: NoticeChoice; label: string; pushOff: boolean }) {
  const fetcher = useFetcher();
  const sent = fetcher.formData;
  const push = sent ? sent.has('push') : choice.push;
  const email = sent ? sent.has('email') : choice.email;
  const save = (next: { push: boolean; email: boolean }) =>
    void fetcher.submit(
      { intent: 'notice', kind: choice.kind, ...(next.push && { push: 'on' }), ...(next.email && { email: 'on' }) },
      { method: 'post', action: '/me' },
    );
  return (
    <Group justify="space-between" gap="xs" role="group" aria-label={label}>
      <Text size="sm" flex="1 1 12rem">
        {label}
      </Text>
      <Group gap={6} wrap="nowrap">
        <Chip
          size="sm"
          variant={pushOff ? 'outline' : 'filled'}
          checked={push}
          onChange={value => save({ push: value, email })}
        >
          Push
        </Chip>
        <Chip size="sm" checked={email} onChange={value => save({ push, email: value })}>
          Email
        </Chip>
      </Group>
    </Group>
  );
}

function ReminderTime({ minutes }: { minutes: number }) {
  const fetcher = useFetcher();
  const value = String(fetcher.formData?.get('minutes') ?? minutes);
  return (
    <Stack gap={6} role="radiogroup" aria-label="How long before to remind me" pl="md">
      <Text size="sm">How long before it starts:</Text>
      <Group gap={6}>
        <Chip.Group
          value={value}
          onChange={next =>
            void fetcher.submit({ intent: 'reminder', minutes: String(next) }, { method: 'post', action: '/me' })
          }
        >
          {reminderTimes.map(time => (
            <Chip key={time} size="xs" value={String(time)}>
              {span(time)}
            </Chip>
          ))}
        </Chip.Group>
      </Group>
    </Stack>
  );
}

function ThisDevice({ pushKey, device }: { pushKey: string | null; device: ReturnType<typeof useDevice> }) {
  const { name, demo, words } = useClub();
  const { state, busy, failed, turnOn, turnOff, example } = device;
  // The same height as the button that usually follows, so the page doesn't jump.
  if (state === 'checking')
    return (
      <Text size="sm" c="dimmed" lh="36px">
        Checking this device…
      </Text>
    );
  if (state === 'install') {
    return (
      <Alert title={`Put ${name} on your Home Screen`}>
        iPhones and iPads only allow notifications from an app on the Home Screen.
        <List type="ordered" size="sm" mt="xs">
          <List.Item>Tap the browser’s Share button.</List.Item>
          <List.Item>Choose “Add to Home Screen”.</List.Item>
          <List.Item>Open {name} from there and sign in. Then come back to this page.</List.Item>
        </List>
      </Alert>
    );
  }
  if (state === 'unsupported') return <Text size="sm">This browser can’t show notifications.</Text>;
  if (state === 'blocked') {
    return (
      <Alert color="yellow">
        Notifications from {name} are blocked on this device. Allow them in your phone’s or browser’s settings, then
        reload this page.
      </Alert>
    );
  }
  return (
    <Stack gap="xs" align="flex-start">
      {demo ? (
        <>
          <Text size="sm">
            Demo visitors share accounts, so the demo only sends you an example. A real club’s app sends them for real.
          </Text>
          <Button
            loading={busy}
            onClick={() =>
              example(
                'You’re in: After Work',
                `A spot opened up, so you’re off the waitlist for this ${words.session.one}.`,
              )
            }
          >
            Show me an example
          </Button>
        </>
      ) : state === 'on' ? (
        <Group>
          <Text size="sm">Push notifications are on for this device.</Text>
          <Button size="xs" variant="default" loading={busy} onClick={turnOff}>
            Turn off
          </Button>
        </Group>
      ) : (
        <>
          <Text size="sm">Push is off on this device until you turn it on here.</Text>
          <Button loading={busy} onClick={() => turnOn(pushKey!)}>
            Turn on push notifications
          </Button>
        </>
      )}
      {failed && (
        <Text size="sm" c="red" role="alert">
          That didn’t work. Check your connection and try again.
        </Text>
      )}
    </Stack>
  );
}

const noPush: DeviceState[] = ['unsupported', 'install', 'blocked', 'off'];

export function Notifications({
  choices,
  reminderMinutes,
  pushKey,
}: {
  choices: NoticeChoice[];
  reminderMinutes: number;
  pushKey: string | null;
}) {
  const { words, demo } = useClub();
  const labels = noticeLabels(words);
  const device = useDevice();
  const pushOff = !demo && noPush.includes(device.state);
  return (
    <Stack component="section" gap="sm" id="notifications">
      <Title order={2} size="h4">
        Notifications
      </Title>
      <ThisDevice pushKey={pushKey} device={device} />
      <Text size="sm" c="dimmed">
        Choose how you hear about each one. Changes save right away.
      </Text>
      {choices.map(choice => (
        <Stack key={choice.kind} gap={6}>
          <Choice choice={choice} label={choice.label ?? labels[choice.kind as NoticeKind]} pushOff={pushOff} />
          {choice.kind === 'reminder' && <ReminderTime minutes={reminderMinutes} />}
        </Stack>
      ))}
    </Stack>
  );
}
