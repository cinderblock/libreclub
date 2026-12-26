import { data } from 'react-router';
import { appContext } from '../../server/context';
import { addDevice, readDevice, removeDevices } from '../../server/devices';
import { viewerContext } from '../../server/viewer';
import type { Route } from './+types/device';

/** Where a browser signs itself up for notifications, or stops them. */
export async function action({ context, request }: Route.ActionArgs) {
  const { club, d1, push, waitUntil } = context.get(appContext);
  const { authSessionId } = context.get(viewerContext);
  if (!push) throw data('The demo has no notifications.', { status: 403 });
  const form = await request.formData();

  switch (form.get('intent')) {
    case 'add': {
      const device = readDevice(form.get('subscription'));
      if (!device) throw data('Bad request', { status: 400 });
      await addDevice(d1, device, authSessionId);
      if (form.has('first')) {
        const hello = { title: 'Notifications are on', body: `You’ll hear from ${club.name} here.`, path: '/me' };
        waitUntil(push.send(device, hello).catch(error => console.error('Notice failed', error)));
      }
      return Response.json({ ok: true });
    }
    case 'remove':
      await removeDevices(d1, authSessionId);
      return Response.json({ ok: true });
    default:
      throw data('Bad request', { status: 400 });
  }
}
