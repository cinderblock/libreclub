import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { Club } from './config';
import { demoSignIn } from './demo';
import type { EmailSender } from './email';
import * as schema from './schema';

export interface AuthDeps {
  d1: D1Database;
  db: DrizzleD1Database<typeof schema>;
  club: Club;
  email: EmailSender;
  origin: string;
  passkeyDomain: string;
  ownerEmail: string;
  secret: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

const LINK_MINUTES = 15;

export function createAuth(deps: AuthDeps) {
  const { d1, db, club, email, origin, passkeyDomain, ownerEmail, secret, waitUntil } = deps;
  const normalize = (address: string) => address.trim().toLowerCase();

  /** People join by being added by staff. The one exception is the very first sign-in, by the owner. */
  async function isFirstOwner(address: string) {
    if (normalize(address) !== normalize(ownerEmail)) return false;
    const [anyone] = await db.select({ id: schema.member.id }).from(schema.member).limit(1);
    return !anyone;
  }

  async function sendLink(address: string, url: string) {
    const [known] = await db
      .select({ id: schema.authUser.id })
      .from(schema.authUser)
      .where(eq(schema.authUser.email, normalize(address)));
    if (!known && !(await isFirstOwner(address))) return;
    await email.send({
      to: address,
      subject: `Sign in to ${club.name}`,
      text: `Open this link to sign in to ${club.name}:\n\n${url}\n\nIt works once, for ${LINK_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
    });
  }

  return betterAuth({
    appName: club.name,
    baseURL: origin,
    secret,
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: {
        user: schema.authUser,
        session: schema.authSession,
        account: schema.authAccount,
        verification: schema.authVerification,
        passkey: schema.authPasskey,
        rateLimit: schema.authRateLimit,
      },
    }),
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    // Workers don't share memory between machines, so the limit has to be stored.
    rateLimit: { enabled: true, storage: 'database' },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    databaseHooks: {
      user: {
        create: {
          before: async user => {
            if (!(await isFirstOwner(user.email))) throw new APIError('FORBIDDEN', { message: 'Not a member' });
            return { data: { ...user, name: user.name || user.email.split('@')[0]! } };
          },
          after: async user => {
            await db.insert(schema.member).values({ id: user.id, role: 'owner' });
          },
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: LINK_MINUTES * 60,
        storeToken: 'hashed',
        // Runs after the response, so the reply doesn't reveal by its timing who is a member.
        sendMagicLink: async ({ email: address, url }) => {
          waitUntil(sendLink(address, url).catch(error => console.error('Sign-in email failed', error)));
        },
      }),
      passkey({ rpID: passkeyDomain, rpName: club.name, origin }),
      demoSignIn(d1, club),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
