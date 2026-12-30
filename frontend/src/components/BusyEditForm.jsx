import { useState } from 'react';
import { Save, X } from 'lucide-react';
import BusyDateFields from './BusyDateFields.jsx';
import UserSelect from './UserSelect.jsx';
import { buildBusyPayload, busyDatesFromSlot } from '../utils/busy.js';

export default function BusyEditForm({ slot, users, isAdmin, api, save, onClose }) {
  const [dates, setDates] = useState(() => busyDatesFromSlot(slot));
  const [userId, setUserId] = useState(String(slot.user_id));

  function updateBusy(e) {
    e.preventDefault();
    save(() => {
      if (isAdmin && !userId) {
        throw new Error('Wybierz użytkownika dla edytowanego terminu.');
      }
      return api(`/busy/${slot.id}`, { method: 'PUT', json: buildBusyPayload(dates, isAdmin ? userId : null) });
    }, onClose);
  }

  return <form className="slot-edit" onSubmit={updateBusy}>
    {isAdmin && <UserSelect users={users} value={userId} onChange={setUserId} />}
    <BusyDateFields dates={dates} onChange={setDates} />
    {slot.repeat && <p>Zmiana obejmie wszystkie powtórzenia.</p>}
    <div className="slot-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> Anuluj</button>
      <button><Save size={16}/> Zapisz</button>
    </div>
  </form>;
}
