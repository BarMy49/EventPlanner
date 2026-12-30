import { expect, test } from '@playwright/test';

// This runs in the same database as the other files, so it uses its own names and dates.
const tab = (page, name) => page.locator('.side-tabs').getByRole('button', { name }).click();

async function logIn(page, username, password) {
  await page.goto('/');
  await page.getByPlaceholder('Nazwa użytkownika').fill(username);
  await page.getByPlaceholder('Hasło').fill(password);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
}

test('admin can add, edit and delete a user', async ({ page }) => {
  await logIn(page, 'admin', 'admin123');
  await tab(page, 'Użytkownicy');
  const form = page.locator('.user-form');
  await form.getByLabel('Nazwa').fill('zenek');
  await form.getByLabel('Hasło').fill('password1');
  await form.getByRole('button', { name: 'Dodaj użytkownika' }).click();

  await page.locator('.user-item', { hasText: 'zenek' }).getByTitle('Edytuj użytkownika').click();
  const edit = page.locator('.user-edit');
  await edit.getByLabel('Nazwa').fill('zenon');
  await edit.getByLabel('Nowe hasło').fill('password2');
  await edit.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.locator('.user-item', { hasText: 'zenon' })).toBeVisible();
  await page.getByRole('button', { name: 'Wyloguj' }).click();

  await logIn(page, 'zenon', 'password2');
  await page.getByRole('button', { name: 'Wyloguj' }).click();

  await logIn(page, 'admin', 'admin123');
  await tab(page, 'Użytkownicy');
  await page.locator('.user-item', { hasText: 'zenon' }).getByTitle('Usuń użytkownika').click();
  await expect(page.locator('.user-item', { hasText: 'zenon' })).toHaveCount(0);
});

test('a busy date can be edited and deleted', async ({ page }) => {
  await logIn(page, 'admin', 'admin123');
  const form = page.locator('.slot-form');
  await form.getByLabel('Od', { exact: true }).fill('2027-09-10');
  await form.getByLabel('Do', { exact: true }).fill('2027-09-12');
  await form.getByRole('button', { name: 'Dodaj', exact: true }).click();

  await page.locator('.slot-item', { hasText: '10.09.2027 - 12.09.2027' }).getByTitle('Edytuj wpis').click();
  const edit = page.locator('.slot-edit');
  await edit.getByLabel('Do', { exact: true }).fill('2027-09-15');
  await edit.getByRole('button', { name: 'Zapisz' }).click();

  const changed = page.locator('.slot-item', { hasText: '10.09.2027 - 15.09.2027' });
  await changed.getByTitle('Usuń wpis').click();
  await expect(changed).toHaveCount(0);
});
