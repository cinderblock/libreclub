import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';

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

const book = (page: Page) => page.getByRole('button', { name: /^Book: Noon/ }).first();

let owner: Page;
let ana: Page;
let ben: Page;

test('the owner signs in and sets up the club', async ({ browser }) => {
  owner = await signIn(browser, 'owner@example.com');
  await expect(owner.getByText('No sessions these seven days.')).toBeVisible();
  await owner.getByRole('link', { name: 'Club settings' }).click();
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
  await expect(owner.getByText('No classes these seven days.')).toBeVisible();

  await owner.getByRole('link', { name: 'Weekly classes' }).click();
  await owner.getByLabel('Name').fill('Noon Strength');
  await owner.getByLabel('Starts at').fill('12:00');
  await owner.getByLabel('Spots').fill('1');
  await owner.getByRole('button', { name: 'Add' }).click();
  await expect(owner.getByRole('alert')).toHaveText('Pick at least one day.');
  await expect(owner.getByLabel('Name')).toHaveValue('Noon Strength');
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    await owner.getByText(day, { exact: true }).click();
  await owner.getByRole('radiogroup', { name: 'Coach' }).getByText('owner', { exact: true }).click();
  await owner.getByRole('button', { name: 'Add' }).click();
  await expect(owner.getByText('Mon, Tue, Wed, Thu, Fri, Sat, Sun at 12:00 PM, 60 min')).toBeVisible();
  await shot(owner, 'manage-series');

  await owner.getByRole('link', { name: 'Members' }).click();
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
  await expect(owner.getByText('Ana')).toBeVisible();
  await shot(owner, 'session');

  // Ben is waiting, so giving up the spot asks first, even though Ana's page is from before he joined.
  await ana.getByRole('button', { name: /^Cancel: Noon/ }).click();
  await expect(ana.getByText('Someone is waiting, so your spot goes to them.')).toBeVisible();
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
  for (const url of ['/manage/series', '/manage/members', '/manage/club'])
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
  await owner.reload();
  await owner.getByRole('button', { name: 'Cancel this class' }).click();
  await owner.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(owner.getByText('This class is cancelled.')).toBeVisible();
  await expect.poll(() => emailsTo('ben@example.com').at(-1)!.subject).toMatch(/^Cancelled: Noon Strength/);
});
