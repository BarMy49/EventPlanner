import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, setLanguage } from '../i18n.js';
import { describeDay, describeEvent, getDayContents } from './days.js';

const at = (day, hour = 0) => new Date(2026, 5, day, hour).toISOString();
const slots = [
  { id: 1, username: 'jan', start_time: at(10, 17), end_time: at(10, 19), is_all_day: false },
  { id: 2, username: 'anna', start_time: '2026-06-10', end_time: '2026-06-12', is_all_day: true },
];
const proposals = [
  { id: 1, title: 'Ognisko', status: 'open', is_all_day: false, dates: [{ id: 1, start_time: at(10, 20), end_time: at(11, 2) }] },
  { id: 2, title: 'Kajaki', status: 'closed', outcome: 'created', chosen_date_id: 3, is_all_day: true, dates: [{ id: 2, start_time: '2026-06-10', end_time: '2026-06-11' }, { id: 3, start_time: '2026-06-11', end_time: '2026-06-12' }] },
  { id: 3, title: 'Narty', status: 'closed', outcome: 'cancelled', is_all_day: true, dates: [{ id: 4, start_time: '2026-06-10', end_time: '2026-06-11' }] },
];
const contents = getDayContents([10, 11, 12].map((day) => new Date(2026, 5, day)), slots, proposals);

afterEach(() => setLanguage(DEFAULT_LANGUAGE));

describe('getDayContents', () => {
  it('puts events and busy people on their days', () => {
    expect(contents.map(({ people }) => people.map(({ username }) => username))).toEqual([['anna', 'jan'], ['anna'], []]);
    expect(contents.map(({ events }) => events.map(describeEvent))).toEqual([['20-24 Ognisko'], ['0-2 Ognisko', 'Kajaki'], []]);
  });
});

describe('describeDay', () => {
  it('names everything on the day, with hours', () => {
    expect(describeDay(contents[0])).toBe('środa, 10 czerwca 2026. Głosowanie: 20-24 Ognisko. Zajęte: anna, jan 17-19');
    expect(describeDay(contents[2])).toBe('piątek, 12 czerwca 2026');
    setLanguage('en');
    expect(describeDay(contents[1])).toBe('Thursday, 11 June 2026. Voting: 0-2 Ognisko. Created: Kajaki. Busy: anna');
  });
});
