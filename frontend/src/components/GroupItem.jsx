import { useState } from 'react';
import { LogOut, Pencil, RefreshCw, Save, Trash2, UserPlus, X } from 'lucide-react';
import { linkWithCode } from '../hooks/useAddressCode.js';
import CopyLink from './CopyLink.jsx';

export default function GroupItem({ group, users, currentUser, api, save }) {
  const [newName, setNewName] = useState(null);
  const [addedUserId, setAddedUserId] = useState('');
  const url = `/groups/${group.id}`;
  const memberIds = new Set(group.members.map((member) => member.id));
  const otherUsers = currentUser.is_admin ? users.filter((user) => !memberIds.has(user.id)) : [];

  function rename(event) {
    event.preventDefault();
    save(() => api(url, { method: 'PUT', json: { name: newName } }), () => setNewName(null));
  }

  function replaceInvite() {
    if (!window.confirm('Utworzyć nowy link? Dotychczasowy przestanie działać.')) return;
    save(() => api(`${url}/invite`, { method: 'POST' }));
  }

  function addMember(event) {
    event.preventDefault();
    save(() => api(`${url}/members`, { method: 'POST', json: { user_id: Number(addedUserId) } }), () => setAddedUserId(''));
  }

  function removeMember(member) {
    const question = member.id === currentUser.id
      ? `Opuścić grupę „${group.name}”? Nie będziecie już widzieć swoich zajętych terminów.`
      : `Usunąć ${member.username} z grupy „${group.name}”?`;
    if (!window.confirm(question)) return;
    save(() => api(`${url}/members/${member.id}`, { method: 'DELETE' }));
  }

  function deleteGroup() {
    if (!window.confirm(`Usunąć grupę „${group.name}”? Konta i wydarzenia zostaną, ale osoby z grupy przestaną się widzieć.`)) return;
    save(() => api(url, { method: 'DELETE' }));
  }

  return <article className="group-item">
    {newName === null ? (
      <div className="group-head">
        <b>{group.name}</b>
        {group.can_manage && (
          <div className="user-actions">
            <button type="button" className="secondary action-icon" onClick={() => setNewName(group.name)} title="Zmień nazwę grupy" aria-label={`Zmień nazwę grupy ${group.name}`}><Pencil size={16}/></button>
            <button type="button" className="icon action-icon" onClick={deleteGroup} title="Usuń grupę" aria-label={`Usuń grupę ${group.name}`}><Trash2 size={16}/></button>
          </div>
        )}
      </div>
    ) : (
      <form className="group-edit" onSubmit={rename}>
        <label>Nazwa grupy<input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} required /></label>
        <div className="user-actions">
          <button type="button" className="secondary" onClick={() => setNewName(null)}><X size={16}/> Anuluj</button>
          <button><Save size={16}/> Zapisz</button>
        </div>
      </form>
    )}

    <ul className="group-members" aria-label={`Osoby w grupie ${group.name}`}>
      {group.members.map((member) => (
        <li key={member.id}>
          <span>{member.username}</span>
          {member.id === group.owner_user_id && <small>zarządza</small>}
          {member.id === currentUser.id && <small>to Ty</small>}
          {group.can_manage && member.id !== currentUser.id && (
            <button type="button" className="link" onClick={() => removeMember(member)} title="Usuń z grupy" aria-label={`Usuń ${member.username} z grupy`}><X size={14}/></button>
          )}
        </li>
      ))}
    </ul>

    {otherUsers.length > 0 && (
      <form className="group-add" onSubmit={addMember}>
        <select value={addedUserId} onChange={(event) => setAddedUserId(event.target.value)} aria-label={`Dodaj osobę do grupy ${group.name}`} required>
          <option value="">Dodaj osobę…</option>
          {otherUsers.map((user) => <option value={user.id} key={user.id}>{user.username}</option>)}
        </select>
        <button className="secondary"><UserPlus size={16}/> Dodaj</button>
      </form>
    )}

    {group.invite_code && <CopyLink label="Link z zaproszeniem" link={linkWithCode('invite', group.invite_code)} />}

    {(group.can_manage || group.is_member) && (
      <div className="user-actions">
        {group.can_manage && <button type="button" className="secondary" onClick={replaceInvite}><RefreshCw size={16}/> Nowy link</button>}
        {group.is_member && <button type="button" className="secondary" onClick={() => removeMember(currentUser)}><LogOut size={16}/> Opuść grupę</button>}
      </div>
    )}
  </article>;
}
