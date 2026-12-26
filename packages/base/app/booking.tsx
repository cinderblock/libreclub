import { Badge, Button, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useState, type SubmitEvent } from 'react';
import { useFetcher } from 'react-router';
import styles from './booking.module.css';
import {
  afterBooking,
  afterCancelling,
  isFull,
  promotesNext,
  type BookingAnswer,
  type Mine,
  type Spots,
} from './optimistic';
import { useClub } from './root';

/** What the booking controls need to know about a session. */
export interface Bookable extends Spots {
  id: number;
  title: string;
  day: string;
  start: string;
  /** Whether the viewer is this session's host, who can't take a spot in it. */
  hosting: boolean;
}

/** A second tap this soon was meant for the button's old label. */
const DOUBLE_TAP_MS = 600;

/**
 * Books and cancels, showing the likely result right away. `shown` is that guess until the server answers,
 * then what it said. If the server refuses, `shown` goes back to `session` and `answer` says why.
 */
export function useBooking<T extends Bookable>(session: T) {
  const fetcher = useFetcher<BookingAnswer>();
  const [last, setLast] = useState<{ was: Mine; guess: Mine; at: number }>();
  const form = fetcher.formData;
  // While submitting, `data` is still the answer to the time before.
  const answer = fetcher.state === 'submitting' ? undefined : fetcher.data;
  const cancelling = form?.get('intent') === 'cancel';
  // The server will probably ask first, so there's nothing to show yet.
  const willAsk = cancelling && !answer && !form?.has('sure') && promotesNext(session);
  const refused = Boolean(answer?.problem || answer?.ask);

  let shown = session;
  if (form && !refused && !willAsk) {
    // `session` can still be from before the last change, so a viewer who books again may seem to have a place.
    const without = afterCancelling(session);
    shown = cancelling ? without : afterBooking(without, answer?.mine ?? undefined);
  }

  return {
    fetcher,
    session,
    shown,
    answer,
    willAsk,
    pending: fetcher.state === 'submitting' && !willAsk,
    confirmed: answer?.mine !== undefined,
    /** What the viewer had until just now. */
    left: !shown.mine && !refused && !willAsk && (form || answer) ? (last?.was ?? null) : null,
    /** What happened, when it isn't what the page first showed. */
    surprise: answer?.mine && last && answer.mine !== last.guess ? answer.mine : null,
    onSubmit(event: SubmitEvent<HTMLFormElement>) {
      const submitted = new FormData(event.currentTarget, event.nativeEvent.submitter);
      const sure = submitted.has('sure');
      const at = Date.now();
      if (fetcher.state === 'submitting' || (!sure && last && at - last.at < DOUBLE_TAP_MS)) {
        event.preventDefault();
        return;
      }
      const guess = submitted.get('intent') === 'cancel' ? null : isFull(shown) ? 'waitlisted' : 'booked';
      setLast({ was: shown.mine, guess, at });
    },
  };
}

export type Booking = ReturnType<typeof useBooking>;

const standing = { booked: 'You’re booked', waitlisted: 'On the waitlist' };
const gone = { booked: 'Spot given up', waitlisted: 'Left the waitlist' };
const surprises = {
  booked: 'A spot just opened up, so you’re booked.',
  waitlisted: 'It just filled up, so you’re on the waitlist.',
};

/** An empty ring until the server confirms, then a check mark draws itself. */
function Tick() {
  return (
    <svg className={styles.tick} width={12} height={12} viewBox="0 0 24 24" aria-hidden>
      <circle className={styles.ring} cx={12} cy={12} r={10} />
      <path className={styles.check} pathLength={1} d="M7 12.5l3.5 3.5L17 9" />
    </svg>
  );
}

/** Where the viewer stands, and any news about it. Kept apart from the button, so the button never moves. */
export function BookingStatus({ booking }: { booking: Booking }) {
  const { session, shown, answer, left, pending, confirmed, surprise } = booking;
  const { words } = useClub();
  const news = shown.mine ? standing[shown.mine] : left && gone[left];
  const className = `${styles.fades} ${pending ? styles.pending : confirmed ? styles.confirmed : ''}`;
  return (
    <>
      {shown.hosting && (
        <Badge mt={4} mr={4} variant="default">
          You’re the {words.host.one}
        </Badge>
      )}
      {shown.mine && (
        <Badge
          key={shown.mine}
          mt={4}
          variant="light"
          color={shown.mine === 'booked' ? 'green' : 'yellow'}
          className={className}
          leftSection={<Tick />}
        >
          {standing[shown.mine]}
        </Badge>
      )}
      {left && (
        <div className={pending ? undefined : styles.left}>
          <Badge mt={4} variant="light" color="gray" className={className} leftSection={<Tick />}>
            {gone[left]}
          </Badge>
        </div>
      )}
      {answer?.problem && (
        <Text size="sm" c="red" role="alert" mt={4}>
          {answer.problem}
        </Text>
      )}
      {/* Always on the page, because screen readers only announce changes inside a region they already know. */}
      <div role="status">
        {surprise ? (
          <Text size="sm" mt={4}>
            {surprises[surprise]}
          </Text>
        ) : (
          confirmed &&
          news && <VisuallyHidden>{`${news}: ${session.title}, ${session.day}, ${session.start}`}</VisuallyHidden>
        )}
      </div>
    </>
  );
}

export function BookButton({ booking }: { booking: Booking }) {
  const { fetcher, session, shown, answer, willAsk, pending, onSubmit } = booking;
  const full = isFull(shown);
  /** A spot opened too late to be handed out, so the first person waiting to tap takes it. */
  const offered = shown.mine === 'waitlisted' && !full;
  const label = shown.mine === 'booked' ? 'Cancel' : shown.mine ? 'Leave waitlist' : full ? 'Join waitlist' : 'Book';
  return (
    <div style={{ flexShrink: 0 }}>
      {answer?.ask ? (
        <fetcher.Form method="post" action="/schedule" onSubmit={onSubmit}>
          <input type="hidden" name="session" value={session.id} />
          <input type="hidden" name="sure" value="yes" />
          <Stack gap="xs" w={150}>
            <Text size="sm" role="alert">
              Someone is waiting, so your spot goes to them.
            </Text>
            <Button type="submit" name="intent" value="cancel" color="red">
              Yes, cancel
            </Button>
            <Button variant="default" onClick={() => fetcher.reset()}>
              Keep my spot
            </Button>
          </Stack>
        </fetcher.Form>
      ) : (
        (shown.mine || !shown.hosting) && (
          <fetcher.Form method="post" action="/schedule" onSubmit={onSubmit}>
            <input type="hidden" name="session" value={session.id} />
            {offered && (
              <Button
                type="submit"
                name="intent"
                value="book"
                mb="xs"
                display="block"
                aria-disabled={pending}
                className={`${styles.fades} ${pending ? styles.pending : ''}`}
                aria-label={`Take the spot: ${session.title}, ${session.start}`}
              >
                Take the spot
              </Button>
            )}
            <Button
              type="submit"
              name="intent"
              value={shown.mine ? 'cancel' : 'book'}
              variant={shown.mine ? 'default' : full ? 'light' : 'filled'}
              loading={willAsk}
              // Not `disabled`, which would drop the keyboard's place on the page.
              aria-disabled={pending}
              className={`${styles.fades} ${pending ? styles.pending : ''}`}
              aria-label={`${label}: ${session.title}, ${session.start}`}
            >
              {label}
            </Button>
          </fetcher.Form>
        )
      )}
    </div>
  );
}

export function Places({ session }: { session: Spots }) {
  const left = Math.max(0, session.capacity - session.booked);
  return (
    <Text size="sm" c="dimmed">
      {left > 0
        ? `${left} of ${session.capacity} ${session.capacity === 1 ? 'spot' : 'spots'} left`
        : `Full${session.waiting ? `, ${session.waiting} waiting` : ''}`}
    </Text>
  );
}
