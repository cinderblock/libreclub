import type { Club } from '../server/config';
import type { ReportTopic, Role } from '../server/schema';

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Keeps a person's name, or a time, on one line. */
export const unbroken = (text: string) => text.replaceAll(' ', '\u00a0');

/** Such as "24 hours" or "7 days". */
export const hoursLong = (hours: number) =>
  hours >= 48 && hours % 24 === 0 ? `${hours / 24} days` : `${hours} ${hours === 1 ? 'hour' : 'hours'}`;

/** Such as "3 h 20 min", for counting down. */
export function timeLeft(minutes: number) {
  if (minutes < 1) return unbroken('Under 1 min');
  const parts = [minutes >= 60 && `${Math.floor(minutes / 60)} h`, minutes % 60 > 0 && `${minutes % 60} min`];
  return unbroken(parts.filter(Boolean).join(' '));
}

export const reportTopicNames: Record<ReportTopic, string> = {
  broken: 'Broken or leaking',
  supplies: 'Out of something',
  cleaning: 'Needs cleaning',
  other: 'Something else',
};

/** What this club calls someone with this role. */
export const roleWord = (role: Role, words: Club['words']) => (role === 'staff' ? words.host.one : role);
