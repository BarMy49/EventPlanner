import { expect, test } from '@playwright/test';

const PASSWORD = 'password1';
// The first month that starts after next month, so that every date below is in the future.
const now = new Date();
const month = new Date(now.getFullYear(), now.getMonth() + 2, 1);
const pad = (number) => String(number).padStart(2, '0');
const input = (day) => `${month.getFullYear()}-${pad(month.getMonth() + 1)}-${pad(day)}`;
const shown = (day) => `${pad(day)}.${pad(month.getMonth() + 1)}.${month.getFullYear()}`;

const openEvents = (page) => page.locator('.side-tabs').getByRole('button', { name: 'Wydarzenia' }).click();
const eventCalled = (page, title) => page.locator('.proposal-item', { hasText: title });

async function register(browser, name) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Zarejestruj się' }).click();
  await page.getByPlaceholder('Nazwa użytkownika').first().fill(name);
  await page.getByPlaceholder('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(page.getByRole('button', { name: 'Wyloguj' })).toBeVisible();
  return page;
}

// Three people in one group, each in their own browser. The first one plans the events.
async function openGroup(browser, names) {
  const [author, ...others] = await Promise.all(names.map((name) => register(browser, name)));
  await author.locator('.side-tabs').getByRole('button', { name: 'Grupy' }).click();
  await author.getByLabel('Nowa grupa').fill('Ekipa');
  await author.getByRole('button', { name: 'Utwórz grupę' }).click();
  const invite = await author.getByLabel('Link z zaproszeniem').inputValue();
  for (const page of others) {
    await page.goto('about:blank');
    await page.goto(invite);
    await page.getByRole('button', { name: 'Dołącz' }).click();
    await expect(page.locator('.group-members')).toContainText(names[0]);
  }
  await author.reload();
  await openEvents(author);
  return [author, ...others];
}

async function addEvent(page, title, people, days) {
  const form = page.locator('.proposals-card > .proposal-form');
  await form.getByLabel('Nazwa').fill(title);
  for (const name of people) await form.getByLabel(name).check();
  for (const [index, day] of days.entries()) {
    if (index > 0) await form.getByRole('button', { name: 'Dodaj kolejny termin' }).click();
    const fields = form.locator('.proposal-date-fields').nth(index);
    await fields.getByLabel('Od').fill(input(day));
    await fields.getByLabel('Do').fill(input(day));
  }
  await form.getByRole('button', { name: 'Dodaj wydarzenie' }).click();
  await expect(eventCalled(page, title)).toBeVisible();
}

test('people vote on several dates and learn the result from the bell', async ({ browser }) => {
  const [ola, piotr, rafal] = await openGroup(browser, ['ola', 'piotr', 'rafal']);
  await addEvent(ola, 'Żagle', ['piotr', 'rafal'], [10, 17]);
  const event = eventCalled(ola, 'Żagle');
  await expect(event).toContainText('2 terminy');
  await expect(event).toContainText('Jeszcze bez głosu: piotr, rafal');
  await expect(event).toContainText(`Głosowanie trwa do ${shown(10)}, 00:00`);

  // The notification leads to the event.
  await piotr.reload();
  await piotr.getByRole('button', { name: 'Powiadomienia, nowe: 1' }).click();
  await piotr.locator('.notification', { hasText: 'Nowe głosowanie: Żagle' }).click();
  await expect(piotr.getByRole('button', { name: 'Powiadomienia', exact: true })).toBeVisible();
  const vote = async (page, day, answer) => {
    const button = eventCalled(page, 'Żagle').getByRole('group', { name: shown(day) }).getByRole('button', { name: answer });
    await button.click();
    return button;
  };
  await expect(await vote(piotr, 10, 'Przeciw')).toHaveAttribute('aria-pressed', 'true');
  await expect(eventCalled(piotr, 'Żagle')).toContainText('Jeszcze bez głosu: piotr, rafal');
  await vote(piotr, 17, 'Za');
  await expect(eventCalled(piotr, 'Żagle')).toContainText('Jeszcze bez głosu: rafal');

  // The last vote ends the voting and picks the better date.
  await rafal.goto('/?wydarzenie=999');
  await expect(rafal).toHaveURL('/');
  await expect(await vote(rafal, 10, 'Za')).toHaveAttribute('aria-pressed', 'true');
  await vote(rafal, 17, 'Za');
  await expect(eventCalled(rafal, 'Żagle').locator('.status-pill').first()).toHaveText('Utworzone');
  await expect(eventCalled(rafal, 'Żagle').getByRole('group', { name: shown(17) })).toContainText('Wybrany');

  await ola.reload();
  await ola.getByRole('button', { name: 'Powiadomienia, nowe: 1' }).click();
  await expect(ola.locator('.notification')).toHaveText(new RegExp(`Utworzone: Żagle.*${shown(17)}`));
  await ola.keyboard.press('Escape');
  await ola.getByRole('button', { name: 'Następny' }).click();
  await ola.getByRole('button', { name: 'Następny' }).click();
  await expect(ola.locator('.calendar-proposal', { hasText: 'Żagle' })).toHaveCount(1);
});

test('the author edits an event, sets a deadline and creates it', async ({ browser }) => {
  const [sylwia, tomek] = await openGroup(browser, ['sylwia', 'tomek']);
  await addEvent(sylwia, 'Narty', ['tomek'], [5]);
  await tomek.reload();
  await openEvents(tomek);
  await eventCalled(tomek, 'Narty').getByRole('button', { name: 'Za' }).waitFor();
  await expect(eventCalled(tomek, 'Narty').getByRole('button', { name: 'Edytuj wydarzenie' })).toHaveCount(0);

  await eventCalled(sylwia, 'Narty').getByRole('button', { name: 'Edytuj wydarzenie' }).click();
  const form = sylwia.locator('.proposal-item .proposal-form');
  await form.getByLabel('Nazwa').fill('Narty biegowe');
  await form.getByLabel('Całodniowe').uncheck();
  await form.getByLabel('Od, godzina').fill('10:00');
  await form.getByLabel('Do, godzina').fill('12:30');
  await form.getByLabel('Koniec głosowania').fill(`${input(5)}T18:00`);
  await form.getByRole('button', { name: 'Zapisz' }).click();
  await expect(sylwia.getByText('Głosowanie musi się skończyć przed końcem pierwszego terminu.')).toBeVisible();
  await form.getByLabel('Koniec głosowania').fill(`${input(3)}T18:00`);
  await form.getByRole('button', { name: 'Zapisz' }).click();
  const event = eventCalled(sylwia, 'Narty biegowe');
  await expect(event).toContainText(`${shown(5)}, 10:00 - 12:30`);
  await expect(event).toContainText(`Głosowanie trwa do ${shown(3)}, 18:00`);

  await event.getByRole('button', { name: 'Utwórz' }).click();
  await expect(event.locator('.status-pill')).toHaveText('Utworzone');
  await expect(event.getByRole('button', { name: 'Edytuj wydarzenie' })).toHaveCount(0);
  await tomek.reload();
  await tomek.getByRole('button', { name: 'Powiadomienia, nowe: 3' }).click();
  await expect(tomek.locator('.notification b')).toHaveText(['Utworzone: Narty biegowe', 'Nowe terminy: Narty biegowe', 'Nowe głosowanie: Narty']);
});
