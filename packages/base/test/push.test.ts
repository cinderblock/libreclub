import { env } from 'cloudflare:workers';
import { createECDH, randomBytes } from 'node:crypto';
import * as ece from 'http_ece';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebPushSender } from '../server/push';

afterEach(() => vi.restoreAllMocks());

/** A browser's side of the encryption, to prove a real one could read what's sent. */
function browser() {
  const keys = createECDH('prime256v1');
  keys.generateKeys();
  const auth = randomBytes(16);
  return {
    device: {
      endpoint: 'https://web.push.apple.com/x',
      p256dh: keys.getPublicKey('base64url'),
      auth: auth.toString('base64url'),
    },
    read: (body: BodyInit) =>
      JSON.parse(
        ece
          .decrypt(Buffer.from(body as Uint8Array), { version: 'aes128gcm', privateKey: keys, authSecret: auth })
          .toString(),
      ) as unknown,
  };
}

const answerWith = (status: number) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status }));

const message = { title: 'You’re in: Noon', body: 'A spot opened up.', path: '/sessions/1' };

describe('push', () => {
  it('sends something only that browser can read, signed by the club', async () => {
    const fetch = answerWith(201);
    const { device, read } = browser();
    const sender = new WebPushSender(env.DB, 'https://club.test');
    expect(await sender.send(device, message)).toBe('sent');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(device.endpoint);
    expect(read(init!.body!)).toEqual(message);
    const headers = new Headers(init!.headers);
    expect(headers.get('authorization')).toContain(`k=${await sender.publicKey()}`);
    const token = /t=([^,]+)/.exec(headers.get('authorization')!)![1]!;
    expect(JSON.parse(atob(token.split('.')[1]!))).toMatchObject({
      aud: 'https://web.push.apple.com',
      sub: 'https://club.test',
    });
  });

  it('shortens long text to fit', async () => {
    const fetch = answerWith(201);
    const { device, read } = browser();
    await new WebPushSender(env.DB, 'https://club.test').send(device, { ...message, body: '😀'.repeat(900) });
    const { body } = read(fetch.mock.calls[0]![1]!.body!) as { body: string };
    expect(body.length).toBeLessThanOrEqual(300);
    expect(body.isWellFormed()).toBe(true);
  });

  it('says when a device is gone, and fails on anything else', async () => {
    const { device } = browser();
    const sender = new WebPushSender(env.DB, 'https://club.test');
    answerWith(410);
    expect(await sender.send(device, message)).toBe('gone');
    answerWith(500);
    await expect(sender.send(device, message)).rejects.toThrow('500');
  });

  it('keeps one pair of keys, even when two are made at once', async () => {
    const sender = () => new WebPushSender(env.DB, 'https://club.test').publicKey();
    const [first, second] = await Promise.all([sender(), sender()]);
    expect(first).toBe(second);
    expect(await sender()).toBe(first);
  });
});
