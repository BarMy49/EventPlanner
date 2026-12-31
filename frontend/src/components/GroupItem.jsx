import { useState } from 'react';
import { LogOut, Pencil, RefreshCw, Save, UserPlus, X } from 'lucide-react';
import { linkWithCode } from '../hooks/useAddressCode.js';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import CopyLink from './CopyLink.jsx';
import DeleteButton from './DeleteButton.jsx';
import { t } from '../i18n.js';

export default function GroupItem({ group, users, currentUser, api, save }) {
  const [newName, setNewName] = useState(null);
  const [addedUserId, setAddedUserId] = useState('');
  const [isSaving, saveOnce] = useOneAtATime(save);
  const url = `/groups/${group.id}`;
  const memberIds = new Set(group.members.map((member) => member.id));
  const otherUsers = currentUser.is_admin ? users.filter((user) => !memberIds.has(user.id)) : [];

  function rename(event) {
    event.preventDefault();
    saveOnce(() => api(url, { method: 'PUT', json: { name: newName } }), () => setNewName(null));
  }

  function replaceInvite() {
    if (!window.confirm(t('groups.confirmNewInviteLink'))) return;
    save(() => api(`${url}/invite`, { method: 'POST' }));
  }

  function addMember(event) {
    event.preventDefault();
    saveOnce(() => api(`${url}/members`, { method: 'POST', json: { user_id: Number(addedUserId) } }), () => setAddedUserId(''));
  }

  function removeMember(member) {
    const question = member.id === currentUser.id
      ? t('groups.confirmLeave', { group: group.name })
      : t('groups.confirmRemoveMember', { name: member.username, group: group.name });
    if (!window.confirm(question)) return;
    save(() => api(`${url}/members/${member.id}`, { method: 'DELETE' }));
  }

  return <article className="group-item">
    {newName === null ? (
      <div className="group-head">
        <b>{group.name}</b>
        {group.can_manage && (
          <div className="user-actions">
            <button type="button" className="secondary action-icon" onClick={() => setNewName(group.name)} title={t('groups.rename')} aria-label={t('groups.renameNamed', { name: group.name })}><Pencil size={16}/></button>
            <DeleteButton
              title={t('groups.delete')}
              label={t('groups.deleteNamed', { name: group.name })}
              question={t('groups.confirmDelete', { name: group.name })}
              onDelete={() => save(() => api(url, { method: 'DELETE' }))}
            />
          </div>
        )}
      </div>
    ) : (
      <form className="group-edit" onSubmit={rename}>
        <label>{t('groups.name')}<input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} required /></label>
        <div className="user-actions">
          <button type="button" className="secondary" onClick={() => setNewName(null)}><X size={16}/> {t('common.cancel')}</button>
          <button aria-disabled={isSaving}><Save size={16}/> {t('common.save')}</button>
        </div>
      </form>
    )}

    <ul className="group-members" aria-label={t('groups.members', { name: group.name })}>
      {group.members.map((member) => (
        <li key={member.id}>
          <span>{member.username}</span>
          {member.id === group.owner_user_id && <small>{t('groups.manages')}</small>}
          {member.id === currentUser.id && <small>{t('groups.you')}</small>}
          {group.can_manage && member.id !== currentUser.id && (
            <button type="button" className="link" onClick={() => removeMember(member)} title={t('groups.removeMember')} aria-label={t('groups.removeMemberNamed', { name: member.username })}><X size={14}/></button>
          )}
        </li>
      ))}
    </ul>

    {otherUsers.length > 0 && (
      <form className="group-add" onSubmit={addMember}>
        <select value={addedUserId} onChange={(event) => setAddedUserId(event.target.value)} aria-label={t('groups.addPersonTo', { name: group.name })} required>
          <option value="">{t('groups.addPerson')}</option>
          {otherUsers.map((user) => <option value={user.id} key={user.id}>{user.username}</option>)}
        </select>
        <button className="secondary" aria-disabled={isSaving}><UserPlus size={16}/> {t('common.add')}</button>
      </form>
    )}

    {group.invite_code && <CopyLink label={t('groups.inviteLink')} link={linkWithCode('invite', group.invite_code)} />}

    {(group.can_manage || group.is_member) && (
      <div className="user-actions">
        {group.can_manage && <button type="button" className="secondary" onClick={replaceInvite}><RefreshCw size={16}/> {t('groups.newInviteLink')}</button>}
        {group.is_member && <button type="button" className="secondary" onClick={() => removeMember(currentUser)}><LogOut size={16}/> {t('groups.leave')}</button>}
      </div>
    )}
  </article>;
}
