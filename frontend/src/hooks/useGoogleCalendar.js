import { useEffect, useState } from 'react';
import { t } from '../i18n.js';

// The key of the text and the kind of message for each result.
const RESULT_MESSAGES = {
  connected: ['googleCalendar.connected', 'success'],
  'sync-error': ['googleCalendar.connectedNotSynced', 'error'],
  cancelled: ['googleCalendar.connectionCancelled', 'info'],
  error: ['googleCalendar.connectionFailed', 'error'],
};

export function useGoogleCalendar({ api, setMessage, setCalendarConnection }) {
  const [calendarBusy, setCalendarBusy] = useState(false);

  // Google sends the user back here with the result in the address.
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('googleCalendar');
    if (!result) return;
    const [key, kind] = RESULT_MESSAGES[result] || ['googleCalendar.unknownResult', 'error'];
    setMessage(t(key), kind);
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  async function connectCalendar() {
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/connect', { method: 'POST' });
      window.location.assign(data.authorization_url);
    } catch (err) {
      setMessage(err.message);
      setCalendarBusy(false);
    }
  }

  async function syncCalendar() {
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/sync', { method: 'POST' });
      setCalendarConnection(data);
      if (data.last_error) setMessage(data.last_error);
      else setMessage(t('googleCalendar.synced'), 'success');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  async function disconnectCalendar() {
    if (!window.confirm(t('googleCalendar.confirmDisconnect'))) {
      return;
    }
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/connection', { method: 'DELETE' });
      setCalendarConnection(data);
      setMessage(t('googleCalendar.disconnected'), 'success');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  return { calendarBusy, connectCalendar, syncCalendar, disconnectCalendar };
}
