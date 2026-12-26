import * as webpush from 'web-push';

export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** What the service worker (`public/sw.js`) shows. */
export interface PushMessage {
  title: string;
  body: string;
  /** Opened by a tap. */
  path: string;
}

export interface PushSender {
  /** What browsers need to sign up. */
  publicKey(): Promise<string>;
  /** Answers `gone` when the device no longer wants notifications, so it can be forgotten. */
  send(device: PushDevice, message: PushMessage): Promise<'sent' | 'gone'>;
}

/** The browsers' own push services. Without this list, a device could make the server send requests anywhere. */
const services = ['fcm.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'];

export function isPushService(endpoint: string) {
  const url = URL.parse(endpoint);
  return (
    url?.protocol === 'https:' &&
    url.port === '' &&
    services.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
  );
}

const DAY_SECONDS = 86_400;
/** The push services take about 4 KB, and phones show only the first few lines. */
const MAX_BODY = 300;

interface Keys {
  publicKey: string;
  privateKey: string;
}

/** Made on first use, so a club has nothing to set up. Two first uses at once agree on whichever was stored. */
async function loadKeys(db: D1Database): Promise<Keys> {
  const stored = db.prepare(`SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys`);
  const found = await stored.first<Keys>();
  if (found) return found;
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  const [, kept] = await db.batch<Keys>([
    db
      .prepare(`INSERT INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?) ON CONFLICT DO NOTHING`)
      .bind(publicKey, privateKey),
    stored,
  ]);
  return kept!.results[0]!;
}

export class WebPushSender implements PushSender {
  private keys?: Promise<Keys>;

  constructor(
    private readonly db: D1Database,
    /** Tells the push services whose notifications these are. */
    private readonly origin: string,
  ) {}

  private load() {
    return (this.keys ??= loadKeys(this.db));
  }

  async publicKey() {
    return (await this.load()).publicKey;
  }

  async send({ endpoint, p256dh, auth }: PushDevice, message: PushMessage) {
    if (!isPushService(endpoint)) return 'gone';
    const { body: full } = message;
    // Never ends in half an emoji.
    const body = full.length > MAX_BODY ? `${full.slice(0, MAX_BODY - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : full;
    const request = webpush.generateRequestDetails(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify({ ...message, body }),
      { vapidDetails: { subject: this.origin, ...(await this.load()) }, TTL: DAY_SECONDS, urgency: 'high' },
    );
    const response = await fetch(endpoint, {
      method: request.method,
      headers: request.headers as Record<string, string>,
      body: new Uint8Array(request.body!),
    });
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return 'gone';
    if (!response.ok) throw new Error(`The push service answered ${response.status}`);
    return 'sent';
  }
}
