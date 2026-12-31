import { useEffect, useState } from 'react';
import { t } from '../i18n.js';

const RESULT_KEYS = {
  connected: 'googleCalendar.connected',
  'sync-error': 'googleCalendar.connectedNotSynced',
  cancelled: 'googleCalendar.connectionCancelled',
  error: 'googleCalendar.connectionFailed',
};

export function useGoogleCalendar({ api, setMessage, setCalendarConnection }) {
  const [calendarBusy, setCalendarBusy] = useState(false);

  // Google sends the user back here with the result in the address.
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('googleCalendar');
    if (!result) return;
    setMessage(t(RESULT_KEYS[result] || 'googleCalendar.unknownResult'));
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
      setMessage(data.last_error || t('googleCalendar.synced'));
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
      setMessage(t('googleCalendar.disconnected'));
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  return { calendarBusy, connectCalendar, syncCalendar, disconnectCalendar };
}
