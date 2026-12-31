import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import { DEFAULT_LANGUAGE, setLanguage } from './i18n.js';

const ANNA = { id: 2, username: 'anna', is_admin: false };
let answers;
let requests;

// Answers like the API: `answers` maps "GET /busy" to a body or to { status, detail }.
beforeEach(() => {
  setLanguage(DEFAULT_LANGUAGE);
  localStorage.clear();
  requests = [];
  answers = {
    'POST /auth/login': { access_token: 'token-1' },
    'GET /users/me': ANNA,
    'GET /users': [ANNA],
    'GET /integrations/google-calendar/status': { available: false, connected: false },
  };
  vi.stubGlobal('fetch', async (url, { method = 'GET', headers = {}, body } = {}) => {
    const path = new URL(url, 'http://localhost').pathname.replace(/^\/api/, '');
    requests.push({ path, method, headers, body });
    const answer = answers[`${method} ${path}`] ?? [];
    return new Response(JSON.stringify(answer), { status: answer.status ?? 200 });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function logIn() {
  fireEvent.change(screen.getByLabelText('Nazwa użytkownika'), { target: { value: ' anna ' } });
  fireEvent.change(screen.getByLabelText('Hasło'), { target: { value: 'password1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Zaloguj' }));
}

const appShown = () => screen.findByRole('button', { name: 'Wyloguj' });
const saveReady = (form) => waitFor(() => expect(form.querySelector('button').getAttribute('aria-disabled')).toBe('false'));
const loginShown = () => screen.findByRole('button', { name: 'Zaloguj' });

describe('App', () => {
  it('logs in with a trimmed name and keeps the token', async () => {
    render(<App />);
    logIn();
    await appShown();
    expect(localStorage.getItem('token')).toBe('token-1');
    expect(String(requests[0].body)).toBe('username=anna&password=password1');
    expect(requests.at(-1).headers.Authorization).toBe('Bearer token-1');
  });

  it('offers a new account only to someone with a valid invite', async () => {
    answers['POST /groups/invite'] = { name: 'Rodzina' };
    render(<App />);
    expect(await screen.findByText(/Poproś o link z zaproszeniem/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Zarejestruj się/ })).toBeNull();
    cleanup();

    window.location.hash = '#invite=abc';
    render(<App />);
    await screen.findByText(/Zaproszenie do grupy „Rodzina”/);
    fireEvent.change(screen.getByLabelText('Nazwa użytkownika'), { target: { value: 'anna' } });
    fireEvent.change(screen.getByLabelText('Hasło'), { target: { value: 'password1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz konto' }));
    await appShown();
    const { body } = requests.find(({ path }) => path === '/auth/register');
    expect(JSON.parse(body)).toEqual({ username: 'anna', password: 'password1', invite_code: 'abc' });
    cleanup();

    localStorage.clear();
    answers['POST /groups/invite'] = { status: 404, detail: 'Nieaktualne' };
    render(<App />);
    await screen.findByText('Nieaktualne');
    expect(screen.queryByRole('button', { name: 'Utwórz konto' })).toBeNull();
    window.location.hash = '';
  });

  it('loads everything once after a login', async () => {
    render(<App />);
    logIn();
    await appShown();
    await waitFor(() => expect(requests.some(({ path }) => path === '/busy/occurrences')).toBe(true));
    const paths = requests.map(({ path }) => path);
    expect(paths).toEqual([...new Set(paths)]);
  });

  it('shows why a login failed and stays on the login page', async () => {
    answers['POST /auth/login'] = { status: 401, detail: 'Bad username or password' };
    render(<App />);
    logIn();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Bad username or password|Nieprawidł/);
    await loginShown();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('returns to the login page when the saved login has expired', async () => {
    localStorage.setItem('token', 'old');
    answers['GET /users/me'] = { status: 401, detail: 'Invalid authentication credentials' };
    render(<App />);
    await loginShown();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('returns to the login page when the login expires while the app is open', async () => {
    localStorage.setItem('token', 'token-1');
    const { container } = render(<App />);
    await screen.findByText('anna', { selector: '.user-meta' });
    answers['POST /busy'] = { status: 401, detail: 'Invalid authentication credentials' };
    fireEvent.submit(container.querySelector('.slot-form'));
    await loginShown();
    expect(screen.getByRole('alert').textContent).toBe('Twoja sesja wygasła. Zaloguj się ponownie.');
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('keeps the login when the server is only unavailable', async () => {
    localStorage.setItem('token', 'token-1');
    answers['GET /users/me'] = { status: 500, detail: 'Awaria' };
    render(<App />);
    expect(await screen.findByText('Awaria')).toBeTruthy();
    expect(localStorage.getItem('token')).toBe('token-1');
  });

  it('clears the name and password from the login page on logout', async () => {
    render(<App />);
    logIn();
    fireEvent.click(await appShown());
    await loginShown();
    expect(screen.getByLabelText('Nazwa użytkownika').value).toBe('');
    expect(screen.getByLabelText('Hasło').value).toBe('');
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('shows an error when saving fails and reloads the data when it works', async () => {
    localStorage.setItem('token', 'token-1');
    const { container } = render(<App />);
    await screen.findByText('anna', { selector: '.user-meta' });
    const form = container.querySelector('.slot-form');

    answers['POST /busy'] = { status: 400, detail: 'Za późno' };
    fireEvent.submit(form);
    expect(await screen.findByText('Za późno')).toBeTruthy();

    answers['POST /busy'] = { id: 5 };
    await saveReady(form);
    const before = requests.length;
    fireEvent.submit(form);
    await waitFor(() => expect(requests.slice(before).map(({ method, path }) => `${method} ${path}`)).toEqual(
      expect.arrayContaining(['POST /busy', 'GET /busy']),
    ));
    await waitFor(() => expect(screen.queryByText('Za późno')).toBeNull());
  });

  it('saves once on a double click', async () => {
    localStorage.setItem('token', 'token-1');
    answers['POST /busy'] = { id: 5 };
    const { container } = render(<App />);
    await screen.findByText('anna', { selector: '.user-meta' });
    const form = container.querySelector('.slot-form');
    const saved = () => requests.filter(({ method, path }) => `${method} ${path}` === 'POST /busy').length;

    fireEvent.submit(form);
    // The first answer has arrived long before the second click.
    await waitFor(() => expect(requests.filter(({ path }) => path === '/busy').length).toBeGreaterThan(2));
    fireEvent.submit(form);
    await saveReady(form);
    expect(saved()).toBe(1);
    fireEvent.submit(form);
    expect(saved()).toBe(2);
  });

  it('asks before it deletes', async () => {
    localStorage.setItem('token', 'token-1');
    answers['GET /busy'] = [{ id: 7, user_id: 2, username: 'anna', start_time: '2026-06-10T00:00:00', end_time: '2026-06-11T00:00:00', is_all_day: true }];
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    render(<App />);
    const deleted = () => requests.filter(({ method }) => method === 'DELETE').map(({ path }) => path);

    const button = await screen.findByRole('button', { name: 'Usuń wpis: anna, 10.06.2026' });
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledWith('Usunąć zajęty termin: anna, 10.06.2026?');
    expect(deleted()).toEqual([]);

    confirm.mockReturnValue(true);
    fireEvent.click(button);
    await waitFor(() => expect(deleted()).toEqual(['/busy/7']));
  });

  it('shows good news as such, and closes it', async () => {
    localStorage.setItem('token', 'token-1');
    window.history.replaceState({}, '', '/?googleCalendar=connected');
    render(<App />);
    const text = await screen.findByText('Google Calendar został połączony.');
    expect(text.closest('[role=status]').className).toContain('success');
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij komunikat' }));
    expect(screen.queryByText('Google Calendar został połączony.')).toBeNull();
  });

  describe('language', () => {
    const choose = (language) => fireEvent.change(screen.getByRole('combobox', { name: /Language/ }), { target: { value: language } });
    const savedInAccount = () => requests.filter(({ path }) => path === '/users/me/language').map(({ body }) => JSON.parse(body).language);

    it('stays Polish until someone chooses another one, and then follows into the account', async () => {
      render(<App />);
      logIn();
      fireEvent.click(await appShown());
      await loginShown();
      expect(savedInAccount()).toEqual([]);

      choose('en');
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'anna' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
      expect(await screen.findByRole('button', { name: 'Log out' })).toBeTruthy();
      await waitFor(() => expect(savedInAccount()).toEqual(['en']));
      expect(requests.at(-1).headers['Accept-Language']).toBe('en');

      choose('pl');
      expect(await appShown()).toBeTruthy();
      await waitFor(() => expect(savedInAccount()).toEqual(['en', 'pl']));
    });

    it('comes from the account on a new device', async () => {
      answers['GET /users/me'] = { ...ANNA, language: 'en' };
      render(<App />);
      logIn();
      expect(await screen.findByRole('button', { name: 'Log out' })).toBeTruthy();
      expect(localStorage.getItem('language')).toBe('en');
      expect(savedInAccount()).toEqual([]);
    });

    it('chosen on the login page wins over the one in the account', async () => {
      answers['GET /users/me'] = { ...ANNA, language: 'en' };
      render(<App />);
      choose('en');
      choose('pl');
      logIn();
      await appShown();
      await waitFor(() => expect(savedInAccount()).toEqual(['pl']));
      expect(screen.getByRole('button', { name: 'Wyloguj' })).toBeTruthy();
    });
  });
});
