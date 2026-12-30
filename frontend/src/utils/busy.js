import {
  DAY_NAME_FORMATTER, addDays, buildDateRange, displayEndDate, formatDate, formatTime, fromDateInputValue, startOfDay,
  toDateInputValue,
} from './calendar.js';

// The dates the API accepts. The limits catch typos in the year.
export const DATE_LIMITS = { min: '2000-01-01', max: '2099-12-31' };

export const REPEAT_LABELS = {
  weekdays: 'W dni robocze',
  weekly: 'Co tydzień',
  biweekly: 'Co 2 tygodnie',
  monthly: 'Co miesiąc',
};

export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// The values of the form fields for a busy date: a new one, or a saved slot.
export function newBusyDates() {
  const today = toDateInputValue(new Date());
  return { start: today, end: today, isAllDay: true, startTime: '12:00', endTime: '13:00', repeat: '', repeatUntil: '' };
}

export function busyDatesFromSlot(slot) {
  const start = new Date(slot.start_time);
  const end = new Date(slot.end_time);
  return {
    ...newBusyDates(),
    start: toDateInputValue(start),
    end: toDateInputValue(slot.is_all_day ? displayEndDate(end) : end),
    isAllDay: slot.is_all_day,
    ...(slot.is_all_day ? {} : { startTime: formatTime(start), endTime: formatTime(end) }),
    repeat: slot.repeat || '',
    repeatUntil: slot.repeat_until || '',
  };
}

export function buildBusyPayload(dates, userId) {
  const payload = { ...buildDateRange(dates), is_all_day: dates.isAllDay };
  if (dates.repeat) {
    if (dates.repeatUntil && dates.repeatUntil < dates.start) {
      throw new Error('Powtarzanie nie może skończyć się przed pierwszym terminem.');
    }
    payload.repeat = dates.repeat;
    payload.repeat_until = dates.repeatUntil || null;
    payload.time_zone = browserTimeZone();
  }
  if (userId) payload.user_id = Number(userId);
  return payload;
}

export function describeRepeat(slot) {
  if (!slot.repeat) return '';
  const day = ['weekly', 'biweekly'].includes(slot.repeat) ? ` (${DAY_NAME_FORMATTER.format(new Date(slot.start_time))})` : '';
  const until = slot.repeat_until ? `, do ${formatDate(fromDateInputValue(slot.repeat_until))}` : '';
  return `Powtarza się ${REPEAT_LABELS[slot.repeat].toLowerCase()}${day}${until}`;
}

// Short, because it has to fit in a calendar day: 8 or 17:30.
function formatHour(date) {
  return date.getMinutes() ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}` : String(date.getHours());
}

// Everyone busy on the given day. `hours` is empty for a person who is busy all day.
export function getBusyPeople(slots, date) {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  const people = new Map();

  slots.forEach((slot) => {
    const start = new Date(slot.start_time);
    const end = new Date(slot.end_time);
    if (start >= dayEnd || end <= dayStart) return;
    const person = people.get(slot.username) || { username: slot.username, allDay: false, periods: [] };
    if (slot.is_all_day || (start <= dayStart && end >= dayEnd)) person.allDay = true;
    person.periods.push([start < dayStart ? dayStart : start, end]);
    people.set(slot.username, person);
  });

  return [...people.values()]
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(({ username, allDay, periods }) => ({
      username,
      hours: allDay ? '' : periods
        .sort((a, b) => a[0] - b[0])
        .map(([start, end]) => `${formatHour(start)}-${end >= dayEnd ? 24 : formatHour(end)}`)
        .join(', '),
    }));
}

export function describeBusyPerson({ username, hours }) {
  return hours ? `${username} ${hours}` : username;
}
