import { useState } from 'react';
import AppHeader from './components/AppHeader.jsx';
import AuthPage from './components/AuthPage.jsx';
import BusyPanel from './components/BusyPanel.jsx';
import CalendarPanel from './components/CalendarPanel.jsx';
import GroupsPanel from './components/GroupsPanel.jsx';
import InviteBanner from './components/InviteBanner.jsx';
import Message from './components/Message.jsx';
import PanelTabs, { MOBILE_TABS, SIDE_TABS } from './components/PanelTabs.jsx';
import ProposalsPanel from './components/ProposalsPanel.jsx';
import ResetPasswordPage from './components/ResetPasswordPage.jsx';
import UsersPanel from './components/UsersPanel.jsx';
import { useAddressCode } from './hooks/useAddressCode.js';
import { useAppData } from './hooks/useAppData.js';
import { useBusyOccurrences } from './hooks/useBusyOccurrences.js';
import { useGoogleCalendar } from './hooks/useGoogleCalendar.js';
import { useInvite } from './hooks/useInvite.js';
import { useLanguage } from './hooks/useLanguage.js';
import { useNotifications } from './hooks/useNotifications.js';
import { useOpenedEvent } from './hooks/useOpenedEvent.js';
import { useTheme } from './hooks/useTheme.js';
import { t } from './i18n.js';
import { MONTH_FORMATTER, YEAR_FORMATTER, addMonths, addYears, startOfDay } from './utils/calendar.js';
import { turnOffPush } from './utils/push.js';

function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    token, message, currentUser, users, groups, busy, proposals, calendarConnection,
    setMessage, setCalendarConnection, api, save, reload, submitAuth, startSession, changePassword, logout,
  } = useAppData();
  const { language, chooseLanguage } = useLanguage({ api, token, currentUser });
  const { calendarBusy, connectCalendar, syncCalendar, disconnectCalendar } = useGoogleCalendar({ api, setMessage, setCalendarConnection });
  const { invite, clearInvite } = useInvite();
  const [resetCode, clearResetCode] = useAddressCode('reset');
  const [openedEvent, setOpenedEvent] = useOpenedEvent();
  const [visibleDate, setVisibleDate] = useState(startOfDay(new Date()));
  const [calendarView, setCalendarView] = useState('month');
  const [leftPanel, setLeftPanel] = useState(openedEvent ? 'proposals' : 'slots');
  const [mobilePanel, setMobilePanel] = useState(openedEvent ? 'proposals' : 'slots');
  const busyOccurrences = useBusyOccurrences({ api, currentUser, busy, visibleDate, calendarView, setMessage });
  const { notifications, isPushOn, markRead, togglePush } = useNotifications({ token, api, onNews: reload, onOpen: openEvent });

  // The message is a finished text, so it would stay in the old language.
  function changeLanguage(code) {
    setMessage('');
    chooseLanguage(code);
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

  function openPanel(id) {
    setLeftPanel(id);
    setMobilePanel(id);
  }

  function openGroups() {
    openPanel('groups');
  }

  function openEvent(id) {
    setOpenedEvent({ id });
    openPanel('proposals');
  }

  // The next person to use this browser must not get the notifications of this one.
  function logOutHere() {
    turnOffPush().catch(() => {});
    logout();
  }

  function joinGroup() {
    return save(() => api('/groups/join', { method: 'POST', json: { code: invite.code } }), () => {
      clearInvite();
      openGroups();
    });
  }

  const settings = { theme, onToggleTheme: toggleTheme, language, onChangeLanguage: changeLanguage };
  if (resetCode) return <ResetPasswordPage code={resetCode} {...settings} onLogin={startSession} onClose={clearResetCode} />;
  if (!token) return <AuthPage message={message} invite={invite} {...settings} onSubmit={submitAuth} onCloseMessage={() => setMessage('')} />;

  const calendarTitle = calendarView === 'year'
    ? YEAR_FORMATTER.format(visibleDate)
    : MONTH_FORMATTER.format(visibleDate);
  const panelClass = (id) => `${leftPanel === id ? 'desktop-active' : ''} ${mobilePanel === id ? 'mobile-active' : ''}`;
  const panelProps = { users, currentUser, api, save, setMessage };

  return <main className="app">
    <AppHeader
      currentUser={currentUser}
      calendarConnection={calendarConnection}
      calendarBusy={calendarBusy}
      notificationProps={{ notifications, isPushOn, onRead: markRead, onTogglePush: togglePush, onOpenEvent: openEvent }}
      onConnectCalendar={connectCalendar}
      onSyncCalendar={syncCalendar}
      onDisconnectCalendar={disconnectCalendar}
      {...settings}
      onLogout={logOutHere}
    />

    <Message message={message} onClose={() => setMessage('')} />
    {invite && <InviteBanner invite={invite} onJoin={joinGroup} onClose={clearInvite} />}
    {!invite && currentUser && !currentUser.is_admin && groups.length === 0 && (
      <div className="notice" role="status">
        <p><b>{t('groups.none')}</b> {t('groups.noneHelp')}</p>
        <button type="button" onClick={openGroups}>{t('groups.goToGroups')}</button>
      </div>
    )}

    <PanelTabs className="mobile-tabs" label={t('tabs.appLabel')} tabs={MOBILE_TABS} active={mobilePanel} onChange={setMobilePanel} />

    <section className="layout">
      <div className={currentUser?.is_admin ? 'side-column admin-side-column' : 'side-column'}>
        <PanelTabs className="side-tabs" label={t('tabs.sideLabel')} tabs={SIDE_TABS} active={leftPanel} onChange={setLeftPanel} />
        <BusyPanel className={panelClass('slots')} busy={busy} {...panelProps} />
        <ProposalsPanel className={panelClass('proposals')} proposals={proposals} openedEvent={openedEvent} busy={busy} {...panelProps} />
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
        onOpenEvent={openEvent}
      />
    </section>
  </main>;
}

export default App;
