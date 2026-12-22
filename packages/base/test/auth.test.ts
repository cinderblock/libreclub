import { env } from 'cloudflare:workers';
import { getAuthTables } from 'better-auth/db';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import { createAuth } from '../server/auth';
import type { OutgoingEmail } from '../server/email';
import * as schema from '../server/schema';
import { addMembers } from './helpers';

const origin = 'https://club.test';

function setup() {
  const sent: OutgoingEmail[] = [];
  const pending: Promise<unknown>[] = [];
  const auth = createAuth({
    d1: env.DB,
    db: drizzle(env.DB, { schema }),
    club: {
      name: 'Test Club',
      timeZone: 'UTC',
      color: 'blue',
      words: { session: { one: 'class', many: 'classes' }, host: { one: 'coach', many: 'coaches' } },
      demo: false,
    },
    email: { send: async email => void sent.push(email) },
    origin,
    ownerEmail: 'Owner@example.com',
    secret: 'test-secret-test-secret-test-secret',
    waitUntil: promise => void pending.push(promise),
  });
  const ask = async (email: string) => {
    const response = await auth.handler(
      new Request(`${origin}/api/auth/sign-in/magic-link`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'cf-connecting-ip': '192.0.2.1' },
        body: JSON.stringify({ email, callbackURL: '/' }),
      }),
    );
    await Promise.all(pending);
    return response;
  };
  const open = (email: OutgoingEmail) =>
    auth.handler(new Request(/https:\S+/.exec(email.text)![0], { headers: { 'cf-connecting-ip': '192.0.2.1' } }));
  return { auth, sent, ask, open };
}

describe('sign-in', () => {
  it('has every column better-auth needs', () => {
    const { auth } = setup();
    const ours: Record<string, object> = {
      user: schema.authUser,
      session: schema.authSession,
      account: schema.authAccount,
      verification: schema.authVerification,
      passkey: schema.authPasskey,
      rateLimit: schema.authRateLimit,
    };
    for (const [name, table] of Object.entries(getAuthTables(auth.options))) {
      expect(ours, name).toHaveProperty(name);
      expect(Object.keys(ours[name]!), name).toEqual(expect.arrayContaining(Object.keys(table.fields)));
    }
  });

  it('makes the first sign-in with the owner address the owner', async () => {
    const { sent, ask, open } = setup();
    expect((await ask('owner@example.com')).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect((await open(sent[0]!)).headers.get('set-cookie')).toContain('session_token');
    expect(await env.DB.prepare(`SELECT role FROM member`).all()).toMatchObject({ results: [{ role: 'owner' }] });
  });

  it('sends nothing to a stranger, but answers the same', async () => {
    const { sent, ask } = setup();
    const stranger = await ask('stranger@example.com');
    const owner = await ask('owner@example.com');
    expect(stranger.status).toBe(owner.status);
    expect(await stranger.text()).toBe(await owner.text());
    expect(sent.map(email => email.to)).toEqual(['owner@example.com']);
  });

  it('will not make an owner once the club has members', async () => {
    await addMembers('a');
    const { sent, ask } = setup();
    await ask('owner@example.com');
    expect(sent).toHaveLength(0);
  });

  it('signs in a member staff added, and the link works once', async () => {
    await addMembers('a');
    const { sent, ask, open } = setup();
    await ask('a@example.com');
    expect((await open(sent[0]!)).headers.get('set-cookie')).toContain('session_token');
    expect((await open(sent[0]!)).headers.get('set-cookie') ?? '').not.toContain('session_token');
  });
});
