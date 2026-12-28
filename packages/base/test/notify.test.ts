import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import { addAhead, book, cancelBooking, reachedMinimum, setCapacity, takeReminders } from '../server/booking';
import { newClub } from '../server/config';
import { addDevice, readDevice, removeDevices } from '../server/devices';
import type { OutgoingEmail } from '../server/email';
import {
  tellAdded,
  tellCancelled,
  tellFeedback,
  tellFixed,
  tellMoved,
  tellProblem,
  tellTakenOff,
  type Sender,
} from '../server/notify';
import type { PushDevice, PushMessage } from '../server/push';
import { giveFeedback, markFixed, reportProblem } from '../server/reports';
import * as schema from '../server/schema';
import { addVisitor } from '../server/visitors';
import { addMembers, addSession, NOW, statuses } from './helpers';

const db = env.DB;
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

/** Signs someone in on a device that gets notifications. */
async function addPhone(member: string, expiresAt = Date.now() + 1_000_000) {
  await db
    .prepare(`INSERT INTO auth_session (id, token, user_id, expires_at) VALUES (?1, ?1, ?2, ?3)`)
    .bind(`${member}-phone`, member, expiresAt)
    .run();
  await addDevice(db, { endpoint: `https://web.push.apple.com/${member}`, p256dh: 'k', auth: 'a' }, `${member}-phone`);
}

function setup(answer: (device: PushDevice) => 'sent' | 'gone' = () => 'sent') {
  const emails: OutgoingEmail[] = [];
  const pushes: (PushMessage & { to: string })[] = [];
  const app: Sender = {
    club: { ...newClub, name: 'Test Club', timeZone: 'UTC', demo: false, logo: null, icon: null, appIcon: null },
    d1: db,
    db: drizzle(db, { schema }),
    email: { send: async email => void emails.push(email) },
    origin: 'https://club.test',
    push: {
      publicKey: async () => 'key',
      send: async (device, message) => {
        pushes.push({ to: device.endpoint.split('/').at(-1)!, ...message });
        return answer(device);
      },
    },
  };
  const to = () => ({ email: emails.map(e => e.to.split('@')[0]).sort(), push: pushes.map(p => p.to).sort() });
  return { app, emails, pushes, to };
}

const makeOwner = (id: string) => db.prepare(`UPDATE member SET role = 'owner' WHERE id = ?`).bind(id).run();

describe('who gets a notice', () => {
  it('goes to devices and by email, unless someone chose otherwise', async () => {
    await addMembers('a', 'b', 'c', 'd');
    for (const member of ['a', 'b', 'c']) await addPhone(member);
    await db.batch([
      db.prepare(`INSERT INTO notice_choice VALUES ('b', 'cancelled', 1, 0)`),
      db.prepare(`INSERT INTO notice_choice VALUES ('c', 'cancelled', 0, 1)`),
      // About something else, so it changes nothing here.
      db.prepare(`INSERT INTO notice_choice VALUES ('a', 'reminder', 0, 0)`),
    ]);
    const id = await addSession(5);
    const { app, to, emails, pushes } = setup();
    await db.prepare(`UPDATE session SET cancel_reason = 'Burst pipe' WHERE id = ?`).bind(id).run();
    await tellCancelled(app, id, ['a', 'b', 'c', 'd']);
    expect(to()).toEqual({ email: ['a', 'c', 'd'], push: ['a', 'b'] });
    expect(emails[0]!.text).toContain('Reason: Burst pipe');
    expect(emails[0]!.text).toContain('https://club.test/me#notifications');
    expect(pushes[0]).toMatchObject({ body: expect.stringContaining('Burst pipe'), path: `/sessions/${id}` });
  });

  it('forgets devices that are gone, and skips sign-ins that have ended', async () => {
    await addMembers('a', 'b');
    await addPhone('a');
    await addPhone('b', Date.now() - 1);
    const id = await addSession(5);
    const { app, to } = setup(() => 'gone');
    await tellCancelled(app, id, ['a', 'b']);
    expect(to().push).toEqual(['a']);
    const { results } = await db.prepare(`SELECT endpoint FROM push_device`).all();
    expect(results).toEqual([{ endpoint: 'https://web.push.apple.com/b' }]);
  });

  it('still reaches everyone else when one of them fails', async () => {
    await addMembers('a', 'b');
    const { app, emails } = setup();
    const send = app.email.send;
    app.email.send = async email => {
      if (email.to.startsWith('a@')) throw new Error('Refused');
      return send(email);
    };
    await tellCancelled(app, await addSession(5), ['a', 'b']);
    expect(emails.map(email => email.to)).toEqual(['b@example.com']);
  });

  it('stops when someone signs out, and moves with a device to its next user', async () => {
    await addMembers('a', 'b');
    await addPhone('a');
    await addPhone('b');
    const shared = { endpoint: 'https://web.push.apple.com/a', p256dh: 'k', auth: 'a' };
    await addDevice(db, shared, 'b-phone');
    await removeDevices(db, 'a-phone');
    const count = () => db.prepare(`SELECT count(*) AS n FROM push_device`).first<number>('n');
    expect(await count()).toBe(2);
    await db.prepare(`DELETE FROM auth_session WHERE id = 'b-phone'`).run();
    expect(await count()).toBe(0);
  });
});

describe('a spot that opens close to the start', () => {
  it('is offered to everyone waiting, and the first to take it gets it', async () => {
    await addMembers('a', 'b', 'c');
    const id = await addSession(1, minutes(59));
    for (const person of ['a', 'b', 'c']) await book(db, id, person, NOW);
    const moved = await cancelBooking(db, id, 'a', NOW);
    expect(moved).toEqual({ cancelled: true, here: false, promoted: [], offered: ['b', 'c'] });
    const { app, to } = setup();
    await tellMoved(app, id, moved);
    expect(to().email).toEqual(['b', 'c']);

    const results = await Promise.all(['b', 'c'].map(person => book(db, id, person, NOW)));
    expect(results.map(result => result.ok && result.status).sort()).toEqual(['booked', 'waitlisted']);
    expect(Object.values(await statuses(id)).sort()).toEqual(['booked', 'waitlisted']);
  });

  it('can go to someone who was not waiting', async () => {
    await addMembers('a', 'b', 'c');
    const id = await addSession(1, minutes(30));
    for (const person of ['a', 'b']) await book(db, id, person, NOW);
    await cancelBooking(db, id, 'a', NOW);
    expect(await book(db, id, 'c', NOW)).toEqual({ ok: true, status: 'booked' });
    expect(await book(db, id, 'b', NOW)).toEqual({ ok: true, status: 'waitlisted' });
  });

  it('is not announced again when someone leaves the waitlist', async () => {
    await addMembers('a', 'b', 'c');
    const id = await addSession(1, minutes(30));
    for (const person of ['a', 'b', 'c']) await book(db, id, person, NOW);
    await cancelBooking(db, id, 'a', NOW);
    expect((await cancelBooking(db, id, 'b', NOW)).offered).toEqual([]);
    expect((await setCapacity(db, id, 1, NOW)).offered).toEqual([]);
    expect((await setCapacity(db, id, 2, NOW)).offered).toEqual(['c']);
  });

  it('starts when the club says so', async () => {
    await addMembers('a', 'b');
    await db
      .prepare(`INSERT INTO club_settings (id, name, color, words, offer_minutes) VALUES (1, 'X', '#000000', '{}', 20)`)
      .run();
    const id = await addSession(1, minutes(30));
    for (const person of ['a', 'b']) await book(db, id, person, NOW);
    expect(await cancelBooking(db, id, 'a', NOW)).toMatchObject({ promoted: ['b'], offered: [] });
  });
});

describe('enough people', () => {
  it('is announced once, to the host', async () => {
    await addMembers('host', 'a', 'b', 'c');
    const id = await addSession(5, undefined, 'host');
    await db.prepare(`UPDATE session SET minimum = 2 WHERE id = ?`).bind(id).run();
    await book(db, id, 'a', NOW);
    expect(await reachedMinimum(db, id, NOW)).toBeNull();
    await book(db, id, 'b', NOW);
    const both = await Promise.all([reachedMinimum(db, id, NOW), reachedMinimum(db, id, NOW)]);
    expect(both.filter(Boolean)).toEqual([{ hostId: 'host', minimum: 2 }]);
    await cancelBooking(db, id, 'b', NOW);
    await book(db, id, 'c', NOW);
    expect(await reachedMinimum(db, id, NOW)).toBeNull();
  });

  it('means nothing for a session without a minimum', async () => {
    await addMembers('host', 'a');
    const id = await addSession(5, undefined, 'host');
    await book(db, id, 'a', NOW);
    expect(await reachedMinimum(db, id, NOW)).toBeNull();
  });
});

describe('reminders', () => {
  it('come once, at the time each person chose', async () => {
    await addMembers('early', 'late', 'waiting');
    await db.prepare(`UPDATE member SET reminder_minutes = 120 WHERE id = 'early'`).run();
    const id = await addSession(2, minutes(180));
    for (const person of ['early', 'late', 'waiting']) await book(db, id, person, NOW);
    const due = async (at: number) =>
      [...(await takeReminders(db, minutes(at)))].map(([session, people]) => [session, people.map(p => p.memberId)]);
    expect(await due(59)).toEqual([]);
    expect(await due(61)).toEqual([[id, ['early']]]);
    expect(await due(121)).toEqual([[id, ['late']]]);
    expect(await due(130)).toEqual([]);
  });

  it('skip whoever booked at the last minute, and what was cancelled', async () => {
    await addMembers('a', 'b');
    const soon = await addSession(5, minutes(180));
    await book(db, soon, 'a', minutes(150));
    const off = await addSession(5, minutes(180));
    await book(db, off, 'b', NOW);
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(off).run();
    expect((await takeReminders(db, minutes(160))).size).toBe(0);
  });
});

describe('someone staff add', () => {
  const coach = { id: 'host', name: 'Casey' };

  it('hears about it, and when they’re taken off', async () => {
    await addMembers('host', 'a');
    await addPhone('a');
    const id = await addSession(1, minutes(180), 'host');
    await addAhead(db, id, 'a', NOW);
    const { app, emails, pushes } = setup();
    await tellAdded(app, id, 'a', coach);
    expect(pushes).toMatchObject([{ to: 'a', title: 'You’re in: Test' }]);
    expect(pushes[0]!.body).toContain('Casey added you.');
    expect(emails[0]).toMatchObject({ to: 'a@example.com' });
    expect(emails[0]!.text).toContain(`https://club.test/sessions/${id}`);
    await tellTakenOff(app, id, 'a', { by: coach, waiting: true });
    expect(pushes[1]!.body).toContain('Casey took you off. You’re back on the waitlist.');
    expect(emails[1]!.subject).toMatch(/^No longer booked: Test/);
  });

  it('hears nothing if they did it themselves, or without an email address', async () => {
    await addMembers('host');
    const id = await addSession(1, minutes(180));
    const { app, emails } = setup();
    await tellAdded(app, id, 'host', coach);
    const known = await addVisitor(db, id, { name: 'Kim', email: 'kim@example.com' });
    const unknown = await addVisitor(db, id, { name: 'Sam', email: null });
    for (const visitor of [known!, unknown!]) {
      await tellAdded(app, id, visitor.id, coach);
      await tellCancelled(app, id, [visitor.id]);
    }
    expect(emails.map(email => email.to)).toEqual(['kim@example.com', 'kim@example.com']);
  });
});

describe('reports', () => {
  it('take feedback only from people who were there, once it has started', async () => {
    await addMembers('host', 'a', 'b');
    await makeOwner('b');
    const id = await addSession(1, minutes(180), 'host');
    await book(db, id, 'a', NOW);
    await book(db, id, 'b', NOW);
    expect(await giveFeedback(db, id, 'a', 'Good', NOW)).toBe(false);
    expect(await giveFeedback(db, id, 'b', 'Good', minutes(200))).toBe(false);
    expect(await giveFeedback(db, id, 'a', 'Good', minutes(200))).toBe(true);
    expect(await giveFeedback(db, id, 'a', 'Good', minutes(60 * 24 * 9))).toBe(false);
    const { app, to } = setup();
    await tellFeedback(app, id, { id: 'a', name: 'Ana' }, 'Good');
    expect(to().email).toEqual(['host']);
  });

  it('send problems to the other owners, and thank whoever reported it once', async () => {
    await addMembers('a', 'b', 'c');
    await makeOwner('a');
    await makeOwner('b');
    await addPhone('c');
    await reportProblem(db, 'c', 'broken', 'Leaky faucet', NOW);
    const { app, to, pushes } = setup();
    await tellProblem(app, { id: 'a', name: 'A' }, 'Leaky faucet');
    expect(to().email).toEqual(['b']);
    const id = await db.prepare(`SELECT id FROM report`).first<number>('id');
    const fixed = await markFixed(db, id!, NOW);
    expect(fixed).toEqual({ memberId: 'c', text: 'Leaky faucet' });
    expect(await markFixed(db, id!, NOW)).toBeNull();
    await tellFixed(app, fixed!.memberId, fixed!.text);
    expect(pushes).toMatchObject([{ to: 'c', body: 'Thanks for telling us! You wrote: Leaky faucet' }]);
  });
});

describe('devices', () => {
  const device = (endpoint: string) => JSON.stringify({ endpoint, keys: { p256dh: 'p', auth: 'a' } });

  it('are accepted only at the browsers’ own push services', () => {
    expect(readDevice(device('https://fcm.googleapis.com/fcm/send/x'))).toBeDefined();
    expect(readDevice(device('https://web.push.apple.com/x'))).toBeDefined();
    for (const bad of [
      'https://example.com/x',
      'http://web.push.apple.com/x',
      'https://evilpush.apple.com.example.com/x',
      'https://notpush.apple.com/x',
      'https://web.push.apple.com:8443/x',
      'not a url',
    ])
      expect(readDevice(device(bad)), bad).toBeUndefined();
    expect(readDevice('{')).toBeUndefined();
    expect(readDevice(null)).toBeUndefined();
  });
});
