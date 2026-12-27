import { z } from 'zod';

/** What can't be changed from inside the app. Set as JSON in the `CLUB` variable. */
const deploymentSchema = z.strictObject({
  /** Fixed here because every session already scheduled depends on it. */
  timeZone: z.string().refine(zone => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone'),
  /**
   * The domain passkeys belong to: the site's own, or one above it. With `example.com`, passkeys made at
   * `app.example.com` keep working if the site moves to `example.com`. Changing it strands every passkey.
   */
  passkeyDomain: z.string().min(1),
  /** Opens the site to everyone, on sample data that is deleted and replaced every night. */
  demo: z.boolean().default(false),
});

export type Deployment = z.infer<typeof deploymentSchema>;

export function parseDeployment(json: string): Deployment {
  return deploymentSchema.parse(JSON.parse(json));
}

/** Browsers refuse passkeys for a domain the site isn't part of, so catch that before a member does. */
export function checkPasskeyDomain(domain: string, origin: string) {
  const { hostname } = new URL(origin);
  if (hostname !== domain && !hostname.endsWith(`.${domain}`)) {
    throw new Error(`passkeyDomain "${domain}" does not cover the site's address, ${origin}`);
  }
}

const line = (max: number, missing: string) =>
  z
    .string()
    .trim()
    .min(1, missing)
    .max(max)
    .regex(/^\P{Cc}*$/u);

const word = z.object({ one: line(30, 'Fill in every word.'), many: line(30, 'Fill in every word.') });

/** What an owner can change on the club settings page. */
export const settingsSchema = z.object({
  name: line(60, 'Enter the club’s name.'),
  color: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, 'Pick a color, or enter a hex code like #087f5b.'),
  /** What this club calls things. The code always says "session" and "host". */
  words: z.object({ session: word, host: word }),
  /** This close to the start, a free spot goes to whoever takes it first, not the next on the waitlist. */
  offerMinutes: z.coerce
    .number('Enter a number of minutes.')
    .int('Enter a whole number of minutes.')
    .min(0, 'Enter 0 minutes or more.')
    .max(1440, 'Enter 1440 minutes (a day) or less.'),
  /** Cancelling closer to the start than this still counts toward a member's weekly limit. */
  cancelHours: z.coerce
    .number('Enter a number of hours.')
    .int('Enter a whole number of hours.')
    .min(0, 'Enter 0 hours or more.')
    .max(168, 'Enter 168 hours (a week) or less.'),
  /** Whether members can look at earlier weeks of the schedule. Staff always can. */
  showPast: z.boolean(),
});

export type ClubSettings = z.infer<typeof settingsSchema>;

/** Until an owner fills in the settings page. */
export const newClub: ClubSettings = {
  name: 'LibreClub',
  color: '#364fc7',
  words: { session: { one: 'session', many: 'sessions' }, host: { one: 'host', many: 'hosts' } },
  offerMinutes: 60,
  cancelHours: 24,
  showPast: false,
};

export interface Club extends ClubSettings, Pick<Deployment, 'timeZone' | 'demo'> {
  /** Names of stored pictures, or a demo's own addresses, which start with a slash. */
  logo: string | null;
  /** The logo on a clear square, for browser tabs. */
  icon: string | null;
  /** The logo on a solid square, for phones' home screens. */
  appIcon: string | null;
}
