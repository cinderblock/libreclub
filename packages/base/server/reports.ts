import { z } from 'zod';
import { reportTopics, type ReportTopic } from './schema';

/** How long after a session people can still give feedback on it. */
export const FEEDBACK_DAYS = 7;

const words = z.string().trim().min(1, 'Write a few words first.').max(1000);

export const feedbackSchema = z.object({ text: words });
export const problemSchema = z.object({
  topic: z.enum(reportTopics, 'Pick what kind of problem it is.'),
  text: words,
});

/** Only from someone who had a spot, once it has started. Answers whether it was accepted. */
export async function giveFeedback(db: D1Database, sessionId: number, memberId: string, text: string, now: Date) {
  const { meta } = await db
    .prepare(
      `INSERT INTO report (member_id, session_id, text, created_at)
       SELECT b.member_id, s.id, ?3, ?4 FROM session s
       JOIN booking b ON b.session_id = s.id AND b.member_id = ?2 AND b.status = 'booked'
       WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at <= ?4 AND s.ends_at > ?4 - ?5 * 86400000`,
    )
    .bind(sessionId, memberId, text, now.getTime(), FEEDBACK_DAYS)
    .run();
  return meta.changes > 0;
}

export const reportProblem = (db: D1Database, memberId: string, topic: ReportTopic, text: string, now: Date) =>
  db
    .prepare(`INSERT INTO report (member_id, topic, text, created_at) VALUES (?, ?, ?, ?)`)
    .bind(memberId, topic, text, now.getTime())
    .run();

/** Answers only the first time, so whoever reported it is thanked once. */
export const markFixed = (db: D1Database, id: number, now: Date) =>
  db
    .prepare(
      `UPDATE report SET done_at = ?2 WHERE id = ?1 AND done_at IS NULL AND topic IS NOT NULL
       RETURNING member_id AS memberId, text`,
    )
    .bind(id, now.getTime())
    .first<{ memberId: string; text: string }>();
