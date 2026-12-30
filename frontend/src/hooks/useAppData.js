import { useEffect, useState } from 'react';
import { request } from '../utils/api.js';

const EMPTY_DATA = {
  currentUser: null,
  users: [],
  busy: [],
  proposals: [],
  calendarConnection: null,
};

// Holds the login, everything loaded from the API, and the message shown to the user.
export function useAppData() {
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [data, setData] = useState(EMPTY_DATA);
  const [message, setMessage] = useState('');

  function api(path, options) {
    return request(path, { token, ...options });
  }

  async function loadData(authToken = token) {
    if (!authToken) return;
    const options = { token: authToken };
    const currentUser = await request('/users/me', options);
    const busy = await request('/busy', options);
    const proposals = await request('/proposals', options);
    const users = await request('/users', options);
    const calendarConnection = await request('/integrations/google-calendar/status', options);
    setData({ currentUser, users, busy, proposals, calendarConnection });
  }

  // Runs one change, then `onSaved` (for example to clear a form), then reloads the data.
  // Anything thrown on the way, including by `change` itself, is shown as the message.
  async function save(change, onSaved) {
    setMessage('');
    try {
      await change();
      onSaved?.();
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function submitAuth({ mode, username, password }) {
    setMessage('');
    const cleanUsername = username.trim();
    try {
      if (mode === 'register') {
        await request('/auth/register', { method: 'POST', json: { username: cleanUsername, password } });
      }
      const form = new URLSearchParams();
      form.append('username', cleanUsername);
      form.append('password', password);
      const login = await request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      if (!login.access_token) {
        throw new Error('Logowanie nie zwróciło tokena dostępu.');
      }
      await loadData(login.access_token);
      localStorage.setItem('token', login.access_token);
      setToken(login.access_token);
    } catch (err) {
      localStorage.removeItem('token');
      setToken('');
      setMessage(err.message);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    setToken('');
    setData(EMPTY_DATA);
  }

  function setCalendarConnection(calendarConnection) {
    setData((previous) => ({ ...previous, calendarConnection }));
  }

  useEffect(() => {
    if (!token) return;
    loadData(token).catch((err) => {
      if (err.status === 401 || err.status === 403) logout();
      setMessage(err.message);
    });
  }, [token]);

  return { ...data, token, message, setMessage, setCalendarConnection, api, save, submitAuth, logout };
}
