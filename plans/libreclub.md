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
- This repo is public. Its whole history was swept for private content on 2026-12-26, and nothing turned up.
- Pushing to this repo needs no asking.
- LibreClub works both beside a club's existing website and as the whole website (2026-12-25). See "Club website".

## Architecture

- React Router 8 on one Worker, Mantine UI, Drizzle on D1, better-auth. One deployment and one database per club.
- Booking is a single SQL statement and D1 runs writes one at a time, so spots can't be double-booked. This replaced an earlier idea of a Durable Object per session, which would have been a second source of truth. A Durable Object is still the likely choice for a live leaderboard.
- An owner sets the club's name, logo, color, and words in the app (`/manage/club`). They live in the one-row `club_settings` table. The `CLUB` variable holds only what can't change from inside: time zone, passkey domain, and demo mode.
- Pictures go through the `ImageStore` interface, backed by R2 in the club's own account. The browser shrinks any picture before uploading: a logo to small PNGs, a website photo to JPEGs. The server accepts nothing else. A logo can be fetched only while it's in use, and a photo by anyone who knows its name, which can't be guessed.
- The demo's club settings are fixed, and it has no bucket, so strangers can't publish names or pictures on it.
- Email goes through the `EmailSender` interface, backed by Cloudflare Email Service. Push goes through `PushSender`, backed by the browsers' own push services with no company in between.
- In the last hour before a session (owners can change how long), nobody is moved off the waitlist without asking. Everyone waiting is told, and the first to tap gets the spot.

### Modules

- A module is a package next to the base: a typed object (`server/module.ts`), a list of routes, and its own migrations. It adds tables, pages, menu links, links on a session's page, buttons and the viewer's own items on the schedule, kinds of notice, and demo data. Module tables may reference base tables, never the reverse. Importers can be added to the type when a module needs them.
- Modules are chosen at build time: `MODULES`, or `modules` in a demo's `deploy.json`. The build turns the import `#modules` into that list. Each module keeps its own list of applied migrations, so a club can add one at any time. No third-party plugins, runtime loading, or stable public API until a second real module exists.
- Out of scope for the base: one-on-one appointments (the training module has those), and room or equipment rental.

## Club website

One setting, the website, on or off:

- **Off:** the club keeps its own site and LibreClub runs at an address such as `app.club.example`. `/` goes to the schedule.
- **On:** LibreClub is the whole site. `/` is a public home page with sign-in in the header.

The schedule lives at `/schedule` either way, so switching breaks no links to it. Name, logo, colors, and photos are shared.

Pages are made of ready-made sections that owners choose, reorder, and fill in: cover photo, text, photo gallery, hosts, live schedule, prices, hours and map, contact. It is not a free-form page builder. A club that wants a fully custom design keeps its own site.

Passkeys belong to `passkeyDomain`, which can be the domain above the site's own. A club that sets it to `club.example` can move from `app.club.example` to `club.example` without anyone adding a new passkey.

1. [x] Club settings page, picture storage, passkey domain
2. [ ] Website switch, public home page, and sections
   - [x] The home page and its sections (`app/routes/home.tsx`, types in `server/site.ts`), shown when a site has a `website`. The schedule moved to `/schedule`.
   - [x] The editor, `/manage/website`: owners fill in, add, remove, and reorder sections, watch the real page as a preview, and publish it or turn it off. See "Website editor".
   - [x] Photos: the cover, beside text, and the photo gallery (2026-12-28). See "Website editor".
3. [ ] Extra pages from the same sections
4. [ ] Schedule that other sites can embed

### Website editor

- **Photos go where you put them** (Cameron, 2026-12-28: "should basically just be able to paste a picture where you want it"). Paste, drop, or choose one. It goes to the section under the pointer, or else the open one, in the editor or in the preview. Selecting a section in the preview opens it. A **Paste** button is there for phones, which have no paste key.
- **The browser makes the sizes** (`app/photo-file.ts`, up to 1920 pixels, JPEG because Safari can't make WebP). The server stores them (`server/photos.ts`), and a website can have only photos stored that way. Each save deletes photos over a week old that neither the draft nor the public page has.
- **A demo stores nothing.** Its photos stay in the visitor's own browser until the page closes.
- **A draft and a published copy** live in the one-row `website` table. Two owners can't overwrite each other: a save says which version it started from.
- **A draft can have blanks. A published page can't.** The starting page only says what's certainly true, and the preview fills blanks with examples that never get published.
- **The cover always comes first,** because it holds the page's main heading.
- **The preview is the real page** in a frame, at a phone's or a computer's width. The editor sends it each change, and nothing is saved.
- **Each finished page is saved in the database** on the first visit after a change (`serveHome` in `server/website.ts`), so later visits skip starting most of the app. Publishing, changing the club's settings, and deploying new code each have it made again.
- **In a demo** everything can be tried, and nothing saved, so strangers can't put anything on a public page.
- **Left out for now:** extra pages, custom fonts and layouts, and a blog.

## Gym module

Cameron's request (2026-12-26): workouts, scores, and personal records, "open ended but still comparable" between things like a max deadlift and a top set. In `packages/gym`.

- **An exercise is anything worth comparing over time:** a lift, a run, or a whole workout people repeat. What counts (weight, time, reps, rounds, distance) is fixed when it's added.
- **A day has parts, written freely.** Each part logs to an exercise, is ranked for just that day, or logs nothing.
- **Every result gets one number, where higher is better** (`server/scoring.ts`). Sets compare by estimated one-rep max (Epley). Reps past 12 don't raise it, because long sets say little about a max.
- **Results are private until the member shares them.** Staff always see them, and the page says so.
- **Once someone has logged a result, what counts can't change,** and the part or exercise can't be removed.
- **Cycles** (Cameron, 2026-12-27: each day of the week keeps its workout for six weeks, then all get new ones). Adding a part asks for how many weeks in a row. That makes one part per week with the same `gym_part.cycle`, so results stay with their own day. The next part starts out with the weeks the cycle has left. Editing or removing covers the later weeks too, unless staff uncheck it, and never the earlier ones. Members see "Week 3 of 6" and what they did in the weeks before.
- **Not built:** importing from other gym software, a live leaderboard, charts, percentages of a max, and copying a cycle to start the next one.

## Weekly limits

Cameron's request (2026-12-26): members often get a number of sessions a week, and each member's week starts on its own day. Show clearly how many are left, where a week starts and ends, and when each session's cutoff is, and animate the count when a booking takes one or gives it back.

- **Staff set both on the Members page:** `member.weekly_limit` (empty for no limit) and `member.week_start`.
- **What's left is never stored.** `server/allowance.ts` counts it from the bookings, so changing a limit or start day needs no repair.
- **One cutoff per club,** `club_settings.cancel_hours`, 24 by default. Cancelling later asks first, and marks the booking `counts`. A session the club cancels never counts.
- **15 minutes to take a booking back** (Cameron, 2026-12-28: "there should be at least some sort of grace for unbooking always"). However close the session is, giving up a spot within 15 minutes of getting it never counts (`server/grace.ts`), for training too, where it starts when the host confirms. It's the same at every club, not a setting. Cancelling and booking again doesn't undo a late cancellation.
- **A booking counts down on its last day before it locks** (Cameron, 2026-12-28): once the last moment to cancel is under 24 hours away, it says how long is left, on the schedule, the session, Me, and Training. The same goes for the 15 minutes after booking.
- **Coming back after a late cancel is free,** because each session counts once.
- **Waiting doesn't count until it turns into a spot.** The waitlist passes over anyone who has used up that week. Whoever is moved up after the cutoff can still cancel for free (`free_cancel`), because nobody asked them.
- **Limits apply only to new bookings.** Lowering one never removes a booking.
- **Paid through** (Cameron, 2026-12-27): staff can give a member a last day they can book (`member.paid_through`, empty for no end). It's checked in the same SQL as the limit (`hasRoom`), so the waitlist also passes them over. Spots they already have stay, and the date moves only when staff change it: the app takes no payments.
- **Not built:** a different cutoff for one weekly session, named plans, and carrying unused sessions over.

## Packs

Cameron's request (2026-12-27): each gym sets its own rules, or sells packs for different kinds of booking, one-on-one or group. His yes: 2026-12-28.

- **An owner makes the packs** the club offers (`/manage/packs`): a name, what it's for, how many, and how many days it's good for. **Staff give them** to members on the Members page, and can change how many or the last day. A pack nobody used any of can be removed.
- **A pack keeps its own copy** of the name and number, so changing what's offered never changes what someone has.
- **The app takes no payments** and shows no prices. Staff take payment as they do now.
- **Kinds:** the base has sessions, and a module adds its own (`packs` in `server/module.ts`). Training does.
- **What's left is never stored.** Each booking says which pack it came from (`pack_id`), and `server/packs.ts` counts them. So a cancellation in time, or by the club, gives it back by itself.
- **A member's membership covers any number, a few each week, or nothing** (`weekly_limit` empty, a number, or 0). A booking comes from their week if that covers it, then from the pack that ends first. After the day they're paid through, only packs count.
- **The button says "Book (pack)"**, with its own icon in the calendar, when it would use one, so nobody uses one up without knowing.
- **The same cutoff as weekly limits.** A late cancellation or a no-show still counts. Coming back to the same session takes nothing more.
- **A place on the waitlist costs nothing** until it turns into a spot. The waitlist passes over anyone whose pack is empty by then.
- **Training:** a request holds one from the pack until the host answers. If the host cancels, the member always gets it back. One booking takes one, however many people come. An owner can say that members need a pack for it (`pack_rule`). Otherwise it's used if they have one.
- **A session cancelled from a full week frees the week, not the pack** that paid for another one that week.
- **`ON DELETE SET NULL` is written into the migrations by hand,** because drizzle-kit leaves it out when it adds a column.
- **Not built:** packs for only some weekly sessions, starting the days at the first visit, sharing a pack, telling a member it's running out, and a report of what was given.

## Schedule views

Cameron's request (2026-12-26): the schedule should look like an endless weekly calendar, at least on desktop, with a couple of views and the choice saved in the browser.

- **Three views, one page:** a calendar with seven days side by side, a compact one, and a list. In the calendar, each start time of the week has its own row, so 9 AM is never beside noon (Cameron, 2026-12-27). Compact closes the gaps. `schedule.module.css` turns one into the other, so there's nothing to load when switching. Below 72em it's always the list.
- **The choice is a cookie** (`schedule-view`), so the server sends the right view at once.
- **Every row starts on Monday,** and a member's own week is a bar over the days it covers, with how many they have left (Cameron, 2026-12-26). It goes on in the next row, like a long event in a calendar. The list is still divided by the member's own weeks. Rows used to start where the member's week did, so the demo's calendar started on a different day every night.
- **Where the bars stop, a dashed one says why** (Cameron, 2026-12-27). Either booking isn't open yet, or it's after the day the member is paid through.
- **A weekday that never has anything is a narrow strip** (Cameron, 2026-12-27). `closedWeekdays` finds it from the series and the sessions, so there's no setting to keep. A button widens it, and the browser remembers. The strip stays so that the dates still run on.
- **Scrolling adds weeks,** by changing `?weeks=` in the address. Going back returns to the same place. It stops at a year, or when no series goes on.
- **Past the four weeks that can be booked,** sessions come from the series (`planned` in `server/schedule.ts`) and say when booking opens. They aren't in the database yet.
- **Earlier weeks** (Cameron, 2026-12-27): staff press "Earlier weeks" for four more at a time (`?back=`), up to a year, and see how many had booked. Members can't, unless an owner turns it on in the club settings (`show_past`). Without looking back, days gone by show only in the calendar, and only for this week.
- **Not built:** a view with a scale of hours, and jumping to a date.

## Insights

Cameron's request (2026-12-27): help an owner decide about staffing and scheduling, with popular, overbooked, and underbooked days, and do it better than other products.

- **Owners only,** under Manage. It compares coaches, so coaches don't see it.
- **It starts with what to do.** "Worth a look" names the weekly sessions that are full with people left waiting, mostly empty, or short of their minimum, and the nearest time that day with room. Then days, times, weeks, hosts, and every weekly session.
- **Rules** (`server/insights.ts`): at least 3 times in the period. Too full means sold out half the time or more, with at least one person left waiting on average. Quiet means under 40% booked. Short means under the minimum a third of the time or more. "Near" is within 3 hours.
- **Whole weeks up to yesterday,** so each weekday counts equally often. The weeks before are shown only if the club had a schedule all along.
- **It counts bookings, not visits,** and the page says so. No-shows appear once staff check people in (see "Check-in").
- **`booking.gave_up_spot`** tells a cancelled spot from someone leaving the waitlist. Cancellations from before it existed aren't counted as late.
- **Blue shades, not the club's color,** because a pale color would leave no difference between full and empty.
- **Not built:** members who stopped coming, and a weekly email.

## Check-in

Cameron's yes (2026-12-27): coaches tap who showed up, which makes no-shows known.

- **On the session's page, for staff,** the list of who booked becomes a list to tap, from 30 minutes before the start and with no end, so a mistake can be fixed later. The schedule links to it while it's on, and for two hours after if nobody was checked in by then.
- **No-shows count only when someone kept track:** at least one person checked in, or staff pressed "Nobody came" (`keptTrack` in `server/attendance.ts`). A forgotten check-in isn't a room full of no-shows.
- **People who came without booking** (Cameron: "build it", 2026-12-27): staff pick them from a list under the others (`addWalkIn`, `booking.walk_in`). It works when it's full, and when their week or paid-through date would have stopped them: they're already there, so staff decide, and a line tells staff which it was. It counts toward their week. Unchecking them takes the spot away again, or puts them back on the waitlist. They never count as expected, so they don't hide no-shows.
- **Whoever is checked in can't cancel** (Cameron, 2026-12-28), not even within the 15 minutes after booking. Once staff uncheck them, they can again until it starts.
- **Staff add people ahead** (Cameron: "yes, build both", and "beyond the default class limit", 2026-12-28), on the session's page until check-in opens (`addAhead` in `server/booking.ts`, `booking.added`). It works when it's full or past the person's own limit, like at check-in. They're told, and can cancel by the usual rules, or at any time if it was already past the cutoff when they were added.
- **Staff take off anyone** (Cameron, 2026-12-28: "keep a reversable special spot maybe until the class starts"), until they're checked in or it starts (`takeOff`, `booking.taken_off_at`). They're told, and it never counts against them. The waitlist gets the spot right away. Staff see who was taken off, with **Put back**, which works even when it's full again (`putBack`). **Undo** (Cameron: "don't forget undo buttons") takes back the last add, take-off, or put-back. Someone whom staff had moved up from the waitlist past the limit goes back to waiting instead.
- **Visitors** (same request): staff type a name, and an email address if they know it, ahead or at check-in. A visitor is a member with no membership (`member.visitor`, packs only), so all of booking works the same, but they can't book by themselves. Without an address they get a made-up one that's never shown or written to (`server/no-email.ts`), because sign-in needs one. An address that's already someone's adds that person. **Members** lists visitors last, where staff can add an email address, or a membership, which makes them a member. **Remove visitor** (Cameron's yes, 2026-12-28) takes them off every list and erases their name, email address, and sign-ins for good, but keeps the row (`member.removed`), so past sessions still count them. It's refused while they have anything ahead, in a module too (`comingUp` in `server/module.ts`).
- **Not built:** members checking themselves in, and anything that happens to a no-show.

## Training module

Cameron's request (2026-12-27): regular sessions and individual training happen side by side, but a wall of empty training spots makes no sense. In `packages/training`.

- **Each host decides** (Cameron: "up to coach"): whether they offer it, for how long, how many can come together, whether they confirm each request or it's booked right away, how far ahead, their weekly hours, and days off.
- **The schedule shows only what the viewer has,** as giver or receiver, plus a "Book training" button. Open times are on `/training`, after picking a host.
- **Open times** come from the hours, in steps of the host's own length, as far as the schedule is filled in. Taken times, sessions they host, and days off are left out.
- **A request holds the time** until the host answers. One that nobody answers before it starts goes away.
- **One statement decides** (`ask` in `server/training.ts`), so two people can't get the same time.
- **Weekly limits and paid-through dates don't apply to training,** because it's usually paid for separately. Packs do (see "Packs"). Either side can cancel until it starts, and the cutoff only matters for a pack. The schedule and the member's own list count down to it, like for sessions.
- **Requests waiting for an answer** are counted in the menu, next to open reports.
- **Owners see everyone's** under Manage. Only the host answers or changes their own.
- **Not built:** repeating training every week, staff booking for a member, training in the insights, and a warning when a new weekly session lands on booked training.

## Assessments module

Cameron's request (2026-12-27): assessments that hosts manage, linked to the scale that measures weight, muscle, and so on, over many sessions. In `packages/assessments`.

- **Staff type in the numbers, or scan them** (weight, muscle, body fat, visceral fat level, all optional) and a note. The member sees both on `/assessments`, linked from **Me**.
- **Only the member and staff see them.** The form asks staff to leave out medical details.
- **Changes have no color,** because up or down isn't good or bad for everyone.
- **Members and staff scan the QR code on an InBody 380 sheet** (built 2026-12-27), with the camera or a photo. `server/inbody.ts` reads it in the browser: only the date, time, and our four measures are saved, and nothing goes to InBody. The code is a link whose `IBData` holds the results in kilograms, at fixed positions InBody doesn't document. They were worked out from one sheet.
  - **A wrong layout is refused, not guessed at:** the parts of the weight have to add up, and body fat and muscle have to match their share of it. Visceral fat level is the area (`IBData` 360 to 363, in tenths of a square centimeter) divided by ten and rounded down, which nothing cross-checks. A second sheet would confirm that.
  - **One sheet is saved once per member,** whoever scans it (`assessment.scan`). Members can remove the ones they added, but can't type numbers in.
  - **A demo says not to save real numbers,** because everyone looking around shares the sample member.
- **Other ways to get results from the scale, not built:**
  - **For older results: import a file.** The scale exports Excel to a USB drive ([manual](https://inbodycanada.ca/wp-content/uploads/2024/03/InBody380_User_Manual_EN_B_240111.pdf)), and LookinBody Web exports Excel a year at a time ([steps](https://lbwebfaq.inbodyusa.com/support/solutions/articles/69000815297-export-data-as-excel-from-lookinbody-web)). The column names aren't documented, so this waits for a real export. Find columns by name, not position, and skip results already imported.
  - **Automatic, later: InBody's web API.** A webhook says there's a new result, then we ask the API for it, with an account name and key ([guide](https://apiusa.lookinbody.com/Home/Document)). The club needs a LookinBody Web account, a paid API subscription, and InBody's approval ([setup](https://lbwebfaq.inbodyusa.com/support/solutions/articles/69000848771-lb-web-integration-api-key-setup)). InBody only answers registered IP addresses, and Workers have no fixed one, so those calls would need a small server with a fixed address.
  - **Matching people:** the scale knows them by a member number or a mobile number, whichever the club chose. We keep neither, so for a file or the API, staff would match each ID to a member once. A scan doesn't need it, and shows the end of the ID to check.
  - Exports and printouts are health data: never commit a real one, and make up the numbers in tests.
- **Not built:** goals, a movement checklist, reminders for the next one, and booking an assessment as training.

## Load speed

- **Photos:** import a website photo with `?w=480;800;1200&format=avif;webp;jpg&as=picture`, and the build makes every size and format. `app/photo.tsx` lets the browser choose.
- **Caching:** `public/_headers` lets browsers keep everything in `/assets` for a year. Those names change with the content.
- **Home page:** made once, by the build, and served as a file without starting the Worker (`"website": true` in a demo's `deploy.json`). Only the coming sessions are fetched, from `/upcoming`. This works because a demo's name, logo, and words are fixed in the code. A club's page is saved in its database instead: see "Website editor".
- **Styles:** `mantine-styles.ts` leaves out the styles of Mantine components no page uses. It reads the imports, so there's no list to keep. Only builds do this; the dev server has them all.

## Progress

- [x] Sign-in: passkeys, emailed links, first-owner setup, stored rate limit
- [x] Weekly series, four weeks of sessions, daily extension
- [x] Booking, waitlist with automatic promotion, capacity changes, cancelling a session or series
- [x] Members, roles, name privacy
- [x] Emails: sign-in, off the waitlist, session cancelled, series ended
- [x] Demo mode: `"demo": true` in `CLUB` (`server/demo.ts`)
- [x] Homepage (in its own repo), reviewed by Gemini 4 Neon
- [x] Deploy the homepage and the demo (2026-12-25)
- [x] Hosts can't book their own session, instant booking updates, and list animation (`plans/booking-feedback.md`)
- [x] Setup and update guide (`docs/setup.md`) and a deploy command for clubs (`packages/base/deploy.ts`)
- [ ] Follow the guide on a clean Cloudflare account. So far only `bun run deploy --dry-run` has run.
- [ ] Try notifications on a real iPhone: install, permission, and a push
- [x] Gemini 4 Neon review of notifications, workouts, and the setup guide. Not taken: rounding converted weights to one decimal, because it would show some typed weights wrong, such as 133.25 lb.
- [x] Club settings: name, logo, color, and words
- [ ] Club website (see above)
- [ ] Show the logo in emails, which are plain text today
- [x] Phone app: manifest, icon from the club's logo, offline page, and sign-in by emailed code (2026-12-26)
- [x] Notifications by push and email, with a choice for each kind (`server/notices.ts`), reminders, minimum sign-ups, cancellation reasons, feedback, and problem reports (2026-12-26)
- [x] Weekly limits and the cancellation cutoff (see "Weekly limits")
- [ ] A cutoff for booking
- [x] Check-in and no-shows
- [x] Gemini 4 Neon review of check-in, paid-through dates, and training (2026-12-27). Not taken: saving the "Members can book training with me" switch right away. A line under the hours says when booking is off instead.
- [x] Checking in people who didn't book, workout cycles, and the assessments module (2026-12-27)
- [x] Gemini 4 Neon review of those three (2026-12-27). Not taken: converting numbers already typed when staff switch units. The labels show the unit instead.
- [x] Scan the QR code on an InBody 380 sheet, with a Gemini 4 Neon review whose suggestions were all taken (2026-12-27)
- [ ] Check a second InBody 380 sheet, for visceral fat level
- [x] Staff add members and visitors ahead, past the last spot too (2026-12-28)
- [x] Staff take off anyone and put them back, removing visitors, website photos, and training's countdown on the schedule (2026-12-28). Gemini 4 Neon review: nearly all taken, such as asking before taking someone off, because others hear about it right away.
- [x] **Undo** next to what staff just did to someone's spot, lists that change before the server answers, and booking that stops waiting after 20 seconds (2026-12-28). An earlier note here said booking buttons could get stuck. About 50 rounds of quick booking and cancelling never showed one, and each failure that was traced had another cause: two browser tests shared a demo member and a session, so the button was rightly disabled by the weekly limit, or led to the waitlist because the session had just filled up. They now run one after the other.
- [x] Open pages stay current (Cameron: "yes, build the auto reload", 2026-12-28): `app/stay-current.ts` asks `/version` when someone comes back after 30 seconds or more, and every 5 minutes while they look at the page. Same build: the page's data loads again. Newer build: the page reloads, but only on coming back, at most once for each version, and never while a change is being saved or after they've typed or opened something. Then the next link does it.
- [x] A page whose own scripts fail to load reloads by itself, up to three times (`app/retry-scripts.ts`, 2026-12-28). Seen live: for some seconds after a deploy, the new page's files can still answer 404, and then none of its buttons work.
- [x] Packs, such as 10 group sessions or 5 of training (see "Packs", 2026-12-28)
- [x] Gemini 4 Neon review of packs (2026-12-28). Not taken: saying "used" instead of "still counts" after a late cancellation, because weekly limits say it too.
- [ ] Editing a series, one-off sessions
- [ ] Removing or pausing a member, plans tracked by staff, photo, emergency contact
- [x] Gym module: daily workout, scores, personal records, leaderboards (see "Gym module")
- [x] Training module: members book time with a host (see "Training module")
- [ ] Import from other gym software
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

## Other demos

`DEMO_DIR` replaces `packages/base/demo` with another folder: `index.ts` (name, color, words, logo, class times, website) and `deploy.json` (Worker, database, address).

## Findings

- iPhones allow notifications only from an app on the Home Screen, and that app can't share a sign-in with Safari. An emailed link opens in Safari, so the installed app asks for a code instead.
- Push keys are made on first use and stored in the database, so a club has nothing to set up.
- A page that loads more by itself must not reload the layouts around it: if one of those fails offline, React Router replaces the whole page with an error. They use `shouldRevalidateAround`.
- Demo visitors share accounts, so the demo has no real push. Its button shows an example made on the phone itself.
- On Windows, Vite takes a full path in `import()` for the name of a package ("Cannot find module 'C:/...'"), so `app/routes.ts` uses a `file://` URL.
- Two dev servers sharing one Vite cache can hang each other, so each test server has its own (`CACHE_NAME`).
- A library first needed by a page's browser code makes the dev server reload in the middle of a click. That was zod, which only the server needs: first in the gym's pages, then in the Insights page, through one helper from `server/insights.ts`. A test then fails at random with "navigated to" in its log, and the server's log says `optimized: zod`.
- `cloudflare.config.ts` and the Worker can't import the same file: the dev server then fails with "Failed to load url /workers/crons.ts ... Does the file exist?". Both read `workers/crons.json` instead.
- Headless Chromium always says `Notification.permission` is `denied`, even with permission granted, so the browser tests replace it.

- A club with two locations has nowhere to say which one a session is at. The base has no locations yet.
- React Router's `request.url` can be the address of a page's data (`/sessions/3.data`). Use the `url` argument for anything a person is sent back to.
- Two first visitors could both fill an empty demo and renumber each other's sessions. Filling it is now one batch with fixed ids.
- `@cloudflare/vite-plugin` 2 ignores `wrangler.jsonc` and stops with "Found `wrangler.jsonc` but no `cloudflare.config.ts`". The `cf` CLI replaces Wrangler.
- `cf d1 migrations apply` accepts only a UUID ("Expected a D1 database ID"), even with `--local`, so the config gives local runs a fixed one.
- typescript-eslint doesn't support TypeScript 7 yet, so lint is Oxlint.
- `cf deploy --mode` fails ("`react-router build` does not currently support `--mode`"). Build with `bun run build:demo-site`, then `cf deploy --prebuilt`.
- Mantine's default colors fail contrast: white on teal is about 2.5:1. The theme uses shade 9 and a darker dimmed gray.
- Emailing anyone but verified addresses needs the Workers Paid plan.
- `deploy:demo-site` uses `--force` because the demo's first Worker version wasn't deployed from Git, and `--no-provision` so a deploy never makes its own database.

## Before a club's first deploy

Moved to `docs/setup.md`.
