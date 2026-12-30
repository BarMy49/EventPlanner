import { expect, test } from '@playwright/test';

const PASSWORD = 'password1';

async function openPanel(page, name) {
  await page.locator('.side-tabs').getByRole('button', { name }).click();
}

async function register(page, username) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Zarejestruj się' }).click();
  await fillLogin(page, username, PASSWORD);
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
}

async function logIn(page, username, password) {
  await page.goto('/');
  await fillLogin(page, username, password);
  await page.getByRole('button', { name: 'Zaloguj' }).click();
}

async function fillLogin(page, username, password) {
  await page.getByPlaceholder('Nazwa użytkownika').first().fill(username);
  await page.getByPlaceholder('Hasło').fill(password);
}

test('people see each other only after joining the same group', async ({ page, browser }) => {
  page.on('dialog', (dialog) => dialog.accept());
  await register(page, 'grazyna');
  await expect(page.getByText('Nie należysz jeszcze do żadnej grupy')).toBeVisible();
  await page.getByRole('button', { name: 'Przejdź do grup' }).click();
  await page.getByLabel('Nowa grupa').fill('Rodzina');
  await page.getByRole('button', { name: 'Utwórz grupę' }).click();
  const invite = await page.getByLabel('Link z zaproszeniem').inputValue();
  await expect(page.getByText('Nie należysz jeszcze do żadnej grupy')).toHaveCount(0);

  const other = await (await browser.newContext()).newPage();
  await other.goto(invite);
  await expect(other.getByText('Zaproszenie do grupy „Rodzina”')).toBeVisible();
  await fillLogin(other, 'henryk', PASSWORD);
  await other.getByRole('button', { name: 'Utwórz konto' }).click();
  await openPanel(other, 'Użytkownicy');
  await expect(other.locator('.user-item', { hasText: 'grazyna' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Dołącz' }).click();
  await expect(other.locator('.group-members')).toHaveText(/grazyna.*henryk/);
  expect(other.url()).not.toContain('invite');

  await page.reload();
  await openPanel(page, 'Wydarzenia');
  await expect(page.getByRole('checkbox', { name: 'henryk' })).toBeVisible();
  await openPanel(page, 'Grupy');
  await page.getByRole('button', { name: 'Usuń henryk z grupy' }).click();
  await expect(page.locator('.group-members')).not.toContainText('henryk');
  await openPanel(page, 'Wydarzenia');
  await expect(page.getByRole('checkbox', { name: 'henryk' })).toHaveCount(0);
});

test('a person changes their password and gets back in with a link from the admin', async ({ page, browser }) => {
  await register(page, 'irena');
  await openPanel(page, 'Użytkownicy');
  await page.getByRole('button', { name: 'Zmień hasło' }).click();
  await page.getByLabel('Obecne hasło').fill('nie-to-haslo');
  await page.getByLabel('Nowe hasło', { exact: true }).fill('password2');
  await page.getByLabel('Powtórz nowe hasło').fill('password2');
  await page.getByRole('button', { name: 'Zapisz hasło' }).click();
  await expect(page.getByText('Obecne hasło jest nieprawidłowe.')).toBeVisible();
  await page.getByLabel('Obecne hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zapisz hasło' }).click();
  await expect(page.getByText('Hasło zostało zmienione.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await logIn(admin, 'admin', 'admin123');
  await openPanel(admin, 'Użytkownicy');
  await admin.getByRole('button', { name: 'Utwórz link do zmiany hasła dla irena' }).click();
  const link = await admin.getByLabel('Link do ustawienia nowego hasła').inputValue();

  const phone = await (await browser.newContext()).newPage();
  await phone.goto(link);
  await expect(phone.getByLabel('Konto')).toHaveValue('irena');
  await phone.getByLabel('Nowe hasło', { exact: true }).fill('password3');
  await phone.getByLabel('Powtórz nowe hasło').fill('password3');
  await phone.getByRole('button', { name: 'Zapisz i zaloguj' }).click();
  await expect(phone.getByText('Planowanie wydarzeń')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Twoja sesja wygasła. Zaloguj się ponownie.')).toBeVisible();
  await phone.goto('about:blank');
  await phone.goto(link);
  await expect(phone.getByText('Ten link wygasł albo został już użyty.')).toBeVisible();
});
