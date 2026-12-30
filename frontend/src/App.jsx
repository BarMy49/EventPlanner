import { useState } from 'react';
import AppHeader from './components/AppHeader.jsx';
import AuthPage from './components/AuthPage.jsx';
import BusyPanel from './components/BusyPanel.jsx';
import CalendarPanel from './components/CalendarPanel.jsx';
import GroupsPanel from './components/GroupsPanel.jsx';
import InviteBanner from './components/InviteBanner.jsx';
import PanelTabs, { MOBILE_TABS, SIDE_TABS } from './components/PanelTabs.jsx';
import ProposalsPanel from './components/ProposalsPanel.jsx';
import ResetPasswordPage from './components/ResetPasswordPage.jsx';
import UsersPanel from './components/UsersPanel.jsx';
import { useAddressCode } from './hooks/useAddressCode.js';
import { useAppData } from './hooks/useAppData.js';
import { useBusyOccurrences } from './hooks/useBusyOccurrences.js';
import { useGoogleCalendar } from './hooks/useGoogleCalendar.js';
import { useInvite } from './hooks/useInvite.js';
import { useTheme } from './hooks/useTheme.js';
import { MONTH_FORMATTER, YEAR_FORMATTER, addMonths, addYears, startOfDay } from './utils/calendar.js';

function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    token, message, currentUser, users, groups, busy, proposals, calendarConnection,
    setMessage, setCalendarConnection, api, save, submitAuth, startSession, changePassword, logout,
  } = useAppData();
  const { calendarBusy, connectCalendar, syncCalendar, disconnectCalendar } = useGoogleCalendar({ api, setMessage, setCalendarConnection });
  const { invite, clearInvite } = useInvite();
  const [resetCode, clearResetCode] = useAddressCode('reset');
  const [visibleDate, setVisibleDate] = useState(startOfDay(new Date()));
  const [calendarView, setCalendarView] = useState('month');
  const [leftPanel, setLeftPanel] = useState('slots');
  const [mobilePanel, setMobilePanel] = useState('slots');
  const busyOccurrences = useBusyOccurrences({ api, currentUser, busy, visibleDate, calendarView, setMessage });

  function navigateCalendar(direction) {
    setVisibleDate((date) => (
      calendarView === 'year' ? addYears(date, direction) : addMonths(date, direction)
    ));
  }

  function openMonth(date) {
    setVisibleDate(date);
    setCalendarView('month');
  }

  function openGroups() {
    setLeftPanel('groups');
    setMobilePanel('groups');
  }

  function joinGroup() {
    save(() => api('/groups/join', { method: 'POST', json: { code: invite.code } }), () => {
      clearInvite();
      openGroups();
    });
  }

  if (resetCode) return <ResetPasswordPage code={resetCode} theme={theme} onToggleTheme={toggleTheme} onLogin={startSession} onClose={clearResetCode} />;
  if (!token) return <AuthPage message={message} invite={invite} theme={theme} onToggleTheme={toggleTheme} onSubmit={submitAuth} />;

  const calendarTitle = calendarView === 'year'
    ? YEAR_FORMATTER.format(visibleDate)
    : MONTH_FORMATTER.format(visibleDate);
  const panelClass = (id) => `${leftPanel === id ? 'desktop-active' : ''} ${mobilePanel === id ? 'mobile-active' : ''}`;
  const panelProps = { users, currentUser, api, save, setMessage };

  return <main className="app">
    <AppHeader
      currentUser={currentUser}
      theme={theme}
      calendarConnection={calendarConnection}
      calendarBusy={calendarBusy}
      onConnectCalendar={connectCalendar}
      onSyncCalendar={syncCalendar}
      onDisconnectCalendar={disconnectCalendar}
      onToggleTheme={toggleTheme}
      onLogout={logout}
    />

    {message && <p className="error">{message}</p>}
    {invite && <InviteBanner invite={invite} onJoin={joinGroup} onClose={clearInvite} />}
    {!invite && currentUser && !currentUser.is_admin && groups.length === 0 && (
      <div className="notice" role="status">
        <p><b>Nie należysz jeszcze do żadnej grupy, więc nie widzisz innych osób.</b> Poproś kogoś o link z zaproszeniem albo utwórz własną grupę.</p>
        <button type="button" onClick={openGroups}>Przejdź do grup</button>
      </div>
    )}

    <PanelTabs className="mobile-tabs" label="Widok aplikacji" tabs={MOBILE_TABS} active={mobilePanel} onChange={setMobilePanel} />

    <section className="layout">
      <div className={currentUser?.is_admin ? 'side-column admin-side-column' : 'side-column'}>
        <PanelTabs className="side-tabs" label="Lewy panel" tabs={SIDE_TABS} active={leftPanel} onChange={setLeftPanel} />
        <BusyPanel className={panelClass('slots')} busy={busy} {...panelProps} />
        <ProposalsPanel className={panelClass('proposals')} proposals={proposals} busy={busy} {...panelProps} />
        {currentUser && <GroupsPanel className={panelClass('groups')} groups={groups} {...panelProps} />}
        <UsersPanel className={panelClass('users')} groups={groups} onChangePassword={changePassword} {...panelProps} />
      </div>

      <CalendarPanel
        calendarTitle={calendarTitle}
        calendarView={calendarView}
        visibleDate={visibleDate}
        slots={busyOccurrences}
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
