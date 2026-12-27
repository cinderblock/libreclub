/** What people hear about training they give or get. */
import type { Module } from '../../base/server/module';
import { send, type Sender } from '../../base/server/notify';
import { sessionTime } from '../../base/server/time';

export const trainingNotices = {
  training: { for: 'member', email: true, label: 'My training is confirmed, declined, or cancelled' },
  'training-given': { for: 'staff', email: true, label: 'Someone books, asks for, or cancels training with me' },
} as const satisfies Module['notices'];

export type News = 'asked' | 'booked' | 'accepted' | 'declined' | 'cancelled';

/** Tells the other person about training. `by` is who did it. */
export async function tellTraining(app: Sender, id: number, news: News, by: string) {
  const row = await app.d1
    .prepare(
      `SELECT b.coach_id AS coachId, b.member_id AS memberId, b.starts_at AS startsAt, b.ends_at AS endsAt, b.note,
         b.people, c.name AS coach, m.name AS member
       FROM training_booking b JOIN auth_user c ON c.id = b.coach_id JOIN auth_user m ON m.id = b.member_id
       WHERE b.id = ?`,
    )
    .bind(id)
    .first<{
      coachId: string;
      memberId: string;
      startsAt: number;
      endsAt: number;
      note: string;
      people: number;
      coach: string;
      member: string;
    }>();
  if (!row) throw new Error(`No training ${id}`);
  const { day, start } = sessionTime(new Date(row.startsAt), new Date(row.endsAt), app.club.timeZone);
  const when = `${day} at ${start}`;
  const toCoach = by === row.memberId;
  const other = toCoach ? row.member : row.coach;
  const title = {
    asked: `${other} asks for training`,
    booked: `${other} booked training`,
    accepted: `You’re in: training with ${other}`,
    declined: `${other} can’t do training then`,
    cancelled: `Cancelled: training with ${other}`,
  }[news];
  const extra = [
    row.people > 1 && (news === 'asked' || news === 'booked') && `${row.people} people.`,
    row.note && (news === 'asked' || news === 'booked') && `They wrote: ${row.note}`,
    news === 'declined' && 'Try another time.',
  ].filter(Boolean);
  const path = toCoach ? '/manage/training' : '/training';
  const kind = toCoach ? 'training-given' : 'training';
  await send(app, [toCoach ? row.coachId : row.memberId], {
    kind,
    emailed: trainingNotices[kind].email,
    title,
    body: [`${when}.`, ...extra].join(' '),
    path,
    email: {
      subject: `${title.replaceAll('’', "'")}, ${when}`,
      text: [
        `${title.replaceAll('’', "'")}, ${when}, at ${app.club.name}.`,
        ...extra,
        `${news === 'asked' ? 'Answer here' : 'See it here'}:\n${app.origin}${path}`,
      ].join('\n\n'),
    },
  });
}
