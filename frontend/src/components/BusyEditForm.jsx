import { useState } from 'react';
import { Save, X } from 'lucide-react';
import UserSelect from './UserSelect.jsx';
import { buildBusyPayload, getSlotEndInputValue, getSlotStartInputValue, updateRangeEnd, updateRangeStart } from '../utils/calendar.js';

export default function BusyEditForm({ slot, users, isAdmin, api, save, onClose }) {
  const [start, setStart] = useState(() => getSlotStartInputValue(slot));
  const [end, setEnd] = useState(() => getSlotEndInputValue(slot));
  const [userId, setUserId] = useState(String(slot.user_id));

  function updateBusy() {
    save(() => {
      if (isAdmin && !userId) {
        throw new Error('Wybierz użytkownika dla edytowanego terminu.');
      }
      return api(`/busy/${slot.id}`, { method: 'PUT', json: buildBusyPayload(start, end, isAdmin ? userId : null) });
    }, onClose);
  }

  return <div className="slot-edit">
    {isAdmin && <UserSelect users={users} value={userId} onChange={setUserId} />}
    <label>Od<input type="date" value={start} onChange={e => updateRangeStart(e.target.value, end, setStart, setEnd)} required /></label>
    <label>Do<input type="date" value={end} onChange={e => updateRangeEnd(e.target.value, start, setStart, setEnd)} required /></label>
    <div className="slot-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> Anuluj</button>
      <button type="button" onClick={updateBusy}><Save size={16}/> Zapisz</button>
    </div>
  </div>;
}
