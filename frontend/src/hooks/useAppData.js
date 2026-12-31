import { useEffect, useState } from 'react';
import { t } from '../i18n.js';
import { request } from '../utils/api.js';

const EMPTY_DATA = {
  currentUser: null,
  users: [],
  groups: [],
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
    const groups = await request('/groups', options);
    const calendarConnection = await request('/integrations/google-calendar/status', options);
    setData({ currentUser, users, groups, busy, proposals, calendarConnection });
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
      showError(err);
    }
  }

  function reload() {
    loadData().catch(showError);
  }

  // A login ends after a week, when the password changes, and when the account is deleted.
  function showError(err) {
    if (err.status === 401) logout();
    setMessage(err.status === 401 ? t('auth.sessionExpired') : err.message);
  }

  async function startSession(accessToken) {
    await loadData(accessToken);
    localStorage.setItem('token', accessToken);
    setToken(accessToken);
  }

  // The API ends every login of this person and returns a new one for this device.
  async function changePassword(currentPassword, newPassword) {
    const login = await api('/users/me/password', {
      method: 'POST',
      json: { current_password: currentPassword, new_password: newPassword },
    });
    await startSession(login.access_token);
  }

  async function submitAuth({ mode, username, password, inviteCode }) {
    setMessage('');
    const cleanUsername = username.trim();
    try {
      if (mode === 'register') {
        await request('/auth/register', { method: 'POST', json: { username: cleanUsername, password, invite_code: inviteCode } });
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
        throw new Error(t('auth.noToken'));
      }
      await startSession(login.access_token);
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
    loadData(token).catch(showError);
  }, [token]);

  return { ...data, token, message, setMessage, setCalendarConnection, api, save, reload, submitAuth, startSession, changePassword, logout };
}
