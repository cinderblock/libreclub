import { appContext } from '../../server/context';
import { demoAuthPaths } from '../../server/demo';
import type { Route } from './+types/auth';

function handle({ context, request }: Route.LoaderArgs | Route.ActionArgs) {
  const { auth, club } = context.get(appContext);
  if (club.demo && !demoAuthPaths.includes(new URL(request.url).pathname)) return new Response(null, { status: 404 });
  return auth.handler(request);
}

export const loader = handle;
export const action = handle;
