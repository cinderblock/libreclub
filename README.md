# LibreClub

An open-source, self-hosted app for clubs that run group sessions with limited spots: gyms, studios, climbing walls, makerspaces. Members see the schedule, book a spot, and join a waitlist when it's full. Staff run the schedule and the member list.

Each club runs its own copy, on its own Cloudflare account and domain, under its own name. There is no central server, and nobody else holds its data.

**Status:** early. Sign-in, the schedule, booking, waitlists, and member management work. There's a [public demo](https://demo.libreclub.tomsawyerlabs.com/), but no club runs on it yet.

## What it does

- **Sign-in without passwords:** passkeys, with emailed links for the first visit and for recovery. People join by being added by staff.
- **Schedule:** weekly series fill in the next four weeks. Times follow the club's clock across daylight saving changes.
- **Booking:** a spot can't be double-booked. When one opens, the person who has waited longest gets it. Close to the start, everyone waiting is told instead, and the first to tap takes it.
- **An app on phones:** members can add the site to their Home Screen, under the club's own name and icon.
- **Notifications:** off the waitlist, a spot opening, a cancellation and its reason, and reminders. Hosts hear when enough people have booked, and get feedback. Everyone picks push, email, both, or neither for each kind.
- **Problem reports:** a member reports a leaky faucet or missing towels, the owners hear about it, and the member hears when it's fixed.
- **Privacy:** members' names are hidden from other members unless they choose to share them.
- **Your club's look and words:** an owner sets the name, logo, and color in the app, and can call sessions "classes" and hosts "coaches". Any color works, because text adjusts to stay readable.

## Run it locally

Needs [Bun](https://bun.sh) and Node 26 or later.

```sh
bun install
cp packages/base/.dev.vars.example packages/base/.dev.vars   # then fill in BETTER_AUTH_SECRET
bun run --cwd packages/base db:migrate:local
bun run dev
```

Open http://localhost:5290 and sign in as `OWNER_EMAIL`. Emails aren't sent in development: the terminal shows the path of a file with each one. The server also listens on your network, but passkeys and notifications only work on `localhost` or over HTTPS.

### Demo mode

Set `"demo": true` in `CLUB` to let anyone look around as a member, a coach, or the owner without signing in. The sample data resets every night, and no email is sent. Demo mode refuses to reset a database that holds a real club. To try it locally, copy `.dev.vars.demo` over `.dev.vars` and use a new database.

The sample club is in `packages/base/demo`. Set `DEMO_DIR` to use another folder, which can also give the demo a public home page. `packages/base/e2e/site-demo` is an example.

## Checks

`bun run check` runs formatting, lint, types, unit tests, and a build. `bun run --cwd packages/base test:e2e` runs the browser tests (once: `bunx playwright install chromium-headless-shell`).

## How it fits together

- `packages/base/server`: the database schema, club settings, booking, scheduling, sign-in, email, and stored pictures. No UI.
- `packages/base/app`: the pages, with React Router and Mantine, rendered on the server.
- `packages/base/workers/app.ts`: the Cloudflare Worker that serves the pages and extends the schedule daily.

The project's homepage is a separate site, in its own repo.

The base knows nothing about gyms. Workouts, scores, and personal records will be a separate module on top of it.

## License

[AGPL-3.0](LICENSE)
