import type { CancelTerms } from './allowance';
import type { App } from './context';
import type { NoticeRule } from './notices';
import type { PackKind } from './packs';
import type { Viewer } from './viewer';

export interface ModuleLink {
  to: string;
  label: string;
}

/** See `CancelTerms`. */
export type Lock = Pick<CancelTerms, 'late' | 'cancelBy'> & { msLeft: number };

/** Something of the viewer's own that isn't a session, to show among them on the schedule. */
export interface ScheduleEntry {
  key: string;
  title: string;
  /** Such as who it's with. */
  detail: string;
  /** Where they stand, such as "Booked". */
  standing: string;
  /** False while someone still has to do something, such as confirm it. */
  settled: boolean;
  /** Until when they can cancel and get it back, if that ends before the start. */
  lock?: Lock | null;
  to: string;
  localDate: string;
  startsAt: number;
  endsAt: number;
}

/**
 * An optional part of the app, in its own package next to this one. Which ones a site has is chosen when it's
 * built (see `modules.ts`). A module's package has:
 *
 * - `index.ts`, whose default export is this object. It only ever runs on the server.
 * - `routes.ts`, whose default export is a list of routes for signed-in people.
 * - `migrations`, for its own tables. They may refer to the base's tables, never the other way around.
 */
export interface Module {
  /** Links in the main menu, for everyone. */
  menu: ModuleLink[];
  /** Links in the staff menu. */
  manageMenu: ModuleLink[];
  /** How many things need the viewer's attention, by address in the staff menu. */
  waiting?(app: App, viewer: Viewer): Promise<Record<string, number>>;
  /** What to show on a session's page. */
  sessionLinks(app: App, session: { localDate: string }): Promise<ModuleLink[]>;
  /** Buttons at the top of the schedule. */
  scheduleLinks?(app: App, viewer: Viewer): Promise<ModuleLink[]>;
  /** Links to the viewer's own things, on the page about them. */
  personalLinks?(app: App, viewer: Viewer): Promise<ModuleLink[]>;
  /** What the viewer has between two club-local dates, without the second. */
  scheduleEntries?(app: App, viewer: Viewer, from: string, until: string): Promise<ScheduleEntry[]>;
  /** SQL for whether a member has anything ahead. Both arguments are SQL. */
  comingUp?(member: string, now: string): string;
  /** What members can use packs for, besides sessions. */
  packs?: PackKind[];
  /** The kinds of notice it sends, with what each is called where people choose how to get them. */
  notices?: Record<string, NoticeRule & { label: string }>;
  /** How a demo's nightly reset clears and refills this module's tables. */
  demo: {
    /** Runs before the base's tables are emptied. */
    clear(db: D1Database): D1PreparedStatement[];
    /** Runs after the base's tables are filled. `visitor` is who a demo visitor looks around as. */
    fill(db: D1Database, about: { today: string; now: Date; timeZone: string; visitor: string }): D1PreparedStatement[];
  };
}
