import { useState } from 'react';
import { Save, X } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function UserEditForm({ user, api, save, onClose }) {
  const [username, setUsername] = useState(user.username);
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(Boolean(user.is_admin));
  const [isSaving, saveOnce] = useOneAtATime(save);

  function updateUser(event) {
    event.preventDefault();
    saveOnce(() => {
      const json = { username: username.trim(), is_admin: isAdmin };
      if (password) json.password = password;
      return api(`/users/${user.id}`, { method: 'PUT', json });
    }, onClose);
  }

  return <form className="user-edit" onSubmit={updateUser}>
    <label>
      {t('common.name')}
      <input
        value={username}
        onChange={e => setUsername(e.target.value)}
        minLength={3}
        maxLength={80}
        required
      />
    </label>
    <label>
      {t('passwords.new')}
      <input
        type="password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        minLength={6}
        maxLength={128}
        placeholder={t('users.unchangedPassword')}
        autoComplete="new-password"
      />
    </label>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} />
      {t('common.admin')}
    </label>
    <div className="user-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.cancel')}</button>
      <button aria-disabled={isSaving}><Save size={16}/> {t('common.save')}</button>
    </div>
  </form>;
}
