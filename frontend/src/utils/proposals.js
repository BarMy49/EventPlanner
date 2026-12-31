import { t } from '../i18n.js';
import { busyDatesFromSlot, newBusyDates } from './busy.js';
import { addDays, buildDateRange, formatDate, formatTime, fromDateInputValue, parseTime, toDateInputValue } from './calendar.js';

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
    throw new Error(t('events.errors.noName'));
  }
  if (participantIds.length === 0) {
    throw new Error(t('events.errors.noParticipants'));
  }

  const now = new Date();
  const ranges = dates.map((date) => buildDateRange({ ...date, isAllDay }));
  const firstStart = new Date(Math.min(...ranges.map((range) => parseTime(range.start_time))));
  const firstEnd = new Date(Math.min(...ranges.map((range) => parseTime(range.end_time))));
  if (firstEnd <= now) {
    throw new Error(t('events.errors.inThePast'));
  }
  if (deadline && new Date(deadline) > firstEnd) {
    throw new Error(t('events.errors.deadlineTooLate'));
  }
  // Mirrors voting_ends_at() in the API.
  const defaultEnd = new Date(createdAt || now) < firstStart ? firstStart : firstEnd;
  if ((deadline ? new Date(deadline) : defaultEnd) <= now) {
    throw new Error(t('events.errors.votingAlreadyOver'));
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
