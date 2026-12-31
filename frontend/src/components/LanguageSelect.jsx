import { Languages } from 'lucide-react';
import { LANGUAGES, t } from '../i18n.js';

export default function LanguageSelect({ language, onChange }) {
  return <label className="language-select" title={t('language.label')}>
    <Languages size={18} />
    <select value={language} onChange={(event) => onChange(event.target.value)} aria-label={t('language.label')}>
      {LANGUAGES.map(({ code, name }) => <option value={code} lang={code} key={code}>{name}</option>)}
    </select>
  </label>;
}
