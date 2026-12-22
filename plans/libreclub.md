# LibreClub

## Goal

An open-source, self-hostable app that lets a gym run its schedule, bookings, workouts, and records without paying for a hosted product. Built as a generic base for group sessions with limited spots, plus a gym module on top.

## Decisions already made

- Open source, AGPL-3.0. Hosted on Cloudflare, server-rendered, installable as a PWA.
- No passwords: passkeys, with emailed links.
- A generic base with the gym part as a module. Names: LibreClub for the base, "the gym module" for the rest.
- First address: `libreclub.tomsawyerlabs.com`. A `.dev` or `.app` domain comes later.

## Architecture

- React Router 8 on one Worker, Mantine UI, Drizzle on D1, better-auth. One deployment and one database per club.
- Booking is a single SQL statement and D1 runs writes one at a time, so spots can't be double-booked. This replaced an earlier idea of a Durable Object per session, which would have been a second source of truth. A Durable Object is still the likely choice for a live leaderboard.
- A club's name, time zone, color, and words come from the `CLUB` variable.
- Email goes through the `EmailSender` interface, backed by Cloudflare Email Service.

### Modules (not built yet; design with the gym module)

- A module is a typed object that adds tables and migrations, routes, navigation, session and profile panels, notification types, privacy fields, and importers. Module tables may reference base tables, never the reverse.
- Modules are chosen at build time. No third-party plugins, runtime loading, or stable public API until a second real module exists.
- Out of scope for the base: one-on-one appointments, and room or equipment rental.

## Progress

- [x] Sign-in: passkeys, emailed links, first-owner setup, stored rate limit
- [x] Weekly series, four weeks of sessions, daily extension
- [x] Booking, waitlist with automatic promotion, capacity changes, cancelling a session or series
- [x] Members, roles, name privacy
- [x] Emails: sign-in, off the waitlist, session cancelled, series ended
- [ ] First deploy (needs approval; see below)
- [ ] PWA: manifest, icons, offline page
- [ ] Web push, session reminders, and choosing which notifications to get
- [ ] Booking and cancellation cutoffs
- [ ] Editing a series, one-off sessions, attendance check-in
- [ ] Removing or pausing a member, plans tracked by staff, photo, emergency contact
- [ ] Gym module: daily workout, scores, personal records, leaderboards, import from other gym software
- [ ] Payments, behind a `PaymentProvider` interface
- [ ] CI, once the repo is public

## Findings

- `@cloudflare/vite-plugin` 2 ignores `wrangler.jsonc` and stops with "Found `wrangler.jsonc` but no `cloudflare.config.ts`". The `cf` CLI replaces Wrangler.
- `cf d1 migrations apply` accepts only a UUID ("Expected a D1 database ID"), even with `--local`, so the config gives local runs a fixed one.
- typescript-eslint doesn't support TypeScript 7 yet, so lint is Oxlint.
- Emailing anyone but verified addresses needs the Workers Paid plan.

## Before the first deploy

1. Email sending set up for the domain that `EMAIL_FROM` uses.
2. `BETTER_AUTH_SECRET`, `OWNER_EMAIL`, `EMAIL_FROM`, `PUBLIC_ORIGIN`, and `CLUB` set on the Worker.
3. D1 created in `wnam`, and migrations applied before the Worker goes live.
4. The custom domain attached. Changing the domain later means everyone adds a new passkey, since passkeys are tied to the domain.
