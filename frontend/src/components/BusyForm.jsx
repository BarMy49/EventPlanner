import { useState } from 'react';
import { Plus } from 'lucide-react';
import UserSelect from './UserSelect.jsx';
import { buildBusyPayload, toDateInputValue, updateRangeEnd, updateRangeStart } from '../utils/calendar.js';

export default function BusyForm({ users, currentUser, api, save }) {
  const [start, setStart] = useState(toDateInputValue(new Date()));
  const [end, setEnd] = useState(toDateInputValue(new Date()));
  const [pickedUserId, setPickedUserId] = useState('');
  const isAdmin = Boolean(currentUser?.is_admin);
  // Admins start on their own account, and return to it when the picked user is gone.
  const pickedUserExists = users.some((user) => String(user.id) === pickedUserId);
  const selectedUserId = pickedUserExists ? pickedUserId : String(currentUser?.id ?? '');

  function addBusy(e) {
    e.preventDefault();
    save(() => {
      if (isAdmin && !selectedUserId) {
        throw new Error('Wybierz użytkownika dla nowego terminu.');
      }
      return api('/busy', { method: 'POST', json: buildBusyPayload(start, end, isAdmin ? selectedUserId : null) });
    });
  }

  return <form onSubmit={addBusy} className="slot-form">
    {isAdmin && <UserSelect users={users} value={selectedUserId} onChange={setPickedUserId} />}
    <label>Od<input type="date" value={start} onChange={e => updateRangeStart(e.target.value, end, setStart, setEnd)} required /></label>
    <label>Do<input type="date" value={end} onChange={e => updateRangeEnd(e.target.value, start, setStart, setEnd)} required /></label>
    <button><Plus size={18}/> Dodaj</button>
  </form>;
}
