import demoSite from '#demo';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { newClub, type Club, type ClubSettings, type Deployment } from './config';
import type { ImageStore } from './images';
import * as schema from './schema';

type Db = DrizzleD1Database<typeof schema>;
type Pictures = Pick<Club, 'logo' | 'icon'>;

export async function loadClub(db: Db, { timeZone, demo }: Pick<Deployment, 'timeZone' | 'demo'>): Promise<Club> {
  // Fixed, because everyone would see a visitor's change, even on the sign-in page.
  if (demo) {
    const { club, logo = null, icon = null } = demoSite;
    return { ...club, timeZone, demo, logo, icon };
  }
  const [row] = await db.select().from(schema.clubSettings);
  const { name, color, words, logo, icon } = row ?? { ...newClub, logo: null, icon: null };
  return { name, color, words, logo, icon, timeZone, demo };
}

async function save(db: Db, change: Partial<ClubSettings & Pictures>) {
  await db
    .insert(schema.clubSettings)
    .values({ id: 1, ...newClub, ...change })
    .onConflictDoUpdate({ target: schema.clubSettings.id, set: change });
}

export const saveSettings = (db: Db, settings: ClubSettings) => save(db, settings);

const stored = ({ logo, icon }: Pictures) => [logo, icon].filter(key => key !== null);

/** Every logo gets new names, so browsers can keep a picture forever. */
export async function saveLogo(db: Db, images: ImageStore, old: Pictures, logo: Uint8Array, icon: Uint8Array) {
  const id = crypto.randomUUID();
  const keys = { logo: `logo-${id}.png`, icon: `icon-${id}.png` };
  await Promise.all([images.put(keys.logo, logo), images.put(keys.icon, icon)]);
  await save(db, keys);
  await images.delete(stored(old));
}

export async function removeLogo(db: Db, images: ImageStore, old: Pictures) {
  await save(db, { logo: null, icon: null });
  await images.delete(stored(old));
}
