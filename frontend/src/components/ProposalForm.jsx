import { useRef, useState } from 'react';
import { Plus, Save, X } from 'lucide-react';
import ConflictWarning from './ConflictWarning.jsx';
import DateFinder from './DateFinder.jsx';
import ProposalDateFields from './ProposalDateFields.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';
import { buildDateRange } from '../utils/calendar.js';
import { buildProposalPayload, dateRowAWeekLater, dateRowFrom, newDateRow, toDateTimeInputValue } from '../utils/proposals.js';

const MAX_DATES = 20;

// Adds an event, or edits the given one.
export default function ProposalForm({ proposal, users, currentUser, busy, api, save, onClose }) {
  const nextKey = useRef(0);
  const withKey = (row) => ({ ...row, key: nextKey.current++ });
  const [title, setTitle] = useState(proposal?.title ?? '');
  const [isAllDay, setIsAllDay] = useState(proposal?.is_all_day ?? true);
  const [dates, setDates] = useState(() => (
    proposal
      ? proposal.dates.map((date) => withKey(dateRowFrom(date, proposal.is_all_day)))
      : [withKey({ ...newDateRow(), isUntouched: true })]
  ));
  const [deadline, setDeadline] = useState(proposal?.vote_deadline ? toDateTimeInputValue(proposal.vote_deadline) : '');
  const [checkedIds, setCheckedIds] = useState(() => (proposal?.participants ?? []).map((user) => user.id));
  const [isSaving, saveOnce] = useOneAtATime(save);

  // People already in the event stay on the list even if the author no longer shares a group with them.
  const creatorId = proposal?.creator_user_id ?? currentUser?.id;
  const invited = proposal?.participants ?? [];
  const participantOptions = [...users, ...invited.filter((person) => !users.some((user) => user.id === person.id))]
    .filter((user) => user.id !== creatorId);
  // Leaves out anyone deleted after being ticked.
  const participantIds = checkedIds.filter((id) => participantOptions.some((user) => user.id === id));

  function toggleParticipant(id) {
    setCheckedIds((previous) => (previous.includes(id) ? previous.filter((checkedId) => checkedId !== id) : [...previous, id]));
  }

  function changeDate(key, change) {
    setDates((previous) => previous.map((row) => (row.key === key ? { ...row, ...change, isUntouched: false } : row)));
  }

  function addDate() {
    setDates((previous) => [...previous, withKey(dateRowAWeekLater(previous.at(-1)))]);
  }

  function removeDate(key) {
    setDates((previous) => previous.filter((row) => row.key !== key));
  }

  function pickDate(date) {
    setIsAllDay(date.is_all_day);
    setDates((previous) => [
      ...previous.filter((row) => !row.isUntouched),
      withKey(dateRowFrom(date, date.is_all_day)),
    ].slice(0, MAX_DATES));
  }

  function resetForm() {
    setTitle('');
    setIsAllDay(true);
    setDates([withKey({ ...newDateRow(), isUntouched: true })]);
    setDeadline('');
    setCheckedIds([]);
  }

  function submit(e) {
    e.preventDefault();
    saveOnce(() => api(proposal ? `/proposals/${proposal.id}` : '/proposals', {
      method: proposal ? 'PUT' : 'POST',
      json: buildProposalPayload({ title, dates, isAllDay, deadline, participantIds, createdAt: proposal?.created_at }),
    }), onClose ?? resetForm);
  }

  // The time of a date row, or nothing while it is incomplete.
  function rangeOf(row) {
    try {
      return buildDateRange({ ...row, isAllDay });
    } catch {
      return {};
    }
  }

  return <form onSubmit={submit} className="proposal-form">
    <label>
      {t('common.name')}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('events.namePlaceholder')}
        minLength={3}
        maxLength={120}
        required
      />
    </label>
    <div className="participant-field">
      <span>{t('events.participants')}</span>
      <div className="participant-options" role="group" aria-label={t('events.participantsLabel')}>
        {participantOptions.length === 0 && (
          <span className="participant-empty">{t('events.noUsersToInvite')}</span>
        )}
        {participantOptions.map((user) => (
          <label className="participant-option" key={user.id}>
            <input type="checkbox" checked={participantIds.includes(user.id)} onChange={() => toggleParticipant(user.id)} />
            <span>{user.is_admin ? t('common.userIsAdmin', { name: user.username }) : user.username}</span>
          </label>
        ))}
      </div>
    </div>
    <DateFinder api={api} participantIds={participantIds} busy={busy} onPick={pickDate} />
    <label className="checkbox-label">
      <input type="checkbox" checked={isAllDay} onChange={(e) => setIsAllDay(e.target.checked)} />
      {t('common.allDay')}
    </label>
    {dates.map((row, index) => {
      const range = rangeOf(row);
      return <ProposalDateFields
        row={row}
        number={dates.length > 1 ? index + 1 : null}
        isAllDay={isAllDay}
        onChange={(change) => changeDate(row.key, change)}
        onRemove={() => removeDate(row.key)}
        key={row.key}
      >
        <ConflictWarning api={api} participantIds={participantIds} startTime={range.start_time} endTime={range.end_time} busy={busy} />
      </ProposalDateFields>;
    })}
    {dates.length < MAX_DATES && (
      <button type="button" className="secondary add-date" onClick={addDate}><Plus size={18}/> {t('events.addDate')}</button>
    )}
    <label className="deadline-field">
      {t('events.deadline')}
      <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      <small>{t('events.deadlineHelp')}</small>
    </label>
    {proposal ? (
      <div className="proposal-actions">
        <button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('common.cancel')}</button>
        <button aria-disabled={isSaving}><Save size={16}/> {t('common.save')}</button>
      </div>
    ) : (
      <button aria-disabled={isSaving}><Plus size={18}/> {t('events.add')}</button>
    )}
  </form>;
}
