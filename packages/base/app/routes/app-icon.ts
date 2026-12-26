import { redirect } from 'react-router';
import { appContext } from '../../server/context';
import { appIconUrl } from '../club-name';
import type { Route } from './+types/app-icon';

/** One address that always leads to the club's current icon, for the service worker, which knows nothing else. */
export function loader({ context }: Route.LoaderArgs) {
  return redirect(appIconUrl(context.get(appContext).club.appIcon));
}
