import type { Club } from '../server/config';
import type { Role } from '../server/schema';

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Keeps a person's name, or a time, on one line. */
export const unbroken = (text: string) => text.replaceAll(' ', '\u00a0');

/** What this club calls someone with this role. */
export const roleWord = (role: Role, words: Club['words']) => (role === 'staff' ? words.host.one : role);
