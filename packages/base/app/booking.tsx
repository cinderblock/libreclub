import { Badge, Button, Paper, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import { useFetcher, useRevalidator } from 'react-router';
import styles from './booking.module.css';
import { guess, isFull, type BookingAnswer, type Mine, type Spots } from './optimistic';
import type { Barred } from '../server/allowance';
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
  const { answer, willAsk, refused, shown } = guess(session, fetcher);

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
      const likely = submitted.get('intent') === 'cancel' ? null : isFull(shown) ? 'waitlisted' : 'booked';
      setLast({ was: shown.mine, guess: likely, at });
    },
  };
}

export type Booking = ReturnType<typeof useBooking>;

const here = 'You’re checked in';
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

/** The safe answer, ready for the keyboard. */
const takeFocus = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

/** Small news that lies over the page, so nothing under it moves. */
function Note({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });
  return (
    <Paper withBorder shadow="md" className={styles.note} data-note>
      {children}
    </Paper>
  );
}

/**
 * How many spots are left, or where the viewer stands. They share one line, so that booking and cancelling never
 * change the height of anything.
 */
export function Standing({ booking }: { booking: Booking }) {
  const { session, shown, left, pending, confirmed } = booking;
  const { words } = useClub();
  const now = shown.mine && (shown.here ? here : standing[shown.mine]);
  const news = shown.mine ? now : left && gone[left];
  const className = `${styles.fades} ${pending ? styles.pending : confirmed ? styles.confirmed : ''}`;
  return (
    <>
      {shown.hosting && (
        <Badge mt={4} variant="default">
          You’re the {words.host.one}
        </Badge>
      )}
      <div className={styles.standing}>
        {shown.mine && (
          <Badge
            key={shown.mine}
            variant="light"
            color={shown.mine === 'booked' ? 'green' : 'yellow'}
            className={className}
            leftSection={<Tick />}
          >
            {now}
          </Badge>
        )}
        {left && (
          <div className={pending ? undefined : styles.left}>
            <Badge variant="light" color="gray" className={className} leftSection={<Tick />}>
              {gone[left]}
            </Badge>
          </div>
        )}
        {!shown.mine && !(left && pending) && (
          <div className={left ? styles.returns : undefined}>
            <Places session={shown} />
          </div>
        )}
      </div>
      {/* Always on the page, because screen readers only announce changes inside a region they already know. */}
      <VisuallyHidden role="status">
        {confirmed && news && `${news}: ${session.title}, ${session.day}, ${session.start}`}
      </VisuallyHidden>
    </>
  );
}

const icons = {
  book: 'M12 5v14M5 12h14',
  cancel: 'M6 6l12 12M18 6L6 18',
  /** The same plus, on the top one of a stack. */
  pack: 'M8 8h14v14H8zM4 15H2V2h13v2M15 12v6M12 15h6',
  /** An hourglass. */
  wait: 'M6 3h12M6 21h12M7.5 3v3.5L12 12l4.5-5.5V3M7.5 21v-3.5L12 12l4.5 5.5V21',
};

function Icon({ of }: { of: keyof typeof icons }) {
  return (
    <svg className={styles.icon} width={16} height={16} viewBox="0 0 24 24" aria-hidden>
      <path d={icons[of]} />
    </svg>
  );
}

/**
 * Always there while the viewer could have a spot, and always the same size. In the calendar it's an icon, and its
 * label shows beside it when pointed at. `blocked` is why the viewer can't have a spot. `withPack` says that it
 * would come from their pack, so that nobody uses one up without knowing.
 */
export function BookButton({ booking, blocked, withPack }: { booking: Booking; blocked?: Barred; withPack: boolean }) {
  const { fetcher, session, shown, answer, surprise, willAsk, pending, onSubmit } = booking;
  const { words } = useClub();
  const main = useRef<HTMLButtonElement>(null);
  const { revalidate } = useRevalidator();
  if (shown.hosting && !shown.mine) return null;

  const full = isFull(shown);
  const unavailable = blocked !== undefined && !shown.mine;
  /** A spot opened too late to be handed out, so the first person waiting to tap takes it. */
  const offered = shown.mine === 'waitlisted' && !full && !blocked;
  const label = unavailable
    ? { unpaid: 'Not paid yet', 'week-used': 'Limit reached', 'no-pack': 'No pack left' }[blocked]
    : shown.mine === 'booked'
      ? 'Cancel'
      : shown.mine
        ? 'Leave waitlist'
        : full
          ? 'Join waitlist'
          : withPack
            ? 'Book (pack)'
            : 'Book';
  const spoken = { 'Limit reached': 'Weekly limit reached', 'Book (pack)': 'Book using a pack' }[label] ?? label;
  const icon = shown.mine ? 'cancel' : full ? 'wait' : withPack && !unavailable ? 'pack' : 'book';
  const classNames = { root: styles.action, section: styles.section, label: styles.label };
  const close = () => {
    // Resetting also stops the page from catching up with the answer, if it hasn't yet.
    const behind = fetcher.state !== 'idle' && !answer?.unreachable;
    fetcher.reset();
    if (behind) void revalidate();
    main.current?.focus();
  };
  const note = answer?.ask ? (
    <fetcher.Form method="post" action="/schedule" onSubmit={onSubmit}>
      <input type="hidden" name="session" value={session.id} />
      <input type="hidden" name="sure" value="yes" />
      <Stack gap="xs">
        <Text size="sm" role="alert">
          {answer.ask.counts && `It’s too late to get this ${words.session.one} back, so it still counts. `}
          {answer.ask.waiting && 'Someone is waiting, so your spot goes to them.'}
        </Text>
        <Button type="submit" name="intent" value="cancel" color="red">
          Yes, cancel
        </Button>
        <Button variant="default" onClick={close} ref={takeFocus}>
          Keep my spot
        </Button>
      </Stack>
    </fetcher.Form>
  ) : answer?.problem || surprise ? (
    <Stack gap="xs">
      <Text size="sm" c={answer?.problem ? 'red' : undefined} role="alert">
        {answer?.problem ?? surprises[surprise!]}
      </Text>
      {answer?.unsure && <Button onClick={() => location.reload()}>Reload</Button>}
      <Button variant="default" onClick={close}>
        OK
      </Button>
    </Stack>
  ) : null;

  // Someone whose page was older than their check-in still has to hear why they can't cancel.
  if (session.here)
    return (
      note && (
        <div className={styles.spot}>
          <Note onClose={close}>{note}</Note>
        </div>
      )
    );

  return (
    <div className={styles.spot} data-spot={session.id} data-two={offered || undefined}>
      <fetcher.Form method="post" action="/schedule" onSubmit={onSubmit} className={styles.actions}>
        <input type="hidden" name="session" value={session.id} />
        {offered && (
          <span className={styles.slot}>
            <Button
              type="submit"
              name="intent"
              value="book"
              aria-disabled={pending}
              classNames={classNames}
              className={`${styles.fades} ${pending ? styles.pending : ''}`}
              data-action="book"
              aria-label={`Take the spot: ${session.title}, ${session.start}`}
              leftSection={<Icon of="book" />}
            >
              Take the spot
            </Button>
            <span className={styles.tip} aria-hidden>
              Take the spot
            </span>
          </span>
        )}
        <span className={styles.slot}>
          <Button
            ref={main}
            // It stays in place without doing anything, so the keyboard's place on the page isn't lost.
            type={unavailable ? 'button' : 'submit'}
            name="intent"
            value={shown.mine ? 'cancel' : 'book'}
            variant={shown.mine || unavailable ? 'default' : full ? 'light' : 'filled'}
            loading={willAsk}
            aria-disabled={pending || unavailable}
            classNames={classNames}
            className={`${styles.fades} ${pending ? styles.pending : ''}`}
            data-action={unavailable ? 'none' : shown.mine ? 'cancel' : full ? 'wait' : 'book'}
            aria-label={`${spoken}: ${session.title}, ${session.start}`}
            leftSection={<Icon of={icon} />}
          >
            {label}
          </Button>
          <span className={styles.tip} aria-hidden>
            {spoken}
          </span>
        </span>
      </fetcher.Form>
      {note && <Note onClose={close}>{note}</Note>}
    </div>
  );
}

function Places({ session }: { session: Spots }) {
  const left = Math.max(0, session.capacity - session.booked);
  return (
    <Text size="sm" c="dimmed">
      {left > 0
        ? `${left} of ${session.capacity} ${session.capacity === 1 ? 'spot' : 'spots'} left`
        : `Full${session.waiting ? `, ${session.waiting} waiting` : ''}`}
    </Text>
  );
}
