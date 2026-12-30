import { expect, test } from '@playwright/test';

test('admin can log in, manage a busy period, and switch calendar views', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Nazwa użytkownika').fill('admin');
  await page.getByPlaceholder('Hasło').fill('admin123');
  await page.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(page.getByText('Planowanie wydarzeń')).toBeVisible();
  const busyForm = page.locator('.slot-form');
  await busyForm.getByLabel('Od', { exact: true }).fill('2026-06-10');
  await busyForm.getByLabel('Do', { exact: true }).fill('2026-06-12');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(page.getByText('10.06.2026 - 12.06.2026')).toBeVisible();
  await page.getByRole('button', { name: 'Rok' }).click();
  await expect(page.getByRole('button', { name: 'styczeń' })).toBeVisible();
});

test('admin can end an event as created or cancelled', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Nazwa użytkownika').fill('admin');
  await page.getByPlaceholder('Hasło').fill('admin123');
  await page.getByRole('button', { name: 'Zaloguj' }).click();

  await page.locator('.side-tabs').getByRole('button', { name: 'Użytkownicy' }).click();
  const userForm = page.locator('.user-form');
  await userForm.getByLabel('Nazwa').fill('ania');
  await userForm.getByLabel('Hasło').fill('password1');
  await userForm.getByRole('button', { name: 'Dodaj użytkownika' }).click();
  await expect(page.locator('.user-item', { hasText: 'ania' })).toBeVisible();

  await page.locator('.side-tabs').getByRole('button', { name: 'Wydarzenia' }).click();
  for (const [title, action, label] of [['Ognisko', 'Utwórz', 'Utworzone'], ['Kajaki', 'Odwołaj', 'Odwołane']]) {
    const proposalForm = page.locator('.proposal-form');
    await proposalForm.getByLabel('Nazwa').fill(title);
    await proposalForm.getByRole('checkbox', { name: 'ania' }).check();
    await proposalForm.getByRole('button', { name: 'Dodaj wydarzenie' }).click();
    const event = page.locator('.proposal-item', { hasText: title });
    await expect(event.locator('.status-pill')).toHaveText('Głosowanie');
    await event.getByRole('button', { name: action }).click();
    await expect(event.locator('.status-pill')).toHaveText(label);
    await expect(event.getByRole('button', { name: action })).toHaveCount(0);
  }

  await expect(page.locator('.calendar-proposal', { hasText: 'Ognisko' })).toBeVisible();
  await expect(page.locator('.calendar-proposal', { hasText: 'Kajaki' })).toHaveCount(0);
});
