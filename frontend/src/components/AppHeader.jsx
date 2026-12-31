import { CalendarPlus, LogOut, RefreshCw, Unplug } from 'lucide-react';
import LanguageSelect from './LanguageSelect.jsx';
import NotificationBell from './NotificationBell.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { t } from '../i18n.js';

export default function AppHeader({
  currentUser,
  theme,
  language,
  calendarConnection,
  calendarBusy,
  notificationProps,
  onConnectCalendar,
  onSyncCalendar,
  onDisconnectCalendar,
  onToggleTheme,
  onChangeLanguage,
  onLogout,
}) {
  const calendarAvailable = Boolean(calendarConnection?.available);
  const calendarConnected = Boolean(calendarConnection?.connected);

  return <header>
    <div>
      <h1>{t('header.title')}</h1>
      <p>{t('header.subtitle')}</p>
      {currentUser && <div className="user-meta">{currentUser.username}{currentUser.is_admin && <span>{t('common.admin')}</span>}</div>}
    </div>
    <div className="header-actions">
      <LanguageSelect language={language} onChange={onChangeLanguage} />
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      <NotificationBell {...notificationProps} />
      {calendarAvailable && !calendarConnected && (
        <button type="button" className="secondary" onClick={onConnectCalendar} disabled={calendarBusy}>
          <CalendarPlus size={18}/> Google Calendar
        </button>
      )}
      {calendarAvailable && calendarConnected && (
        <>
          <button type="button" className="secondary" onClick={onSyncCalendar} disabled={calendarBusy}>
            <RefreshCw size={18}/> {t('googleCalendar.sync')}
          </button>
          <button
            type="button"
            className="secondary action-icon"
            onClick={onDisconnectCalendar}
            disabled={calendarBusy}
            title={t('googleCalendar.disconnect')}
            aria-label={t('googleCalendar.disconnect')}
          >
            <Unplug size={18}/>
          </button>
        </>
      )}
      <button type="button" className="secondary logout-button" onClick={onLogout}><LogOut size={18}/> {t('header.logOut')}</button>
    </div>
  </header>;
}
