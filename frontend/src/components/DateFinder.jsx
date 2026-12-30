import { useState } from 'react';
import { CalendarSearch } from 'lucide-react';
import { useAnswer } from '../hooks/useAnswer.js';
import { DATE_LIMITS, browserTimeZone } from '../utils/busy.js';
import { addMonths, displayEndDate, formatTime, isSameDay, toDateInputValue } from '../utils/calendar.js';

const DAY_FORMATTER = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
// Keeps these inputs out of the event form around them, so that Enter does not add the event.
const OUTSIDE_FORM = { form: '' };

function describeSuggestion({ start_time, end_time, free_until }) {
  const start = new Date(start_time);
  if (free_until) return `${DAY_FORMATTER.format(start)}, ${formatTime(start)} - ${formatTime(new Date(end_time))}`;
  const lastDay = displayEndDate(end_time);
  return isSameDay(start, lastDay) ? DAY_FORMATTER.format(start) : `${DAY_FORMATTER.format(start)} - ${DAY_FORMATTER.format(lastDay)}`;
}

// Lists dates when the event's author and all the given people are free.
export default function DateFinder({ api, participantIds, busy, onPick }) {
  const [isOpen, setIsOpen] = useState(false);
  const [unit, setUnit] = useState('days');
  const [length, setLength] = useState('1');
  const [firstDay, setFirstDay] = useState(() => toDateInputValue(new Date()));
  const [lastDay, setLastDay] = useState(() => {
    const today = new Date();
    return toDateInputValue(new Date(addMonths(today, 3) - 1));
  });
  const [dayStart, setDayStart] = useState('08:00');
  const [dayEnd, setDayEnd] = useState('22:00');

  const isAllDay = unit === 'days';
  const isComplete = Number(length) > 0 && firstDay && lastDay && dayStart && dayEnd;
  const question = isOpen && isComplete && participantIds.length > 0 ? {
    participant_user_ids: participantIds.map(Number),
    first_day: firstDay,
    last_day: lastDay,
    is_all_day: isAllDay,
    ...(isAllDay ? { days: Number(length) } : { minutes: Math.round(Number(length) * 60), day_start: dayStart, day_end: dayEnd }),
    time_zone: browserTimeZone(),
  } : null;
  const { data, error } = useAnswer(api, '/availability/suggestions', question, busy);

  function changeUnit(nextUnit) {
    setUnit(nextUnit);
    setLength(nextUnit === 'days' ? '1' : '2');
  }

  return <div className="date-finder">
    <button type="button" className="secondary" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen}>
      <CalendarSearch size={18}/> Znajdź wolny termin
    </button>
    {isOpen && <div className="date-finder-body">
      <div className="date-row">
        <label>Długość<input {...OUTSIDE_FORM} type="number" min={isAllDay ? 1 : 0.5} max={isAllDay ? 60 : 24} step={isAllDay ? 1 : 0.5} value={length} onChange={(e) => setLength(e.target.value)} /></label>
        <label>
          Jednostka
          <select {...OUTSIDE_FORM} value={unit} onChange={(e) => changeUnit(e.target.value)}>
            <option value="days">dni</option>
            <option value="hours">godziny</option>
          </select>
        </label>
      </div>
      <div className="date-row">
        <label>Szukaj od<input {...OUTSIDE_FORM} {...DATE_LIMITS} type="date" value={firstDay} onChange={(e) => setFirstDay(e.target.value)} /></label>
        <label>Szukaj do<input {...OUTSIDE_FORM} {...DATE_LIMITS} type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} /></label>
      </div>
      {!isAllDay && <div className="date-row">
        <label>Najwcześniej o<input {...OUTSIDE_FORM} type="time" value={dayStart} onChange={(e) => setDayStart(e.target.value)} /></label>
        <label>Najpóźniej do<input {...OUTSIDE_FORM} type="time" value={dayEnd} onChange={(e) => setDayEnd(e.target.value)} /></label>
      </div>}

      {participantIds.length === 0 && <p>Najpierw wybierz uczestników.</p>}
      {error && <p>{[400, 422].includes(error.status) ? 'Popraw długość lub daty. Jednocześnie można przeszukać do 400 dni.' : 'Nie udało się wyszukać terminów.'}</p>}
      {data?.suggestions.length === 0 && <p>W tym okresie nie ma terminu, w którym wszyscy są wolni.</p>}
      {data?.suggestions.length > 0 && <>
        <p>Ty i wybrani uczestnicy jesteście wolni:</p>
        <div className="date-suggestions" role="group" aria-label="Wolne terminy">
          {data.suggestions.map((suggestion) => (
            <button
              type="button"
              className="secondary"
              key={suggestion.start_time}
              onClick={() => onPick({ start_time: suggestion.start_time, end_time: suggestion.end_time, is_all_day: isAllDay })}
            >
              <span>{describeSuggestion(suggestion)}</span>
              {suggestion.free_until && suggestion.free_until !== suggestion.end_time && <small>wolne do {formatTime(new Date(suggestion.free_until))}</small>}
            </button>
          ))}
        </div>
        {data.has_more && <p>To pierwsze {data.suggestions.length} terminów. Zmień daty, aby zobaczyć późniejsze.</p>}
      </>}
    </div>}
  </div>;
}
