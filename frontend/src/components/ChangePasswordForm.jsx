import { useState } from 'react';
import { Save, X } from 'lucide-react';
import NewPasswordFields from './NewPasswordFields.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function ChangePasswordForm({ username, onChangePassword, onClose }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [isSaving, saveOnce] = useOneAtATime(savePassword);

  function submit(event) {
    event.preventDefault();
    saveOnce();
  }

  async function savePassword() {
    setError('');
    if (password !== repeated) {
      setError(t('passwords.differ'));
      return;
    }
    try {
      await onChangePassword(currentPassword, password);
      setDone(true);
    } catch (err) {
      setError(err.message);
    }
  }

  if (done) {
    return <div className="user-edit" role="status">
      <p>{t('passwords.changed')}</p>
      <div className="user-actions"><button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.close')}</button></div>
    </div>;
  }

  return <form className="user-edit" onSubmit={submit}>
    {/* Tells password managers which account this is. */}
    <input type="text" value={username} autoComplete="username" readOnly hidden />
    <label>
      {t('passwords.current')}
      <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} maxLength={128} autoComplete="current-password" required />
    </label>
    <NewPasswordFields password={password} repeated={repeated} onPasswordChange={setPassword} onRepeatedChange={setRepeated} />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="user-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.cancel')}</button>
      <button aria-disabled={isSaving}><Save size={16}/> {t('passwords.save')}</button>
    </div>
  </form>;
}
