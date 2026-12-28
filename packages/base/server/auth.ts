import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { emailOTP, magicLink } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { Club } from './config';
import { demoSignIn } from './demo';
import type { EmailSender } from './email';
import { realEmail } from './no-email';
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

  /** Writes only to people who can sign in. The caller answers the same either way. */
  async function sendSignIn(address: string, how: string) {
    const [known] = await db
      .select({ id: schema.authUser.id })
      .from(schema.authUser)
      .where(eq(schema.authUser.email, normalize(address)));
    if (!realEmail(normalize(address)) || (!known && !(await isFirstOwner(address)))) return;
    await email.send({
      to: address,
      subject: `Sign in to ${club.name}`,
      text: `${how}\n\nIt works once, for ${LINK_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
    });
  }

  // Runs after the response, so the reply doesn't reveal by its timing who is a member.
  const sendLater = (address: string, how: string) =>
    waitUntil(sendSignIn(address, how).catch(error => console.error('Sign-in email failed', error)));

  return betterAuth({
    appName: club.name,
    baseURL: origin,
    secret,
    telemetry: { enabled: false },
    // Come with the emailed codes, but there are no passwords here, and addresses are changed by staff.
    disabledPaths: [
      '/email-otp/check-verification-otp',
      '/email-otp/verify-email',
      '/email-otp/request-password-reset',
      '/email-otp/reset-password',
      '/forget-password/email-otp',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
    ],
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
        sendMagicLink: async ({ email: address, url }) =>
          sendLater(address, `Open this link to sign in to ${club.name}:\n\n${url}`),
      }),
      // For the installed app. An emailed link opens in the phone's browser, which the app can't share a sign-in with.
      emailOTP({
        expiresIn: LINK_MINUTES * 60,
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email: address, otp, type }) => {
          if (type === 'sign-in') sendLater(address, `Your code to sign in to ${club.name} is:\n\n${otp}`);
        },
      }),
      passkey({ rpID: passkeyDomain, rpName: club.name, origin }),
      demoSignIn(d1, club),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
