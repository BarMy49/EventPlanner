import { describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, setLanguage } from '../i18n.js';
import { buildBusyPayload, busyDatesFromSlot, describeRepeat, getBusyPeople, newBusyDates } from './busy.js';

const at = (...parts) => new Date(...parts).toISOString();
const evening = {
  id: 1, username: 'anna', is_all_day: false, start_time: at(2026, 5, 10, 17), end_time: at(2026, 5, 10, 19, 30),
  repeat: 'weekly', repeat_until: '2026-07-01',
};

describe('busy dates', () => {
  it('keeps a saved slot unchanged when it is opened and saved again', () => {
    const { start_time, end_time, is_all_day, repeat, repeat_until } = evening;
    expect(buildBusyPayload(busyDatesFromSlot(evening), '7')).toEqual({
      start_time, end_time, is_all_day, repeat, repeat_until, user_id: 7, time_zone: expect.any(String),
    });

    const trip = { is_all_day: true, start_time: at(2026, 5, 10), end_time: at(2026, 5, 13), repeat: null, repeat_until: null };
    expect(busyDatesFromSlot(trip)).toMatchObject({ start: '2026-06-10', end: '2026-06-12', repeat: '' });
    expect(buildBusyPayload(busyDatesFromSlot(trip))).toEqual({ start_time: trip.start_time, end_time: trip.end_time, is_all_day: true });
  });

  it('refuses a repeat that ends before the first date', () => {
    const dates = { ...newBusyDates(), start: '2026-06-10', end: '2026-06-10', repeat: 'weekly', repeatUntil: '2026-06-09' };
    expect(() => buildBusyPayload(dates)).toThrow('Powtarzanie nie może');
  });

  it('describes how a slot repeats', () => {
    expect(describeRepeat(evening)).toBe('Powtarza się co tydzień (środa), do 01.07.2026');
    expect(describeRepeat({ ...evening, repeat: 'weekdays', repeat_until: null })).toBe('Powtarza się w dni robocze');
    expect(describeRepeat({ ...evening, repeat: null })).toBe('');
    setLanguage('en');
    expect(describeRepeat(evening)).toBe('Repeats every week (Wednesday), until 01/07/2026');
    setLanguage(DEFAULT_LANGUAGE);
  });

  it('tells people who are busy all day from those busy for some hours', () => {
    const slots = [
      evening,
      { username: 'anna', is_all_day: false, start_time: at(2026, 5, 9, 22), end_time: at(2026, 5, 10, 6) },
      { username: 'anna', is_all_day: false, start_time: at(2026, 5, 10, 22), end_time: at(2026, 5, 11, 6) },
      { username: 'bob', is_all_day: true, start_time: at(2026, 5, 9), end_time: at(2026, 5, 11) },
      { username: 'carl', is_all_day: false, start_time: at(2026, 5, 9, 12), end_time: at(2026, 5, 11, 12) },
      { username: 'dora', is_all_day: true, start_time: at(2026, 5, 11), end_time: at(2026, 5, 12) },
    ];
    expect(getBusyPeople(slots, new Date(2026, 5, 10))).toEqual([
      { username: 'anna', hours: '0-6, 17-19:30, 22-24' },
      { username: 'bob', hours: '' },
      { username: 'carl', hours: '' },
    ]);
  });
});
