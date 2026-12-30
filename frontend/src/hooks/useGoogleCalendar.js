import { useEffect, useState } from 'react';

const RESULT_MESSAGES = {
  connected: 'Google Calendar został połączony.',
  'sync-error': 'Google Calendar został połączony, ale synchronizacja wymaga ponowienia.',
  cancelled: 'Połączenie z Google Calendar zostało anulowane.',
  error: 'Nie udało się połączyć z Google Calendar.',
};

export function useGoogleCalendar({ api, setMessage, setCalendarConnection }) {
  const [calendarBusy, setCalendarBusy] = useState(false);

  // Google sends the user back here with the result in the address.
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('googleCalendar');
    if (!result) return;
    setMessage(RESULT_MESSAGES[result] || 'Nie udało się odczytać odpowiedzi Google Calendar.');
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
      setMessage(data.last_error || 'Google Calendar został zsynchronizowany.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  async function disconnectCalendar() {
    if (!window.confirm('Odłączyć Google Calendar i usunąć przyszłe wydarzenia utworzone przez Event Planner?')) {
      return;
    }
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/connection', { method: 'DELETE' });
      setCalendarConnection(data);
      setMessage('Google Calendar został odłączony.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  return { calendarBusy, connectCalendar, syncCalendar, disconnectCalendar };
}
