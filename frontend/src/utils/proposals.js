import { busyDatesFromSlot, newBusyDates } from './busy.js';
import { addDays, buildDateRange, formatDate, formatTime, fromDateInputValue, toDateInputValue } from './calendar.js';

// The fields of one proposed date in the event form.
export function newDateRow() {
  const { start, end, startTime, endTime } = newBusyDates();
  return { start, end, startTime, endTime };
}

export function dateRowFrom(date, isAllDay) {
  const { start, end, startTime, endTime } = busyDatesFromSlot({ ...date, is_all_day: isAllDay });
  return { start, end, startTime, endTime };
}

export function dateRowAWeekLater(row) {
  const addWeek = (value) => (value ? toDateInputValue(addDays(fromDateInputValue(value), 7)) : value);
  return { ...row, start: addWeek(row.start), end: addWeek(row.end) };
}

export function toDateTimeInputValue(time) {
  const date = new Date(time);
  return `${toDateInputValue(date)}T${formatTime(date)}`;
}

// `createdAt` is the time when an event that is being edited was added.
export function buildProposalPayload({ title, dates, isAllDay, deadline, participantIds, createdAt }) {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new Error('Podaj nazwę wydarzenia.');
  }
  if (participantIds.length === 0) {
    throw new Error('Wybierz co najmniej jednego uczestnika wydarzenia.');
  }

  const now = new Date();
  const ranges = dates.map((date) => buildDateRange({ ...date, isAllDay }));
  const firstStart = new Date(ranges.map((range) => range.start_time).sort()[0]);
  const firstEnd = new Date(ranges.map((range) => range.end_time).sort()[0]);
  if (firstEnd <= now) {
    throw new Error('Termin wydarzenia nie może być w przeszłości.');
  }
  if (deadline && new Date(deadline) > firstEnd) {
    throw new Error('Głosowanie musi się skończyć przed końcem pierwszego terminu.');
  }
  // Mirrors voting_ends_at() in the API.
  const defaultEnd = new Date(createdAt || now) < firstStart ? firstStart : firstEnd;
  if ((deadline ? new Date(deadline) : defaultEnd) <= now) {
    throw new Error('Głosowanie byłoby już zakończone. Ustaw późniejszy koniec głosowania albo późniejszy termin.');
  }

  return {
    title: cleanTitle,
    dates: ranges,
    is_all_day: isAllDay,
    vote_deadline: deadline ? new Date(deadline).toISOString() : null,
    participant_user_ids: participantIds.map(Number),
  };
}

export function formatDateTime(time) {
  const date = new Date(time);
  return `${formatDate(date)}, ${formatTime(date)}`;
}

export function formatNames(users) {
  return users.map((user) => user.username).join(', ');
}

// "1 termin", "2 terminy", "5 terminów"
export function formatDateCount(count) {
  if (count === 1) return '1 termin';
  const lastDigit = count % 10;
  const isFew = lastDigit >= 2 && lastDigit <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
  return `${count} ${isFew ? 'terminy' : 'terminów'}`;
}
