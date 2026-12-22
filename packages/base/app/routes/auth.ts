import { appContext } from '../../server/context';
import type { Route } from './+types/auth';

export const loader = ({ context, request }: Route.LoaderArgs) => context.get(appContext).auth.handler(request);
export const action = ({ context, request }: Route.ActionArgs) => context.get(appContext).auth.handler(request);
