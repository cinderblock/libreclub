import type { App } from './context';

export interface ModuleLink {
  to: string;
  label: string;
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
  /** What to show on a session's page. */
  sessionLinks(app: App, session: { localDate: string }): Promise<ModuleLink[]>;
  /** How a demo's nightly reset clears and refills this module's tables. */
  demo: {
    /** Runs before the base's tables are emptied. */
    clear(db: D1Database): D1PreparedStatement[];
    /** Runs after the base's tables are filled. `visitor` is who a demo visitor looks around as. */
    fill(db: D1Database, about: { today: string; now: Date; visitor: string }): D1PreparedStatement[];
  };
}
