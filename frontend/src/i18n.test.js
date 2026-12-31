import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, LANGUAGES, dateFormatter, setLanguage, t } from './i18n.js';
import en from './locales/en.json';
import pl from './locales/pl.json';

const LOCALES = { en, pl };
const SOURCES = Object.entries(import.meta.glob('./**/*.{js,jsx}', { eager: true, query: '?raw', import: 'default' }))
  .filter(([path]) => !path.includes('.test.'));

// Maps "events.dateCount" to its text. The forms of one text, such as "one" and "few", count as one.
function flatten(texts, prefix = '') {
  return Object.entries(texts).flatMap(([name, text]) => {
    const isSection = typeof text === 'object' && !Array.isArray(text) && !text.other;
    return isSection ? flatten(text, `${prefix}${name}.`) : [[prefix + name, text]];
  });
}

function placeholders(text) {
  const forms = typeof text === 'string' ? [text] : Object.values(text);
  return [...new Set(forms.flatMap((form) => form.match(/\{\w+\}/g) ?? []))].sort();
}

afterEach(() => {
  setLanguage(DEFAULT_LANGUAGE);
  localStorage.clear();
});

describe('language files', () => {
  it('has the same texts in every language', () => {
    expect(LANGUAGES.map(({ code }) => code)).toEqual(Object.keys(LOCALES));
    const keys = (texts) => flatten(texts).map(([key]) => key);
    expect(keys(en)).toEqual(keys(pl));
  });

  it('uses the same placeholders in every language', () => {
    const all = (texts) => Object.fromEntries(flatten(texts).map(([key, text]) => [key, placeholders(text)]));
    expect(all(en)).toEqual(all(pl));
  });

  it('has every text that the code asks for', () => {
    const known = new Set(flatten(pl).map(([key]) => key));
    const missing = SOURCES.flatMap(([path, source]) => (
      [...source.matchAll(/(?:\bt\(|labelKey: )'([^']+)'/g)].filter(([, key]) => !known.has(key)).map(([, key]) => `${path}: ${key}`)
    ));
    expect(missing).toEqual([]);
  });

  it('keeps Polish texts out of the code', () => {
    expect(SOURCES.filter(([, source]) => /[ąćęłńóśźż]/i.test(source)).map(([path]) => path)).toEqual([]);
  });
});

describe('t', () => {
  it('follows the chosen language and remembers it', () => {
    expect(t('auth.logIn')).toBe('Zaloguj');
    setLanguage('en');
    expect(t('auth.logIn')).toBe('Log in');
    expect(localStorage.getItem('language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    setLanguage('xx');
    expect(t('auth.logIn')).toBe('Log in');
  });

  it('fills in values, also ones that look like placeholders', () => {
    expect(t('groups.confirmRemoveMember', { name: '{group}', group: 'Rodzina' })).toBe('Usunąć {group} z grupy „Rodzina”?');
    expect(t('votes.summary', { yes: 0, no: 2 })).toBe('0 za, 2 przeciw');
  });

  it('picks the form that fits a number', () => {
    const counts = (numbers) => numbers.map((count) => t('events.dateCount', { count }));
    expect(counts([1, 2, 5, 12, 22])).toEqual(['1 termin', '2 terminy', '5 terminów', '12 terminów', '22 terminy']);
    setLanguage('en');
    expect(counts([1, 2])).toEqual(['1 date', '2 dates']);
  });

  it('shows the key of a text that does not exist', () => {
    expect(t('auth.nothing')).toBe('auth.nothing');
  });
});

it('formats dates in the chosen language', () => {
  const formatter = dateFormatter({ weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const day = new Date(2026, 5, 10);
  expect(formatter.format(day)).toBe('środa, 10.06.2026');
  setLanguage('en');
  expect(formatter.format(day)).toBe('Wednesday, 10/06/2026');
});
