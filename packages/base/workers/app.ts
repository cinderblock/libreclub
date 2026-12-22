import { createRequestHandler, RouterContextProvider } from 'react-router';
import { parseClub } from '../server/config';
import { appContext, createApp } from '../server/context';
import { resetDemo } from '../server/demo';
import { extendSchedule } from '../server/schedule';

const handle = createRequestHandler(() => import('virtual:react-router/server-build'), import.meta.env.MODE);

export default {
  async fetch(request, env, ctx) {
    const origin = import.meta.env.DEV ? new URL(request.url).origin : env.PUBLIC_ORIGIN;
    const context = new RouterContextProvider();
    context.set(
      appContext,
      createApp(env, promise => ctx.waitUntil(promise), origin),
    );
    return handle(request, context);
  },
  async scheduled(_event, env) {
    const club = parseClub(env.CLUB);
    if (club.demo) return resetDemo(env.DB, club, new Date());
    const added = await extendSchedule(env.DB, club.timeZone, new Date());
    console.log(`Schedule extended by ${added} sessions`);
  },
} satisfies ExportedHandler<Env>;
