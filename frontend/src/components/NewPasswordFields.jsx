import { t } from '../i18n.js';

export default function NewPasswordFields({ password, repeated, onPasswordChange, onRepeatedChange }) {
  const rules = { type: 'password', minLength: 6, maxLength: 128, autoComplete: 'new-password', required: true };
  return <>
    <label>{t('passwords.new')}<input {...rules} value={password} onChange={(event) => onPasswordChange(event.target.value)} /></label>
    <label>{t('passwords.repeatNew')}<input {...rules} value={repeated} onChange={(event) => onRepeatedChange(event.target.value)} /></label>
  </>;
}
