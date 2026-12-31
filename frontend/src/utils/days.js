import { t } from '../i18n.js';
import { describeBusyPerson, getBusyPeople, getHoursOnDay } from './busy.js';
import { LONG_DATE_FORMATTER, addDays, getProposalsForDate, getSlotsBetween, proposalStatusLabel } from './calendar.js';

// What the calendar shows on each of the given days, which follow one another: the events and who is busy.
export function getDayContents(days, slots, proposals) {
  const start = days[0];
  const end = addDays(days.at(-1), 1);
  // A year of repeating slots is long, so each month first picks its own.
  const periodSlots = getSlotsBetween(slots, start, end);
  const periodProposals = proposals.filter((proposal) => getSlotsBetween(proposal.dates, start, end).length > 0);

  return days.map((day) => ({
    day,
    people: getBusyPeople(periodSlots, day),
    events: getProposalsForDate(periodProposals, day).map((event) => ({ ...event, hours: getHoursOnDay(event, day) })),
  }));
}

// Shorter first, so that the hours stay visible when a long title does not fit.
export function describeEvent({ title, hours }) {
  return hours ? `${hours} ${title}` : title;
}

export function describeDay({ day, people, events }) {
  return [
    LONG_DATE_FORMATTER.format(day),
    ...events.map((event) => `${proposalStatusLabel(event)}: ${describeEvent(event)}`),
    people.length > 0 && `${t('calendar.busy')}: ${people.map(describeBusyPerson).join(', ')}`,
  ].filter(Boolean).join('. ');
}
