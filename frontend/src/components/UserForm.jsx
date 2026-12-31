import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function UserForm({ groups, api, save }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [chosenGroupId, setChosenGroupId] = useState(null);
  const [isSaving, saveOnce] = useOneAtATime(save);
  // Until something is chosen, new people join the oldest group.
  const groupId = chosenGroupId ?? String(groups[0]?.id ?? '');

  function resetForm() {
    setUsername('');
    setPassword('');
    setIsAdmin(false);
  }

  function createUser(e) {
    e.preventDefault();
    saveOnce(() => api('/users', {
      method: 'POST',
      json: { username: username.trim(), password, is_admin: isAdmin, group_id: groupId ? Number(groupId) : null },
    }), resetForm);
  }

  return <form onSubmit={createUser} className="user-form">
    <label>
      {t('common.name')}
      <input
        value={username}
        onChange={e => setUsername(e.target.value)}
        placeholder={t('auth.username')}
        minLength={3}
        maxLength={80}
        required
      />
    </label>
    <label>
      {t('auth.password')}
      <input
        type="password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        minLength={6}
        maxLength={128}
        autoComplete="new-password"
        required
      />
    </label>
    <label>
      {t('users.group')}
      <select value={groupId} onChange={e => setChosenGroupId(e.target.value)}>
        {groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}
        <option value="">{t('users.noGroup')}</option>
      </select>
    </label>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} />
      {t('common.admin')}
    </label>
    <button aria-disabled={isSaving}><Plus size={18}/> {t('users.add')}</button>
  </form>;
}
