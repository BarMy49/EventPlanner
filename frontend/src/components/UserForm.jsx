import { useState } from 'react';
import { Plus } from 'lucide-react';

export default function UserForm({ groups, api, save }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [chosenGroupId, setChosenGroupId] = useState(null);
  // Until something is chosen, new people join the oldest group.
  const groupId = chosenGroupId ?? String(groups[0]?.id ?? '');

  function resetForm() {
    setUsername('');
    setPassword('');
    setIsAdmin(false);
  }

  function createUser(e) {
    e.preventDefault();
    save(() => api('/users', {
      method: 'POST',
      json: { username: username.trim(), password, is_admin: isAdmin, group_id: groupId ? Number(groupId) : null },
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
    <label>
      Grupa
      <select value={groupId} onChange={e => setChosenGroupId(e.target.value)}>
        {groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}
        <option value="">Bez grupy</option>
      </select>
    </label>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAdmin} onChange={e => setIsAdmin(e.target.checked)} />
      Admin
    </label>
    <button><Plus size={18}/> Dodaj użytkownika</button>
  </form>;
}
