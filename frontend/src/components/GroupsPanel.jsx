import { useState } from 'react';
import { Plus } from 'lucide-react';
import GroupItem from './GroupItem.jsx';

export default function GroupsPanel({ className, groups, users, currentUser, api, save }) {
  const [name, setName] = useState('');

  function createGroup(event) {
    event.preventDefault();
    save(() => api('/groups', { method: 'POST', json: { name } }), () => setName(''));
  }

  return <section className={`card groups-card side-card ${className}`}>
    <p>Zajęte terminy widzą tylko osoby z tej samej grupy. Tylko one mogą też zapraszać się na wydarzenia.</p>
    <form className="group-form" onSubmit={createGroup}>
      <label>
        Nowa grupa
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Np. Rodzina" maxLength={80} required />
      </label>
      <button><Plus size={18}/> Utwórz grupę</button>
    </form>
    <div className="group-list">
      {groups.length === 0 && <p className="empty-state">Brak grup.</p>}
      {groups.map((group) => <GroupItem group={group} users={users} currentUser={currentUser} api={api} save={save} key={group.id} />)}
    </div>
  </section>;
}
