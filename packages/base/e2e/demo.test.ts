import path from 'node:path';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/${name}.png`), fullPage: true });

/** Headless browsers always say notifications are blocked, even with permission. */
const allowNotifications = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
  });

test('a visitor looks around as a member, then as the owner', async ({ page }) => {
  await allowNotifications(page);
  await page.goto('/');
  await shot(page, 'demo-choose');
  await page.getByRole('button', { name: 'Look around as a member' }).click();
  await expect(page.getByText('Member view')).toBeVisible();
  await page
    .getByRole('button', { name: /^Book:/ })
    .first()
    .click();
  await expect(page.getByText('You’re booked', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cancel:/ })).toBeVisible();
  await shot(page, 'demo-schedule');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'demo-schedule-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  await page.getByRole('link', { name: 'Me', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Morgan Reyes' })).toBeVisible();
  await expect(page.getByText('Passkeys')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show me an example' })).toBeVisible();
  await shot(page, 'demo-me');
  await page.getByRole('link', { name: /^Give feedback on/ }).click();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('How was it?').fill('Loved it.');
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Thank you!' })).toBeVisible();

  await page.getByRole('link', { name: 'Switch' }).click();
  await page.getByRole('button', { name: 'Look around as the owner' }).click();
  await expect(page.getByText('Owner view')).toBeVisible();
  await page.getByRole('link', { name: 'Manage (2)' }).click();
  await page.getByRole('link', { name: 'Reports (2)' }).click();
  await expect(page.getByText('Loved it.')).toBeVisible();
  await expect(page.getByText('The faucet in the bathroom keeps dripping.')).toBeVisible();
  await shot(page, 'demo-reports');
  await page.getByRole('link', { name: 'Members' }).click();
  const role = page.getByRole('radiogroup', { name: 'Role for Aisha Khan' });
  await expect(role.getByText('Coach')).toBeVisible();
  // Making someone an owner asks first.
  await role.getByText('Owner').click();
  await shot(page, 'demo-members');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(role.getByRole('radio', { name: 'Member' })).toBeChecked();
  // Every link in the menu fits on a small phone.
  await page.setViewportSize({ width: 360, height: 700 });
  await expect(page.getByRole('link', { name: 'Me', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'Club settings' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('link', { name: 'Weekly classes' }).click();
  await expect(page.getByRole('heading', { name: 'Weekly classes' })).toBeVisible();
  await shot(page, 'demo-series');

  await page.getByRole('link', { name: 'Club settings' }).click();
  await expect(page.getByText('the demo’s settings can’t be changed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await shot(page, 'demo-club');
  expect((await page.request.post('/manage/club', { form: { intent: 'remove-logo' } })).status()).toBe(403);
});

test('on a wide screen the schedule is a calendar that keeps going, and the browser remembers a switch to a list', async ({
  browser,
  baseURL,
}) => {
  test.slow();
  // Not the phone that the other tests use.
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  const context = await browser.newContext({ baseURL, ...desktop });
  const page = await context.newPage();
  await lookAround(page, 'a member');
  await page.goto('/schedule?weeks=4');
  await page.waitForLoadState('networkidle');
  const days = page.locator('section[data-when]');
  // Seven days side by side, from a Monday, whichever day the member's own week starts on.
  await expect(days.first()).toContainText('Monday');
  const tops = await days.evaluateAll(all => all.slice(0, 8).map(day => day.getBoundingClientRect().top));
  expect(new Set(tops.slice(0, 7)).size).toBe(1);
  expect(tops[7]).toBeGreaterThan(tops[0]!);
  await expect(page.locator('[aria-current=date]')).toHaveCount(1);
  // The member's next week covers seven days, on as many rows as that takes, and says what's left on each.
  const first = (await page.locator('[data-week]').nth(1).getAttribute('data-week'))!;
  const pieces = await page
    .locator(`[data-bar="${first}"]`)
    .evaluateAll(all => all.map(bar => ({ width: bar.getBoundingClientRect().width, text: bar.textContent })));
  const column = await days.first().evaluate(day => day.getBoundingClientRect().width + 8);
  expect(Math.round(pieces.reduce((sum, { width }) => sum + (width + 8) / column, 0))).toBe(7);
  for (const { text } of pieces) expect(text).toContain('of 3 classes left');
  await expect(page.locator('[data-week]').first()).toBeHidden();
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-top.png') });
  // Partway into a row, where its bars and day names stay in view.
  await page
    .locator('[data-row]')
    .nth(1)
    .evaluate(row => scrollTo(0, row.getBoundingClientRect().top + scrollY + 220));
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-scrolled.png') });

  // Whatever starts at the same time is side by side, all week, and later things are further down.
  const starts = () =>
    page
      .locator('[data-row]')
      .nth(2)
      .locator('.mantine-Card-root')
      .evaluateAll(all =>
        all.map(card => ({
          time: /\d+:\d+(?=\s–)/.exec(card.textContent)![0],
          top: Math.round(card.getBoundingClientRect().top),
        })),
      );
  const byTime = Map.groupBy(await starts(), ({ time }) => time);
  expect(byTime.size).toBeGreaterThan(3);
  for (const same of byTime.values()) expect(new Set(same.map(({ top }) => top)).size).toBe(1);
  expect(new Set([...byTime.values()].map(same => same[0]!.top)).size).toBe(byTime.size);
  // Day names and cards fill their column.
  const widths = await page
    .locator('[data-row]')
    .nth(2)
    .locator('section[data-when], section[data-when] h3, .mantine-Card-root')
    .evaluateAll(all => all.map(part => Math.round(part.getBoundingClientRect().width)));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  // The compact one closes the gaps.
  const tall = () =>
    page
      .locator('[data-row]')
      .nth(2)
      .evaluate(row => row.getBoundingClientRect().height);
  const aligned = await tall();
  const views = page.getByRole('radiogroup', { name: 'View' });
  await views.getByText('Compact').click();
  await expect.poll(tall).toBeLessThan(aligned);
  await page.reload();
  expect(await tall()).toBeLessThan(aligned);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-compact.png') });
  await page.waitForLoadState('networkidle');
  await views.getByText('Calendar').click();
  await expect.poll(tall).toBe(aligned);

  // It goes past what can be booked.
  await expect(async () => {
    await page.mouse.wheel(0, 3000);
    await expect(page.getByText(/^Booking opens\s/).first()).toBeVisible({ timeout: 500 });
    expect(await days.count()).toBeGreaterThan(8 * 7);
  }).toPass();
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-later.png') });

  // Where the bars stop, another says why.
  await expect(page.locator('[data-stop][data-starts]')).toHaveCount(1);
  const stop = page.locator('[data-stop]').last();
  await expect(stop).toHaveText('Not open yet. Booking opens 4 weeks ahead.');
  await page.locator('[data-stop][data-starts]').evaluate(bar => {
    scrollTo(0, bar.getBoundingClientRect().top + scrollY - 200);
  });
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-stops.png') });

  // Without a connection, what's already there stays.
  await page.route(
    url => url.pathname.endsWith('.data'),
    route => route.abort(),
  );
  await expect(async () => {
    await page.mouse.wheel(0, 6000);
    await expect(page.getByText('Couldn’t load more weeks. Spots may be out of date.')).toBeVisible({ timeout: 500 });
  }).toPass();
  expect(await days.count()).toBeGreaterThan(8 * 7);
  await page.unrouteAll();
  const before = await days.count();
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect.poll(() => days.count()).toBeGreaterThan(before);

  await page.goto('/schedule');
  await page.waitForLoadState('networkidle');
  await page.getByRole('radiogroup', { name: 'View' }).getByText('List').click();
  const wide = () => days.last().evaluate(day => day.parentElement!.getBoundingClientRect().width);
  await expect.poll(wide).toBeLessThan(800);
  await page.reload();
  expect(await wide()).toBeLessThan(800);
  await shot(page, 'demo-list-wide');
  await page.setViewportSize({ width: 1152, height: 800 });
  await page.waitForLoadState('networkidle');
  await page.getByRole('radiogroup', { name: 'View' }).getByText('Calendar').click();
  await expect.poll(wide).toBeGreaterThan(900);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-narrow.png') });
  await context.close();
});

/** Every card's height, to show that nothing moved. */
const heights = (days: Locator) =>
  days
    .locator('.mantine-Card-root')
    .evaluateAll(all => all.map(card => Math.round(card.getBoundingClientRect().height)));

test('in the calendar, booking changes icons and moves nothing', async ({ browser, baseURL }) => {
  test.slow();
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  for (const width of [1440, 1152]) {
    const context = await browser.newContext({ baseURL, ...desktop, viewport: { width, height: 900 } });
    const page = await context.newPage();
    await lookAround(page, 'a member');
    await page.goto('/schedule?weeks=4');
    await page.waitForLoadState('networkidle');
    const week = await page.locator('[data-week]').nth(2).getAttribute('data-week');
    const inIt = page.locator(`[data-counts-in="${week}"]`);
    const open = inIt.getByRole('button', { name: /^Book:/ });
    const before = await heights(inIt);
    for (const booked of [1, 2, 3]) {
      await open.first().click();
      await expect(inIt.getByText('You’re booked', { exact: true })).toHaveCount(booked);
      expect(await heights(inIt)).toEqual(before);
      await page.waitForLoadState('networkidle');
    }
    // With none left, the others stay where they are, but do nothing, and only show when pointed at.
    const none = inIt.getByRole('button', { name: /^Weekly limit reached:/ }).first();
    await expect(none).toHaveAttribute('aria-disabled', 'true');
    await expect(none).toHaveCSS('opacity', '0');
    await none.hover();
    await expect(none).toHaveCSS('opacity', '1');
    await expect(none.locator('+ span')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/demo-calendar-used-${width}.png`) });
    await none.click({ force: true });
    expect(await heights(inIt)).toEqual(before);
    const cancel = inIt.getByRole('button', { name: /^Cancel:/ });
    for (const booked of [2, 1, 0]) {
      await cancel.first().click();
      await expect(inIt.getByText('You’re booked', { exact: true })).toHaveCount(booked);
      expect(await heights(inIt)).toEqual(before);
      await page.waitForLoadState('networkidle');
    }
    await context.close();
  }
});

async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
}

/** Keeps every booking request waiting until it's told what to do with it. */
async function holdBookings(page: Page) {
  const held: Route[] = [];
  await page.route(
    url => url.pathname.endsWith('.data'),
    route => (route.request().method() === 'POST' ? void held.push(route) : route.continue()),
  );
  return async (act: (route: Route) => Promise<void>) => {
    await expect.poll(() => held.length).toBe(1);
    await act(held.shift()!);
  };
}

/** Opens a session that still has a spot, and records which parts of its page move. */
async function openBookable(page: Page) {
  await page.addInitScript(() => {
    const moved: string[] = [];
    Object.assign(window, { moved });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (this: HTMLElement, ...args) {
      moved.push(this.dataset.motion ?? 'copy');
      return animate.apply(this, args);
    };
  });
  await lookAround(page, 'a member');
  const card = page.locator('.mantine-Card-root', { has: page.getByRole('button', { name: /^Book:/ }) }).last();
  await page.goto((await card.getByRole('link').getAttribute('href'))!);
  // Its buttons work only once its scripts have loaded.
  await page.waitForLoadState('networkidle');
}

const moved = (page: Page) => page.evaluate(() => (window as unknown as { moved: string[] }).moved.splice(0));

test('a coach cannot take a spot in their own class', async ({ page }) => {
  await lookAround(page, 'a coach');
  await expect(page.getByText('You’re the coach').first()).toBeVisible();
  const own = page.locator('.mantine-Card-root').filter({ hasText: 'You’re the coach' });
  await expect(own.getByRole('button', { name: /^(Book|Join waitlist):/ })).toHaveCount(0);
  await shot(page, 'demo-coach');
  const session = (await own.last().getByRole('link').first().getAttribute('href'))!;
  const refused = await page.request.post('/schedule', {
    form: { intent: 'book', session: session.split('/').at(-1)! },
  });
  expect(refused.ok()).toBe(true);
  await page.goto(session);
  await expect(page.getByText('You’re the coach')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Casey' })).toHaveCount(0);
});

test('booking shows at once, is confirmed, and moves people on and off the list', async ({ page }) => {
  await openBookable(page);
  const answer = await holdBookings(page);
  const you = page.locator('[data-motion=you]');
  const tick = page.locator('[class*=check]');
  await moved(page);

  await page.getByRole('button', { name: /^Book:/ }).click();
  // The server hasn't seen it yet.
  await expect(you).toHaveText('Morgan\u00a0Reyes');
  await expect(page.getByText('You’re booked', { exact: true })).toBeVisible();
  await expect(tick).toBeHidden();
  expect(await moved(page)).toContain('you');
  await page.waitForTimeout(400);
  await shot(page, 'demo-booking-pending');
  await answer(route => route.continue());
  await expect(tick).toBeVisible();
  await expect(page.getByRole('status')).toContainText('You’re booked:');
  await page.waitForTimeout(800);
  await shot(page, 'demo-booking-confirmed');

  await page.getByRole('button', { name: /^Cancel:/ }).click();
  await expect(you).toHaveCount(0);
  await answer(route => route.continue());
  await expect(page.getByText('Spot given up', { exact: true })).toBeVisible();
  await shot(page, 'demo-booking-cancelled');
  expect(await moved(page)).toContain('copy');
});

test('the week counts down and back up, with a dot carried to the session and back', async ({ page }) => {
  await openBookable(page);
  await page.goto('/schedule');
  await page.waitForLoadState('networkidle');
  // Today's week, then the one that starts in three days.
  const weeks = page.locator('[data-week]');
  await expect(weeks.first()).toContainText('Your week');
  await expect(weeks.nth(1)).toContainText('New week');
  await expect(page.getByText('Cancel at least 24 hours ahead to get a class back.')).toBeVisible();
  await expect(page.getByText(/^Cancel by\s/).first()).toBeVisible();
  await shot(page, 'demo-weeks');

  const later = weeks.nth(1);
  /** Only that week, because an earlier test may have booked something in this one. */
  const inIt = page.locator(`[data-counts-in="${await later.getAttribute('data-week')}"]`);
  const open = inIt.getByRole('button', { name: /^Book:/ });
  const before = await heights(inIt);
  const answer = await holdBookings(page);
  for (const left of [2, 1, 0]) {
    await moved(page);
    await open.last().click();
    // Before the server has answered.
    await expect(later).toHaveAttribute('data-left', String(left));
    expect(await moved(page)).toContain('dot');
    if (left === 2) await shot(page, 'demo-week-flight');
    await answer(route => route.continue());
    await expect(inIt.getByText('You’re booked', { exact: true })).toHaveCount(3 - left);
    await page.waitForLoadState('networkidle');
  }
  await expect(open).toHaveCount(0);
  await expect(inIt.getByRole('button', { name: /^Weekly limit reached:/ }).first()).toBeVisible();
  // The end of the week may have loaded since.
  expect((await heights(inIt)).slice(0, before.length)).toEqual(before);
  await shot(page, 'demo-week-used');

  for (const left of [1, 2, 3]) {
    await moved(page);
    await inIt
      .getByRole('button', { name: /^Cancel:/ })
      .last()
      .click();
    await expect(later).toHaveAttribute('data-left', String(left));
    expect(await moved(page)).toContain('dot');
    await answer(route => route.continue());
    await expect(inIt.getByRole('button', { name: /^Cancel:/ })).toHaveCount(3 - left);
    await page.waitForLoadState('networkidle');
  }
});

test('a member can change their mind before the page has caught up', async ({ page }) => {
  await openBookable(page);
  // Holds back only the fresh data that follows a change, not the change itself.
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route(
    url => url.pathname.endsWith('.data'),
    async route => {
      if (route.request().method() === 'GET') await held;
      await route.continue().catch(() => {}); // The page drops the first reload once there's a second change.
    },
  );
  const you = page.locator('[data-motion=you]');
  await page.getByRole('button', { name: /^Book:/ }).click();
  await expect(page.getByRole('status')).toContainText('You’re booked:');
  await page.waitForTimeout(700); // A tap right after another is ignored.
  await page.getByRole('button', { name: /^Cancel:/ }).click();
  await expect(page.getByRole('status')).toContainText('Spot given up:');
  await expect(you).toHaveCount(0);
  release();
  await page.waitForLoadState('networkidle');
  await expect(you).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Book:/ })).toBeVisible();
});

test('a booking that never reaches the server is taken back, and says why', async ({ page }) => {
  await openBookable(page);
  const answer = await holdBookings(page);
  await page.getByRole('button', { name: /^Book:/ }).click();
  await expect(page.getByText('You’re booked', { exact: true })).toBeVisible();
  await answer(route => route.abort());
  await expect(page.getByRole('alert')).toHaveText('Couldn’t connect. Check your connection and try again.');
  await expect(page.getByText('You’re booked', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-motion=you]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Book:/ })).toBeVisible();
  await shot(page, 'demo-booking-failed');
});

test('nothing moves for someone who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBookable(page);
  await moved(page);
  await page.getByRole('button', { name: /^Book:/ }).click();
  await expect(page.locator('[data-motion=you]')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('You’re booked:');
  expect(await moved(page)).toEqual([]);
  await page.waitForTimeout(700); // A tap right after another is ignored.
  await page.getByRole('button', { name: /^Cancel:/ }).click();
  await expect(page.locator('[data-motion=you]')).toHaveCount(0);
});

test('the demo offers no emailed links or passkeys', async ({ request, baseURL }) => {
  for (const url of ['/api/auth/sign-in/magic-link', '/api/auth/passkey/generate-register-options']) {
    const response = await request.post(url, { data: { email: 'someone@example.com' }, headers: { origin: baseURL! } });
    expect(response.status()).toBe(404);
  }
});

// Last, because it uses up the limit for the tests above too.
test('a visitor tries the website editor, but can’t publish', async ({ browser, baseURL }) => {
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  const page = await (await browser.newContext({ baseURL, ...desktop })).newPage();
  await lookAround(page, 'the owner');
  await page.goto('/manage/website');
  const preview = page.frameLocator('iframe[title="Website preview"]');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Welcome to LibreClub Demo');
  await page.getByRole('button', { name: /^Welcome to/ }).click();
  await page.getByRole('textbox', { name: 'Heading' }).fill('Lift with friends');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Lift with friends');
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/website-phone.png') });
  await page.getByRole('radiogroup', { name: 'Preview size' }).getByText('Computer').click();
  await expect.poll(() => preview.locator('html').evaluate(html => html.clientWidth)).toBe(1280);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/website-computer.png') });
  // Opening a section shows it in the preview.
  await page.getByRole('button', { name: /^Prices/ }).click();
  await expect(preview.getByRole('heading', { name: 'Prices' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  const refused = await page.request.post('/manage/website', { data: { intent: 'offline' } });
  expect(refused.status()).toBe(403);
});

test('one visitor cannot flood the demo with changes', async ({ request }) => {
  // More than two minutes' worth, in case a new minute starts partway through.
  const responses = await Promise.all(Array.from({ length: 65 }, () => request.post('/api/auth/sign-in/magic-link')));
  expect(responses.filter(response => response.status() === 429).length).toBeGreaterThan(0);
  expect((await request.get('/sign-in')).status()).toBe(200);
});
