import { useState } from 'react';
import { Plus } from 'lucide-react';
import BusyDateFields from './BusyDateFields.jsx';
import UserSelect from './UserSelect.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';
import { buildBusyPayload, newBusyDates } from '../utils/busy.js';

export default function BusyForm({ users, currentUser, api, save }) {
  const [dates, setDates] = useState(newBusyDates);
  const [pickedUserId, setPickedUserId] = useState('');
  const [isSaving, saveOnce] = useOneAtATime(save);
  const isAdmin = Boolean(currentUser?.is_admin);
  // Admins start on their own account, and return to it when the picked user is gone.
  const pickedUserExists = users.some((user) => String(user.id) === pickedUserId);
  const selectedUserId = pickedUserExists ? pickedUserId : String(currentUser?.id ?? '');

  function addBusy(e) {
    e.preventDefault();
    saveOnce(() => {
      if (isAdmin && !selectedUserId) {
        throw new Error(t('busy.chooseUserForNew'));
      }
      return api('/busy', { method: 'POST', json: buildBusyPayload(dates, isAdmin ? selectedUserId : null) });
    });
  }

  return <form onSubmit={addBusy} className="slot-form">
    {isAdmin && <UserSelect users={users} value={selectedUserId} onChange={setPickedUserId} />}
    <BusyDateFields dates={dates} onChange={setDates} />
    <button aria-disabled={isSaving}><Plus size={18}/> {t('common.add')}</button>
  </form>;
}
