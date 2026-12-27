import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(import.meta.dirname, `../../base/e2e/.run/gym/${name}.png`), fullPage: true });

/** The demo's workouts repeat by weekday, so the tests stay on days they know. */
const club = Temporal.Now.plainDateISO('America/Los_Angeles');
const monday = club.subtract({ days: club.dayOfWeek - 1 + 7 });

async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  // Until the page is ready, a tap on a form's button would do nothing.
  await page.waitForLoadState('networkidle');
}

test('a member logs a result, compares it, and beats a record', async ({ page }) => {
  await lookAround(page, 'a member');
  await page.getByRole('link', { name: 'Workouts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today’s workout' })).toBeVisible();
  await shot(page, 'gym-today');

  await page.goto(`/workouts?date=${monday}`);
  await page.waitForLoadState('networkidle');
  const strength = page.getByRole('region', { name: 'Strength' });
  await expect(strength.getByText('You', { exact: false }).first()).toBeVisible();
  await expect(strength.getByText(/keeps? their results? private/)).toBeVisible();
  // Their own is on the board before they share it, so it says who sees it.
  await expect(strength.getByText('Only you, coaches, and owners see your result and note.')).toBeVisible();
  // Two of its weeks came before this one, and they did both.
  await expect(strength.getByText('Week 3 of 6')).toBeVisible();
  await expect(strength.getByRole('heading', { name: 'My earlier weeks' })).toBeVisible();
  await expect(strength.getByText('Week 2', { exact: true })).toBeVisible();
  await shot(page, 'gym-day');
  await strength.getByRole('button', { name: /^Change my result/ }).click();
  await strength.getByLabel('Weight').fill('500');
  await strength.getByLabel('Reps').fill('5');
  await shot(page, 'gym-log');
  await strength.getByRole('button', { name: 'Save' }).click();
  await expect(strength.getByText('That’s a new personal record!')).toBeVisible();
  await expect(strength.getByText('1. You')).toBeVisible();
  await expect(strength.getByText(/About 583\slb/)).toBeVisible();

  const saved = page.waitForResponse(response => response.request().method() === 'POST');
  await page.getByRole('switch', { name: 'Show my results to other members' }).click();
  await saved;
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Show my results to other members' })).toBeChecked();

  await page.getByRole('link', { name: 'My records' }).click();
  await expect(page.getByRole('heading', { name: 'My records' })).toBeVisible();
  await shot(page, 'gym-records');
  await page.getByRole('link', { name: 'Deadlift' }).click();
  await expect(page.getByRole('heading', { name: 'Deadlift' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Weight').fill('300');
  await page.getByText('kg', { exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  // 300 kg once beats 500 lb for 5, and everything is in kilograms from now on.
  await expect(page.getByText('That’s a new personal record!')).toBeVisible();
  await expect(page.getByText(/^300\skg\s×\s1$/).first()).toBeVisible();
  await expect(page.getByLabel('Weight')).toHaveValue('');
  await expect(page.getByRole('radio', { name: 'kg' })).toBeChecked();
  await shot(page, 'gym-record');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'gym-record-dark');

  await page.getByRole('button', { name: /^Remove 300/ }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByText(/^300\skg/)).toHaveCount(0);
});

test('a timed workout takes a time, or how far someone got', async ({ page }) => {
  await lookAround(page, 'a member');
  await page.goto(`/workouts?date=${monday.add({ days: 1 })}`);
  await page.waitForLoadState('networkidle');
  const part = page.getByRole('region', { name: 'Conditioning' });
  const change = part.getByRole('button', { name: /^Change my result/ });
  await change.click();
  await part.getByLabel('Time', { exact: true }).fill('eight');
  await part.getByRole('button', { name: 'Save' }).click();
  await expect(part.getByRole('alert')).toHaveText('Enter a time, such as 8:32.');
  await part.getByLabel('Time', { exact: true }).fill('8:32');
  await part.getByRole('button', { name: 'Save' }).click();
  await expect(part.getByText('8:32', { exact: true })).toBeVisible();
  await change.click();
  await part.getByLabel('I ran out of time').check();
  await part.getByLabel('Reps you got through').fill('90');
  await shot(page, 'gym-time');
  await part.getByRole('button', { name: 'Save' }).click();
  await expect(part.getByText('Out of time, 90')).toBeVisible();

  await change.click();
  await part.getByRole('button', { name: 'Remove' }).click();
  await shot(page, 'gym-remove');
  await part.getByRole('button', { name: 'Keep it' }).click();
  await part.getByRole('button', { name: 'Remove' }).click();
  await part.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(part.getByRole('button', { name: /^Log my result/ })).toBeVisible();
  await expect(part.getByText('Out of time, 90')).toHaveCount(0);
});

test('staff write a workout, and members can’t', async ({ page }) => {
  await lookAround(page, 'a member');
  expect((await page.request.get('/manage/workouts')).status()).toBe(403);
  expect((await page.request.post('/manage/exercises', { form: { intent: 'add' } })).status()).toBe(403);

  await lookAround(page, 'a coach');
  await page.getByRole('link', { name: /^Manage/ }).click();
  await page.getByRole('link', { name: 'Exercises' }).click();
  await expect(page.getByRole('heading', { name: 'Exercises' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Name').fill('Bench Press');
  await page.getByText('Weight', { exact: true }).last().click();
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Added Bench Press.')).toBeVisible();
  await shot(page, 'gym-exercises');

  const later = club.add({ days: 40 });
  await page.goto(`/manage/workouts?date=${later}`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Title').fill('Heavy day');
  await page.getByLabel('What to do').fill('Work up to one rep.');
  await page.getByRole('combobox', { name: 'What members log' }).click();
  await page.getByRole('option', { name: 'Bench Press' }).click();
  await page.getByLabel('Weeks').fill('6');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Members log: Bench Press')).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('');
  await expect(page.getByText(/^Added to 6 \w+days\.$/)).toBeVisible();
  // The next part starts out with the same number of weeks.
  await expect(page.getByLabel('Weeks')).toHaveValue('6');
  await shot(page, 'gym-write');
  await page.goto(`/manage/workouts?date=${later.add({ weeks: 1 })}`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Week 2 of 6')).toBeVisible();
  await expect(page.getByLabel('Weeks')).toHaveValue('5');
  await page.getByRole('button', { name: 'Edit Heavy day' }).click();
  await page.getByLabel('Title').first().fill('Heavier day');
  await expect(page.getByRole('checkbox', { name: /^Also the 4 \w+days after$/ })).toBeChecked();
  await shot(page, 'gym-edit-cycle');
  await page.getByRole('button', { name: 'Save all 5' }).click();
  await expect(page.getByRole('region', { name: 'Heavier day' })).toBeVisible();
  // The last two weeks go, but not without asking.
  await page.goto(`/manage/workouts?date=${later.add({ weeks: 4 })}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Edit Heavier day' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await shot(page, 'gym-remove-cycle');
  await page.getByRole('button', { name: 'Yes, remove both' }).click();
  await expect(page.getByText('Nothing is written for this day yet.')).toBeVisible();
  await page.goto(`/manage/workouts?date=${later.add({ weeks: 3 })}`);
  await expect(page.getByText('Week 4 of 4')).toBeVisible();
  await page.goto(`/manage/workouts?date=${later}`);
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({ width: 360, height: 700 });
  await expect(page.getByRole('link', { name: 'Me', exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole('link', { name: 'See it as members do' }).click();
  await expect(page.getByRole('region', { name: 'Heavy day' })).toBeVisible();
  // Nothing to log until the day comes.
  await expect(page.getByRole('button', { name: /^Log my result/ })).toHaveCount(0);
});

test('a session links to its day’s workout', async ({ page }) => {
  await lookAround(page, 'a member');
  await page.locator('main a[href^="/sessions/"]:visible').first().click();
  await page.getByRole('link', { name: 'See the workout' }).click();
  await expect(page.getByRole('heading', { name: /workout$/i, level: 1 })).toBeVisible();
});
