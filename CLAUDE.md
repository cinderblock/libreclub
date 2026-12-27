# LibreClub

- Plan: `plans/libreclub.md`. This repo will be public: no pricing, competitor, customer, or sales content here, no names of private repos, and nothing about how our own sites are run. Commit messages count too.
- Push to `master` without asking (Cameron, 2026-12-21). Going public, and anything on Cloudflare, still gets its own yes.
- `session` always means a scheduled session. Sign-in tables are prefixed `auth_`.
- The base (`packages/base`) must never import or mention a module such as the gym, except to say which ones the demo and its tests include. Lint enforces the import part. UI text uses the club's words (`useClub().words`), never "class" or "coach".
- Booking and scheduling writes are single statements or one `batch`. Never read, decide in code, then write.
- D1 allows 100 bound parameters per statement: pass lists as one JSON parameter with `json_each`.
- Change `server/schema.ts`, then run `bun run db:generate` in `packages/base`. Never edit an applied migration.
- A module's tables have their own `migrations` folder and list of applied ones. Generate them with `bun run db:generate` in the module's package. Module code the browser gets must not import zod or anything else only the server needs.
- Keep `docs/setup.md` true: a club follows it word for word.
- Cloudflare config is `cloudflare.config.ts` with the `cf` CLI, not Wrangler.
- Checks run on the build host: `rbuild -- 'bun install --frozen-lockfile && cp packages/base/.dev.vars.e2e packages/base/.dev.vars && bun run check && bun run --cwd packages/base test:e2e'`
