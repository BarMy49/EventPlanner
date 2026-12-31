import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, CalendarX, Pencil } from 'lucide-react';
import DeleteButton from './DeleteButton.jsx';
import ProposalDate from './ProposalDate.jsx';
import ProposalForm from './ProposalForm.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';
import { formatProposalDateRange, formatProposalParticipants, proposalStatusLabel } from '../utils/calendar.js';
import { formatDateTime, formatNames } from '../utils/proposals.js';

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
  const [isEnding, end] = useOneAtATime((outcome) => save(() => api(`/proposals/${id}/close`, {
    method: 'POST',
    json: { outcome, date_id: outcome === 'created' && dateToCreate ? Number(dateToCreate) : null },
  })));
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
        <span>{hasSeveralDates && !proposal.chosen_date_id ? t('events.dateCount', { count: dates.length }) : formatProposalDateRange(proposal)}</span>
        <small>{t('events.author', { name: proposal.creator_username })}</small>
        <small>{t('events.participantList', { names: formatProposalParticipants(proposal) })}</small>
        {isOpen && <small>{t('events.votingUntil', { date: formatDateTime(proposal.voting_ends_at) })}</small>}
        {isOpen && proposal.pending_voters.length > 0 && (
          <small className="pending-voters">{t('events.notVotedYet', { names: formatNames(proposal.pending_voters) })}</small>
        )}
      </div>
      <span className={`status-pill ${proposal.outcome || proposal.status}`}>
        {proposalStatusLabel(proposal)}
      </span>
    </div>

    {canVote && hasSeveralDates && proposal.pending_voters.some((voter) => voter.id === currentUser.id) && (
      <p className="proposal-vote-note">{t('events.voteOnEveryDate')}</p>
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
            {t('events.dateToCreate')}
            <select value={dateToCreate} onChange={(e) => setDateToCreate(e.target.value)}>
              <option value="">{t('events.bestDate')}</option>
              {dates.map((date) => (
                <option value={date.id} key={date.id}>{formatProposalDateRange({ ...date, is_all_day: proposal.is_all_day })}</option>
              ))}
            </select>
          </label>
        )}
        {proposal.can_close && (
          <>
            <button type="button" onClick={() => end('created')} aria-disabled={isEnding} title={t('events.createHelp')}>
              <CalendarCheck size={16}/> {t('events.create')}
            </button>
            <button type="button" className="secondary" onClick={() => end('cancelled')} aria-disabled={isEnding} title={t('events.cancelHelp')}>
              <CalendarX size={16}/> {t('events.cancel')}
            </button>
            <button type="button" className="secondary action-icon" onClick={startEditing} title={t('events.edit')} aria-label={t('events.editNamed', { title: proposal.title })}>
              <Pencil size={16}/>
            </button>
          </>
        )}
        <DeleteButton
          title={t('events.delete')}
          label={t('events.deleteNamed', { title: proposal.title })}
          question={t('events.confirmDelete', { title: proposal.title })}
          onDelete={remove}
        />
      </div>
    )}
  </article>;
}
