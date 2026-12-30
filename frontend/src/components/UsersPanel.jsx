import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import UserEditForm from './UserEditForm.jsx';
import UserForm from './UserForm.jsx';

export default function UsersPanel({ className, users, currentUser, api, save, setMessage }) {
  const [editingId, setEditingId] = useState(null);
  const isAdmin = Boolean(currentUser?.is_admin);

  function startEditing(id) {
    setMessage('');
    setEditingId(id);
  }

  function deleteUser(id) {
    save(
      () => api(`/users/${id}`, { method: 'DELETE' }),
      () => setEditingId((current) => (current === id ? null : current)),
    );
  }

  return <section className={`card admin-users-card side-card ${className}`}>
    {isAdmin && <UserForm api={api} save={save} />}

    <div className="user-list">
      {users.map((user) => {
        const isCurrentUser = user.id === currentUser?.id;

        return (
          <article className="user-item" key={user.id}>
            {isAdmin && editingId === user.id ? (
              <UserEditForm user={user} isCurrentUser={isCurrentUser} api={api} save={save} onClose={() => setEditingId(null)} />
            ) : (
              <>
                <div className="user-summary">
                  <div>
                    <b>{user.username}</b>
                    {isCurrentUser && <small>To Ty</small>}
                  </div>
                  {user.is_admin && <span className="role-pill">Admin</span>}
                </div>
                {isAdmin && (
                  <div className="user-actions">
                    <button type="button" className="secondary action-icon" onClick={() => startEditing(user.id)} title="Edytuj użytkownika">
                      <Pencil size={16}/>
                    </button>
                    <button
                      type="button"
                      className="icon action-icon"
                      onClick={() => deleteUser(user.id)}
                      title="Usuń użytkownika"
                      disabled={isCurrentUser}
                    >
                      <Trash2 size={16}/>
                    </button>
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
