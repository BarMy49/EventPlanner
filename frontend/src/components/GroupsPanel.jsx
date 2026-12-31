import { useState } from 'react';
import { Plus } from 'lucide-react';
import GroupItem from './GroupItem.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function GroupsPanel({ className, groups, users, currentUser, api, save }) {
  const [name, setName] = useState('');
  const [isSaving, saveOnce] = useOneAtATime(save);

  function createGroup(event) {
    event.preventDefault();
    saveOnce(() => api('/groups', { method: 'POST', json: { name } }), () => setName(''));
  }

  return <section className={`card groups-card side-card ${className}`}>
    <p>{t('groups.intro')}</p>
    <form className="group-form" onSubmit={createGroup}>
      <label>
        {t('groups.new')}
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('groups.namePlaceholder')} maxLength={80} required />
      </label>
      <button aria-disabled={isSaving}><Plus size={18}/> {t('groups.create')}</button>
    </form>
    <div className="group-list">
      {groups.length === 0 && <p className="empty-state">{t('groups.empty')}</p>}
      {groups.map((group) => <GroupItem group={group} users={users} currentUser={currentUser} api={api} save={save} key={group.id} />)}
    </div>
  </section>;
}
