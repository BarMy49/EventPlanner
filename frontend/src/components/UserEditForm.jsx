import { useState } from 'react';
import { Save, X } from 'lucide-react';

export default function UserEditForm({ user, isCurrentUser, api, save, onClose }) {
  const [username, setUsername] = useState(user.username);
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(Boolean(user.is_admin));

  function updateUser() {
    save(() => {
      const json = { username: username.trim(), is_admin: isAdmin };
      if (password) json.password = password;
      return api(`/users/${user.id}`, { method: 'PUT', json });
    }, onClose);
  }

  return <div className="user-edit">
    <label>
      Nazwa
      <input
        value={username}
        onChange={e => setUsername(e.target.value)}
        minLength={3}
        maxLength={80}
        disabled={isCurrentUser}
        required
      />
    </label>
    <label>
      Nowe hasło
      <input
        type="password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        minLength={6}
        maxLength={128}
        placeholder="Bez zmiany"
        autoComplete="new-password"
      />
    </label>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} disabled={isCurrentUser} />
      Admin
    </label>
    <div className="user-actions">
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> Anuluj</button>
      <button type="button" onClick={updateUser}><Save size={16}/> Zapisz</button>
    </div>
  </div>;
}
