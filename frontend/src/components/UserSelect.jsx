import { t } from '../i18n.js';

export default function UserSelect({ users, value, onChange }) {
  return <label>
    {t('common.user')}
    <select value={value} onChange={e => onChange(e.target.value)} required>
      {users.map((user) => (
        <option value={user.id} key={user.id}>
          {user.is_admin ? t('common.userIsAdmin', { name: user.username }) : user.username}
        </option>
      ))}
    </select>
  </label>;
}
