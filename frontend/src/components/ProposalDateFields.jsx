import { Trash2 } from 'lucide-react';
import { DATE_LIMITS } from '../utils/busy.js';
import { updateRangeEnd, updateRangeStart } from '../utils/calendar.js';

// One proposed date of an event. `number` is null while the event has only one.
export default function ProposalDateFields({ row, number, isAllDay, onChange, onRemove, children }) {
  const { start, end, startTime, endTime } = row;
  const setStart = (value) => onChange({ start: value });
  const setEnd = (value) => onChange({ end: value });

  return <div className={number ? 'proposal-date-fields numbered' : 'proposal-date-fields'} role="group" aria-label={number ? `Termin ${number}` : 'Termin'}>
    {number && (
      <div className="proposal-date-head">
        <b>Termin {number}</b>
        <button type="button" className="icon action-icon" onClick={onRemove} title={`Usuń termin ${number}`} aria-label={`Usuń termin ${number}`}><Trash2 size={16}/></button>
      </div>
    )}
    <div className="proposal-date-inputs">
      <label>
        Od
        {!isAllDay && <input type="time" value={startTime} onChange={(e) => onChange({ startTime: e.target.value })} aria-label="Od, godzina" required />}
        <input type="date" {...DATE_LIMITS} value={start} onChange={(e) => updateRangeStart(e.target.value, end, setStart, setEnd)} required />
      </label>
      <label>
        Do
        {!isAllDay && <input type="time" value={endTime} onChange={(e) => onChange({ endTime: e.target.value })} aria-label="Do, godzina" required />}
        <input type="date" {...DATE_LIMITS} value={end} onChange={(e) => updateRangeEnd(e.target.value, start, setStart, setEnd)} required />
      </label>
    </div>
    {children}
  </div>;
}
