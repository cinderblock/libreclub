import type { ShouldRevalidateFunctionArgs } from 'react-router';

export type Mine = 'booked' | 'waitlisted' | null;

export interface Spots {
  capacity: number;
  booked: number;
  waiting: number;
  mine: Mine;
  /** Whether staff have checked the viewer in, so they can't give up their spot any more. */
  here?: boolean;
  /** Whether a freed spot goes straight to the next person waiting. Close to the start, whoever takes it first gets it. */
  promotes: boolean;
  /** Whether giving up the spot they have would still count toward the viewer's week. Never for one just taken. */
  late: boolean;
  /** Whether it counts already, because the viewer gave up a spot too late before. */
  counted: boolean;
}

/** What the server answers when someone books or cancels. */
export interface BookingAnswer {
  /** Where the member stands now. Missing when nothing changed. */
  mine?: Mine;
  problem?: string;
  /** Giving up the spot can't be undone, so the member has to confirm. Says why. */
  ask?: { waiting: boolean; counts: boolean };
  /** The server never took the request, so loading fresh data would likely fail too. */
  unreachable?: boolean;
  /** Nobody knows whether it worked, so the viewer should load the page again. */
  unsure?: boolean;
}

/** For every route on a page with booking buttons: a failed load would replace the whole page with an error. */
export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  (actionResult as BookingAnswer | undefined)?.unreachable ? false : defaultShouldRevalidate;

/**
 * For what surrounds every page. It doesn't depend on the page's address, and the schedule changes its own while
 * scrolling, when a failed load here would replace the whole page with an error.
 */
export const shouldRevalidateAround = (args: ShouldRevalidateFunctionArgs) =>
  !args.formMethod && args.currentUrl.pathname === args.nextUrl.pathname ? false : shouldRevalidate(args);

export const isFull = ({ capacity, booked }: Spots) => booked >= capacity;

/** Whether giving up this spot hands it to someone on the waitlist. */
export const promotesNext = ({ capacity, booked, waiting, mine, promotes }: Spots) =>
  promotes && mine === 'booked' && waiting > 0 && booked <= capacity;

/** Whether giving up this spot leaves the viewer with one less in their week. */
export const losesOne = ({ mine, late, counted }: Spots) => mine === 'booked' && late && !counted;

/** What a session takes out of the viewer's week. */
export const costs = ({ mine, counted }: Spots) => (mine === 'booked' || counted ? 1 : 0);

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
  const counted = spots.counted || losesOne(spots);
  // When the next person takes the spot, it's the waitlist that gets shorter.
  return spots.mine === 'waitlisted' || promotesNext(spots)
    ? { ...spots, counted, mine: null, waiting: spots.waiting - 1 }
    : { ...spots, counted, mine: null, booked: spots.booked - 1 };
}

/** A session while a change to it is on its way: the likely result until the server answers, then what it said. */
export function guess<T extends Spots>(
  session: T,
  { state, formData: form, data }: { state: string; formData?: FormData; data?: BookingAnswer },
) {
  // While submitting, `data` is still the answer to the time before.
  const answer = state === 'submitting' ? undefined : data;
  const cancelling = form?.get('intent') === 'cancel';
  // The server will probably ask first, so there's nothing to show yet.
  const willAsk = cancelling && !answer && !form?.has('sure') && (promotesNext(session) || losesOne(session));
  const refused = Boolean(answer?.problem || answer?.ask);

  let shown = session;
  if (form && !refused && !willAsk) {
    // `session` can still be from before the last change, so a viewer who books again may seem to have a place.
    const without = afterCancelling(session);
    shown = cancelling ? without : afterBooking(without, answer?.mine ?? undefined);
  }
  return { answer, willAsk, refused, shown };
}

export interface Person {
  /** Their place in the order people joined this one session. It says nothing about who they are. */
  key: number;
  /** Null for someone who chose not to share it. */
  name: string | null;
  you: boolean;
  /** For staff, while they can take someone off: who that is. */
  id?: string;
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

export interface Named {
  id: string;
  name: string;
}

/** Someone staff are taking off, or putting back. */
export type Moving = Named & { off: boolean };

interface StaffLists {
  booked: Person[];
  takenOff: Named[];
  /** Who to check in, which staff see instead of `booked` close to the start. */
  expected: (Named & { came: boolean; walkIn: boolean })[];
}

/** The lists as they'll likely be once the server has moved someone. */
export function afterMoving(lists: StaffLists, moving: Moving | undefined): StaffLists {
  if (!moving) return lists;
  const { id, name, off } = moving;
  const others = <P extends { id?: string }>(people: P[]) => people.filter(person => person.id !== id);
  const [booked, takenOff, expected] = [others(lists.booked), others(lists.takenOff), others(lists.expected)];
  if (off) return { booked, expected, takenOff: [...takenOff, { id, name }] };
  return {
    booked: [...booked, { key: Infinity, name, you: false, id }],
    expected: [...expected, { id, name, came: false, walkIn: false }],
    takenOff,
  };
}
