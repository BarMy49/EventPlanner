import { useState } from 'react';
import { Plus } from 'lucide-react';
import ConflictWarning from './ConflictWarning.jsx';
import DateFinder from './DateFinder.jsx';
import { busyDatesFromSlot } from '../utils/busy.js';
import { buildDateRange, buildProposalPayload, toDateInputValue, updateRangeEnd, updateRangeStart } from '../utils/calendar.js';

export default function ProposalForm({ users, currentUser, busy, api, save }) {
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(toDateInputValue(new Date()));
  const [end, setEnd] = useState(toDateInputValue(new Date()));
  const [isAllDay, setIsAllDay] = useState(true);
  const [startTime, setStartTime] = useState('12:00');
  const [endTime, setEndTime] = useState('13:00');
  const [checkedIds, setCheckedIds] = useState([]);
  const participantOptions = users.filter((user) => user.id !== currentUser?.id);
  // Leaves out anyone deleted after being ticked.
  const participantIds = checkedIds.filter((id) => participantOptions.some((user) => String(user.id) === id));

  function toggleParticipant(userId) {
    const id = String(userId);
    setCheckedIds((previous) => (
      previous.includes(id) ? previous.filter((checkedId) => checkedId !== id) : [...previous, id]
    ));
  }

  function pickDate(date) {
    const picked = busyDatesFromSlot(date);
    setIsAllDay(picked.isAllDay);
    setStart(picked.start);
    setEnd(picked.end);
    setStartTime(picked.startTime);
    setEndTime(picked.endTime);
  }

  // The chosen time, or nothing while the dates are incomplete.
  function chosenRange() {
    try {
      return buildDateRange({ start, end, isAllDay, startTime, endTime });
    } catch {
      return {};
    }
  }

  function resetForm() {
    setTitle('');
    setCheckedIds([]);
    setIsAllDay(true);
    setStartTime('12:00');
    setEndTime('13:00');
  }

  function addProposal(e) {
    e.preventDefault();
    save(() => api('/proposals', {
      method: 'POST',
      json: buildProposalPayload(title, start, end, participantIds, isAllDay, startTime, endTime),
    }), resetForm);
  }

  const range = chosenRange();

  return <form onSubmit={addProposal} className="proposal-form">
    <label>
      Nazwa
      <input
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="Spotkanie lub wyjazd"
        minLength={3}
        maxLength={120}
        required
      />
    </label>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAllDay} onChange={e => setIsAllDay(e.target.checked)} />
      Całodniowe
    </label>
    <div className="date-time-group" style={{ display: 'flex', gap: '8px' }}>
      <label style={{ flex: 1 }}>Od { !isAllDay && <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} required /> }<input type="date" value={start} onChange={e => updateRangeStart(e.target.value, end, setStart, setEnd)} required /></label>
      <label style={{ flex: 1 }}>Do { !isAllDay && <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} required /> }<input type="date" value={end} onChange={e => updateRangeEnd(e.target.value, start, setStart, setEnd)} required /></label>
    </div>
    <div className="participant-field">
      <span>Uczestnicy</span>
      <div className="participant-options" role="group" aria-label="Uczestnicy wydarzenia">
        {participantOptions.length === 0 && (
          <span className="participant-empty">Brak dostępnych użytkowników.</span>
        )}
        {participantOptions.map((user) => (
          <label className="participant-option" key={user.id}>
            <input
              type="checkbox"
              checked={participantIds.includes(String(user.id))}
              onChange={() => toggleParticipant(user.id)}
            />
            <span>{user.username}{user.is_admin ? ' (admin)' : ''}</span>
          </label>
        ))}
      </div>
    </div>
    <DateFinder api={api} participantIds={participantIds} busy={busy} onPick={pickDate} />
    <ConflictWarning api={api} participantIds={participantIds} startTime={range.start_time} endTime={range.end_time} busy={busy} />
    <button><Plus size={18}/> Dodaj wydarzenie</button>
  </form>;
}
