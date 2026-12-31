import { useState } from 'react';
import { Save, X } from 'lucide-react';
import BusyDateFields from './BusyDateFields.jsx';
import UserSelect from './UserSelect.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';
import { buildBusyPayload, busyDatesFromSlot } from '../utils/busy.js';

export default function BusyEditForm({ slot, users, isAdmin, api, save, onClose }) {
  const [dates, setDates] = useState(() => busyDatesFromSlot(slot));
  const [userId, setUserId] = useState(String(slot.user_id));
  const [isSaving, saveOnce] = useOneAtATime(save);

  function updateBusy(e) {
    e.preventDefault();
    saveOnce(() => {
      if (isAdmin && !userId) {
        throw new Error(t('busy.chooseUserForEdited'));
      }
      return api(`/busy/${slot.id}`, { method: 'PUT', json: buildBusyPayload(dates, isAdmin ? userId : null) });
    }, onClose);
  }

  return <form className="slot-edit" onSubmit={updateBusy}>
    {isAdmin && <UserSelect users={users} value={userId} onChange={setUserId} />}
    <BusyDateFields dates={dates} onChange={setDates} />
    {slot.repeat && <p>{t('busy.changesAllRepeats')}</p>}
    <div className="slot-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.cancel')}</button>
      <button aria-disabled={isSaving}><Save size={16}/> {t('common.save')}</button>
    </div>
  </form>;
}
