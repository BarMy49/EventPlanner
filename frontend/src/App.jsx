import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Pencil,
  LogOut,
  Plus,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import CalendarPanel from './components/CalendarPanel.jsx';
import AppHeader from './components/AppHeader.jsx';
import AuthPage from './components/AuthPage.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import { API, authHeaders, formatApiError } from './utils/api.js';
import {
  MONTH_FORMATTER,
  YEAR_FORMATTER,
  addMonths,
  addYears,
  buildBusyPayload,
  buildProposalPayload,
  formatProposalParticipants,
  formatSlotDateRange,
  formatProposalDateRange,
  getSlotEndInputValue,
  getSlotStartInputValue,
  proposalStatusLabel,
  startOfDay,
  toDateInputValue,
  updateRangeEnd,
  updateRangeStart,
  voteLabel,
} from './utils/calendar.js';
import { THEME_ANIMATION_MS, getInitialTheme } from './utils/theme.js';

function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [currentUser, setCurrentUser] = useState(null);
  const [users, setUsers] = useState([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [visibleDate, setVisibleDate] = useState(startOfDay(new Date()));
  const [calendarView, setCalendarView] = useState('month');
  const [leftPanel, setLeftPanel] = useState('slots');
  const [mobilePanel, setMobilePanel] = useState('slots');
  const [theme, setTheme] = useState(getInitialTheme);
  const [start, setStart] = useState(toDateInputValue(new Date()));
  const [end, setEnd] = useState(toDateInputValue(new Date()));
  const [proposalTitle, setProposalTitle] = useState('');
  const [proposalStart, setProposalStart] = useState(toDateInputValue(new Date()));
  const [proposalEnd, setProposalEnd] = useState(toDateInputValue(new Date()));
  const [proposalIsAllDay, setProposalIsAllDay] = useState(true);
  const [proposalStartTime, setProposalStartTime] = useState("12:00");
  const [proposalEndTime, setProposalEndTime] = useState("13:00");
  const [proposalParticipantIds, setProposalParticipantIds] = useState([]);
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserIsAdmin, setNewUserIsAdmin] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [editingSlotId, setEditingSlotId] = useState(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editUserId, setEditUserId] = useState('');
  const [editingManagedUserId, setEditingManagedUserId] = useState(null);
  const [editManagedUsername, setEditManagedUsername] = useState('');
  const [editManagedPassword, setEditManagedPassword] = useState('');
  const [editManagedIsAdmin, setEditManagedIsAdmin] = useState(false);
  const themeAnimationTimer = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => () => {
    window.clearTimeout(themeAnimationTimer.current);
  }, []);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('googleCalendar');
    if (!result) return;
    const messages = {
      connected: 'Google Calendar został połączony.',
      'sync-error': 'Google Calendar został połączony, ale synchronizacja wymaga ponowienia.',
      cancelled: 'Połączenie z Google Calendar zostało anulowane.',
      error: 'Nie udało się połączyć z Google Calendar.',
    };
    setMessage(messages[result] || 'Nie udało się odczytać odpowiedzi Google Calendar.');
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  function toggleTheme() {
    const root = document.documentElement;
    window.clearTimeout(themeAnimationTimer.current);
    root.dataset.themeChanging = 'true';
    setTheme((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'));
    themeAnimationTimer.current = window.setTimeout(() => {
      delete root.dataset.themeChanging;
    }, THEME_ANIMATION_MS);
  }

  async function api(path, options = {}) {
    const res = await fetch(`${API}${path}`, options);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const error = new Error(formatApiError(err));
      error.status = res.status;
      throw error;
    }
    return res.json();
  }

  async function submitAuth(e) {
    e.preventDefault();
    setMessage('');
    const cleanUsername = username.trim();
    try {
      if (mode === 'register') {
        await api('/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUsername, password }),
        });
      }
      const form = new URLSearchParams();
      form.append('username', cleanUsername);
      form.append('password', password);
      const data = await api('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      if (!data.access_token) {
        throw new Error('Logowanie nie zwróciło tokena dostępu.');
      }
      await loadData(data.access_token);
      localStorage.setItem('token', data.access_token);
      setToken(data.access_token);
    } catch (err) {
      localStorage.removeItem('token');
      setToken('');
      setMessage(err.message);
    }
  }

  async function loadData(authToken = token) {
    if (!authToken) return;
    const headers = authHeaders(authToken);
    const meData = await api('/users/me', { headers });
    const busyData = await api('/busy', { headers });
    const proposalsData = await api('/proposals', { headers });
    const usersData = await api('/users', { headers });
    const calendarData = await api('/integrations/google-calendar/status', { headers });
    setCurrentUser(meData);
    setBusy(busyData);
    setProposals(proposalsData);
    setUsers(usersData);
    setCalendarConnection(calendarData);
    const selectableParticipantIds = new Set(
      usersData
        .filter((user) => user.id !== meData.id)
        .map((user) => String(user.id)),
    );
    setProposalParticipantIds((previous) => (
      previous.filter((userId) => selectableParticipantIds.has(userId))
    ));

    if (meData.is_admin) {
      setSelectedUserId((previous) => (
        usersData.some((user) => String(user.id) === previous) ? previous : String(meData.id)
      ));
    } else {
      setSelectedUserId('');
    }
  }

  useEffect(() => {
    if (!token) return;
    loadData(token).catch((err) => {
      if (err.status === 401 || err.status === 403) {
        localStorage.removeItem('token');
        setToken('');
        setCurrentUser(null);
        setUsers([]);
        setBusy([]);
        setProposals([]);
        setCalendarConnection(null);
        setProposalParticipantIds([]);
        setSelectedUserId('');
        cancelEditing();
        cancelManagedUserEditing();
      }
      setMessage(err.message);
    });
  }, [token]);

  async function addBusy(e) {
    e.preventDefault();
    setMessage('');
    try {
      if (currentUser?.is_admin && !selectedUserId) {
        throw new Error('Wybierz użytkownika dla nowego terminu.');
      }
      const payload = buildBusyPayload(start, end, currentUser?.is_admin ? selectedUserId : null);
      await api('/busy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify(payload),
      });
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function addProposal(e) {
    e.preventDefault();
    setMessage('');
    try {
      const payload = buildProposalPayload(proposalTitle, proposalStart, proposalEnd, proposalParticipantIds, proposalIsAllDay, proposalStartTime, proposalEndTime);
      await api('/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify(payload),
      });
      setProposalTitle('');
      setProposalParticipantIds([]);
      setProposalIsAllDay(true);
      setProposalStartTime('12:00');
      setProposalEndTime('13:00');
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function voteProposal(id, vote) {
    setMessage('');
    try {
      await api(`/proposals/${id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ vote }),
      });
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function endProposal(id, outcome) {
    setMessage('');
    try {
      await api(`/proposals/${id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ outcome }),
      });
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function deleteProposal(id) {
    setMessage('');
    try {
      await api(`/proposals/${id}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  function toggleProposalParticipant(userId) {
    const participantId = String(userId);
    setProposalParticipantIds((previous) => (
      previous.includes(participantId)
        ? previous.filter((id) => id !== participantId)
        : [...previous, participantId]
    ));
  }

  async function createManagedUser(e) {
    e.preventDefault();
    setMessage('');
    try {
      await api('/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({
          username: newUserUsername.trim(),
          password: newUserPassword,
          is_admin: newUserIsAdmin,
        }),
      });
      setNewUserUsername('');
      setNewUserPassword('');
      setNewUserIsAdmin(false);
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  function startEditingManagedUser(user) {
    setMessage('');
    setEditingManagedUserId(user.id);
    setEditManagedUsername(user.username);
    setEditManagedPassword('');
    setEditManagedIsAdmin(Boolean(user.is_admin));
  }

  function cancelManagedUserEditing() {
    setEditingManagedUserId(null);
    setEditManagedUsername('');
    setEditManagedPassword('');
    setEditManagedIsAdmin(false);
  }

  async function updateManagedUser(id) {
    setMessage('');
    try {
      const payload = {
        username: editManagedUsername.trim(),
        is_admin: editManagedIsAdmin,
      };
      if (editManagedPassword) {
        payload.password = editManagedPassword;
      }

      await api(`/users/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify(payload),
      });
      cancelManagedUserEditing();
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function deleteManagedUser(id) {
    setMessage('');
    try {
      await api(`/users/${id}`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      if (editingManagedUserId === id) {
        cancelManagedUserEditing();
      }
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  function startEditing(slot) {
    setMessage('');
    setEditingSlotId(slot.id);
    setEditStart(getSlotStartInputValue(slot));
    setEditEnd(getSlotEndInputValue(slot));
    setEditUserId(String(slot.user_id));
  }

  function cancelEditing() {
    setEditingSlotId(null);
    setEditStart('');
    setEditEnd('');
    setEditUserId('');
  }

  async function updateBusy(id) {
    setMessage('');
    try {
      if (currentUser?.is_admin && !editUserId) {
        throw new Error('Wybierz użytkownika dla edytowanego terminu.');
      }
      const payload = buildBusyPayload(editStart, editEnd, currentUser?.is_admin ? editUserId : null);
      await api(`/busy/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify(payload),
      });
      cancelEditing();
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function deleteBusy(id) {
    setMessage('');
    try {
      await api(`/busy/${id}`, { method: 'DELETE', headers: authHeaders(token) });
      if (editingSlotId === id) {
        cancelEditing();
      }
      await loadData();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function connectGoogleCalendar() {
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/connect', {
        method: 'POST',
        headers: authHeaders(token),
      });
      window.location.assign(data.authorization_url);
    } catch (err) {
      setMessage(err.message);
      setCalendarBusy(false);
    }
  }

  async function syncGoogleCalendar() {
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/sync', {
        method: 'POST',
        headers: authHeaders(token),
      });
      setCalendarConnection(data);
      setMessage(data.last_error || 'Google Calendar został zsynchronizowany.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  async function disconnectGoogleCalendar() {
    if (!window.confirm('Odłączyć Google Calendar i usunąć przyszłe wydarzenia utworzone przez Event Planner?')) {
      return;
    }
    setMessage('');
    setCalendarBusy(true);
    try {
      const data = await api('/integrations/google-calendar/connection', {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      setCalendarConnection(data);
      setMessage('Google Calendar został odłączony.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCalendarBusy(false);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    setToken('');
    setCurrentUser(null);
    setUsers([]);
    setBusy([]);
    setProposals([]);
    setCalendarConnection(null);
    setProposalParticipantIds([]);
    setSelectedUserId('');
    cancelEditing();
    cancelManagedUserEditing();
  }

  function navigateCalendar(direction) {
    setVisibleDate((date) => (
      calendarView === 'year' ? addYears(date, direction) : addMonths(date, direction)
    ));
  }

  function openMonth(date) {
    setVisibleDate(date);
    setCalendarView('month');
  }

  const calendarTitle = calendarView === 'year'
    ? YEAR_FORMATTER.format(visibleDate)
    : MONTH_FORMATTER.format(visibleDate);
  const isAdmin = Boolean(currentUser?.is_admin);
  const proposalParticipantOptions = users.filter((user) => user.id !== currentUser?.id);
  const canManageSlot = (slot) => isAdmin || slot.user_id === currentUser?.id;
  const canVoteProposal = (proposal) => (
    proposal.status === 'open'
    && proposal.creator_user_id !== currentUser?.id
    && proposal.participants?.some((participant) => participant.id === currentUser?.id)
  );

  if (!token) return <AuthPage mode={mode} username={username} password={password} message={message} theme={theme} onToggleTheme={toggleTheme} onSubmit={submitAuth} onModeChange={() => setMode(mode === 'login' ? 'register' : 'login')} onUsernameChange={setUsername} onPasswordChange={setPassword} />;

  return <main className="app">
    <AppHeader
      currentUser={currentUser}
      theme={theme}
      calendarConnection={calendarConnection}
      calendarBusy={calendarBusy}
      onConnectCalendar={connectGoogleCalendar}
      onSyncCalendar={syncGoogleCalendar}
      onDisconnectCalendar={disconnectGoogleCalendar}
      onToggleTheme={toggleTheme}
      onLogout={logout}
    />

    {message && <p className="error">{message}</p>}

    <div className="mobile-tabs" role="group" aria-label="Widok aplikacji">
      <button
        type="button"
        className={mobilePanel === 'slots' ? 'toggle active' : 'toggle'}
        onClick={() => setMobilePanel('slots')}
        aria-pressed={mobilePanel === 'slots'}
      >
        <Plus size={18}/> Terminy
      </button>
      <button
        type="button"
        className={mobilePanel === 'proposals' ? 'toggle active' : 'toggle'}
        onClick={() => setMobilePanel('proposals')}
        aria-pressed={mobilePanel === 'proposals'}
      >
        <CalendarRange size={18}/> Wydarzenia
      </button>
      <button
        type="button"
        className={mobilePanel === 'users' ? 'toggle active' : 'toggle'}
        onClick={() => setMobilePanel('users')}
        aria-pressed={mobilePanel === 'users'}
      >
        <Users size={18}/> Użytkownicy
      </button>
      <button
        type="button"
        className={mobilePanel === 'calendar' ? 'toggle active' : 'toggle'}
        onClick={() => setMobilePanel('calendar')}
        aria-pressed={mobilePanel === 'calendar'}
      >
        <CalendarDays size={18}/> Kalendarz
      </button>
    </div>

    <section className="layout">
      <div className={isAdmin ? 'side-column admin-side-column' : 'side-column'}>
      <div className="side-tabs" role="group" aria-label="Lewy panel">
        <button
          type="button"
          className={leftPanel === 'slots' ? 'toggle active' : 'toggle'}
          onClick={() => setLeftPanel('slots')}
          aria-pressed={leftPanel === 'slots'}
        >
          <Plus size={18}/> Zajęte
        </button>
        <button
          type="button"
          className={leftPanel === 'proposals' ? 'toggle active' : 'toggle'}
          onClick={() => setLeftPanel('proposals')}
          aria-pressed={leftPanel === 'proposals'}
        >
          <CalendarRange size={18}/> Wydarzenia
        </button>
        <button
          type="button"
          className={leftPanel === 'users' ? 'toggle active' : 'toggle'}
          onClick={() => setLeftPanel('users')}
          aria-pressed={leftPanel === 'users'}
        >
          <Users size={18}/> Użytkownicy
        </button>
      </div>
      <aside className={`card slots-card side-card ${leftPanel === 'slots' ? 'desktop-active' : ''} ${mobilePanel === 'slots' ? 'mobile-active' : ''}`}>
        <form onSubmit={addBusy} className="slot-form">
          {isAdmin && (
            <label>
              Użytkownik
              <select value={selectedUserId} onChange={e => setSelectedUserId(e.target.value)} required>
                {users.map((user) => (
                  <option value={user.id} key={user.id}>
                    {user.username}{user.is_admin ? ' (admin)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>Od<input type="date" value={start} onChange={e => updateRangeStart(e.target.value, end, setStart, setEnd)} required /></label>
          <label>Do<input type="date" value={end} onChange={e => updateRangeEnd(e.target.value, start, setStart, setEnd)} required /></label>
          <button><Plus size={18}/> Dodaj</button>
        </form>

        <div className="slot-list">
          {busy.map(s => <div className="slot-item" key={s.id}>
            {editingSlotId === s.id ? (
              <div className="slot-edit">
                {isAdmin && (
                  <label>
                    Użytkownik
                    <select value={editUserId} onChange={e => setEditUserId(e.target.value)} required>
                      {users.map((user) => (
                        <option value={user.id} key={user.id}>
                          {user.username}{user.is_admin ? ' (admin)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>Od<input type="date" value={editStart} onChange={e => updateRangeStart(e.target.value, editEnd, setEditStart, setEditEnd)} required /></label>
                <label>Do<input type="date" value={editEnd} onChange={e => updateRangeEnd(e.target.value, editStart, setEditStart, setEditEnd)} required /></label>
                <div className="slot-actions">
                  <button type="button" className="secondary" onClick={cancelEditing}><X size={16}/> Anuluj</button>
                  <button type="button" onClick={() => updateBusy(s.id)}><Save size={16}/> Zapisz</button>
                </div>
              </div>
            ) : (
              <>
                <div><b>{s.username}</b><br />{formatSlotDateRange(s)}</div>
                {canManageSlot(s) && (
                  <div className="slot-actions">
                    <button type="button" className="secondary action-icon" onClick={() => startEditing(s)} title="Edytuj wpis"><Pencil size={16}/></button>
                    <button type="button" className="icon action-icon" onClick={() => deleteBusy(s.id)} title="Usuń wpis"><Trash2 size={16}/></button>
                  </div>
                )}
              </>
            )}
          </div>)}
        </div>
      </aside>

      <section className={`card proposals-card side-card ${leftPanel === 'proposals' ? 'desktop-active' : ''} ${mobilePanel === 'proposals' ? 'mobile-active' : ''}`}>
        <form onSubmit={addProposal} className="proposal-form">
          <label>
            Nazwa
            <input
              value={proposalTitle}
              onChange={e => setProposalTitle(e.target.value)}
              placeholder="Spotkanie lub wyjazd"
              minLength={3}
              maxLength={120}
              required
            />
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={proposalIsAllDay} onChange={e => setProposalIsAllDay(e.target.checked)} />
            Całodniowe
          </label>
          <div className="date-time-group" style={{ display: 'flex', gap: '8px' }}>
            <label style={{ flex: 1 }}>Od { !proposalIsAllDay && <input type="time" value={proposalStartTime} onChange={e => setProposalStartTime(e.target.value)} required /> }<input type="date" value={proposalStart} onChange={e => updateRangeStart(e.target.value, proposalEnd, setProposalStart, setProposalEnd)} required /></label>
            <label style={{ flex: 1 }}>Do { !proposalIsAllDay && <input type="time" value={proposalEndTime} onChange={e => setProposalEndTime(e.target.value)} required /> }<input type="date" value={proposalEnd} onChange={e => updateRangeEnd(e.target.value, proposalStart, setProposalStart, setProposalEnd)} required /></label>
          </div>
          <div className="participant-field">
            <span>Uczestnicy</span>
            <div className="participant-options" role="group" aria-label="Uczestnicy wydarzenia">
              {proposalParticipantOptions.length === 0 && (
                <span className="participant-empty">Brak dostępnych użytkowników.</span>
              )}
              {proposalParticipantOptions.map((user) => (
                <label className="participant-option" key={user.id}>
                  <input
                    type="checkbox"
                    checked={proposalParticipantIds.includes(String(user.id))}
                    onChange={() => toggleProposalParticipant(user.id)}
                  />
                  <span>{user.username}{user.is_admin ? ' (admin)' : ''}</span>
                </label>
              ))}
            </div>
          </div>
          <button><Plus size={18}/> Dodaj wydarzenie</button>
        </form>

        <div className="proposal-list">
          {proposals.length === 0 && <p className="empty-state">Brak wydarzeń.</p>}
          {proposals.map((proposal) => (
            <article className={`proposal-item ${proposal.status}`} key={proposal.id}>
              <div className="proposal-head">
                <div>
                  <b>{proposal.title}</b>
                  <span>{formatProposalDateRange(proposal)}</span>
                  <small>Autor: {proposal.creator_username}</small>
                  <small>Uczestnicy: {formatProposalParticipants(proposal)}</small>
                </div>
                <span className={`status-pill ${proposal.outcome || proposal.status}`}>
                  {proposalStatusLabel(proposal)}
                </span>
              </div>

              {proposal.status === 'open' && proposal.my_vote && (
                <p className="proposal-vote-note">Twój głos: {voteLabel(proposal.my_vote)}</p>
              )}

              {canVoteProposal(proposal) && (
                <div className="proposal-votes">
                  <button
                    type="button"
                    className={proposal.my_vote === 'yes' ? 'vote-yes active' : 'vote-yes'}
                    onClick={() => voteProposal(proposal.id, 'yes')}
                  >
                    <Check size={16}/> Za
                  </button>
                  <button
                    type="button"
                    className={proposal.my_vote === 'no' ? 'secondary vote-no active' : 'secondary vote-no'}
                    onClick={() => voteProposal(proposal.id, 'no')}
                  >
                    <X size={16}/> Przeciw
                  </button>
                </div>
              )}

              {proposal.status === 'closed' && proposal.results && (
                <div className="proposal-results">
                  <div className="result-row">
                    <span>Za</span>
                    <div className="result-bar yes"><i style={{ width: `${proposal.results.yes_percent}%` }} /></div>
                    <strong>{proposal.results.yes_count} ({proposal.results.yes_percent}%)</strong>
                  </div>
                  <div className="result-row">
                    <span>Przeciw</span>
                    <div className="result-bar no"><i style={{ width: `${proposal.results.no_percent}%` }} /></div>
                    <strong>{proposal.results.no_count} ({proposal.results.no_percent}%)</strong>
                  </div>
                </div>
              )}

              {proposal.can_manage && (
                <div className="proposal-actions">
                  {proposal.can_close && (
                    <>
                      <button
                        type="button"
                        onClick={() => endProposal(proposal.id, 'created')}
                        title="Zakończ głosowanie i utwórz wydarzenie"
                      >
                        <CalendarCheck size={16}/> Utwórz
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => endProposal(proposal.id, 'cancelled')}
                        title="Zakończ głosowanie i odwołaj wydarzenie"
                      >
                        <CalendarX size={16}/> Odwołaj
                      </button>
                    </>
                  )}
                  <button type="button" className="icon action-icon" onClick={() => deleteProposal(proposal.id)} title="Usuń wydarzenie">
                    <Trash2 size={16}/>
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className={`card admin-users-card side-card ${leftPanel === 'users' ? 'desktop-active' : ''} ${mobilePanel === 'users' ? 'mobile-active' : ''}`}>
          {isAdmin && (
            <form onSubmit={createManagedUser} className="user-form">
              <label>
                Nazwa
                <input
                  value={newUserUsername}
                  onChange={e => setNewUserUsername(e.target.value)}
                  placeholder="Nazwa użytkownika"
                  minLength={3}
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Hasło
                <input
                  type="password"
                  value={newUserPassword}
                  onChange={e => setNewUserPassword(e.target.value)}
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  required
                />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={newUserIsAdmin}
                  onChange={e => setNewUserIsAdmin(e.target.checked)}
                />
                Admin
              </label>
              <button><Plus size={18}/> Dodaj użytkownika</button>
            </form>
          )}

          <div className="user-list">
            {users.map((user) => {
              const editingUser = editingManagedUserId === user.id;
              const isCurrentUser = user.id === currentUser?.id;

              return (
                <article className="user-item" key={user.id}>
                  {isAdmin && editingUser ? (
                    <div className="user-edit">
                      <label>
                        Nazwa
                        <input
                          value={editManagedUsername}
                          onChange={e => setEditManagedUsername(e.target.value)}
                          minLength={3}
                          maxLength={80}
                          disabled={isCurrentUser}
                          required
                        />
                      </label>
                      <label>
                        Nowe hasło
                        <input
                          type="password"
                          value={editManagedPassword}
                          onChange={e => setEditManagedPassword(e.target.value)}
                          minLength={6}
                          maxLength={128}
                          placeholder="Bez zmiany"
                          autoComplete="new-password"
                        />
                      </label>
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={editManagedIsAdmin}
                          onChange={e => setEditManagedIsAdmin(e.target.checked)}
                          disabled={isCurrentUser}
                        />
                        Admin
                      </label>
                      <div className="user-actions">
                        <button type="button" className="secondary" onClick={cancelManagedUserEditing}><X size={16}/> Anuluj</button>
                        <button type="button" onClick={() => updateManagedUser(user.id)}><Save size={16}/> Zapisz</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="user-summary">
                        <div>
                          <b>{user.username}</b>
                          {isCurrentUser && <small>To Ty</small>}
                        </div>
                        {user.is_admin && <span className="role-pill">Admin</span>}
                      </div>
                      {isAdmin && (
                        <div className="user-actions">
                          <button type="button" className="secondary action-icon" onClick={() => startEditingManagedUser(user)} title="Edytuj użytkownika">
                            <Pencil size={16}/>
                          </button>
                          <button
                            type="button"
                            className="icon action-icon"
                            onClick={() => deleteManagedUser(user.id)}
                            title="Usuń użytkownika"
                            disabled={isCurrentUser}
                          >
                            <Trash2 size={16}/>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </div>

      <CalendarPanel
        calendarTitle={calendarTitle}
        calendarView={calendarView}
        visibleDate={visibleDate}
        slots={busy}
        proposals={proposals}
        mobileActive={mobilePanel === 'calendar'}
        onNavigate={navigateCalendar}
        onToday={() => setVisibleDate(startOfDay(new Date()))}
        onViewChange={setCalendarView}
        onOpenMonth={openMonth}
      />
    </section>
  </main>;
}

export default App;
