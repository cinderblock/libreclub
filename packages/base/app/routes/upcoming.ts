import { appContext } from '../../server/context';
import { seedDemo } from '../../server/demo';
import { upcoming } from '../../server/schedule';
import { sessionTime } from '../../server/time';
import { unbroken } from '../words';
import type { Route } from './+types/upcoming';

export interface Day {
  day: string;
  sessions: { id: number; title: string; time: string; left: number }[];
}

/** The next few days, for the public home page. That page is made once, when the site is built. */
export async function loader({ context }: Route.LoaderArgs) {
  const { club, d1, website } = context.get(appContext);
  // Without a public home page, the schedule is for members.
  if (!website?.sections.some(section => section.kind === 'schedule')) throw new Response(null, { status: 404 });
  if (club.demo) await seedDemo(d1, club);
  const days: Day[] = [];
  for (const { id, title, startsAt, endsAt, left } of await upcoming(d1, new Date(), 3)) {
    const { day, start, end } = sessionTime(new Date(startsAt), new Date(endsAt), club.timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, sessions: [] });
    days.at(-1)!.sessions.push({ id, title, time: `${unbroken(start)} – ${unbroken(end)}`, left });
  }
  return Response.json(days, { headers: { 'cache-control': 'no-store' } });
}
