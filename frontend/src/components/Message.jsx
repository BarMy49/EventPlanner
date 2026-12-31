import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { t } from '../i18n.js';

const ICONS = { error: CircleAlert, success: CircleCheck, info: Info };

export default function Message({ message: { text, kind }, onClose }) {
  if (!text) return null;
  const Icon = ICONS[kind];

  return <div className={`message ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    <Icon size={18} aria-hidden="true" />
    <p>{text}</p>
    <button type="button" className="link" onClick={onClose} aria-label={t('common.closeMessage')}><X size={18}/></button>
  </div>;
}
