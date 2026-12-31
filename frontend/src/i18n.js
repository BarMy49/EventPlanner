// The texts of the app. Each file in locales/ is one language, and README.md explains how to add
// a text or a language.
//
// Call t() while rendering or in a handler, never when a module loads: the language can change
// while the app is open.
const files = import.meta.glob('./locales/*.json', { eager: true, import: 'default' });
const TEXTS = Object.fromEntries(Object.entries(files).map(([path, texts]) => [path.match(/([\w-]+)\.json$/)[1], texts]));
const STORAGE_KEY = 'language';

export const DEFAULT_LANGUAGE = 'pl';
export const LANGUAGES = Object.entries(TEXTS).map(([code, texts]) => ({ code, name: texts.language.name }));

const listeners = new Set();
let current = savedLanguage() || DEFAULT_LANGUAGE;
document.documentElement.lang = current;

// The language chosen in this browser, or null if nobody has chosen one.
export function savedLanguage() {
  const code = localStorage.getItem(STORAGE_KEY);
  return TEXTS[code] ? code : null;
}

export function getLanguage() {
  return current;
}

export function setLanguage(code) {
  if (!TEXTS[code]) return;
  localStorage.setItem(STORAGE_KEY, code);
  current = code;
  document.documentElement.lang = code;
  listeners.forEach((listener) => listener());
}

export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function find(language, key) {
  return key.split('.').reduce((texts, part) => texts?.[part], TEXTS[language]);
}

// Returns a text in the chosen language, with `values` in place of its {placeholders}. A text with
// several forms, such as "1 date" and "2 dates", picks one by `values.count`. A text that is
// missing from a language shows in the default one.
export function t(key, values = {}) {
  const language = find(current, key) === undefined ? DEFAULT_LANGUAGE : current;
  let text = find(language, key) ?? key;
  if (text.other) text = text[new Intl.PluralRules(language).select(values.count)] ?? text.other;
  if (typeof text !== 'string') return text;
  return text.replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
}

// Like Intl.DateTimeFormat, but always in the chosen language.
export function dateFormatter(options) {
  const formatters = {};
  return {
    format(date) {
      formatters[current] ??= new Intl.DateTimeFormat(t('language.locale'), options);
      return formatters[current].format(date);
    },
  };
}
