import { data } from 'react-router';
import { appContext } from '../../server/context';
import { readPhoto, savePhoto } from '../../server/photos';
import { requireOwner, signedIn } from '../../server/viewer';
import type { Route } from './+types/website-photo';

export const middleware: Route.MiddlewareFunction[] = [signedIn];

/** Stores a photo, and answers with its addresses. It's only on the website once that's saved with it. */
export async function action({ context, request }: Route.ActionArgs) {
  requireOwner(context);
  const { images } = context.get(appContext);
  if (!images) throw data('The demo can’t store photos.', { status: 403 });
  const sizes = await readPhoto((await request.formData()).getAll('photo'));
  if (!sizes) throw data('Bad request', { status: 400 });
  return Response.json(await savePhoto(images, sizes));
}
