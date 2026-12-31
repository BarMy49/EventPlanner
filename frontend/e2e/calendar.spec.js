import { expect, test } from '@playwright/test';

// This runs in the same database as the other files, so it uses its own month.
const YEAR = new Date().getFullYear() + 1;
const API = process.env.E2E_API || 'http://127.0.0.1:8001';

// Makes four people busy on one day in July, with a created event and one that people still vote on.
async function fillDay(request, day, names, [createdTitle, votingTitle]) {
  const login = await request.post(`${API}/auth/login`, { form: { username: 'admin', password: 'admin123' } });
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
  const at = (hour) => new Date(YEAR, 6, day, hour).toISOString();
  async function post(path, data) {
    const response = await request.post(API + path, { data, headers });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }

  const people = [];
  for (const [index, username] of names.entries()) {
    const user = await post('/users', { username, password: 'password1', is_admin: false });
    await post('/busy', { user_id: user.id, start_time: at(index * 2), end_time: at(index * 2 + 1), is_all_day: false });
    people.push(user.id);
  }
  const addEvent = (title, start, end, isAllDay) => post('/proposals', {
    title, is_all_day: isAllDay, dates: [{ start_time: at(start), end_time: at(end) }], participant_user_ids: people,
  });
  const created = await addEvent(createdTitle, 18, 21, false);
  await post(`/proposals/${created.id}/close`, { outcome: 'created' });
  await addEvent(votingTitle, 0, 24, true);
}

async function openNextYear(page) {
  await page.goto('/');
  await page.getByLabel('Nazwa użytkownika').fill('admin');
  await page.getByLabel('Hasło').fill('admin123');
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
  if (page.viewportSize().width <= 950) await page.locator('.mobile-tabs').getByRole('button', { name: 'Kalendarz' }).click();
  await page.getByRole('button', { name: 'Rok', exact: true }).click();
  await page.getByRole('button', { name: 'Następny' }).click();
}

test('a day in the calendar opens everything on it', async ({ page, request }) => {
  await fillDay(request, 14, ['kalina', 'leon', 'maja', 'natan'], ['Kolacja', 'Spływ']);
  await page.setViewportSize({ width: 1280, height: 850 });
  await openNextYear(page);

  // The year view shows events and names them.
  const day = page.getByRole('button', { name: `14 lipca ${YEAR}` });
  await expect(day).toHaveAccessibleName(/Głosowanie: Spływ\. Utworzone: 18-21 Kolacja\. Zajęte: kalina 0-1, leon 2-3, maja 4-5, natan 6-7/);
  await expect(day.locator('.mark')).toHaveCount(3);
  await page.getByRole('button', { name: 'lipiec', exact: true }).click();

  // The month view has room for some entries, and counts the others.
  await expect(day.getByText('Spływ')).toBeInViewport({ ratio: 1 });
  await expect(day.getByText('18-21 Kolacja')).toBeInViewport({ ratio: 1 });
  await expect(day.locator('.day-more')).toHaveText('+4');
  await expect(day.getByText('natan')).toBeHidden();

  // The keyboard opens and closes the details, and returns to the day.
  await day.press('Enter');
  const details = page.getByRole('dialog', { name: `14 lipca ${YEAR}` });
  await expect(details.locator('.calendar-event')).toHaveCount(6);
  await expect(details).toContainText(`14.07.${YEAR}, 18:00 - 21:00`);
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(day).toBeFocused();

  // An event in the details leads to the list of events.
  await day.click();
  await details.getByRole('button', { name: 'Przejdź do wydarzenia Spływ' }).click();
  await expect(details).toHaveCount(0);
  await expect(page.locator('.proposal-item.opened')).toContainText('Spływ');
});

test('a phone shows the details of a day too', async ({ page, request }) => {
  await fillDay(request, 21, ['olga', 'pawel', 'renata', 'stefan'], ['Teatr', 'Rowery']);
  await page.setViewportSize({ width: 390, height: 780 });
  await openNextYear(page);
  await page.getByRole('button', { name: 'lipiec', exact: true }).click();
  const day = page.getByRole('button', { name: `21 lipca ${YEAR}` });
  // One dot for each of them.
  for (const entry of await day.locator('.busy-users span, .calendar-proposal').all()) await expect(entry).toBeInViewport();
  await day.click();
  const details = page.getByRole('dialog', { name: `21 lipca ${YEAR}` });
  await expect(details.locator('.calendar-event')).toHaveCount(6);
  await details.getByRole('button', { name: 'Przejdź do wydarzenia Teatr' }).click();
  await expect(page.locator('.proposal-item.opened')).toBeInViewport();
});
