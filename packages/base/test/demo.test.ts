import demoSite from '#demo';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import { createAuth } from '../server/auth';
import type { Club } from '../server/config';
import { resetDemo } from '../server/demo';
import * as schema from '../server/schema';
import { addMembers, NOW } from './helpers';

const club = (demo: boolean): Club => ({
  ...demoSite.club,
  timeZone: 'America/Los_Angeles',
  demo,
  logo: null,
  icon: null,
  appIcon: null,
  offerMinutes: 60,
  cancelHours: 24,
  showPast: false,
});

const auth = (demo: boolean) =>
  createAuth({
    d1: env.DB,
    db: drizzle(env.DB, { schema }),
    club: club(demo),
    email: { send: async () => {} },
    origin: 'https://club.test',
    passkeyDomain: 'club.test',
    ownerEmail: 'owner@example.com',
    secret: 'test-secret-test-secret-test-secret',
    waitUntil: () => {},
  });

const signIn = (demo: boolean, role: 'member' | 'staff' | 'owner') =>
  auth(demo).api.signInDemo({ body: { role }, returnHeaders: true });

const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

describe('demo', () => {
  it('fills a believable club, with full sessions and waitlists but no overbooking', async () => {
    await resetDemo(env.DB, club(true), NOW);
    const { results } = await env.DB.prepare(
      `SELECT s.capacity, count(CASE WHEN b.status = 'booked' THEN 1 END) AS booked,
         count(CASE WHEN b.status = 'waitlisted' THEN 1 END) AS waiting
       FROM session s LEFT JOIN booking b ON b.session_id = s.id GROUP BY s.id`,
    ).all<{ capacity: number; booked: number; waiting: number }>();
    expect(results.length).toBeGreaterThan(50);
    expect(results.every(s => s.booked <= s.capacity)).toBe(true);
    expect(results.every(s => s.waiting === 0 || s.booked === s.capacity)).toBe(true);
    expect(results.some(s => s.waiting > 0)).toBe(true);
    expect(results.some(s => s.booked < s.capacity)).toBe(true);
  });

  it('clears what visitors did when it resets', async () => {
    await resetDemo(env.DB, club(true), NOW);
    const members = await count('member');
    await addMembers('visitor-made-this');
    await resetDemo(env.DB, club(true), NOW);
    expect(await count('member')).toBe(members);
  });

  it('gives the same sessions to two visitors who both find it empty', async () => {
    const ids = async () =>
      (await env.DB.prepare(`SELECT id, title, starts_at FROM session ORDER BY id`).all()).results;
    await Promise.all([resetDemo(env.DB, club(true), NOW), resetDemo(env.DB, club(true), NOW)]);
    const before = await ids();
    expect(before.length).toBeGreaterThan(50);
    await resetDemo(env.DB, club(true), NOW);
    expect(await ids()).toEqual(before);
  });

  it('refuses to touch a real club', async () => {
    await addMembers('real');
    await expect(resetDemo(env.DB, club(true), NOW)).rejects.toThrow('real club');
    await expect(signIn(true, 'owner')).rejects.toThrow('real club');
    await expect(resetDemo(env.DB, club(false), NOW)).rejects.toThrow('not a demo');
    expect(await count('member')).toBe(1);
  });

  it('signs visitors in, seeding on the first visit and repairing their role', async () => {
    const { headers } = await signIn(true, 'staff');
    expect(headers.get('set-cookie')).toContain('session_token');
    await env.DB.prepare(`UPDATE member SET role = 'member' WHERE id = 'demo-staff'`).run();
    await signIn(true, 'staff');
    expect(await env.DB.prepare(`SELECT role FROM member WHERE id = 'demo-staff'`).first('role')).toBe('staff');
  });

  it('does not exist outside demo mode, or over HTTP', async () => {
    await expect(signIn(false, 'owner')).rejects.toMatchObject({ status: 'NOT_FOUND' });
    const response = await auth(true).handler(
      new Request('https://club.test/api/auth/demo/sign-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://club.test' },
        body: JSON.stringify({ role: 'owner' }),
      }),
    );
    expect(response.status).toBe(404);
  });
});
