import { useState } from 'react';
import { Pencil } from 'lucide-react';
import BusyEditForm from './BusyEditForm.jsx';
import BusyForm from './BusyForm.jsx';
import DeleteButton from './DeleteButton.jsx';
import { t } from '../i18n.js';
import { describeRepeat } from '../utils/busy.js';
import { formatProposalDateRange } from '../utils/calendar.js';

export default function BusyPanel({ className, busy, users, currentUser, api, save, setMessage }) {
  const [editingId, setEditingId] = useState(null);
  const isAdmin = Boolean(currentUser?.is_admin);
  const canManage = (slot) => isAdmin || slot.user_id === currentUser?.id;

  function startEditing(id) {
    setMessage('');
    setEditingId(id);
  }

  function deleteBusy(id) {
    return save(
      () => api(`/busy/${id}`, { method: 'DELETE' }),
      () => setEditingId((current) => (current === id ? null : current)),
    );
  }

  return <aside className={`card slots-card side-card ${className}`}>
    <BusyForm users={users} currentUser={currentUser} api={api} save={save} />

    <div className="slot-list">
      {busy.map((slot) => {
        const date = formatProposalDateRange(slot);
        const named = { name: slot.username, date };

        return <div className="slot-item" key={slot.id}>
          {editingId === slot.id ? (
            <BusyEditForm slot={slot} users={users} isAdmin={isAdmin} api={api} save={save} onClose={() => setEditingId(null)} />
          ) : (
            <>
              <div>
                <b>{slot.username}</b><br />{date}
                {slot.repeat && <small>{describeRepeat(slot)}</small>}
              </div>
              {canManage(slot) && (
                <div className="slot-actions">
                  <button type="button" className="secondary action-icon" onClick={() => startEditing(slot.id)} title={t('busy.edit')} aria-label={t('busy.editNamed', named)}><Pencil size={16}/></button>
                  <DeleteButton
                    title={t('busy.delete')}
                    label={t('busy.deleteNamed', named)}
                    question={t(slot.repeat ? 'busy.confirmDeleteRepeating' : 'busy.confirmDelete', named)}
                    onDelete={() => deleteBusy(slot.id)}
                  />
                </div>
              )}
            </>
          )}
        </div>;
      })}
    </div>
  </aside>;
}
