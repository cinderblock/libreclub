import { Alert, Badge, Button, Card, Group, Stack, Text } from '@mantine/core';
import { Lock } from '@libreclub/base/app/week';
import { unbroken } from '@libreclub/base/app/words';
import { sessionTime } from '@libreclub/base/server/time';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import type { Booked } from '../server/training';

export interface Shown extends Pick<Booked, 'id' | 'coach' | 'member' | 'people' | 'note' | 'status' | 'pack'> {
  /** Whether cancelling now would still use up their pack. */
  late: boolean;
  /** For the member: the last moment to cancel and get it back in their pack, for reading. */
  cancelBy?: string | null;
  /** How long that was away when the page was made. */
  msLeft?: number | null;
  day: string;
  start: string;
  end: string;
}

export const toShown = (row: Booked, timeZone: string): Shown => ({
  id: row.id,
  coach: row.coach,
  member: row.member,
  people: row.people,
  note: row.note,
  status: row.status,
  pack: row.pack,
  late: Boolean(row.late),
  ...sessionTime(new Date(row.startsAt), new Date(row.endsAt), timeZone),
});

export const readId = (value: FormDataEntryValue | null) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
};

export interface Answer {
  problem?: string;
}

/** One time that's booked or asked for, with what its reader can do about it. */
export function BookedCard({ row, giving, others = false }: { row: Shown; giving: boolean; others?: boolean }) {
  const fetcher = useFetcher<Answer>();
  /** What they're about to do, once they say they're sure. */
  const [asking, setAsking] = useState<'cancel' | 'decline'>();
  const asked = row.status === 'asked';
  const answering = giving && asked && !others;
  const sending = fetcher.state === 'idle' ? null : fetcher.formData?.get('intent');
  const name = giving ? row.member : row.coach;
  const about = `${name}, ${row.day} at ${row.start}`;
  return (
    <Card withBorder padding="sm" component="section" aria-label={about}>
      <Text fw={600}>
        {row.day}, {unbroken(row.start)} – {unbroken(row.end)}
      </Text>
      <Text size="sm">
        {others ? `${unbroken(row.coach)} with ${unbroken(row.member)}` : `With ${unbroken(name)}`}
        {row.people > 1 && ` · ${unbroken(`${row.people} people`)}`}
      </Text>
      {row.pack && (
        <Text size="sm" c="dimmed">
          {giving ? `From their pack: ${row.pack}` : `From your pack: ${row.pack}`}
        </Text>
      )}
      {row.cancelBy && typeof row.msLeft === 'number' && (
        <Lock late={row.late} cancelBy={row.cancelBy} msLeft={row.msLeft} />
      )}
      {row.note && (
        <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {giving ? '' : 'You wrote: '}“{row.note}”
        </Text>
      )}
      {asked && !answering && (
        <Badge mt={4} variant="light" color="yellow">
          Not confirmed yet
        </Badge>
      )}
      {!others && (
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={row.id} />
          {asking === 'cancel' && row.late && !giving && (
            <Text size="sm" mt="xs" role="alert">
              It’s too late to get this back in your pack, so it still counts.
            </Text>
          )}
          <Group gap="xs" mt="xs">
            {asking ? (
              <>
                <Button type="submit" name="intent" value={asking} color="red" loading={sending === asking}>
                  {asking === 'decline' ? 'Yes, decline' : asked ? 'Yes, cancel request' : 'Yes, cancel it'}
                </Button>
                <Button variant="default" onClick={() => setAsking(undefined)}>
                  {asking === 'decline' ? 'Go back' : 'Keep it'}
                </Button>
              </>
            ) : answering ? (
              <>
                <Button
                  type="submit"
                  name="intent"
                  value="accept"
                  loading={sending === 'accept'}
                  aria-label={`Confirm ${about}`}
                >
                  Confirm
                </Button>
                <Button variant="default" onClick={() => setAsking('decline')} aria-label={`Decline ${about}`}>
                  Decline
                </Button>
              </>
            ) : (
              <Button
                variant="light"
                color="red"
                onClick={() => setAsking('cancel')}
                aria-label={`Cancel ${asked ? 'request' : 'training'}: ${about}`}
              >
                {asked ? 'Cancel request' : 'Cancel'}
              </Button>
            )}
          </Group>
        </fetcher.Form>
      )}
      {fetcher.data?.problem && fetcher.state === 'idle' && (
        <Alert color="red" role="alert" mt="xs">
          {fetcher.data.problem}
        </Alert>
      )}
    </Card>
  );
}

export function BookedList({ rows, giving, others }: { rows: Shown[]; giving: boolean; others?: boolean }) {
  return (
    <Stack gap="xs">
      {rows.map(row => (
        <BookedCard key={row.id} row={row} giving={giving} others={others} />
      ))}
    </Stack>
  );
}
