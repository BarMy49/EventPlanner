import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, CalendarX, Pencil, Trash2 } from 'lucide-react';
import ProposalDate from './ProposalDate.jsx';
import ProposalForm from './ProposalForm.jsx';
import { formatProposalDateRange, formatProposalParticipants, proposalStatusLabel } from '../utils/calendar.js';
import { formatDateCount, formatDateTime, formatNames } from '../utils/proposals.js';

// `opened` is set when the person comes here from a notification.
export default function ProposalItem({ proposal, opened, currentUser, api, save, setMessage, ...formProps }) {
  const { id, dates } = proposal;
  const [isEditing, setIsEditing] = useState(false);
  const [dateToCreate, setDateToCreate] = useState('');
  const element = useRef(null);
  const isOpen = proposal.status === 'open';
  const hasSeveralDates = dates.length > 1;
  const canVote = isOpen
    && proposal.creator_user_id !== currentUser?.id
    && proposal.participants?.some((participant) => participant.id === currentUser?.id);

  useEffect(() => {
    if (opened) element.current.scrollIntoView({ block: 'center' });
  }, [opened]);

  const vote = (dateId, value) => save(() => api(`/proposals/${id}/vote`, { method: 'POST', json: { date_id: dateId, vote: value } }));
  const end = (outcome) => save(() => api(`/proposals/${id}/close`, {
    method: 'POST',
    json: { outcome, date_id: outcome === 'created' && dateToCreate ? Number(dateToCreate) : null },
  }));
  const remove = () => save(() => api(`/proposals/${id}`, { method: 'DELETE' }));

  function startEditing() {
    setMessage('');
    setIsEditing(true);
  }

  // An event can close while someone is still editing it.
  if (isEditing && isOpen) {
    return <article className="proposal-item open" ref={element}>
      <ProposalForm proposal={proposal} currentUser={currentUser} api={api} save={save} onClose={() => setIsEditing(false)} {...formProps} />
    </article>;
  }

  return <article className={`proposal-item ${proposal.status} ${opened ? 'opened' : ''}`} ref={element}>
    <div className="proposal-head">
      <div>
        <b>{proposal.title}</b>
        <span>{hasSeveralDates && !proposal.chosen_date_id ? formatDateCount(dates.length) : formatProposalDateRange(proposal)}</span>
        <small>Autor: {proposal.creator_username}</small>
        <small>Uczestnicy: {formatProposalParticipants(proposal)}</small>
        {isOpen && <small>Głosowanie trwa do {formatDateTime(proposal.voting_ends_at)}</small>}
        {isOpen && proposal.pending_voters.length > 0 && (
          <small className="pending-voters">Jeszcze bez głosu: {formatNames(proposal.pending_voters)}</small>
        )}
      </div>
      <span className={`status-pill ${proposal.outcome || proposal.status}`}>
        {proposalStatusLabel(proposal)}
      </span>
    </div>

    {canVote && hasSeveralDates && proposal.pending_voters.some((voter) => voter.id === currentUser.id) && (
      <p className="proposal-vote-note">Zagłosuj na każdy termin.</p>
    )}
    <div className="proposal-dates">
      {dates.map((date) => (
        <ProposalDate
          date={date}
          label={hasSeveralDates ? formatProposalDateRange({ ...date, is_all_day: proposal.is_all_day }) : null}
          isChosen={date.id === proposal.chosen_date_id}
          canVote={canVote}
          onVote={(value) => vote(date.id, value)}
          key={date.id}
        />
      ))}
    </div>

    {proposal.can_manage && (
      <div className="proposal-actions">
        {proposal.can_close && hasSeveralDates && (
          <label className="date-to-create">
            Termin do utworzenia
            <select value={dateToCreate} onChange={(e) => setDateToCreate(e.target.value)}>
              <option value="">Z najlepszym wynikiem głosowania</option>
              {dates.map((date) => (
                <option value={date.id} key={date.id}>{formatProposalDateRange({ ...date, is_all_day: proposal.is_all_day })}</option>
              ))}
            </select>
          </label>
        )}
        {proposal.can_close && (
          <>
            <button type="button" onClick={() => end('created')} title="Zakończ głosowanie i utwórz wydarzenie">
              <CalendarCheck size={16}/> Utwórz
            </button>
            <button type="button" className="secondary" onClick={() => end('cancelled')} title="Zakończ głosowanie i odwołaj wydarzenie">
              <CalendarX size={16}/> Odwołaj
            </button>
            <button type="button" className="secondary action-icon" onClick={startEditing} title="Edytuj wydarzenie" aria-label="Edytuj wydarzenie">
              <Pencil size={16}/>
            </button>
          </>
        )}
        <button type="button" className="icon action-icon" onClick={remove} title="Usuń wydarzenie" aria-label="Usuń wydarzenie">
          <Trash2 size={16}/>
        </button>
      </div>
    )}
  </article>;
}
