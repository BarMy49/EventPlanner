import { expect, test } from '@playwright/test';
import { newInviteCode } from './helpers.js';

test('a person switches to English and keeps it on another device', async ({ page, browser }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Logowanie' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('English');
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.getByPlaceholder('Username').fill('emily');
  await page.getByPlaceholder('Password').fill('password1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Wrong username or password.')).toBeVisible();
  await expect(page.getByText('No account yet? Ask for an invite link to a group.')).toBeVisible();
  await page.goto(`/#invite=${await newInviteCode()}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('heading', { name: 'Event planning' })).toBeVisible();

  const form = page.locator('.slot-form');
  await form.getByLabel('From', { exact: true }).fill('2027-03-01');
  await form.getByLabel('To', { exact: true }).fill('2027-03-01');
  await form.getByLabel('Repeat', { exact: true }).selectOption('Every week');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('.slot-item')).toContainText('01/03/2027');
  await expect(page.locator('.slot-item')).toContainText('Repeats every week (Monday)');
  await page.getByRole('button', { name: 'Year view' }).click();
  await expect(page.getByRole('button', { name: 'January' })).toBeVisible();

  // Another device starts in Polish and follows the account after the login.
  const phone = await (await browser.newContext()).newPage();
  await phone.goto('/');
  await phone.getByPlaceholder('Nazwa użytkownika').fill('emily');
  await phone.getByPlaceholder('Hasło').fill('password1');
  await phone.getByRole('button', { name: 'Zaloguj' }).click();
  await expect(phone.getByRole('button', { name: 'Log out' })).toBeVisible();
  await phone.getByRole('combobox', { name: 'Language' }).selectOption('Polski');
  await expect(phone.getByRole('button', { name: 'Wyloguj' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
});
