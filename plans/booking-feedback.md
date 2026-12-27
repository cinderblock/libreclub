# Booking: hosts, instant updates, and list animation

## Goal

Cameron's three requests (2026-12-25): coaches can't join a class they're teaching, booking updates optimistically with a subtle confirmation, and people animate on and off the lists.

## Decisions

- **Hosts:** `book()` refuses in its one insert statement (`host_id IS NOT` the member), for spots and the waitlist alike. The page shows "You're the coach" (in the club's word) and no button.
- **A host who already has a place keeps it until they cancel it.** Nothing in the app creates one now. When editing a series can change its host, the same batch has to drop the new host's place.
- **The guess** lives in `app/optimistic.ts`, as plain functions. A test runs them against the real booking code, so the two can't drift apart.
- **When someone is waiting, cancelling isn't guessed.** The server is about to ask first, so the button shows that it's working.
- **Nothing moves (Cameron, 2026-12-26).** The button is always there, one size, and disabled when there's nothing left in the week. In the calendar it's an icon: each shows faintly until the card is pointed at, and a disabled one shows only then. On touch they always show. Where the viewer stands takes the place of the spots left, on one line. Questions and problems open over the page.
- **Confirmation:** the badge appears at once, faded, with an empty ring. When the server agrees, a check mark draws itself. After cancelling, a gray badge does the same and then goes away.
- **A second tap within 0.6 seconds is ignored,** because the button's label has just changed from Book to Cancel under the finger.
- **A lost connection** takes the guess back and says so. The page also skips reloading its data, which would fail and replace it with an error.
- **List animation** is our own small component, `app/list-motion.tsx`, because people also slide between the two lists.
- **Row keys** are a person's place in the order people joined that one session. No member or booking IDs reach the page, and people hidden from the Booked list are still only a count.

## Steps

- [x] Server rule, page changes, and tests
- [x] Gemini 4 Neon review of the text and visuals. Not taken: animating only the lists and not the header above them, because the lists would then jump whenever a badge appears.
- [x] Checks pass, pushed, deploy confirmed, and tried on the demo (2026-12-25)

## Findings

- The first version ignored a quick "Yes, cancel" while the page was still refreshing behind the question. The browser test caught it: `getByText('You’re booked')` stayed at 1.

- It also ignored a tap on Cancel until the page had reloaded its data, seconds after the server had confirmed on a slow connection. Now it only waits for the server's answer, and the button is muted until then.
- The passkey browser test could never pass once a sign-in took longer than 3 seconds, which happens when the build host is busy. Fixed in the test.

## Not part of this

The lists only change when the viewer does something or reloads. Live updates of what other people do would need a push channel.
