import { expect, test } from '@playwright/test';

// The first month that starts after next month, so that every date below is in the future.
const now = new Date();
const month = new Date(now.getFullYear(), now.getMonth() + 2, 1);
const pad = (number) => String(number).padStart(2, '0');
const input = (day) => `${month.getFullYear()}-${pad(month.getMonth() + 1)}-${pad(day)}`;
const shown = (day) => `${pad(day)}.${pad(month.getMonth() + 1)}.${month.getFullYear()}`;

async function logIn(page) {
  await page.goto('/');
  await page.getByPlaceholder('Nazwa użytkownika').fill('admin');
  await page.getByPlaceholder('Hasło').fill('admin123');
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByText('Planowanie wydarzeń')).toBeVisible();
}

const openPanel = (page, name) => page.locator('.side-tabs').getByRole('button', { name }).click();

test('busy hours repeat, and events are planned around them', async ({ page }) => {
  await logIn(page);
  await openPanel(page, 'Użytkownicy');
  const userForm = page.locator('.user-form');
  await userForm.getByLabel('Nazwa').fill('zosia');
  await userForm.getByLabel('Hasło').fill('password1');
  await userForm.getByRole('button', { name: 'Dodaj użytkownika' }).click();
  await expect(page.locator('.user-item', { hasText: 'zosia' })).toBeVisible();

  // zosia is busy from 17:00 to 19:00 on the 1st and every 7 days until the 15th.
  await openPanel(page, 'Zajęte');
  const busyForm = page.locator('.slot-form');
  await busyForm.getByLabel('Użytkownik').selectOption('zosia');
  await busyForm.getByLabel('Całodniowe').uncheck();
  await busyForm.getByLabel('Od', { exact: true }).fill(input(1));
  await busyForm.getByLabel('Od godziny').fill('17:00');
  await busyForm.getByLabel('Do', { exact: true }).fill(input(1));
  await busyForm.getByLabel('Do godziny').fill('19:00');
  await busyForm.getByLabel('Powtarzanie').selectOption('Co tydzień');
  await busyForm.getByLabel('Powtarzaj do').fill(input(15));
  await busyForm.getByRole('button', { name: 'Dodaj' }).click();
  const slot = page.locator('.slot-item', { hasText: 'zosia' });
  await expect(slot).toContainText(`${shown(1)}, 17:00 - 19:00`);
  await expect(slot).toContainText('Powtarza się co tydzień');

  const next = page.getByRole('button', { name: 'Następny' });
  await next.click();
  await next.click();
  await expect(page.locator('.busy-users span', { hasText: 'zosia 17-19' })).toHaveCount(3);

  // The form warns about the repeat on the 8th.
  await openPanel(page, 'Wydarzenia');
  const form = page.locator('.proposal-form');
  await form.getByLabel('Nazwa').fill('Planszówki');
  await form.getByLabel('zosia').check();
  await form.locator('input[type=date]').nth(0).fill(input(8));
  await form.locator('input[type=date]').nth(1).fill(input(8));
  await expect(form.locator('.conflict-warning')).toContainText(`zosia: ${shown(8)}, 17:00 - 19:00`);

  // The finder offers the time before and after it. Enter in its fields does not add the event.
  await form.getByRole('button', { name: 'Znajdź wolny termin' }).click();
  await form.getByLabel('Jednostka').selectOption('godziny');
  await form.getByLabel('Szukaj od').fill(input(8));
  await form.getByLabel('Szukaj do').fill(input(8));
  await form.getByLabel('Długość').fill('3');
  await form.getByLabel('Długość').press('Enter');
  const suggestions = form.locator('.date-suggestions button');
  await expect(suggestions).toHaveCount(2);
  await expect(page.locator('.proposal-item', { hasText: 'Planszówki' })).toHaveCount(0);
  await expect(suggestions.nth(0)).toContainText(`${shown(8)}, 08:00 - 11:00`);
  await expect(suggestions.nth(0)).toContainText('wolne do 17:00');
  await suggestions.nth(1).click();
  await form.getByRole('button', { name: 'Usuń termin 1' }).click();
  await expect(form.getByText('W tym terminie wszyscy są wolni.')).toBeVisible();
  await form.getByRole('button', { name: 'Dodaj wydarzenie' }).click();
  await expect(page.locator('.proposal-item', { hasText: 'Planszówki' })).toContainText(`${shown(8)}, 19:00 - 22:00`);

  // Editing the slot changes all of its dates.
  await openPanel(page, 'Zajęte');
  await slot.getByRole('button', { name: 'Edytuj wpis' }).click();
  const edit = page.locator('.slot-edit');
  await expect(edit.getByLabel('Od godziny')).toHaveValue('17:00');
  await expect(edit.getByLabel('Powtarzaj do')).toHaveValue(input(15));
  await edit.getByLabel('Całodniowe').check();
  await edit.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.locator('.busy-day .busy-users span', { hasText: 'zosia' })).toHaveCount(3);
});

test('a whole day stays the same day for people in other time zones', async ({ browser }) => {
  const inZone = async (timezoneId) => {
    const page = await (await browser.newContext({ timezoneId })).newPage();
    await logIn(page);
    return page;
  };
  const kyiv = await inZone('Europe/Kyiv');
  const form = kyiv.locator('.slot-form');
  await form.getByLabel('Od', { exact: true }).fill('2028-06-10');
  await form.getByLabel('Do', { exact: true }).fill('2028-06-10');
  await form.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(kyiv.locator('.slot-item', { hasText: '10.06.2028' })).toBeVisible();

  for (const zone of ['Europe/Warsaw', 'America/New_York']) {
    const page = await inZone(zone);
    await expect(page.locator('.slot-item', { hasText: '10.06.2028' })).toBeVisible();
    await expect(page.locator('.slot-item', { hasText: '.06.2028 - ' })).toHaveCount(0);
  }
});
