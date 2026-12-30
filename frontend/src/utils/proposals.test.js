import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProposalPayload, dateRowAWeekLater, dateRowFrom, formatDateCount, newDateRow, toDateTimeInputValue } from './proposals.js';

const row = (day, startTime = '18:00', endTime = '20:00') => ({ start: `2026-05-${day}`, end: `2026-05-${day}`, startTime, endTime });
const at = (...parts) => new Date(2026, 4, ...parts).toISOString();

describe('event form', () => {
  // 10 May 2026, 12:00
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 4, 10, 12) }));
  afterEach(() => vi.useRealTimers());

  const form = { title: ' Kino ', dates: [row(15), row(12)], isAllDay: false, deadline: '', participantIds: [2, 3] };

  it('builds a request with several dates and a deadline', () => {
    expect(buildProposalPayload({ ...form, deadline: '2026-05-11T20:00' })).toEqual({
      title: 'Kino',
      dates: [{ start_time: at(15, 18), end_time: at(15, 20) }, { start_time: at(12, 18), end_time: at(12, 20) }],
      is_all_day: false,
      vote_deadline: at(11, 20),
      participant_user_ids: [2, 3],
    });
    expect(buildProposalPayload(form).vote_deadline).toBe(null);
  });

  it('explains what is missing or too late', () => {
    expect(() => buildProposalPayload({ ...form, title: '  ' })).toThrow('Podaj nazwę');
    expect(() => buildProposalPayload({ ...form, participantIds: [] })).toThrow('co najmniej jednego uczestnika');
    expect(() => buildProposalPayload({ ...form, dates: [row(15), row('09')] })).toThrow('nie może być w przeszłości');
    expect(() => buildProposalPayload({ ...form, deadline: '2026-05-13T00:00' })).toThrow('przed końcem pierwszego terminu');
    expect(() => buildProposalPayload({ ...form, deadline: '2026-05-10T11:00' })).toThrow('byłoby już zakończone');
  });

  it('accepts a whole day that is today, but not when voting on it ended at its start', () => {
    const today = { ...form, isAllDay: true, dates: [row(10)] };
    expect(buildProposalPayload(today).dates).toEqual([{ start_time: at(10), end_time: at(11) }]);
    expect(() => buildProposalPayload({ ...today, createdAt: at(9) })).toThrow('byłoby już zakończone');
  });

  it('fills the form with a saved date and a week later', () => {
    const saved = dateRowFrom({ start_time: at(30, 18), end_time: at(31, 1) }, false);
    expect(saved).toEqual({ start: '2026-05-30', end: '2026-05-31', startTime: '18:00', endTime: '01:00' });
    expect(dateRowAWeekLater(saved)).toEqual({ ...saved, start: '2026-06-06', end: '2026-06-07' });
    expect(dateRowFrom({ start_time: at(12), end_time: at(13) }, true)).toMatchObject({ start: '2026-05-12', end: '2026-05-12' });
    expect(newDateRow()).toMatchObject({ start: '2026-05-10', end: '2026-05-10' });
    expect(toDateTimeInputValue(at(9, 7, 5))).toBe('2026-05-09T07:05');
  });

  it('counts dates in Polish', () => {
    expect([1, 2, 5, 12, 22].map(formatDateCount)).toEqual(['1 termin', '2 terminy', '5 terminów', '12 terminów', '22 terminy']);
  });
});
