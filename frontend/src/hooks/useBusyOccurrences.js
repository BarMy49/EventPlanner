import { useEffect, useState } from 'react';
import { addDays, getMonthDays } from '../utils/calendar.js';

// Loads the busy dates shown in the calendar, with every date of a repeating slot.
export function useBusyOccurrences({ api, currentUser, busy, visibleDate, calendarView, setMessage }) {
  const [occurrences, setOccurrences] = useState([]);
  const year = visibleDate.getFullYear();
  const [firstMonth, lastMonth] = calendarView === 'year' ? [0, 11] : [visibleDate.getMonth(), visibleDate.getMonth()];
  const start = getMonthDays(new Date(year, firstMonth, 1))[0].toISOString();
  const end = addDays(getMonthDays(new Date(year, lastMonth, 1)).at(-1), 1).toISOString();

  useEffect(() => {
    if (!currentUser) {
      setOccurrences([]);
      return undefined;
    }
    let isCurrent = true;
    api(`/busy/occurrences?${new URLSearchParams({ start, end })}`).then(
      (data) => isCurrent && setOccurrences(data),
      (err) => isCurrent && setMessage(err.message),
    );
    return () => { isCurrent = false; };
  }, [currentUser, busy, start, end]);

  return occurrences;
}
