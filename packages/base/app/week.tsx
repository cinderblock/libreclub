import { Text, VisuallyHidden } from '@mantine/core';
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { useFetchers } from 'react-router';
import type { CancelTerms, Week } from '../server/allowance';
import { GRACE_MINUTES } from '../server/grace';
import { costs, guess, isFull, type BookingAnswer, type Spots } from './optimistic';
import { useClub } from './root';
import styles from './week.module.css';
import { hoursLong, timeLeft, unbroken } from './words';

/** A session on the page, and what it means for the viewer's week. */
export interface Weekly extends Spots, CancelTerms {
  id: number;
}

/** What each session on the page takes out of the viewer's week right now. */
type Costs = Map<number, number>;

export interface ShownWeek extends Week {
  costs: Costs;
  left: number;
}

/**
 * The viewer's weeks as they stand, including bookings the server hasn't answered yet. The cards guess the same
 * way, so the counter and the cards always agree.
 */
export function useWeeks(weeks: Week[], sessions: Weekly[]): ShownWeek[] {
  const waiting = new Map(
    useFetchers()
      .filter(fetcher => fetcher.formData?.has('session'))
      .map(fetcher => [Number(fetcher.formData!.get('session')), fetcher]),
  );
  return weeks.map(week => {
    const now: Costs = new Map();
    let { used } = week;
    for (const session of sessions) {
      if (session.week !== week.first) continue;
      const fetcher = waiting.get(session.id);
      const cost = costs(
        fetcher ? guess(session, { ...fetcher, data: fetcher.data as BookingAnswer | undefined }).shown : session,
      );
      now.set(session.id, cost);
      used += cost - costs(session);
    }
    return { ...week, used, costs: now, left: Math.max(0, week.limit - used) };
  });
}

/** With more than this, a single dot stands for all of them. */
const MOST_DOTS = 10;
/** A bar may be only one day wide. */
const MOST_BAR_DOTS = 5;

const center = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};

/** Carries a dot between the counter and a session's button. */
function fly(from: Element, to: Element) {
  const [a, b] = [center(from), center(to)];
  const dot = document.createElement('span');
  dot.className = styles.flying!;
  dot.ariaHidden = 'true';
  dot.dataset.motion = 'dot';
  dot.style.left = `${a.x}px`;
  dot.style.top = `${a.y}px`;
  document.body.appendChild(dot);
  const at = (x: number, y: number, scale: number) => `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`;
  const [x, y] = [b.x - a.x, b.y - a.y];
  dot
    .animate(
      [
        { transform: at(0, 0, 1), opacity: 1 },
        { transform: at(x * 0.55, y * 0.45, 1.6), opacity: 1, offset: 0.5 },
        { transform: at(x, y, 0.8), opacity: 0.2 },
      ],
      { duration: 480, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    )
    .addEventListener('finish', () => dot.remove());
}

/**
 * Sends a dot out when a session is booked, and back when it's given up in time. The calendar draws a week once in
 * each row it touches, so with `sameRow` only the one in the session's own row does.
 */
function useFlights({ costs, left, limit }: ShownWeek, most: number, sameRow = false) {
  const dots = useRef<HTMLSpanElement>(null);
  const before = useRef<{ costs: Costs; left: number }>(undefined);
  useLayoutEffect(() => {
    const old = before.current;
    before.current = { costs, left };
    // The calendar and the list are both on the page, and one of them is hidden.
    if (!dots.current?.getClientRects().length) return;
    if (!old || old.left === left || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [id, cost] of costs) {
      const was = old.costs.get(id);
      if (was === undefined || was === cost) continue;
      // The dot that just emptied, or is about to fill.
      const dot = dots.current.children[limit > most ? 0 : Math.min(old.left, left)];
      const card = document.querySelector(`[data-spot="${id}"]`);
      if (sameRow && card?.closest('[data-row]') !== dots.current.closest('[data-row]')) continue;
      if (dot && card) fly(...((cost > was ? [dot, card] : [card, dot]) as [Element, Element]));
    }
  });
  return dots;
}

function Dots({ ref, left, limit, most }: { ref: Ref<HTMLSpanElement>; left: number; limit: number; most: number }) {
  return (
    <span ref={ref} className={styles.dots} aria-hidden>
      {Array.from({ length: limit > most ? 1 : limit }, (_, i) => (
        <span key={i} className={styles.dot} data-full={i < left || undefined} />
      ))}
    </span>
  );
}

interface CounterProps {
  week: ShownWeek;
  follows?: boolean;
  sticky?: boolean;
  className?: string;
}

/** Marks where one of the viewer's weeks starts and ends, and counts what they have left in it. */
export function WeekCounter({ week, follows, sticky, className = '' }: CounterProps) {
  const dots = useFlights(week, MOST_DOTS);
  const { left, limit, firstDay, lastDay } = week;
  return (
    <div
      className={`${styles.week} ${sticky ? styles.sticky : ''} ${follows ? styles.follows : ''} ${className}`}
      data-left={left}
      data-week={week.first}
    >
      <div>
        <Text component="h2" fw={700} lh={1.3}>
          {follows ? 'New week' : 'Your week'}
        </Text>
        <Text size="sm" c="dimmed">
          <span className={styles.day}>{firstDay}</span> – <span className={styles.day}>{lastDay}</span>
        </Text>
      </div>
      <div className={styles.count}>
        <Dots ref={dots} left={left} limit={limit} most={MOST_DOTS} />
        <Text size="sm" aria-live="polite" aria-atomic>
          <strong key={left} className={styles.number}>
            {left}
          </strong>{' '}
          of {limit} left
        </Text>
      </div>
    </div>
  );
}

interface BarProps {
  week: ShownWeek;
  /** Where it starts in this row, from 1, and how many days of the row it covers. */
  column: number;
  days: number;
  /** Whether an earlier row already has the start of it. */
  continued: boolean;
  startsHere: boolean;
  endsHere: boolean;
  className?: string;
}

/** The same count for the calendar: a bar over the days it's for, which goes on in the next row like a long event. */
export function WeekBar({ week, column, days, continued, startsHere, endsHere, className = '' }: BarProps) {
  const { words } = useClub();
  const dots = useFlights(week, MOST_BAR_DOTS, true);
  const { left, limit, firstDay, lastDay } = week;
  return (
    <div
      className={`${styles.bar} ${className}`}
      style={{ gridColumn: `${column} / span ${days}` }}
      data-bar={week.first}
      data-left={left}
      data-starts={startsHere || undefined}
      data-ends={endsHere || undefined}
      aria-hidden={continued || undefined}
    >
      {!startsHere && <span aria-hidden>←</span>}
      <Dots ref={dots} left={left} limit={limit} most={MOST_BAR_DOTS} />
      <Text size="sm" truncate className={styles.tally} aria-live={continued ? undefined : 'polite'} aria-atomic>
        <VisuallyHidden component="span">
          {firstDay} – {lastDay}:{' '}
        </VisuallyHidden>
        <strong key={left} className={styles.number}>
          {left}
        </strong>
        <span className={styles.unit}>
          {' '}
          of {limit} {words.session.many}
        </span>
        <span className={styles.word}> left</span>
      </Text>
      <Text size="sm" c="dimmed" truncate className={styles.range} aria-hidden>
        {firstDay} – {lastDay}
      </Text>
      {!endsHere && (
        <span className={styles.onward} aria-hidden>
          →
        </span>
      )}
    </div>
  );
}

/** What to do about booking after the day someone is paid through. */
export const afterPaid = (pack: boolean) =>
  pack ? 'After that, bookings come from your pack.' : 'Renew with the club to book after that.';

interface StopProps {
  column: number;
  /** Whether the last bar ended right before it. In later rows, it only goes on. */
  startsHere: boolean;
  weeksAhead: number;
  /** The day the member is paid through, when that's the reason. */
  paidThrough: string | null;
  /** Whether they have a pack to use after that. */
  pack: boolean;
  className?: string;
}

/** Takes over where the bars stop, to the end of the row, and says why there are no more. */
export function StopBar({ column, startsHere, weeksAhead, paidThrough, pack, className = '' }: StopProps) {
  return (
    <div
      className={`${styles.bar} ${styles.stop} ${className}`}
      style={{ gridColumn: `${column} / -1` }}
      data-stop
      data-starts={startsHere || undefined}
      aria-hidden={!startsHere || undefined}
    >
      <Text size="sm" truncate>
        {paidThrough ? `Paid through ${unbroken(paidThrough)}` : 'Not open yet'}
        <span className={styles.why}>
          {paidThrough
            ? `. ${afterPaid(pack)}`
            : `. Booking opens ${weeksAhead} ${weeksAhead === 1 ? 'week' : 'weeks'} ahead.`}
        </span>
      </Text>
    </div>
  );
}

interface HeadingProps {
  title?: string;
  range: string;
  /** Why there's nothing to count. */
  note?: string;
  className?: string;
}

/** The same line between weeks, when there's nothing to count in them. */
export function WeekHeading({ title, range, note, className = '' }: HeadingProps) {
  return (
    <div className={`${styles.week} ${styles.sticky} ${className}`}>
      <Text component="h2" fw={700} lh={1.3}>
        {title ? (
          <>
            {title}{' '}
            <Text span size="sm" fw={400} c="dimmed" className={styles.day}>
              {range}
            </Text>
          </>
        ) : (
          range
        )}
      </Text>
      {note && (
        <Text size="sm" c="dimmed">
          {note}
        </Text>
      )}
    </div>
  );
}

/** The club's rule, once per page. `thing` is what it's about, if that isn't only sessions. */
export function CancelRule({ hours, thing }: { hours: number; thing?: string }) {
  const { words } = useClub();
  const one = thing ?? words.session.one;
  return (
    <Text size="sm" c="dimmed">
      {hours === 0
        ? `Cancel any time before a ${one} starts to get it back.`
        : `Cancel at least ${hoursLong(hours)} ahead to get your ${one} back, or within ${GRACE_MINUTES} minutes of booking it.`}
    </Text>
  );
}

/** A booking that locks sooner than this counts down to it. */
const COUNTDOWN_MINUTES = 24 * 60;

/** Whole minutes left of `ms`, which was right when the page was loaded. */
function useMinutesLeft(ms: number) {
  const [minutes, setMinutes] = useState(Math.floor(ms / 60_000));
  useEffect(() => {
    const end = Date.now() + ms;
    const tick = () => setMinutes(Math.floor((end - Date.now()) / 60_000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [ms]);
  return minutes;
}

interface LockProps extends Pick<CancelTerms, 'late' | 'cancelBy'> {
  msLeft: number;
  roomy?: boolean;
}

/** For something the viewer has booked: until when they can cancel and get it back. Counts down on the last day. */
export function Lock({ late, cancelBy, msLeft, roomy }: LockProps) {
  const minutes = useMinutesLeft(msLeft);
  const className = roomy ? styles.roomy : undefined;
  if (late || minutes < 0)
    return (
      <Text size="sm" className={className}>
        Cancelling now still counts
      </Text>
    );
  const by = cancelBy?.split(', ').map(unbroken).join(', ');
  // Within a day, the date says nothing more than the weekday.
  const short = cancelBy?.replace(/, .*,/, ',');
  if (minutes >= COUNTDOWN_MINUTES)
    return (
      <Text size="sm" c="dimmed" className={className}>
        Cancel by {by}
      </Text>
    );
  return (
    <Text size="sm" className={className} data-locks>
      <span className={styles.locks}>
        <svg className={styles.clock} width={14} height={14} viewBox="0 0 24 24" aria-hidden>
          <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.5 2" />
        </svg>{' '}
        {timeLeft(minutes)} {unbroken('left to cancel')}
      </span>
      {!roomy && short && (
        <Text span inherit c="dimmed">
          {' '}
          · {unbroken(`by ${short}`)}
        </Text>
      )}
    </Text>
  );
}

/**
 * When this session can still be cancelled and given back. Nothing if it comes from neither a weekly limit nor a pack. With `roomy`,
 * it's as tall as the longest of these, so that booking doesn't move what's below.
 */
export function CancelBy({ session, roomy }: { session: Weekly; roomy?: boolean }) {
  const { mine, late, brief, counted, cancelBy } = session;
  if (session.here || (!session.week && !brief && !cancelBy)) return null;
  // Waiting doesn't count, and whoever is moved up this late can still cancel.
  if (brief && !counted && mine !== 'booked' && (mine || isFull(session))) return null;
  if (mine === 'booked') {
    // Until the server has said when that is.
    const msLeft = session.msLeft ?? (brief ? GRACE_MINUTES * 60_000 : null);
    return msLeft === null ? null : <Lock late={late} cancelBy={cancelBy} msLeft={msLeft} roomy={roomy} />;
  }
  const text = counted
    ? 'Cancelled late, so it still counts'
    : brief
      ? `${GRACE_MINUTES} minutes to cancel after booking`
      : cancelBy && `Cancel by ${cancelBy.split(', ').map(unbroken).join(', ')}`;
  if (!text) return null;
  return (
    <Text size="sm" c={brief || counted ? undefined : 'dimmed'} className={roomy ? styles.roomy : undefined}>
      {text}
    </Text>
  );
}
