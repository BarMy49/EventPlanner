import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n.js';
import { request } from '../utils/api.js';

const NO_MESSAGE = { text: '', kind: 'error' };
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
  const [message, setMessageState] = useState(NO_MESSAGE);
  // Unlike `token`, this one is up to date also in requests that started before a login or logout.
  const activeToken = useRef(token);
  const latestLoad = useRef(0);

  // `kind` is "error", "success" or "info". An empty text removes the message.
  function setMessage(text, kind = 'error') {
    setMessageState({ text, kind });
  }

  function showError(err) {
    setMessage(err.message);
  }

  // A login ends after a week, when the password changes, and when the account is deleted.
  // Whichever request finds out first brings the login page back.
  async function api(path, options) {
    const { token: usedToken, ...rest } = { token, ...options };
    try {
      return await request(path, { token: usedToken, ...rest });
    } catch (err) {
      if (err.status === 401 && usedToken === activeToken.current) {
        logout();
        err.message = t('auth.sessionExpired');
        showError(err);
      }
      throw err;
    }
  }

  async function fetchData(authToken) {
    const load = (path) => api(path, { token: authToken });
    const [currentUser, users, groups, busy, proposals, calendarConnection] = await Promise.all([
      load('/users/me'),
      load('/users'),
      load('/groups'),
      load('/busy'),
      load('/proposals'),
      load('/integrations/google-calendar/status'),
    ]);
    return { currentUser, users, groups, busy, proposals, calendarConnection };
  }

  async function loadData() {
    const load = ++latestLoad.current;
    const loaded = await fetchData(token);
    // A later load, login or logout makes this one out of date.
    if (load === latestLoad.current) setData(loaded);
  }

  function changeSession(accessToken, sessionData) {
    latestLoad.current += 1;
    activeToken.current = accessToken;
    if (accessToken) localStorage.setItem('token', accessToken);
    else localStorage.removeItem('token');
    setToken(accessToken);
    setData(sessionData);
  }

  function logout() {
    changeSession('', EMPTY_DATA);
  }

  async function startSession(accessToken) {
    changeSession(accessToken, await fetchData(accessToken));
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
      showError(err);
    }
  }

  function setCalendarConnection(calendarConnection) {
    setData((previous) => ({ ...previous, calendarConnection }));
  }

  // A login made on this page loads the data itself.
  useEffect(() => {
    if (token) reload();
  }, []);

  return { ...data, token, message, setMessage, setCalendarConnection, api, save, reload, submitAuth, startSession, changePassword, logout };
}
