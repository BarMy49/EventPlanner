export const DAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];
export const SHORT_DAYS = ['P', 'W', 'Ś', 'C', 'P', 'S', 'N'];
export const DATE_FORMATTER = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const DAY_NAME_FORMATTER = new Intl.DateTimeFormat('pl-PL', { weekday: 'long' });
export const MONTH_FORMATTER = new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' });
export const MONTH_NAME_FORMATTER = new Intl.DateTimeFormat('pl-PL', { month: 'long' });
export const YEAR_FORMATTER = new Intl.DateTimeFormat('pl-PL', { year: 'numeric' });

function pad(n) {
  return String(n).padStart(2, '0');
}

export function getMonday(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function addYears(date, years) {
  return new Date(date.getFullYear() + years, 0, 1);
}

export function toDateInputValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromDateInputValue(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(date) {
  return DATE_FORMATTER.format(date);
}

export function formatTime(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export function getMonthDays(date) {
  const firstOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  const start = getMonday(firstOfMonth);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function getMonthActualDays(date) {
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return Array.from({ length: daysInMonth }, (_, day) => new Date(date.getFullYear(), date.getMonth(), day + 1));
}

export function getSlotsBetween(slots, start, end) {
  return slots.filter((slot) => new Date(slot.start_time) < end && new Date(slot.end_time) > start);
}

export function getSlotsForDate(slots, date) {
  const dayStart = startOfDay(date);

  return getSlotsBetween(slots, dayStart, addDays(dayStart, 1))
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time) || a.username.localeCompare(b.username));
}

export function proposalCalendarStatus(proposal) {
  if (proposal.status === 'open') {
    return 'pending';
  }

  if (proposal.outcome === 'created') {
    return 'accepted';
  }

  return null;
}

export function proposalStatusLabel(proposal) {
  if (proposal.outcome === 'created') return 'Utworzone';
  if (proposal.outcome === 'cancelled') return 'Odwołane';
  return 'Głosowanie';
}

export function getProposalsForDate(proposals, date) {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);

  return proposals
    .map((proposal) => ({ ...proposal, calendarStatus: proposalCalendarStatus(proposal) }))
    .filter((proposal) => (
      proposal.calendarStatus
      && new Date(proposal.start_time) < dayEnd
      && new Date(proposal.end_time) > dayStart
    ))
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
}

export function getCalendarItemsForDate(slots, proposals, date) {
  const busyItems = getSlotsForDate(slots, date).map((slot) => ({
    // A repeating slot can appear twice in one day: the end of one night and the start of the next.
    id: `busy-${slot.id}-${slot.start_time}`,
    type: 'busy',
    start_time: slot.start_time,
    end_time: slot.end_time,
    slot,
  }));
  const proposalItems = getProposalsForDate(proposals, date).map((proposal) => ({
    id: `proposal-${proposal.id}`,
    type: 'proposal',
    status: proposal.calendarStatus,
    start_time: proposal.start_time,
    end_time: proposal.end_time,
    proposal,
  }));

  return [...busyItems, ...proposalItems].sort((a, b) => (
    new Date(a.start_time) - new Date(b.start_time)
    || a.type.localeCompare(b.type)
  ));
}

export function displayEndDate(endTime) {
  const end = new Date(endTime);
  if (
    end.getHours() === 0
    && end.getMinutes() === 0
    && end.getSeconds() === 0
    && end.getMilliseconds() === 0
  ) {
    return addDays(startOfDay(end), -1);
  }
  return startOfDay(end);
}

export function formatSlotDateRange(slot) {
  const startDate = startOfDay(new Date(slot.start_time));
  const endDate = displayEndDate(slot.end_time);
  return isSameDay(startDate, endDate)
    ? formatDate(startDate)
    : `${formatDate(startDate)} - ${formatDate(endDate)}`;
}

export function updateRangeStart(nextStart, currentEnd, setStartValue, setEndValue) {
  setStartValue(nextStart);
  if (nextStart && currentEnd && currentEnd < nextStart) {
    setEndValue(nextStart);
  }
}

export function updateRangeEnd(nextEnd, currentStart, setStartValue, setEndValue) {
  setEndValue(nextEnd);
  if (nextEnd && currentStart && currentStart > nextEnd) {
    setStartValue(nextEnd);
  }
}

// Turns date and time inputs into the times sent to the API. Whole days include the last one.
export function buildDateRange({ start, end, isAllDay, startTime, endTime }) {
  const startDate = fromDateInputValue(start);
  let endDate = fromDateInputValue(end);
  if (isAllDay) {
    endDate = addDays(endDate, 1);
  } else {
    startDate.setHours(...startTime.split(':').map(Number));
    endDate.setHours(...endTime.split(':').map(Number));
  }
  if (!(endDate > startDate)) {
    throw new Error('Koniec musi być późniejszy niż początek.');
  }
  return { start_time: startDate.toISOString(), end_time: endDate.toISOString() };
}

export function buildProposalPayload(titleValue, startValue, endValue, participantIds, isAllDay = true, startTimeValue = '12:00', endTimeValue = '13:00') {
  const title = titleValue.trim();
  if (!title) {
    throw new Error('Podaj nazwę wydarzenia.');
  }

  const participantUserIds = [...new Set(participantIds.map(Number).filter(Boolean))];
  if (participantUserIds.length === 0) {
    throw new Error('Wybierz co najmniej jednego uczestnika wydarzenia.');
  }

  return {
    title,
    ...buildDateRange({ start: startValue, end: endValue, isAllDay, startTime: startTimeValue, endTime: endTimeValue }),
    is_all_day: isAllDay,
    participant_user_ids: participantUserIds,
  };
}

export function formatProposalParticipants(proposal) {
  if (!proposal.participants?.length) {
    return 'Brak uczestników';
  }

  return proposal.participants.map((participant) => participant.username).join(', ');
}

export function voteLabel(vote) {
  if (vote === 'yes') return 'za';
  if (vote === 'no') return 'przeciw';
  return '';
}


export function formatProposalDateRange(proposal) {
  const startDate = new Date(proposal.start_time);
  const endDate = new Date(proposal.end_time);

  if (proposal.is_all_day === false) {
    const formatDateTime = (d) => {
      const datePart = DATE_FORMATTER.format(d);
      const timePart = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
      return datePart + ', ' + timePart; 
    };
    // need to format manually in JS, so we'll just write pure JS code
    const datePart1 = DATE_FORMATTER.format(startDate);
    const timePart1 = startDate.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    const datePart2 = DATE_FORMATTER.format(endDate);
    const timePart2 = endDate.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    
    if (isSameDay(startDate, endDate)) {
      return datePart1 + ', ' + timePart1 + ' - ' + timePart2;
    }
    return datePart1 + ', ' + timePart1 + ' - ' + datePart2 + ', ' + timePart2;
  }
  
  return formatSlotDateRange(proposal);
}
