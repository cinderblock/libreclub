# LibreClub

An open-source, self-hosted app for clubs that run group sessions with limited spots: gyms, studios, climbing walls, makerspaces. Members see the schedule, book a spot, and join a waitlist when it's full. Staff run the schedule and the member list.

Each club runs its own copy, on its own Cloudflare account and domain, under its own name. There is no central server, and nobody else holds its data.

**Status:** early. Sign-in, the schedule, booking, waitlists, member management, and workouts work. There's a [public demo](https://demo.libreclub.tomsawyerlabs.com/), but no club runs on it yet.

## What it does

- **Sign-in without passwords:** passkeys, with emailed links for the first visit and for recovery. People join by being added by staff.
- **Schedule:** weekly series fill in the next four weeks. Times follow the club's clock across daylight saving changes.
- **Booking:** a spot can't be double-booked. When one opens, the person who has waited longest gets it. Close to the start, everyone waiting is told instead, and the first to tap takes it.
- **Weekly limits and packs:** each member can have unlimited bookings, a weekly limit, or packs only, such as 10 classes to use within 90 days. Owners define the packs, staff give them out, and members always see what they have left. Cancelling before the cutoff, or within 15 minutes of booking, gives the booking back. The app takes no payments.
- **An app on phones:** members can add the site to their Home Screen, under the club's own name and icon.
- **Notifications:** off the waitlist, a spot opening, a cancellation and its reason, and reminders. Hosts hear when enough people have booked, and get feedback. Everyone picks push, email, both, or neither for each kind.
- **Check-in:** staff tap who came, right on the session's page, and add anyone who came without booking.
- **Adding people:** staff can also give anyone a spot ahead of time, even when it's full. A visitor who isn't a member needs only a name. Staff can take anyone off too, and put them back until it starts.
- **Insights for owners:** which days and times are full, which are quiet, how often people were left waiting or didn't come, and what to change about it.
- **Problem reports:** a member reports a leaky faucet or missing towels, the owners hear about it, and the member hears when it's fixed.
- **Privacy:** members' names are hidden from other members unless they choose to share them.
- **Your club's look and words:** an owner sets the name, logo, and color in the app, and can call sessions "classes" and hosts "coaches". Any color works, because text adjusts to stay readable.
- **A website, if you want one:** an owner fills in ready-made sections (about, prices, locations, and more), pastes in photos, sees the real page while typing, and publishes it. The next sessions show up by themselves. Or leave it off, and keep the site you have.

### For gyms

The gym module is optional, and built on top of everything above.

- **Daily workouts:** staff write each day in parts, as freely as they like, and choose what members log for each: weight, time, reps, rounds, distance, or nothing.
- **Cycles:** a workout can repeat on the same day of each week, for as many weeks as staff choose. Members see how they did in the weeks before.
- **Results that compare:** a max single and a top set of 5 are compared by estimated one-rep max. Running out of time ranks below finishing, and scaled below as written.
- **Personal records:** a history for every lift, run, or repeated workout, in pounds or kilograms.
- **Leaderboards:** each member chooses whether other members see their results. They start out private.

### Training

Also optional: members book time with a host, for one person or a few together.

- **Each host decides how they do it:** their hours and days off, how long it takes, how many can come, how far ahead to book, and whether they confirm each request or it's booked right away.
- **No wall of empty times:** the schedule shows a member only the training they have. Open times are on their own page.
- **Packs work here too:** offer packs like 5 one-on-ones, and optionally require one to book.
- **Nothing overlaps:** a host's own sessions and other training are left out of their open times.

### Assessments

Also optional: staff write down a member's weight, muscle, body fat, and visceral fat level every now and then, with a note.

- **Members see how they change** on a page of their own, linked from **Me**.
- **Private:** only the member, hosts, and owners see them.
- **From any scale:** staff type in the numbers it shows.
- **From an InBody 380:** staff or members scan the QR code on the printed sheet, or choose a photo of it. The numbers are read in the browser, and nothing goes to InBody.

## Set it up for your club

Follow [the setup guide](docs/setup.md). It needs a domain and a Cloudflare account, and no code.

## Run it locally

Needs [Bun](https://bun.sh) and Node 26 or later.

```sh
bun install
cp packages/base/.dev.vars.example packages/base/.dev.vars   # then fill in BETTER_AUTH_SECRET
bun run --cwd packages/base db:migrate:local
bun run dev
```

Open http://localhost:5290 and sign in as `OWNER_EMAIL`. Emails aren't sent in development: the terminal shows the path of a file with each one. To include the optional modules, set `MODULES=gym,training,assessments`, or only the ones you want, for both `db:migrate:local` and `dev`. The server also listens on your network, but passkeys and notifications only work on `localhost` or over HTTPS.

### Demo mode

Set `"demo": true` in `CLUB` to let anyone look around as a member, a coach, or the owner without signing in. The sample data resets every night, and no email is sent. Demo mode refuses to reset a database that holds a real club. To try it locally, copy `.dev.vars.demo` over `.dev.vars` and use a new database.

The sample club is in `packages/base/demo`. Set `DEMO_DIR` to use another folder, which can also give the demo a public home page (with `"website": true` in `deploy.json`, it's made once, by the build). `packages/base/e2e/site-demo` is an example.

## Checks

`bun run check` runs formatting, lint, types, unit tests, and a build. `bun run --cwd packages/base test:e2e` runs the browser tests (once: `bunx playwright install chromium-headless-shell`).

## How it fits together

- `packages/base/server`: the database schema, club settings, booking, scheduling, sign-in, email, and stored pictures. No UI.
- `packages/base/app`: the pages, with React Router and Mantine, rendered on the server.
- `packages/base/workers/app.ts`: the Cloudflare Worker that serves the pages, extends the schedule daily, and sends reminders.
- `packages/base/deploy.ts`: puts a club's own copy online, or updates it.
- `packages/gym`, `packages/training`, and `packages/assessments`: the optional modules, each with its own tables, pages, and tests.

The project's homepage is a separate site, in its own repo.

The base knows nothing about any of them. A module is a package next to it that adds tables, pages, menu links, and things on the schedule (`packages/base/server/module.ts`), and each site chooses its modules when it's built.

## License

[AGPL-3.0](LICENSE)
