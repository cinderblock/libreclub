import { appContext } from '../../server/context';
import type { Route } from './+types/image';

/** Open to everyone, because the sign-in page shows the logo. Only pictures in use can be fetched. */
export async function loader({ context, params }: Route.LoaderArgs) {
  const { club, images } = context.get(appContext);
  const inUse = [club.logo, club.icon, club.appIcon].includes(params.key);
  const picture = inUse ? await images?.get(params.key) : undefined;
  if (!picture) return new Response(null, { status: 404 });
  return new Response(picture, {
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
