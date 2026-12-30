import { useState } from 'react';
import { Plus } from 'lucide-react';

export default function UserForm({ api, save }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  function resetForm() {
    setUsername('');
    setPassword('');
    setIsAdmin(false);
  }

  function createUser(e) {
    e.preventDefault();
    save(() => api('/users', {
      method: 'POST',
      json: { username: username.trim(), password, is_admin: isAdmin },
    }), resetForm);
  }

  return <form onSubmit={createUser} className="user-form">
    <label>
      Nazwa
      <input
        value={username}
        onChange={e => setUsername(e.target.value)}
        placeholder="Nazwa użytkownika"
        minLength={3}
        maxLength={80}
        required
      />
    </label>
    <label>
      Hasło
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
    <label className="checkbox-label">
      <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} />
      Admin
    </label>
    <button><Plus size={18}/> Dodaj użytkownika</button>
  </form>;
}
