import demoSite from '#demo';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import { createContext } from 'react-router';
import { createAuth, type Auth } from './auth';
import { checkPasskeyDomain, type Club, type Deployment } from './config';
import { CloudflareEmailSender, type EmailSender } from './email';
import { R2ImageStore, type ImageStore } from './images';
import { WebPushSender, type PushSender } from './push';
import * as schema from './schema';
import { loadClub } from './settings';
import type { Demo, Website } from './site';
import { loadWebsite } from './website';

export interface App {
  auth: Auth;
  club: Club;
  /** For ordinary queries. */
  db: DrizzleD1Database<typeof schema>;
  /** For booking and scheduling, which rely on single statements. */
  d1: D1Database;
  email: EmailSender;
  /** Missing in a demo, where strangers could use it to publish pictures. */
  images?: ImageStore;
  origin: string;
  /** Missing in a demo, where strangers share accounts and would get each other's notifications. */
  push?: PushSender;
  /** The public home page. Missing while a club's website is off. */
  website?: Website;
  unofficial?: Demo['unofficial'];
  waitUntil: (promise: Promise<unknown>) => void;
}

export const appContext = createContext<App>();

export async function createApp(
  env: Env,
  deployment: Deployment,
  waitUntil: App['waitUntil'],
  origin: string,
): Promise<App> {
  checkPasskeyDomain(deployment.passkeyDomain, origin);
  const db = drizzle(env.DB, { schema });
  const [club, website] = await Promise.all([
    loadClub(db, deployment),
    deployment.demo ? demoSite.website : loadWebsite(db),
  ]);
  // A demo never sends email, or strangers could use it to write to anyone.
  const email: EmailSender = club.demo
    ? { send: async () => {} }
    : new CloudflareEmailSender(env.EMAIL, { name: club.name, email: env.EMAIL_FROM });
  const auth = createAuth({
    d1: env.DB,
    db,
    club,
    email,
    origin,
    passkeyDomain: deployment.passkeyDomain,
    ownerEmail: env.OWNER_EMAIL,
    secret: env.BETTER_AUTH_SECRET,
    waitUntil,
  });
  if (!club.demo && !env.MEDIA) throw new Error('The MEDIA bucket is missing');
  const images = club.demo || !env.MEDIA ? undefined : new R2ImageStore(env.MEDIA);
  const { unofficial }: Partial<Demo> = club.demo ? demoSite : {};
  const push = club.demo ? undefined : new WebPushSender(env.DB, origin);
  return { auth, club, db, d1: env.DB, email, images, origin, push, website, unofficial, waitUntil };
}
