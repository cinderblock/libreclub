import { createRequestHandler, RouterContextProvider } from 'react-router';
import { takeReminders } from '../server/booking';
import { parseDeployment } from '../server/config';
import { appContext, createApp } from '../server/context';
import { resetDemo } from '../server/demo';
import { tellReminder } from '../server/notify';
import { extendSchedule } from '../server/schedule';
import { serveHome } from '../server/website';
import crons from './crons.json';

const handle = createRequestHandler(() => import('virtual:react-router/server-build'), import.meta.env.MODE);

async function allowDemoRequest(request: Request, env: Env) {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const { success } = await env.DEMO_WRITES.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
  return success;
}

export default {
  async fetch(request, env, ctx) {
    let deployment = parseDeployment(env.CLUB);
    let origin = env.PUBLIC_ORIGIN;
    if (import.meta.env.DEV) {
      const url = new URL(request.url);
      origin = url.origin;
      deployment = { ...deployment, passkeyDomain: url.hostname };
    }
    const waitUntil = (promise: Promise<unknown>) => ctx.waitUntil(promise);
    const answer = async () => {
      const app = await createApp(env, deployment, waitUntil, origin);
      if (app.club.demo && !(await allowDemoRequest(request, env))) {
        return new Response('Too many changes at once. Wait a minute, then try again.', { status: 429 });
      }
      const context = new RouterContextProvider();
      context.set(appContext, app);
      return handle(request, context);
    };
    const home = request.method === 'GET' && new URL(request.url).pathname === '/';
    // A demo's is fixed. While developing, a saved page would hide changes to the code.
    return home && !deployment.demo && import.meta.env.MODE !== 'development'
      ? serveHome(env.DB, import.meta.env.BUILD_ID, answer, waitUntil)
      : answer();
  },
  async scheduled(event, env, ctx) {
    const deployment = parseDeployment(env.CLUB);
    if (event.cron === crons.reminders) {
      const app = await createApp(env, deployment, promise => ctx.waitUntil(promise), env.PUBLIC_ORIGIN);
      const due = await takeReminders(env.DB, new Date());
      await Promise.all(
        [...due].map(([session, people]) =>
          tellReminder(
            app,
            session,
            people.map(person => person.memberId),
          ),
        ),
      );
      return;
    }
    if (deployment.demo) return resetDemo(env.DB, deployment, new Date());
    const added = await extendSchedule(env.DB, deployment.timeZone, new Date());
    console.log(`Schedule extended by ${added} sessions`);
  },
} satisfies ExportedHandler<Env>;
