import { t } from '../i18n.js';
import {
  DAY_NAME_FORMATTER, addDays, buildDateRange, displayEndDate, formatDate, formatTime, fromDateInputValue, getSlotsBetween,
  parseTime, startOfDay, toDateInputValue,
} from './calendar.js';

// The dates the API accepts. The limits catch typos in the year.
export const DATE_LIMITS = { min: '2000-01-01', max: '2099-12-31' };

export const REPEATS = ['weekdays', 'weekly', 'biweekly', 'monthly'];

export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// The values of the form fields for a busy date: a new one, or a saved slot.
export function newBusyDates() {
  const today = toDateInputValue(new Date());
  return { start: today, end: today, isAllDay: true, startTime: '12:00', endTime: '13:00', repeat: '', repeatUntil: '' };
}

export function busyDatesFromSlot(slot) {
  const start = parseTime(slot.start_time);
  const end = parseTime(slot.end_time);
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
      throw new Error(t('repeat.endsTooEarly'));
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
  const repeat = t(`repeat.describe.${slot.repeat}`, { day: DAY_NAME_FORMATTER.format(parseTime(slot.start_time)) });
  if (!slot.repeat_until) return repeat;
  return t('repeat.describe.until', { repeat, date: formatDate(fromDateInputValue(slot.repeat_until)) });
}

// Short, because it has to fit in a calendar day: 8 or 17:30.
function formatHour(date) {
  return date.getMinutes() ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}` : String(date.getHours());
}

function formatHours(start, end, dayStart, dayEnd) {
  return `${formatHour(start < dayStart ? dayStart : start)}-${end >= dayEnd ? 24 : formatHour(end)}`;
}

// The hours that an event takes on the given day, such as "17-19". Empty if it takes the whole day.
export function getHoursOnDay({ start_time, end_time, is_all_day }, date) {
  const start = parseTime(start_time);
  const end = parseTime(end_time);
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  return is_all_day || (start <= dayStart && end >= dayEnd) ? '' : formatHours(start, end, dayStart, dayEnd);
}

// Everyone busy on the given day. `hours` is empty for a person who is busy all day.
export function getBusyPeople(slots, date) {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  const people = new Map();

  getSlotsBetween(slots, dayStart, dayEnd).forEach((slot) => {
    const start = parseTime(slot.start_time);
    const end = parseTime(slot.end_time);
    const person = people.get(slot.username) || { username: slot.username, allDay: false, periods: [] };
    if (slot.is_all_day || (start <= dayStart && end >= dayEnd)) person.allDay = true;
    person.periods.push([start, end]);
    people.set(slot.username, person);
  });

  return [...people.values()]
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(({ username, allDay, periods }) => ({
      username,
      hours: allDay ? '' : periods
        .sort((a, b) => a[0] - b[0])
        .map(([start, end]) => formatHours(start, end, dayStart, dayEnd))
        .join(', '),
    }));
}

export function describeBusyPerson({ username, hours }) {
  return hours ? `${username} ${hours}` : username;
}
