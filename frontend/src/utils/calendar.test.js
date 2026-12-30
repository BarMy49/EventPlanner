import { describe, expect, it } from 'vitest';
import { buildDateRange, getProposalsForDate, proposalCalendarStatus, proposalStatusLabel } from './calendar.js';

describe('calendar utilities', () => {
  it('turns date inputs into an API range that includes the last whole day', () => {
    const days = { start: '2026-05-10', end: '2026-05-12', startTime: '18:30', endTime: '01:00' };
    expect(buildDateRange({ ...days, isAllDay: true })).toEqual({
      start_time: new Date(2026, 4, 10).toISOString(), end_time: new Date(2026, 4, 13).toISOString(),
    });
    expect(buildDateRange({ ...days, isAllDay: false })).toEqual({
      start_time: new Date(2026, 4, 10, 18, 30).toISOString(), end_time: new Date(2026, 4, 12, 1).toISOString(),
    });
  });

  it('refuses a range that ends before it starts or has an empty field', () => {
    const day = { start: '2026-05-10', end: '2026-05-10', isAllDay: false, startTime: '18:00', endTime: '17:00' };
    expect(() => buildDateRange(day)).toThrow('Koniec musi być późniejszy');
    expect(() => buildDateRange({ ...day, endTime: '' })).toThrow('Koniec musi być późniejszy');
    expect(() => buildDateRange({ ...day, start: '', isAllDay: true })).toThrow('Koniec musi być późniejszy');
  });

  it('shows every date of an open event and only the chosen date of a created one', () => {
    const day = (number) => ({ start_time: new Date(2026, 4, number).toISOString(), end_time: new Date(2026, 4, number + 1).toISOString() });
    const dates = [{ id: 7, ...day(10) }, { id: 8, ...day(12) }];
    const open = { id: 1, status: 'open', outcome: null, dates, ...day(10) };
    const created = { id: 2, status: 'closed', outcome: 'created', chosen_date_id: 8, dates, ...day(12) };
    const cancelled = { ...created, id: 3, outcome: 'cancelled', chosen_date_id: null };
    const shown = (number) => getProposalsForDate([open, created, cancelled], new Date(2026, 4, number))
      .map((proposal) => [proposal.calendarKey, proposal.calendarStatus, proposal.start_time]);
    expect(shown(10)).toEqual([['proposal-1-7', 'pending', dates[0].start_time]]);
    expect(shown(11)).toEqual([]);
    expect(shown(12)).toEqual([['proposal-1-8', 'pending', dates[1].start_time], ['proposal-2-8', 'accepted', dates[1].start_time]]);
  });

  it('follows the ending chosen by an admin instead of the votes', () => {
    const created = { status: 'closed', outcome: 'created', results: { yes_count: 0, no_count: 2 } };
    const cancelled = { status: 'closed', outcome: 'cancelled', results: { yes_count: 2, no_count: 0 } };
    expect(proposalCalendarStatus(created)).toBe('accepted');
    expect(proposalCalendarStatus(cancelled)).toBe(null);
    expect([created, cancelled, { status: 'open', outcome: null }].map(proposalStatusLabel)).toEqual(['Utworzone', 'Odwołane', 'Głosowanie']);
  });
});
