import { eq } from 'drizzle-orm';
import { createContext, data, redirect, type RouterContextProvider } from 'react-router';
import { appContext } from './context';
import { member, type Role } from './schema';

export interface Viewer {
  id: string;
  name: string;
  email: string;
  role: Role;
  showOnLists: boolean;
}

export const viewerContext = createContext<Viewer>();

type Context = Readonly<RouterContextProvider>;

export const isStaff = (viewer: Viewer) => viewer.role !== 'member';

/** Loads who is signed in, or sends them to sign in. Returns the cookies that keep them signed in. */
export async function identify(context: Context, request: Request): Promise<string[]> {
  const { auth, db } = context.get(appContext);
  const { response, headers } = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
  if (!response) {
    const { pathname, search } = new URL(request.url);
    throw redirect(`/sign-in?${new URLSearchParams({ next: pathname + search })}`);
  }
  const { id, name, email } = response.user;
  const [row] = await db.select().from(member).where(eq(member.id, id));
  if (!row) throw data('This account is not a member.', { status: 403 });
  context.set(viewerContext, { id, name, email, role: row.role, showOnLists: row.showOnLists });
  return headers.getSetCookie();
}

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
