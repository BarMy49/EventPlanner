import { useEffect, useRef, useState } from 'react';
import { THEME_ANIMATION_MS, getInitialTheme } from '../utils/theme.js';

export function useTheme() {
  const [theme, setTheme] = useState(getInitialTheme);
  const animationTimer = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => () => {
    window.clearTimeout(animationTimer.current);
  }, []);

  function toggleTheme() {
    const root = document.documentElement;
    window.clearTimeout(animationTimer.current);
    root.dataset.themeChanging = 'true';
    setTheme((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'));
    animationTimer.current = window.setTimeout(() => {
      delete root.dataset.themeChanging;
    }, THEME_ANIMATION_MS);
  }

  return { theme, toggleTheme };
}
