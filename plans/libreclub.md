# LibreClub

## Goal

An open-source, self-hostable app that lets a gym run its schedule, bookings, workouts, and records without paying for a hosted product. Built as a generic base for group sessions with limited spots, plus a gym module on top.

## Decisions already made

- Open source, AGPL-3.0. Hosted on Cloudflare, server-rendered, installable as a PWA.
- No passwords: passkeys, with emailed links.
- A generic base with the gym part as a module. Names: LibreClub for the base, "the gym module" for the rest.
- Every club hosts its own copy, on its own Cloudflare account and its own domain. There is no shared backend.
- `libreclub.tomsawyerlabs.com` is the project's homepage: what LibreClub is and how to set it up. It is not an app. It moves to a `.dev` or `.app` domain later.
- The demo app is `demo.libreclub.tomsawyerlabs.com`, separate from the homepage, so it can become `demo.` on the later domain.
- Demo visitors pick member, coach, or owner with no sign-in. Sample data resets every night, and email is off.
- This repo goes public when the homepage does, after a sweep of its whole history.
- Pushing to this repo needs no asking.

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
- [x] Demo mode: `"demo": true` in `CLUB` (`server/demo.ts`)
- [x] Homepage (in its own repo), reviewed by Gemini 4 Neon
- [x] Deploy the homepage and the demo (2026-12-25)
- [ ] Hosts can't book their own session, instant booking updates, and list animation (`plans/booking-feedback.md`)
- [ ] Setup and update guide for a club on its own Cloudflare account, tested on a clean account
- [ ] PWA: manifest, icons, offline page
- [ ] Web push, session reminders, and choosing which notifications to get
- [ ] Booking and cancellation cutoffs
- [ ] Editing a series, one-off sessions, attendance check-in
- [ ] Removing or pausing a member, plans tracked by staff, photo, emergency contact
- [ ] Gym module: daily workout, scores, personal records, leaderboards, import from other gym software
- [ ] Payments, behind a `PaymentProvider` interface
- [ ] CI, once the repo is public

### From the Gemini 4 Neon review (2026-12-21)

Everything it ranked "before the demo goes public" is done. Still open:

- [ ] Search or filter the member list, fix a wrong email address
- [ ] Ask the first owner for their name (it starts as the part of the email before the `@`)
- [ ] Sign-in links that email security scanners open first are used up before the member taps them. Ask for a tap on the page before using the link.
- [ ] Prompt members to add a passkey after they sign in with a link
- [ ] One demo visitor can end every class until the nightly reset. Watch whether it happens.
- [ ] Clearer focus ring on text fields, a skip link, larger tap targets for class titles, and the club's name on "Page not found"

## Findings

- `@cloudflare/vite-plugin` 2 ignores `wrangler.jsonc` and stops with "Found `wrangler.jsonc` but no `cloudflare.config.ts`". The `cf` CLI replaces Wrangler.
- `cf d1 migrations apply` accepts only a UUID ("Expected a D1 database ID"), even with `--local`, so the config gives local runs a fixed one.
- typescript-eslint doesn't support TypeScript 7 yet, so lint is Oxlint.
- `cf deploy --mode` fails ("`react-router build` does not currently support `--mode`"). Build with `bun run build:demo-site`, then `cf deploy --prebuilt`.
- Mantine's default colors fail contrast: white on teal is about 2.5:1. The theme uses shade 9 and a darker dimmed gray.
- Emailing anyone but verified addresses needs the Workers Paid plan.
- `deploy:demo-site` uses `--force` because the demo's first Worker version wasn't deployed from Git, and `--no-provision` so a deploy never makes its own database.

## Before a club's first deploy

These are the steps the setup guide has to cover.

1. Email sending set up for the domain that `EMAIL_FROM` uses.
2. `BETTER_AUTH_SECRET`, `OWNER_EMAIL`, `EMAIL_FROM`, `PUBLIC_ORIGIN`, and `CLUB` set on the Worker.
3. D1 created in `wnam`, and migrations applied before the Worker goes live.
4. The club's own domain attached. Passkeys are tied to it, so a club that changes its domain later has everyone add a new passkey.
