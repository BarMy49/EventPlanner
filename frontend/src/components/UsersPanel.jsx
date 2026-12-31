import { useState } from 'react';
import { KeyRound, Pencil } from 'lucide-react';
import { linkWithCode } from '../hooks/useAddressCode.js';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import ChangePasswordForm from './ChangePasswordForm.jsx';
import CopyLink from './CopyLink.jsx';
import DeleteButton from './DeleteButton.jsx';
import UserEditForm from './UserEditForm.jsx';
import UserForm from './UserForm.jsx';
import { dateFormatter, t } from '../i18n.js';

const EXPIRY_FORMATTER = dateFormatter({ dateStyle: 'short', timeStyle: 'short' });

export default function UsersPanel({ className, users, groups, currentUser, onChangePassword, api, save, setMessage }) {
  const [editingId, setEditingId] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [resetLink, setResetLink] = useState(null);
  const isAdmin = Boolean(currentUser?.is_admin);
  const isSelf = (user) => user.id === currentUser?.id;
  const sortedUsers = [...users.filter(isSelf), ...users.filter((user) => !isSelf(user))];

  function startEditing(id) {
    setMessage('');
    setEditingId(id);
  }

  const [isCreatingLink, createResetLink] = useOneAtATime((user) => (
    save(async () => {
      const reset = await api(`/users/${user.id}/password-reset`, { method: 'POST' });
      setResetLink({ userId: user.id, link: linkWithCode('reset', reset.token), expiresAt: new Date(reset.expires_at) });
    })
  ));

  function groupNames(user) {
    const names = groups.filter((group) => group.members.some((member) => member.id === user.id)).map((group) => group.name);
    return names.join(', ') || t('users.noGroup');
  }

  function deleteUser(id) {
    return save(
      () => api(`/users/${id}`, { method: 'DELETE' }),
      () => setEditingId((current) => (current === id ? null : current)),
    );
  }

  return <section className={`card admin-users-card side-card ${className}`}>
    {isAdmin && <UserForm groups={groups} api={api} save={save} />}

    <div className="user-list">
      {sortedUsers.map((user) => {
        const isCurrentUser = isSelf(user);

        return (
          <article className="user-item" key={user.id}>
            {isAdmin && editingId === user.id ? (
              <UserEditForm user={user} api={api} save={save} onClose={() => setEditingId(null)} />
            ) : (
              <>
                <div className="user-summary">
                  <div>
                    <b>{user.username}</b>
                    {isCurrentUser && <small>{t('users.you')}</small>}
                    <small>{groupNames(user)}</small>
                  </div>
                  {user.is_admin && <span className="role-pill">{t('common.admin')}</span>}
                </div>
                {isCurrentUser && !changingPassword && (
                  <div className="user-actions">
                    <button type="button" className="secondary" onClick={() => setChangingPassword(true)}><KeyRound size={16}/> {t('passwords.change')}</button>
                  </div>
                )}
                {isCurrentUser && changingPassword && (
                  <ChangePasswordForm username={user.username} onChangePassword={onChangePassword} onClose={() => setChangingPassword(false)} />
                )}
                {resetLink?.userId === user.id && (
                  <div className="reset-link">
                    <CopyLink label={t('users.resetLink')} link={resetLink.link} />
                    <p>{t('users.resetLinkHelp', { name: user.username, date: EXPIRY_FORMATTER.format(resetLink.expiresAt) })}</p>
                  </div>
                )}
                {isAdmin && !isCurrentUser && (
                  <div className="user-actions">
                    <button type="button" className="secondary action-icon" onClick={() => createResetLink(user)} aria-disabled={isCreatingLink} title={t('users.createResetLink')} aria-label={t('users.createResetLinkFor', { name: user.username })}>
                      <KeyRound size={16}/>
                    </button>
                    <button type="button" className="secondary action-icon" onClick={() => startEditing(user.id)} title={t('users.edit')} aria-label={t('users.editNamed', { name: user.username })}>
                      <Pencil size={16}/>
                    </button>
                    <DeleteButton
                      title={t('users.delete')}
                      label={t('users.deleteNamed', { name: user.username })}
                      question={t('users.confirmDelete', { name: user.username })}
                      onDelete={() => deleteUser(user.id)}
                    />
                  </div>
                )}
              </>
            )}
          </article>
        );
      })}
    </div>
  </section>;
}
