import { expect } from '@playwright/test';

const API = process.env.E2E_API || 'http://127.0.0.1:8001';

async function post(path, options) {
  const response = await fetch(`${API}${path}`, { method: 'POST', ...options });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

// Makes a new group as the admin.
export async function newInviteCode() {
  const login = await post('/auth/login', { body: new URLSearchParams({ username: 'admin', password: 'admin123' }) });
  const group = await post('/groups', {
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.access_token}` },
    body: JSON.stringify({ name: 'Zaproszeni' }),
  });
  return group.invite_code;
}

// Creates an account and logs in, but does not join the group from the invite.
export async function register(page, username, password = 'password1') {
  await page.goto(`/#invite=${await newInviteCode()}`);
  await page.getByLabel('Nazwa użytkownika').first().fill(username);
  await page.getByLabel('Hasło').fill(password);
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await page.getByRole('button', { name: 'Nie teraz' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
}
