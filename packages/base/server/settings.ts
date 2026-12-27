import demoSite from '#demo';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { newClub, type Club, type ClubSettings, type Deployment } from './config';
import type { ImageStore } from './images';
import * as schema from './schema';
import { remakeHome } from './website';

type Db = DrizzleD1Database<typeof schema>;
type Pictures = Pick<Club, 'logo' | 'icon' | 'appIcon'>;

export async function loadClub(db: Db, { timeZone, demo }: Pick<Deployment, 'timeZone' | 'demo'>): Promise<Club> {
  // Fixed, because everyone would see a visitor's change, even on the sign-in page.
  if (demo) {
    const { club, logo = null, icon = null, appIcon = null } = demoSite;
    const { offerMinutes, cancelHours, showPast } = newClub;
    return { ...club, offerMinutes, cancelHours, showPast, timeZone, demo, logo, icon, appIcon };
  }
  const [row] = await db.select().from(schema.clubSettings);
  const pictures = { logo: null, icon: null, appIcon: null };
  const { name, color, words, offerMinutes, cancelHours, showPast, logo, icon, appIcon } = row ?? {
    ...newClub,
    ...pictures,
  };
  return { name, color, words, offerMinutes, cancelHours, showPast, logo, icon, appIcon, timeZone, demo };
}

async function save(db: Db, change: Partial<ClubSettings & Pictures>) {
  await db.batch([
    db
      .insert(schema.clubSettings)
      .values({ id: 1, ...newClub, ...change })
      .onConflictDoUpdate({ target: schema.clubSettings.id, set: change }),
    // The home page shows the club's name, logo, color, and words.
    db.update(schema.website).set(remakeHome),
  ]);
}

export const saveSettings = (db: Db, settings: ClubSettings) => save(db, settings);

const stored = ({ logo, icon, appIcon }: Pictures) => [logo, icon, appIcon].filter(key => key !== null);

/** Every logo gets new names, so browsers can keep a picture forever. */
export async function saveLogo(
  db: Db,
  images: ImageStore,
  old: Pictures,
  { logo, icon, appIcon }: Record<keyof Pictures, Uint8Array>,
) {
  const id = crypto.randomUUID();
  const keys = { logo: `logo-${id}.png`, icon: `icon-${id}.png`, appIcon: `app-icon-${id}.png` };
  await Promise.all([images.put(keys.logo, logo), images.put(keys.icon, icon), images.put(keys.appIcon, appIcon)]);
  await save(db, keys);
  await images.delete(stored(old));
}

export async function removeLogo(db: Db, images: ImageStore, old: Pictures) {
  await save(db, { logo: null, icon: null, appIcon: null });
  await images.delete(stored(old));
}
