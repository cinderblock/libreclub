import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { give } from './pictures';

test.describe.configure({ mode: 'serial' });

const run = path.join(import.meta.dirname, '.run/e2e');
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(run, `${name}.png`), fullPage: true });

/** The dev server saves each email to a file and logs where. */
function emailsTo(address: string) {
  const log = readFileSync(path.join(run, 'dev.log'), 'utf8');
  return [...log.matchAll(/^To: (.+)\r?\nSubject: (.+)[\s\S]*?^Text: (.+)$/gm)]
    .filter(match => match[1]!.trim() === address)
    .map(match => ({ subject: match[2]!.trim(), text: readFileSync(match[3]!.trim(), 'utf8') }));
}

/** Changes the test server's database behind its back, for what would take too long to wait for. */
function change(sql: string, values: number[] = []) {
  const [file] = globSync('state/v3/d1/miniflare-D1DatabaseObject/*.sqlite', { cwd: run }).filter(
    name => !name.endsWith('metadata.sqlite'),
  );
  const db = new DatabaseSync(path.join(run, file!), { timeout: 5000 });
  db.prepare(sql).run(...values);
  db.close();
}

/** As if everything was booked an hour earlier than it was. */
const anHourPasses = () =>
  change(`UPDATE booking SET created_at = created_at - 3600000, promoted_at = promoted_at - 3600000`);

async function signIn(browser: Browser, address: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in/);
  const before = emailsTo(address).length;
  // The page works only once its scripts have loaded, so retry until the click takes.
  await expect(async () => {
    await page.getByLabel('Email').fill(address);
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByText('Check your email')).toBeVisible({ timeout: 10_000 });
  }).toPass();
  await expect.poll(() => emailsTo(address).length).toBeGreaterThan(before);
  await page.goto(/https?:\S+/.exec(emailsTo(address).at(-1)!.text)![0]);
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  return page;
}

/** Headless browsers always say notifications are blocked, even with permission. */
const allowNotifications = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
  });

/** Staff pages sit behind one link. */
async function manage(page: Page, name: string) {
  await page.getByRole('link', { name: /^Manage/ }).click();
  await page.getByRole('navigation', { name: 'Manage' }).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

const book = (page: Page) => page.getByRole('button', { name: /^Book: Noon/ }).first();

let owner: Page;
let ana: Page;
let ben: Page;

test('the owner signs in and sets up the club', async ({ browser }) => {
  owner = await signIn(browser, 'owner@example.com');
  await expect(owner.getByText('No sessions on the schedule yet.')).toBeVisible();
  await manage(owner, 'Club settings');
  await owner.waitForLoadState('networkidle');
  await owner.getByLabel('Name').fill('Example Gym');
  await owner.getByLabel('Color').fill('#ffd43b');
  await owner.getByLabel('One session').fill('class');
  await owner.getByLabel('Several sessions').fill('classes');
  await owner.getByLabel('One host').fill('coach');
  await owner.getByLabel('Several hosts').fill('coaches');
  await owner.getByRole('button', { name: 'Save' }).click();
  await expect(owner.getByRole('status')).toHaveText('Saved');
  await expect(owner.getByRole('banner')).toContainText('Example Gym');
  await expect(owner.getByRole('link', { name: 'Weekly classes' })).toBeVisible();
  await shot(owner, 'manage-club');

  const pick = (name: string, mimeType: string, content: string) =>
    owner.locator('input[type=file]').setInputFiles({ name, mimeType, buffer: Buffer.from(content) });
  await pick('notes.png', 'image/png', 'not a picture');
  await expect(owner.getByRole('alert')).toContainText('didn’t open as a picture');
  await pick(
    'logo.svg',
    'image/svg+xml',
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="200" height="60" fill="#123"/><circle cx="30" cy="30" r="20" fill="#ffd43b"/></svg>',
  );
  const logo = owner.getByRole('banner').getByRole('img', { name: 'Example Gym' });
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
    .toEqual([800, 240]);
  // The picture is 10:3, however little room it has.
  for (const picture of await owner.getByRole('img', { name: 'Example Gym' }).all())
    expect(await picture.evaluate(img => getComputedStyle(img).objectFit)).toBe('contain');
  await expect(owner.getByText('Logo saved', { exact: true })).toBeVisible();
  await expect(owner.locator('link[rel=apple-touch-icon]')).toHaveAttribute('href', /^\/images\/app-icon-/);
  const manifest = await (await owner.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Example Gym', display: 'standalone', theme_color: '#ffd43b' });
  expect((await owner.request.get(manifest.icons[0].src)).headers()['content-type']).toBe('image/png');
  const icon = (await owner.locator('link[rel=icon]').getAttribute('href'))!;
  expect((await owner.request.get(icon)).headers()['content-type']).toBe('image/png');
  await shot(owner, 'manage-club-logo');
  await owner.emulateMedia({ colorScheme: 'dark' });
  await shot(owner, 'manage-club-dark');
  await owner.emulateMedia({ colorScheme: 'light' });

  const old = (await logo.getAttribute('src'))!;
  await owner.getByRole('button', { name: 'Remove logo' }).click();
  await expect(logo).toHaveCount(0);
  await expect(owner.getByText('Logo removed', { exact: true })).toBeVisible();
  await expect(owner.getByRole('banner')).toContainText('Example Gym');
  expect((await owner.request.get(old, { headers: { 'cache-control': 'no-cache' } })).status()).toBe(404);
  await owner.goto('/');
});

test('the owner adds a weekly class, and adds members', async () => {
  await expect(owner.getByText('No classes on the schedule yet.')).toBeVisible();

  await manage(owner, 'Weekly classes');
  await owner.getByLabel('Name').fill('Noon Strength');
  await owner.getByLabel('Starts at').fill('12:00');
  await owner.getByLabel('Spots').fill('1');
  await owner.getByRole('button', { name: 'Add' }).click();
  await expect(owner.getByRole('alert')).toHaveText('Pick at least one day.');
  await expect(owner.getByLabel('Name')).toHaveValue('Noon Strength');
  // Not today, because the rules change in the last hour before a class, and noon may be that close.
  const today = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' }).format();
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter(day => day !== today);
  for (const day of days) await owner.getByText(day, { exact: true }).click();
  await owner.getByRole('radiogroup', { name: 'Coach' }).getByText('owner', { exact: true }).click();
  await owner.getByRole('button', { name: 'Add' }).click();
  await expect(owner.getByText(`${days.join(', ')} at 12:00 PM, 60 min`)).toBeVisible();
  await shot(owner, 'manage-series');

  await manage(owner, 'Members');
  await expect(owner.getByRole('heading', { name: 'Members' })).toBeVisible();
  for (const name of ['Ana', 'Ben']) {
    await owner.getByLabel('Name').fill(name);
    await owner.getByLabel('Email').fill(`${name}@Example.com`);
    await owner.getByRole('button', { name: 'Add member' }).click();
    await expect(owner.getByText(`${name} can now sign in`)).toBeVisible();
  }
  // A failed add after a successful one keeps what was typed.
  await owner.getByLabel('Name').fill('Ana again');
  await owner.getByLabel('Email').fill('ana@example.com');
  await owner.getByRole('button', { name: 'Add member' }).click();
  await expect(owner.getByRole('alert')).toHaveText('ana@example.com is already a member.');
  await expect(owner.getByLabel('Name')).toHaveValue('Ana again');
  await shot(owner, 'manage-members');
});

test('the host is told so, and offered no spot', async () => {
  await owner.goto('/');
  await expect(owner.getByText('You’re the coach').first()).toBeVisible();
  await expect(owner.getByRole('button', { name: /^(Book|Join waitlist)/ })).toHaveCount(0);
});

test('members book, wait, and move up when a spot opens', async ({ browser }) => {
  ana = await signIn(browser, 'ana@example.com');
  ben = await signIn(browser, 'ben@example.com');
  await expect(ana.getByRole('link', { name: 'Members' })).toHaveCount(0);

  await book(ana).click();
  await expect(ana.getByText('You’re booked', { exact: true })).toBeVisible();
  await expect(ana.getByRole('status').filter({ hasText: 'You’re booked: Noon Strength' })).toBeAttached();
  await shot(ana, 'schedule');

  await ben.reload();
  await ben.getByRole('button', { name: /^Join waitlist/ }).click();
  await expect(ben.getByText('On the waitlist', { exact: true })).toBeVisible();

  // Ana hasn't chosen to share her name, so Ben sees a count and the owner sees a name.
  await ben.getByRole('link', { name: 'Noon Strength' }).first().click();
  await expect(ben.getByText('1 person not sharing their name')).toBeVisible();
  await expect(ben.locator('body')).not.toContainText('Ana');
  expect(await (await ben.request.get(ben.url())).text()).not.toContain('Ana');
  await owner.goto(new URL(ben.url()).pathname);
  await expect(owner.getByText('Ana', { exact: true })).toBeVisible();
  await shot(owner, 'session');

  // Ben is waiting, so giving up the spot asks first, even though Ana's page is from before he joined.
  await ana.getByRole('button', { name: /^Cancel: Noon/ }).click();
  await expect(ana.getByText('Someone is waiting, so your spot goes to them.')).toBeVisible();
  await shot(ana, 'cancel-asks');
  await ana.keyboard.press('Escape');
  await expect(ana.getByText('Someone is waiting, so your spot goes to them.')).toHaveCount(0);
  await ana.waitForTimeout(700); // A tap right after another is ignored.
  await ana.getByRole('button', { name: /^Cancel: Noon/ }).click();
  await expect(ana.getByText('You’re booked', { exact: true })).toBeVisible();
  await ana.getByRole('button', { name: 'Yes, cancel' }).click();
  await expect(ana.getByText('You’re booked', { exact: true })).toHaveCount(0);
  await expect.poll(() => emailsTo('ben@example.com').at(-1)!.subject).toMatch(/^You're in: Noon Strength/);
  await ben.reload();
  await expect(ben.getByRole('button', { name: /^Cancel: Noon/ })).toBeVisible();
});

test('someone who just misses the last spot is told they are waiting instead', async () => {
  const before = ben.url();
  await ana.goto('/');
  await ben.goto('/');
  await book(ana).click();
  await expect(ana.getByText('You’re booked', { exact: true })).toBeVisible();
  // Ben's page still shows the spot as free.
  await book(ben).click();
  await expect(ben.getByText('It just filled up, so you’re on the waitlist.')).toBeVisible();
  await expect(ben.getByText('On the waitlist', { exact: true })).toBeVisible();
  await shot(ben, 'just-filled');
  await ben.waitForTimeout(700); // A tap right after another is ignored.
  await ben.getByRole('button', { name: /^Leave waitlist: Noon/ }).click();
  await expect(ben.getByText('Left the waitlist', { exact: true })).toBeVisible();
  await shot(ben, 'left-waitlist');
  // The note makes room again.
  await expect(ben.getByText('Left the waitlist', { exact: true })).toBeHidden();
  await ben.goto(before);
});

test('members cannot reach staff pages or actions', async () => {
  for (const url of [
    '/manage/series',
    '/manage/members',
    '/manage/reports',
    '/manage/club',
    '/manage/website',
    '/manage/website/preview',
  ])
    expect((await ana.request.get(url)).status()).toBe(403);
  const added = await ana.request.post('/manage/members', {
    form: { intent: 'add', name: 'X', email: 'x@example.com' },
  });
  expect(added.status()).toBe(403);
  const renamed = await ana.request.post('/manage/club', { form: { intent: 'remove-logo' } });
  expect(renamed.status()).toBe(403);
  const cancelled = await ana.request.post(new URL(ben.url()).pathname, { form: { intent: 'cancel-session' } });
  expect(cancelled.status()).toBe(403);
});

test('a member turns on notifications, and chooses which to get', async () => {
  await allowNotifications(ana);
  // There's no push service either, so this stands in for one.
  await ana.addInitScript(() => {
    let device: PushSubscription | null = null;
    const fake = {
      endpoint: 'https://web.push.apple.com/test',
      unsubscribe: async () => ((device = null), true),
      toJSON: () => ({ endpoint: 'https://web.push.apple.com/test', keys: { p256dh: 'p', auth: 'a' } }),
    };
    PushManager.prototype.subscribe = async options => {
      if (typeof options?.applicationServerKey !== 'string') throw new Error('No key');
      return (device = fake as unknown as PushSubscription);
    };
    PushManager.prototype.getSubscription = async () => device;
  });
  const sent: URLSearchParams[] = [];
  await ana.route('/me/device', async route => {
    sent.push(new URLSearchParams(route.request().postData()!));
    await route.fulfill({ json: { ok: true } });
  });
  await ana.goto('/me');
  await ana.getByRole('button', { name: 'Turn on push notifications' }).click();
  await expect(ana.getByText('Push notifications are on for this device.')).toBeVisible();
  expect(sent[0]!.get('intent')).toBe('add');
  expect(sent[0]!.get('subscription')).toContain('web.push.apple.com');

  const reminders = ana.getByRole('group', { name: 'Reminders for classes I booked' });
  await expect(reminders.getByLabel('Push')).toBeChecked();
  await expect(reminders.getByLabel('Email')).not.toBeChecked();
  const saved = () => ana.waitForResponse(response => response.request().method() === 'POST');
  await Promise.all([saved(), reminders.getByText('Email').click()]);
  const times = ana.getByRole('radiogroup', { name: 'How long before' });
  await Promise.all([saved(), times.getByText('2 hours', { exact: true }).click()]);
  await ana.reload();
  await expect(reminders.getByLabel('Email')).toBeChecked();
  await expect(reminders.getByLabel('Push')).toBeChecked();
  await expect(ana.getByRole('radio', { name: '2 hours', exact: true })).toBeChecked();
  // Members aren't offered what only staff can get.
  await expect(ana.getByRole('group', { name: 'Someone reports a problem' })).toHaveCount(0);
  await shot(ana, 'notifications');
});

test('a member reports a problem, and hears when it is fixed', async () => {
  await ana.goto('/schedule');
  await ana.getByRole('link', { name: 'Report a problem' }).click();
  await ana.waitForLoadState('networkidle');
  await ana.getByLabel('What’s wrong, and where?').fill('The faucet drips.');
  await ana.getByRole('button', { name: 'Send' }).click();
  await expect(ana.getByRole('alert')).toHaveText('Pick what kind of problem it is.');
  await ana.getByText('Broken or leaking').click();
  await ana.getByRole('button', { name: 'Send' }).click();
  await expect(ana.getByRole('status')).toContainText('Thank you!');
  await expect(ana.getByText(/^Reported /)).toBeVisible();
  await shot(ana, 'report');
  await expect.poll(() => emailsTo('owner@example.com').at(-1)!.subject).toBe('Problem reported at Example Gym');

  await owner.goto('/schedule');
  await owner.getByRole('link', { name: 'Manage (1)' }).click();
  await owner.getByRole('link', { name: 'Reports (1)' }).click();
  await owner.getByRole('button', { name: 'Mark fixed: The faucet drips.' }).click();
  await expect(owner.getByText(/^Fixed /)).toBeVisible();
  await expect(owner.getByRole('link', { name: 'Reports', exact: true })).toBeVisible();
  await shot(owner, 'manage-reports');
  await ana.reload();
  await expect(ana.getByText(/^Fixed /)).toBeVisible();
});

test('the installed app signs in with a code, because links open in the browser', async ({ browser }) => {
  const app = await (await browser.newContext()).newPage();
  await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await app.goto('/sign-in');
  const before = emailsTo('ben@example.com').length;
  await expect(async () => {
    await app.getByLabel('Email').fill('ben@example.com');
    await app.getByRole('button', { name: 'Email me a sign-in code' }).click();
    await expect(app.getByLabel('Code')).toBeVisible({ timeout: 10_000 });
  }).toPass();
  await expect.poll(() => emailsTo('ben@example.com').length).toBeGreaterThan(before);
  await app.getByLabel('Code').fill('000000');
  await app.getByRole('button', { name: 'Sign in' }).click();
  await expect(app.getByRole('alert')).toContainText('That code is wrong');
  await shot(app, 'sign-in-code');
  await app.getByLabel('Code').fill(/^\d{6}$/m.exec(emailsTo('ben@example.com').at(-1)!.text)![0]);
  await app.getByRole('button', { name: 'Sign in' }).click();
  await expect(app.getByRole('heading', { name: 'Schedule' })).toBeVisible();
});

test('without a connection, the app says so', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/sign-in');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
  });
  await page.context().setOffline(true);
  await page.goto('/schedule');
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
});

test('a member adds a passkey and signs in with it', async () => {
  const devtools = await ana.context().newCDPSession(ana);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await ana.getByRole('link', { name: 'Me', exact: true }).click();
  await ana.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(ana.getByRole('button', { name: /^Remove/ })).toBeVisible();
  await shot(ana, 'me');

  await ana.getByRole('button', { name: 'Sign out' }).click();
  await expect(ana).toHaveURL(/\/sign-in/);
  await shot(ana, 'sign-in');
  await expect(async () => {
    // Gone if an earlier try worked, but slowly.
    const button = ana.getByRole('button', { name: 'Sign in with a passkey' });
    if (await button.isVisible()) await button.click({ timeout: 2000 });
    await expect(ana.getByRole('heading', { name: 'Schedule' })).toBeVisible({ timeout: 3000 });
  }).toPass();
});

test('the owner cancels a class and everyone in it hears about it', async () => {
  await owner.goto(new URL(ben.url()).pathname);
  await owner.getByRole('button', { name: 'Cancel this class' }).click();
  await owner.getByLabel('Reason (optional)').fill('Burst pipe');
  await owner.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(owner.getByText('This class is cancelled. Reason: Burst pipe')).toBeVisible();
  await expect.poll(() => emailsTo('ben@example.com').at(-1)!.subject).toMatch(/^Cancelled: Noon Strength/);
  expect(emailsTo('ben@example.com').at(-1)!.text).toContain('Reason: Burst pipe');
});

test('a booking past the cutoff can be taken back at first, and later cancelling asks and still counts', async () => {
  await owner.goto('/manage/members');
  await owner.waitForLoadState('networkidle');
  await owner.getByRole('button', { name: 'Edit membership for Ana' }).click();
  await owner.getByText('Weekly limit', { exact: true }).click();
  await owner.getByLabel('Classes a week').fill('2');
  await owner.getByText('Thu', { exact: true }).click();
  await shot(owner, 'member-week');
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByText('2 classes a week, starting Thursday')).toBeVisible();
  // Everything within a week is now past the cutoff.
  await owner.goto('/manage/club');
  await owner.waitForLoadState('networkidle');
  await owner.getByLabel('Hours before the start to cancel by').fill('168');
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByText('Saved', { exact: true })).toBeVisible();

  await ana.goto('/schedule');
  await ana.waitForLoadState('networkidle');
  await expect(ana.getByText('15 minutes to cancel after booking').first()).toBeVisible();
  // The last one that's past the cutoff, in whichever week that is.
  const late = ana.locator('.mantine-Card-root', { hasText: '15 minutes to cancel after booking' }).last();
  const id = await late.locator('[data-spot]').getAttribute('data-spot');
  const card = ana.locator('.mantine-Card-root', { has: ana.locator(`[data-spot="${id}"]`) });
  const first = await ana.locator('[data-counts-in]', { has: card }).getAttribute('data-counts-in');
  const week = ana.locator(`[data-week="${first}"]`);
  await card.getByRole('button', { name: /^Book:/ }).click();
  await expect(week).toHaveAttribute('data-left', '1');
  await expect(card.locator('[data-locks]')).toHaveText(/1[45]\smin\sleft\sto\scancel/);
  // It counts down by itself, on a page that stays open.
  const patient = await ana
    .context()
    .browser()!
    .newContext({ storageState: await ana.context().storageState() });
  const watching = await patient.newPage();
  await watching.clock.install();
  await watching.goto('/me');
  const locks = watching.locator('[data-locks]');
  await expect(locks.last()).toContainText(/1[2-5]\smin\sleft\sto\scancel · by\s\w{3},/);
  await shot(watching, 'me-locks');
  // Minute by minute, because on a busy machine the page can start counting later than this does.
  await expect(async () => {
    await watching.clock.fastForward('01:00');
    await expect(locks.last()).toContainText(/^\s*(7|8|9|10)\smin\sleft/, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await watching.clock.fastForward('11:00');
  await expect(locks).toHaveCount(0);
  await expect(watching.getByText('Cancelling now still counts').last()).toBeVisible();
  await patient.close();
  await shot(ana, 'week-grace');
  await ana.waitForTimeout(700); // A tap right after another is ignored.
  await card.getByRole('button', { name: /^Cancel:/ }).click();
  await expect(week).toHaveAttribute('data-left', '2');
  await expect(card.getByText('15 minutes to cancel after booking')).toBeVisible();

  await ana.waitForTimeout(700);
  await card.getByRole('button', { name: /^Book:/ }).click();
  await expect(week).toHaveAttribute('data-left', '1');
  // Announced only once the server has it.
  await expect(card.getByRole('status')).toContainText('You’re booked');
  anHourPasses();
  await ana.reload();
  await ana.waitForLoadState('networkidle');
  await expect(card.getByText('Cancelling now still counts')).toBeVisible();
  await ana.waitForTimeout(700); // A tap right after another is ignored.
  await ana.waitForLoadState('networkidle');
  await ana
    .getByRole('button', { name: /^Cancel:/ })
    .last()
    .click();
  await expect(ana.getByText('It’s too late to get this class back, so it still counts.')).toBeVisible();
  await shot(ana, 'week-late');
  await ana.getByRole('button', { name: 'Yes, cancel' }).click();
  await expect(ana.getByText('Cancelled late, so it still counts')).toBeVisible();
  await expect(week).toHaveAttribute('data-left', '1');
});

test('a member books up to the day they are paid through', async () => {
  // The calendar needs a wide screen.
  const phone = ana.viewportSize()!;
  await ana.setViewportSize({ width: 1440, height: 900 });
  await ana.goto('/schedule?weeks=6');
  await expect(ana.locator('[data-stop][data-starts]')).toHaveText('Not open yet. Booking opens 4 weeks ahead.');

  await owner.goto('/manage/members');
  await owner.waitForLoadState('networkidle');
  await owner.getByRole('button', { name: 'Edit membership for Ana' }).click();
  await owner.getByLabel('Paid through').fill('2020-01-05');
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByText('Was paid through Jan 5, 2020')).toBeVisible();

  await ana.reload();
  await expect(ana.locator('[data-stop]').first()).toHaveText(
    'Paid through January 5, 2020. Renew with the club to book after that.',
  );
  await ana.setViewportSize(phone);
  await expect(ana.getByRole('button', { name: /^Book:/ })).toHaveCount(0);
  await expect(ana.locator('[data-unpaid]')).toBeVisible();
  await expect(ana.getByRole('button', { name: /^Book:/ })).toHaveCount(0);
  await shot(ana, 'unpaid');
});

test('someone with only packs books with one, once the owner has made and given it', async () => {
  await owner.goto('/manage/packs');
  await owner.waitForLoadState('networkidle');
  await expect(owner.getByText('You don’t offer any yet.')).toBeVisible();
  await owner.getByLabel('Name').fill('2-pack');
  await owner.getByLabel('How many').fill('2');
  await owner.getByLabel('Good for (days)').fill('60');
  await owner.getByRole('button', { name: 'Add pack' }).click();
  await expect(owner.getByText('2 classes, good for 60 days')).toBeVisible();
  await expect(owner.getByLabel('Name')).toHaveValue('');
  await shot(owner, 'packs');

  await owner.getByRole('link', { name: 'Members', exact: true }).click();
  await owner.waitForLoadState('networkidle');
  await owner.getByRole('button', { name: 'Edit membership for Ana' }).click();
  await owner.getByText('Packs only', { exact: true }).click();
  await expect(owner.getByLabel('Paid through')).toBeHidden();
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByText('Packs only')).toBeVisible();

  await ana.goto('/schedule');
  await expect(ana.getByText('You need a pack to book classes. Ask the club for one.')).toBeVisible();
  await expect(ana.getByRole('button', { name: /^Book/ })).toHaveCount(0);

  await owner.getByRole('button', { name: 'Give Ana a pack' }).click();
  await expect(owner.getByLabel('Good through')).not.toHaveValue('');
  await shot(owner, 'give-pack');
  await owner.getByRole('button', { name: 'Give pack', exact: true }).click();
  await expect(owner.getByText(/^2-pack: 2 of 2 classes left, good through/)).toBeVisible();

  await ana.reload();
  await ana.waitForLoadState('networkidle');
  const packs = ana.locator('[data-packs]');
  await expect(packs).toContainText('2-pack: 2 of 2 classes left');
  await shot(ana, 'pack-schedule');
  const buttons = ana.getByRole('button', { name: /^Book using a pack:/ });
  // The last ones are past this club's cutoff of a week.
  await buttons.last().click();
  await expect(packs).toContainText('1 of 2 classes left');
  await ana.waitForLoadState('networkidle');
  await buttons.last().click();
  await expect(ana.getByRole('button', { name: /^Book using a pack:/ })).toHaveCount(0);
  await expect(ana.getByText('You need a pack to book classes.')).toBeVisible();
  await ana.waitForTimeout(700); // A tap right after another is ignored.
  await ana
    .getByRole('button', { name: /^Cancel:/ })
    .last()
    .click();
  await expect(packs).toContainText('1 of 2 classes left');
  await ana.getByRole('link', { name: 'Me', exact: true }).click();
  await expect(ana.getByRole('heading', { name: 'Your pack' })).toBeVisible();
  await expect(ana.getByText('From your pack: 2-pack')).toBeVisible();
  await shot(ana, 'pack-me');
  await ana.getByRole('heading', { name: 'Your classes' }).locator('..').getByRole('link').last().click();
  await expect(ana).toHaveURL(/\/sessions\//);
  await expect(packs).toContainText('1 of 2 classes left');
  await shot(ana, 'pack-session');
});

test('nobody can cancel once they’re checked in', async () => {
  await ana.goto('/schedule');
  await ana.waitForLoadState('networkidle');
  const cancel = ana.getByRole('button', { name: /^Cancel:/ });
  const link = ana.locator('.mantine-Card-root', { has: cancel }).first().getByRole('link').first();
  const address = (await link.getAttribute('href'))!;
  await ana.goto(address);
  await ana.waitForLoadState('networkidle');
  change(`UPDATE session SET starts_at = ?1 + 1200000, ends_at = ?1 + 4800000 WHERE id = ?2`, [
    Date.now(),
    Number(address.split('/').at(-1)),
  ]);
  await owner.goto(address);
  await owner.waitForLoadState('networkidle');
  await owner.getByRole('checkbox', { name: 'Ana' }).click();
  await expect(owner.getByRole('heading', { name: 'Who’s here? (1 of 1)' })).toBeVisible();

  await cancel.click();
  await expect(ana.getByRole('alert')).toHaveText('You’re checked in, so you can’t cancel.');
  await ana.getByRole('button', { name: 'OK' }).click();
  await expect(ana.getByText('You’re checked in', { exact: true })).toBeVisible();
  await expect(cancel).toHaveCount(0);
  await shot(ana, 'checked-in');
  await ana.goto('/me');
  await expect(ana.getByText(/You’re checked in$/)).toBeVisible();
});

test('the owner writes a website, publishes it, and turns it off', async ({ browser }) => {
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/');
  await expect(visitor).toHaveURL(/\/sign-in/);

  await owner.goto('/schedule');
  await owner.waitForLoadState('networkidle');
  await manage(owner, 'Website');
  const preview = owner.frameLocator('iframe[title="Website preview"]');
  // Shown by scripts, on both sides of the frame, so the editor works once it's there.
  const ready = () => expect(preview.getByRole('heading', { level: 1, includeHidden: true })).toBeAttached();
  await ready();
  const publish = owner.getByRole('button', { name: 'Publish' });
  const status = owner.getByRole('status').last();
  await publish.click();
  await expect(owner.getByRole('alert')).toHaveText('About: Write something, or remove the section.');
  // It opens the section that needs work.
  await owner.getByRole('textbox', { name: 'Text', exact: true }).fill('We lift.\n\nBeginners are <b>welcome</b>.');
  await expect(status).toHaveText('Not saved yet');

  // Leaving asks first.
  await owner.getByRole('link', { name: 'Members' }).click();
  await expect(owner.getByRole('alert')).toContainText('You have unsaved changes');
  await owner.getByRole('button', { name: 'Keep editing' }).click();
  await owner.getByRole('button', { name: 'Save draft' }).click();
  await expect(status).toHaveText('Draft saved');
  await visitor.goto('/');
  await expect(visitor).toHaveURL(/\/sign-in/);

  await owner.reload();
  await ready();
  await owner.getByRole('button', { name: /^Prices/ }).click();
  await owner.getByRole('textbox', { name: 'Name' }).fill('Monthly');
  await owner.getByRole('textbox', { name: 'Price', exact: true }).fill('$90');
  await owner.getByRole('button', { name: 'Move section up: Prices' }).click();
  await owner.getByRole('button', { name: /^Visit/ }).click();
  const remove = owner.getByRole('button', { name: 'Remove section: Visit' });
  await remove.click();
  await expect(remove).toHaveCount(0);
  await owner.getByRole('button', { name: 'Undo' }).click();
  await remove.click();
  await owner.getByRole('button', { name: 'Add Text' }).click();
  await owner.getByRole('textbox', { name: 'Heading' }).fill('Questions');
  await owner.getByRole('textbox', { name: 'Text', exact: true }).fill('Ask us anything.');
  // A photo beside the text, pasted, and one on the cover, dropped while it's closed.
  await give(owner, 'paste');
  await expect(owner.getByRole('button', { name: 'Replace photo' })).toBeVisible();
  await owner.getByLabel('Description (optional)').fill('A yellow square');
  await shot(owner, 'website-edit');
  await give(owner, 'drop', '[data-section="cover"]');
  await expect(owner.getByRole('button', { name: 'Remove photo' })).toBeVisible();
  // Prices have nowhere to put one.
  await give(owner, 'drop', '[data-section="prices"]');
  await expect(owner.getByRole('alert')).toContainText('Photos fit on the cover');
  await owner.getByRole('button', { name: 'Add Photos' }).click();
  for (const _ of [1, 2]) await give(owner, 'paste');
  await expect(owner.getByRole('group', { name: 'Photos' }).locator('img')).toHaveCount(2);
  const second = owner.getByRole('button', { name: 'Remove photo: 2' });
  await second.click();
  await owner.getByRole('button', { name: 'Undo' }).click();
  await second.click();
  await owner.getByRole('button', { name: /^Questions/ }).click();

  // The preview is the real page, before anything is published.
  await owner.getByRole('radiogroup', { name: 'View' }).getByText('Preview').click();
  // It goes to the section being edited.
  await expect(preview.getByRole('heading', { name: 'Questions' })).toBeInViewport();
  await expect(preview.getByText('Beginners are <b>welcome</b>.')).toBeVisible();
  await expect(preview.getByRole('heading', { level: 2 })).toHaveText([
    'About',
    'Prices',
    'Upcoming classes',
    'Questions',
    'Photos',
  ]);
  await expect(preview.getByRole('link', { name: 'Noon Strength' }).first()).toBeAttached();
  await preview.getByRole('link', { name: 'See the full schedule' }).click();
  await expect(preview.getByRole('heading', { name: 'Questions' })).toBeAttached();
  await shot(owner, 'website-preview');
  await publish.click();
  await expect(status).toHaveText('Published');

  await visitor.goto('/');
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Welcome to Example Gym');
  await expect(visitor.getByText('We lift.')).toBeVisible();
  // The cover's, the one beside the text, and the gallery's, in the size that fits.
  await expect(visitor.locator('main img')).toHaveCount(3);
  const beside = visitor.getByAltText('A yellow square');
  await beside.scrollIntoViewIfNeeded();
  await expect
    .poll(() => beside.evaluate((img: HTMLImageElement) => img.complete && img.currentSrc))
    .toMatch(/-1200\.jpg$/);
  await visitor.evaluate(() => scrollTo(0, 0));
  await expect(visitor.getByRole('link', { name: 'Noon Strength' }).first()).toBeVisible();
  await shot(visitor, 'website');
  // The second visit gets the saved page, which works the same.
  await expect(async () => {
    expect((await visitor.request.get('/')).headers()['cache-control']).toBe('no-cache');
  }).toPass();
  await visitor.reload();
  await expect(visitor.getByRole('link', { name: 'Noon Strength' }).first()).toBeVisible();
  // Its scripts run, or this would load a whole new page.
  await visitor.waitForLoadState('networkidle');
  await visitor.evaluate(() => Object.assign(window, { same: true }));
  await visitor.getByRole('link', { name: 'Sign in' }).click();
  await expect(visitor).toHaveURL(/\/sign-in/);
  expect(await visitor.evaluate(() => 'same' in window)).toBe(true);

  // A change to the club's settings shows up on the page.
  await owner.getByRole('link', { name: 'Club settings' }).click();
  await owner.getByLabel('Name').fill('Example Barbell');
  await owner.getByRole('button', { name: 'Save' }).click();
  await expect(status).toHaveText('Saved');
  await visitor.goto('/');
  await expect(visitor.getByRole('banner')).toContainText('Example Barbell');

  await manage(owner, 'Website');
  await expect(owner.getByText('Your website is public.')).toBeVisible();
  await owner.getByRole('button', { name: 'Turn website off' }).click();
  await owner.getByRole('button', { name: 'Yes, turn it off' }).click();
  await expect(status).toHaveText('The website is off');
  await visitor.goto('/');
  await expect(visitor).toHaveURL(/\/sign-in/);
});
