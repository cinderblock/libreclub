import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import {
  afterBooking,
  afterCancelling,
  afterMoving,
  costs,
  guess,
  peopleAfter,
  promotesNext,
  type People,
  type Person,
  type Spots,
} from '../app/optimistic';
import { book, cancelBooking, setCapacity } from '../server/booking';
import { addMembers, addSession, NOW, statuses } from './helpers';

const person = (key: number, name: string | null = `p${key}`, you = false): Person => ({ key, name, you });

async function spots(id: number, viewer: string): Promise<Spots> {
  const places = await statuses(id);
  const count = (status: string) => Object.values(places).filter(each => each === status).length;
  const capacity = await env.DB.prepare(`SELECT capacity FROM session WHERE id = ?`).bind(id).first<number>('capacity');
  return {
    capacity: capacity!,
    booked: count('booked'),
    waiting: count('waitlisted'),
    mine: (places[viewer] as Spots['mine']) ?? null,
    promotes: true,
    late: false,
    counted: false,
  };
}

describe('guessing what the server will do', () => {
  // [capacity when people join, capacity later, others before me, others after me]
  it.each([
    [3, 3, 1, 0],
    [1, 1, 1, 0],
    [2, 2, 1, 2],
    [1, 1, 1, 1],
    [3, 1, 1, 2],
  ])('matches it: %i spots, then %i, with %i before and %i after', async (capacity, later, before, after) => {
    const people = Array.from({ length: before + after }, (_, i) => `p${i}`);
    await addMembers('me', ...people);
    const id = await addSession(capacity);
    for (const each of people.slice(0, before)) await book(env.DB, id, each, NOW);

    const joined = afterBooking(await spots(id, 'me'));
    await book(env.DB, id, 'me', NOW);
    expect(joined).toEqual(await spots(id, 'me'));

    for (const each of people.slice(before)) await book(env.DB, id, each, NOW);
    await setCapacity(env.DB, id, later, NOW);
    const now = await spots(id, 'me');
    const { promoted } = await cancelBooking(env.DB, id, 'me', NOW);
    expect(promotesNext(now)).toBe(promoted.length > 0);
    expect(afterCancelling(now)).toEqual(await spots(id, 'me'));
  });
});

describe('guessing a change to the week', () => {
  const form = (entries: Record<string, string>) => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(entries)) formData.set(key, value);
    return { state: 'submitting', formData };
  };
  const open: Spots = { capacity: 5, booked: 1, waiting: 0, mine: null, promotes: true, late: false, counted: false };
  const mine: Spots = { ...open, mine: 'booked' };

  it('takes one for a spot, but not for a place in line', () => {
    expect(costs(guess(open, form({ intent: 'book' })).shown)).toBe(1);
    expect(costs(guess({ ...open, booked: 5 }, form({ intent: 'book' })).shown)).toBe(0);
  });

  it('gives it back in time, and keeps it after the cutoff', () => {
    expect(costs(guess(mine, form({ intent: 'cancel' })).shown)).toBe(0);
    const late = { ...mine, late: true };
    // Nothing moves until the member has confirmed.
    expect(guess(late, form({ intent: 'cancel' }))).toMatchObject({ willAsk: true, shown: late });
    expect(guess(late, form({ intent: 'cancel', sure: 'yes' })).shown).toMatchObject({ mine: null, counted: true });
  });

  it('puts it back when the server refuses', () => {
    const { formData } = form({ intent: 'book' });
    expect(guess(open, { state: 'loading', formData, data: { problem: 'No.' } }).shown).toBe(open);
  });
});

describe('the lists of people', () => {
  const full: Spots = {
    capacity: 2,
    booked: 2,
    waiting: 2,
    mine: 'booked',
    promotes: true,
    late: false,
    counted: false,
  };

  it('adds the viewer at the end of the list they join', () => {
    const people: People = { booked: [person(1)], hidden: 1, waitlisted: [] };
    const before: Spots = {
      capacity: 2,
      booked: 2,
      waiting: 0,
      mine: null,
      promotes: true,
      late: false,
      counted: false,
    };
    const after = peopleAfter(people, before, afterBooking(before), 'Me');
    expect(after.booked).toEqual(people.booked);
    expect(after.waitlisted).toEqual([{ key: Infinity, name: 'Me', you: true }]);
  });

  it('moves the next person up when the viewer leaves', () => {
    const people: People = {
      booked: [person(1, 'Me', true), person(4)],
      hidden: 0,
      waitlisted: [person(2), person(5)],
    };
    expect(peopleAfter(people, full, afterCancelling(full), 'Me')).toEqual({
      booked: [person(2), person(4)],
      hidden: 0,
      waitlisted: [person(5)],
    });
  });

  it('only counts the next person when they don’t share their name', () => {
    const people: People = {
      booked: [person(1), person(2, 'Me', true)],
      hidden: 0,
      waitlisted: [person(3, null), person(4)],
    };
    expect(peopleAfter(people, full, afterCancelling(full), 'Me')).toEqual({
      booked: [person(1)],
      hidden: 1,
      waitlisted: [person(4)],
    });
  });

  it('moves the viewer to the back when they cancel and book again before the page has caught up', () => {
    const people: People = {
      booked: [person(1, 'Me', true), person(2)],
      hidden: 0,
      waitlisted: [person(3), person(4)],
    };
    const again = afterBooking(afterCancelling(full));
    expect(again).toEqual({ ...full, mine: 'waitlisted' });
    expect(peopleAfter(people, full, again, 'Me')).toEqual({
      booked: [person(2), person(3)],
      hidden: 0,
      waitlisted: [person(4), { key: Infinity, name: 'Me', you: true }],
    });
  });

  it('leaves the lists alone when nothing changed', () => {
    const people: People = { booked: [person(1)], hidden: 0, waitlisted: [] };
    expect(peopleAfter(people, full, full, 'Me')).toBe(people);
  });
});

it('moves someone between the staff’s lists, and back to where they were', () => {
  const [ana, ben] = [
    { ...person(1, 'Ana'), id: 'a' },
    { ...person(2, 'Ben'), id: 'b' },
  ];
  const expected = [{ id: 'a', name: 'Ana', came: false, walkIn: false }];
  const lists = { booked: [ana, ben], takenOff: [], expected };
  expect(afterMoving(lists, undefined)).toBe(lists);
  const off = afterMoving(lists, { id: 'a', name: 'Ana', off: true });
  expect(off).toEqual({ booked: [ben], takenOff: [{ id: 'a', name: 'Ana' }], expected: [] });
  const back = afterMoving(off, { id: 'a', name: 'Ana', off: false });
  expect(back).toMatchObject({ takenOff: [], expected });
  expect(back.booked.map(({ name }) => name)).toEqual(['Ben', 'Ana']);
});
