import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatApiError, request } from './api.js';

afterEach(() => vi.unstubAllGlobals());

function answer(body, status = 200) {
  const fetch = vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('API requests', () => {
  it('sends JSON with the login token', async () => {
    const fetch = answer({ id: 1 });
    expect(await request('/busy', { method: 'POST', token: 'abc', json: { user_id: 2 } })).toEqual({ id: 1 });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toMatch(/\/busy$/);
    expect(options).toEqual({
      method: 'POST',
      body: '{"user_id":2}',
      headers: { 'Accept-Language': 'pl', 'Content-Type': 'application/json', Authorization: 'Bearer abc' },
    });
  });

  it('sends no token or JSON header when there is none', async () => {
    const fetch = answer([]);
    await request('/busy');
    expect(fetch.mock.calls[0][1]).toEqual({ headers: { 'Accept-Language': 'pl' } });
  });

  it('turns a failed answer into an error with its status', async () => {
    answer({ detail: 'Slot not found' }, 404);
    await expect(request('/busy/9')).rejects.toMatchObject({ message: 'Slot not found', status: 404 });
    answer('<html>Bad gateway</html>', 502);
    await expect(request('/busy')).rejects.toMatchObject({ message: 'Błąd API', status: 502 });
  });

  it('lists every field that failed validation', () => {
    expect(formatApiError({ detail: [
      { loc: ['body', 'username'], msg: 'Nazwa: za krótka.' },
      { loc: ['body', 'password'], msg: 'Hasło: za krótkie.' },
    ] })).toBe('Nazwa: za krótka. Hasło: za krótkie.');
  });
});
