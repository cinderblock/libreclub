import { appContext } from '../../server/context';
import { typeOf } from '../../server/images';
import { photoKey } from '../../server/photos';
import type { Route } from './+types/image';

/**
 * Open to everyone, because the sign-in page shows the logo. A logo can be fetched only while it's in use, and a photo
 * by anyone who knows its name, which can't be guessed.
 */
export async function loader({ context, params }: Route.LoaderArgs) {
  const { club, images } = context.get(appContext);
  const inUse = photoKey.test(params.key) || [club.logo, club.icon, club.appIcon].includes(params.key);
  const picture = inUse ? await images?.get(params.key) : undefined;
  if (!picture) return new Response(null, { status: 404 });
  return new Response(picture, {
    headers: {
      'content-type': typeOf(params.key),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
