import { expect, test } from '@playwright/test';

// This runs in the same database as the other files, so it uses its own names and dates.
const tab = (page, name) => page.locator('.side-tabs').getByRole('button', { name }).click();

async function logIn(page, username, password) {
  await page.goto('/');
  await page.getByLabel('Nazwa użytkownika').fill(username);
  await page.getByLabel('Hasło').fill(password);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
}

// Agrees to every question that the browser shows, and collects them.
function answerQuestions(page) {
  const questions = [];
  page.on('dialog', (dialog) => { questions.push(dialog.message()); dialog.accept(); });
  return questions;
}

test('admin can add, edit and delete a user', async ({ page }) => {
  const questions = answerQuestions(page);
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
  expect(questions).toEqual([expect.stringContaining('Usunąć użytkownika zenon?')]);
});

test('a busy date can be edited and deleted', async ({ page }) => {
  const questions = answerQuestions(page);
  await logIn(page, 'admin', 'admin123');
  const form = page.locator('.slot-form');
  await form.getByLabel('Od', { exact: true }).fill('2027-09-10');
  await form.getByLabel('Do', { exact: true }).fill('2027-09-12');
  // A double click adds it once.
  await form.getByRole('button', { name: 'Dodaj', exact: true }).dblclick();

  await page.locator('.slot-item', { hasText: '10.09.2027 - 12.09.2027' }).getByTitle('Edytuj wpis').click();
  const edit = page.locator('.slot-edit');
  await edit.getByLabel('Do', { exact: true }).fill('2027-09-15');
  await edit.getByRole('button', { name: 'Zapisz' }).click();

  const changed = page.locator('.slot-item', { hasText: '10.09.2027 - 15.09.2027' });
  await changed.getByTitle('Usuń wpis').click();
  await expect(changed).toHaveCount(0);
  expect(questions).toEqual(['Usunąć zajęty termin: admin, 10.09.2027 - 15.09.2027?']);
});
