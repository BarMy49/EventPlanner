import { UserPlus, X } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function InviteBanner({ invite, onJoin, onClose }) {
  const [isJoining, joinOnce] = useOneAtATime(onJoin);

  if (invite.error) {
    return <div className="notice" role="status">
      <p>{invite.error}</p>
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.close')}</button>
    </div>;
  }
  if (!invite.groupName) return null;

  return <div className="notice" role="status">
    <p><b>{t('groups.invitation', { name: invite.groupName })}</b> {t('groups.invitationHelp')}</p>
    <div className="notice-actions">
      <button type="button" className="secondary" onClick={onClose}>{t('groups.notNow')}</button>
      <button type="button" onClick={joinOnce} aria-disabled={isJoining}><UserPlus size={16}/> {t('groups.join')}</button>
    </div>
  </div>;
}
