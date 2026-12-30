import { DATE_LIMITS, REPEAT_LABELS } from '../utils/busy.js';

export default function BusyDateFields({ dates, onChange }) {
  const { start, end, isAllDay, startTime, endTime, repeat, repeatUntil } = dates;
  const change = (fields) => onChange({ ...dates, ...fields });

  return <>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAllDay} onChange={(e) => change({ isAllDay: e.target.checked })} />
      Całodniowe
    </label>
    <div className="date-row">
      <label>Od<input type="date" {...DATE_LIMITS} value={start} onChange={(e) => change({ start: e.target.value, end: end < e.target.value ? e.target.value : end })} required /></label>
      {!isAllDay && <label>Od godziny<input type="time" value={startTime} onChange={(e) => change({ startTime: e.target.value })} required /></label>}
    </div>
    <div className="date-row">
      <label>Do<input type="date" {...DATE_LIMITS} value={end} onChange={(e) => change({ end: e.target.value, start: e.target.value && start > e.target.value ? e.target.value : start })} required /></label>
      {!isAllDay && <label>Do godziny<input type="time" value={endTime} onChange={(e) => change({ endTime: e.target.value })} required /></label>}
    </div>
    <div className="date-row">
      <label>
        Powtarzanie
        <select value={repeat} onChange={(e) => change({ repeat: e.target.value })}>
          <option value="">Bez powtarzania</option>
          {Object.entries(REPEAT_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      {repeat && <label>Powtarzaj do (opcjonalnie)<input type="date" min={start} max={DATE_LIMITS.max} value={repeatUntil} onChange={(e) => change({ repeatUntil: e.target.value })} /></label>}
    </div>
  </>;
}
