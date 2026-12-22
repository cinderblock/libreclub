import { z } from 'zod';

const word = z.object({ one: z.string().min(1), many: z.string().min(1) });

/** What makes a deployment one particular club. Set as JSON in the `CLUB` variable. */
const clubSchema = z.object({
  name: z.string().min(1),
  timeZone: z.string().refine(zone => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone'),
  /** A Mantine color name. */
  color: z.enum([
    'red',
    'pink',
    'grape',
    'violet',
    'indigo',
    'blue',
    'cyan',
    'teal',
    'green',
    'lime',
    'yellow',
    'orange',
  ]),
  /** What this club calls things. The code always says "session" and "host". Lowercase. */
  words: z.object({ session: word, host: word }),
  /** Opens the site to everyone, on sample data that is deleted and replaced every night. */
  demo: z.boolean().default(false),
});

export type Club = z.infer<typeof clubSchema>;

export function parseClub(json: string): Club {
  return clubSchema.parse(JSON.parse(json));
}
