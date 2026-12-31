import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { t } from '../i18n.js';
import { formatDateTime } from '../utils/proposals.js';
import { isPushSupported, needsHomeScreen } from '../utils/push.js';

export default function NotificationBell({ notifications, isPushOn, onRead, onTogglePush, onOpenEvent }) {
  const [isOpen, setIsOpen] = useState(false);
  // The ones that were new when the list opened. They stay marked until it closes.
  const [newIds, setNewIds] = useState([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const element = useRef(null);
  const unread = notifications.filter((item) => !item.is_read);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOutside = (event) => { if (!element.current.contains(event.target)) setIsOpen(false); };
    const closeOnEscape = (event) => { if (event.key === 'Escape') setIsOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  // Also covers notifications that arrive while the list is open.
  useEffect(() => {
    if (!isOpen || unread.length === 0) return;
    setNewIds((previous) => [...previous, ...unread.map((item) => item.id)]);
    onRead().catch(() => {});
  }, [isOpen, unread.length]);

  function toggle() {
    setNewIds([]);
    setError('');
    setIsOpen(!isOpen);
  }

  function openEvent(proposalId) {
    setIsOpen(false);
    onOpenEvent(proposalId);
  }

  async function togglePush() {
    setError('');
    setIsBusy(true);
    try {
      await onTogglePush();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsBusy(false);
    }
  }

  return <div className="notification-bell" ref={element}>
    <button
      type="button"
      className="secondary"
      onClick={toggle}
      aria-expanded={isOpen}
      aria-label={unread.length ? t('notifications.titleWithNew', { count: unread.length }) : t('notifications.title')}
      title={t('notifications.title')}
    >
      <Bell size={18}/>
      {unread.length > 0 && <span className="notification-count">{unread.length}</span>}
    </button>
    {isOpen && <section className="card notification-list" aria-label={t('notifications.list')}>
      <div className="notification-push">
        {isPushSupported() && (
          <button type="button" className="secondary" onClick={togglePush} disabled={isBusy}>
            {isPushOn ? <><BellOff size={16}/> {t('notifications.turnOff')}</> : <><BellRing size={16}/> {t('notifications.turnOn')}</>}
          </button>
        )}
        {isPushSupported() && !isPushOn && <small>{t('notifications.turnOnHelp')}</small>}
        {needsHomeScreen() && <small>{t('notifications.homeScreenHelp')}</small>}
        {!isPushSupported() && !needsHomeScreen() && <small>{t('notifications.unsupported')}</small>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {notifications.length === 0 && <p className="empty-state">{t('notifications.empty')}</p>}
      {notifications.map((item) => (
        <button
          type="button"
          className={newIds.includes(item.id) ? 'notification new' : 'notification'}
          onClick={() => openEvent(item.proposal_id)}
          key={item.id}
        >
          <b>{item.title}</b>
          <span>{item.body}</span>
          <small>{formatDateTime(item.created_at)}</small>
        </button>
      ))}
    </section>}
  </div>;
}
