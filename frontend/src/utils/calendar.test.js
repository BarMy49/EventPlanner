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

  it('renders only open and created proposals on the calendar', () => {
    const accepted = { id: 1, status: 'closed', outcome: 'created', results: { yes_count: 2, no_count: 1 }, start_time: '2026-05-10T00:00:00Z', end_time: '2026-05-11T00:00:00Z' };
    const rejected = { ...accepted, id: 2, outcome: 'cancelled', results: { yes_count: 1, no_count: 2 } };
    expect(proposalCalendarStatus(accepted)).toBe('accepted');
    expect(getProposalsForDate([accepted, rejected], new Date(2026, 4, 10)).map((proposal) => proposal.id)).toEqual([1]);
  });

  it('follows the ending chosen by an admin instead of the votes', () => {
    const created = { status: 'closed', outcome: 'created', results: { yes_count: 0, no_count: 2 } };
    const cancelled = { status: 'closed', outcome: 'cancelled', results: { yes_count: 2, no_count: 0 } };
    expect(proposalCalendarStatus(created)).toBe('accepted');
    expect(proposalCalendarStatus(cancelled)).toBe(null);
    expect([created, cancelled, { status: 'open', outcome: null }].map(proposalStatusLabel)).toEqual(['Utworzone', 'Odwołane', 'Głosowanie']);
  });
});
