import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getLanguage, onLanguageChange, savedLanguage, setLanguage } from '../i18n.js';

// The language of the app. The account keeps it too, for notifications and for the person's other
// devices. App.jsx uses this hook, so a change shows everything again in the new language.
export function useLanguage({ api, token, currentUser }) {
  const language = useSyncExternalStore(onLanguageChange, getLanguage);
  // Chosen here, but not saved in the account yet, for example on the login page.
  const isUnsaved = useRef(false);

  function save() {
    api('/users/me/language', { method: 'PUT', json: { language: getLanguage() } }).then(
      () => { isUnsaved.current = false; },
      () => {}, // The next login tries again.
    );
  }

  useEffect(() => {
    if (!token || !currentUser) return;
    if (currentUser.language && !isUnsaved.current) setLanguage(currentUser.language);
    else if (savedLanguage()) save();
  }, [token, currentUser?.id]);

  function chooseLanguage(code) {
    setLanguage(code);
    isUnsaved.current = true;
    if (token) save();
  }

  return { language, chooseLanguage };
}
