import type { ShouldRevalidateFunctionArgs } from 'react-router';

export type Mine = 'booked' | 'waitlisted' | null;

export interface Spots {
  capacity: number;
  booked: number;
  waiting: number;
  mine: Mine;
  /** Whether a freed spot goes straight to the next person waiting. Close to the start, whoever takes it first gets it. */
  promotes: boolean;
}

/** What the server answers when someone books or cancels. */
export interface BookingAnswer {
  /** Where the member stands now. Missing when nothing changed. */
  mine?: Mine;
  problem?: string;
  /** Someone is waiting, so the member has to confirm giving up the spot. */
  ask?: boolean;
  /** The server never took the request, so loading fresh data would likely fail too. */
  unreachable?: boolean;
}

/** For every route on a page with booking buttons: a failed load would replace the whole page with an error. */
export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  (actionResult as BookingAnswer | undefined)?.unreachable ? false : defaultShouldRevalidate;

export const isFull = ({ capacity, booked }: Spots) => booked >= capacity;

/** Whether giving up this spot hands it to someone on the waitlist. */
export const promotesNext = ({ capacity, booked, waiting, mine, promotes }: Spots) =>
  promotes && mine === 'booked' && waiting > 0 && booked <= capacity;

/** The likely result of booking or taking an offered spot, or the real one once the server has said which it was. */
export function afterBooking<T extends Spots>(spots: T, mine: Mine = isFull(spots) ? 'waitlisted' : 'booked'): T {
  return {
    ...spots,
    mine,
    booked: spots.booked + (mine === 'booked' ? 1 : 0),
    waiting: spots.waiting + (mine === 'waitlisted' ? 1 : 0),
  };
}

/** Without a place, there's nothing to give up. */
export function afterCancelling<T extends Spots>(spots: T): T {
  if (!spots.mine) return spots;
  // When the next person takes the spot, it's the waitlist that gets shorter.
  return spots.mine === 'waitlisted' || promotesNext(spots)
    ? { ...spots, mine: null, waiting: spots.waiting - 1 }
    : { ...spots, mine: null, booked: spots.booked - 1 };
}

export interface Person {
  /** Their place in the order people joined this one session. It says nothing about who they are. */
  key: number;
  /** Null for someone who chose not to share it. */
  name: string | null;
  you: boolean;
}

export interface People {
  booked: Person[];
  /** How many more have a spot but don't share their name. */
  hidden: number;
  waitlisted: Person[];
}

/** The lists to match `shown`, which is either what the server sent or a guess at what it will send. */
export function peopleAfter(people: People, before: Spots, shown: Spots, viewerName: string): People {
  if (before.mine === shown.mine) return people;
  const others = before.mine ? withoutViewer(people, before) : people;
  if (!shown.mine) return others;
  return { ...others, [shown.mine]: [...others[shown.mine], { key: Infinity, name: viewerName, you: true }] };
}

function withoutViewer(people: People, before: Spots): People {
  const booked = people.booked.filter(person => !person.you);
  const waitlisted = people.waitlisted.filter(person => !person.you);
  const next = promotesNext(before) ? waitlisted.shift() : undefined;
  if (next?.name === null) return { booked, hidden: people.hidden + 1, waitlisted };
  if (next) booked.push(next);
  return { booked: booked.sort((a, b) => a.key - b.key), hidden: people.hidden, waitlisted };
}
