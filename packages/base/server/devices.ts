import { z } from 'zod';
import { isPushService, type PushDevice } from './push';

/** What a browser's `PushSubscription` looks like as JSON. */
const subscription = z.object({
  endpoint: z.string().max(2000).refine(isPushService),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export function readDevice(json: unknown): PushDevice | undefined {
  if (typeof json !== 'string') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  const parsed = subscription.safeParse(value);
  return parsed.success ? { endpoint: parsed.data.endpoint, ...parsed.data.keys } : undefined;
}

/** Belongs to whoever is signed in on that device now, even if someone else was before. */
export const addDevice = (db: D1Database, { endpoint, p256dh, auth }: PushDevice, authSessionId: string) =>
  db
    .prepare(
      `INSERT INTO push_device (endpoint, p256dh, auth, auth_session_id) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, auth_session_id = ?4`,
    )
    .bind(endpoint, p256dh, auth, authSessionId)
    .run();

/** Only this sign-in's own devices, so nobody can turn off someone else's. */
export const removeDevices = (db: D1Database, authSessionId: string) =>
  db.prepare(`DELETE FROM push_device WHERE auth_session_id = ?`).bind(authSessionId).run();
