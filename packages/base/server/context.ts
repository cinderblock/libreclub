import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import { createContext } from 'react-router';
import { createAuth, type Auth } from './auth';
import { parseClub, type Club } from './config';
import { CloudflareEmailSender, type EmailSender } from './email';
import * as schema from './schema';

export interface App {
  auth: Auth;
  club: Club;
  /** For ordinary queries. */
  db: DrizzleD1Database<typeof schema>;
  /** For booking and scheduling, which rely on single statements. */
  d1: D1Database;
  email: EmailSender;
  origin: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

export const appContext = createContext<App>();

export function createApp(env: Env, waitUntil: App['waitUntil'], origin: string): App {
  const club = parseClub(env.CLUB);
  const db = drizzle(env.DB, { schema });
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
    ownerEmail: env.OWNER_EMAIL,
    secret: env.BETTER_AUTH_SECRET,
    waitUntil,
  });
  return { auth, club, db, d1: env.DB, email, origin, waitUntil };
}
