import { appContext } from '../../server/context';
import type { Route } from './+types/health';

export async function loader({ context }: Route.LoaderArgs) {
  await context.get(appContext).d1.prepare('SELECT 1').run();
  return Response.json({ ok: true });
}
