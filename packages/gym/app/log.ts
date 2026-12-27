/** The server's side of these pages. */
import type { App } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import type { Viewer } from '@libreclub/base/server/viewer';
import { data } from 'react-router';
import { z } from 'zod';
import { readId } from '../server/plan';
import { logResult, removeResult, type Logged, type Target } from '../server/results';
import { readPerformance } from '../server/read';
import { measures } from '../server/scoring';

/** The date in the address, or today if it's missing or nonsense. */
export const dateFrom = (url: URL, today: string) => z.iso.date().safeParse(url.searchParams.get('date')).data ?? today;

export interface LogAnswer {
  problem?: string;
  logged?: Logged;
}

const extras = z.object({
  measure: z.enum(measures),
  scaled: z.literal('on').optional(),
  note: z.string().trim().max(500).default(''),
});

const answer = (body: LogAnswer, status = 200) => data(body, { status });

export async function saveResult({ club, d1 }: App, viewer: Viewer, form: FormData, target: Target) {
  const fields = Object.fromEntries(form);
  const { success, data: extra } = extras.safeParse(fields);
  if (!success) throw data('Bad request', { status: 400 });
  const { done, problem } = readPerformance(extra.measure, fields);
  if (!done) return answer({ problem }, 400);
  const unit = done.measure === 'load' ? (fields.unit === 'kg' ? 'kg' : 'lb') : undefined;
  const entry = { done, scaled: Boolean(extra.scaled), note: extra.note };
  const logged = await logResult(d1, viewer.id, target, entry, clubToday(club.timeZone, new Date()), unit);
  if (!logged) return answer({ problem: 'This can’t be logged here anymore. Reload the page and try again.' }, 409);
  return answer({ logged });
}

export async function deleteResult({ d1 }: App, viewer: Viewer, form: FormData) {
  const id = readId(form.get('id'));
  if (!id) throw data('Bad request', { status: 400 });
  await removeResult(d1, viewer.id, id);
  return answer({});
}
