import { createRequestHandler, RouterContextProvider } from 'react-router';
import { parseClub } from '../server/config';
import { appContext, createApp } from '../server/context';
import { resetDemo } from '../server/demo';
import { extendSchedule } from '../server/schedule';

const handle = createRequestHandler(() => import('virtual:react-router/server-build'), import.meta.env.MODE);

async function allowDemoRequest(request: Request, env: Env) {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const { success } = await env.DEMO_WRITES.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
  return success;
}

export default {
  async fetch(request, env, ctx) {
    const origin = import.meta.env.DEV ? new URL(request.url).origin : env.PUBLIC_ORIGIN;
    const app = createApp(env, promise => ctx.waitUntil(promise), origin);
    if (app.club.demo && !(await allowDemoRequest(request, env))) {
      return new Response('Too many changes at once. Wait a minute, then try again.', { status: 429 });
    }
    const context = new RouterContextProvider();
    context.set(appContext, app);
    return handle(request, context);
  },
  async scheduled(_event, env) {
    const club = parseClub(env.CLUB);
    if (club.demo) return resetDemo(env.DB, club, new Date());
    const added = await extendSchedule(env.DB, club.timeZone, new Date());
    console.log(`Schedule extended by ${added} sessions`);
  },
} satisfies ExportedHandler<Env>;
