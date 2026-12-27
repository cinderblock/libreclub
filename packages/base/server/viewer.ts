import { eq } from 'drizzle-orm';
import { createContext, data, redirect, type MiddlewareFunction, type RouterContextProvider } from 'react-router';
import { appContext } from './context';
import { member, type Role } from './schema';

export interface Viewer {
  id: string;
  name: string;
  email: string;
  role: Role;
  showOnLists: boolean;
  reminderMinutes: number;
  /** See `Allowance`. */
  weeklyLimit: number | null;
  weekStart: number;
  /** The last club-local date they can book. Null for no end. */
  paidThrough: string | null;
  /** This sign-in, which notifications on this device belong to. */
  authSessionId: string;
}

export const viewerContext = createContext<Viewer>();

type Context = Readonly<RouterContextProvider>;

export const isStaff = (viewer: Pick<Viewer, 'role'>) => viewer.role !== 'member';

/**
 * Loads who is signed in, or sends them to sign in. Returns the cookies that keep them signed in.
 * `page` is the router's own `url`, because `request.url` can be the address of a page's data instead.
 */
async function identify(context: Context, request: Request, page: URL): Promise<string[]> {
  const { auth, db } = context.get(appContext);
  const { response, headers } = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
  if (!response) {
    throw redirect(`/sign-in?${new URLSearchParams({ next: page.pathname + page.search })}`);
  }
  const { id, name, email } = response.user;
  const [row] = await db.select().from(member).where(eq(member.id, id));
  if (!row) throw data('This account is not a member.', { status: 403 });
  const { role, showOnLists, reminderMinutes, weeklyLimit, weekStart, paidThrough } = row;
  context.set(viewerContext, {
    id,
    name,
    email,
    role,
    showOnLists,
    reminderMinutes,
    weeklyLimit,
    weekStart,
    paidThrough,
    authSessionId: response.session.id,
  });
  return headers.getSetCookie();
}

/** For every page that needs someone signed in. */
export const signedIn: MiddlewareFunction<Response> = async ({ context, request, url }, next) => {
  const cookies = await identify(context, request, url);
  const response = await next();
  for (const cookie of cookies) response.headers.append('set-cookie', cookie);
  return response;
};

export function requireOwner(context: Context): Viewer {
  const viewer = context.get(viewerContext);
  if (viewer.role !== 'owner') throw data('Only an owner can do this.', { status: 403 });
  return viewer;
}

export function requireStaff(context: Context): Viewer {
  const viewer = context.get(viewerContext);
  if (!isStaff(viewer)) {
    const { host } = context.get(appContext).club.words;
    throw data(`Only ${host.many} and owners can do this.`, { status: 403 });
  }
  return viewer;
}
