import { appContext } from '../../server/context';
import { appIconUrl } from '../club-name';
import type { Route } from './+types/manifest';

/** What makes the site installable as an app, under the club's own name and icon. */
export function loader({ context }: Route.LoaderArgs) {
  const { club } = context.get(appContext);
  const src = appIconUrl(club.appIcon);
  return Response.json(
    {
      id: '/',
      name: club.name,
      short_name: club.name,
      start_url: '/schedule',
      scope: '/',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: club.color,
      icons: [
        { src, sizes: '512x512', type: 'image/png', purpose: 'any' },
        // The logo stays inside the middle that every phone's icon shape keeps.
        { src, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } },
  );
}
