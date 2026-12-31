import { Moon, Sun } from 'lucide-react';
import { t } from '../i18n.js';

export default function ThemeToggle({ theme, onToggle }) {
  const isDark = theme === 'dark';
  return (
    <button type="button" className="secondary theme-toggle" onClick={onToggle} title={isDark ? t('theme.switchToLight') : t('theme.switchToDark')}>
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
      {isDark ? t('theme.light') : t('theme.dark')}
    </button>
  );
}
