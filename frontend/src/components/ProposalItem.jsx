import { CalendarCheck, CalendarX, Check, Trash2, X } from 'lucide-react';
import { formatProposalDateRange, formatProposalParticipants, proposalStatusLabel, voteLabel } from '../utils/calendar.js';

export default function ProposalItem({ proposal, currentUser, api, save }) {
  const { id, results } = proposal;
  const canVote = proposal.status === 'open'
    && proposal.creator_user_id !== currentUser?.id
    && proposal.participants?.some((participant) => participant.id === currentUser?.id);

  const vote = (value) => save(() => api(`/proposals/${id}/vote`, { method: 'POST', json: { vote: value } }));
  const end = (outcome) => save(() => api(`/proposals/${id}/close`, { method: 'POST', json: { outcome } }));
  const remove = () => save(() => api(`/proposals/${id}`, { method: 'DELETE' }));

  return <article className={`proposal-item ${proposal.status}`}>
    <div className="proposal-head">
      <div>
        <b>{proposal.title}</b>
        <span>{formatProposalDateRange(proposal)}</span>
        <small>Autor: {proposal.creator_username}</small>
        <small>Uczestnicy: {formatProposalParticipants(proposal)}</small>
      </div>
      <span className={`status-pill ${proposal.outcome || proposal.status}`}>
        {proposalStatusLabel(proposal)}
      </span>
    </div>

    {proposal.status === 'open' && proposal.my_vote && (
      <p className="proposal-vote-note">Twój głos: {voteLabel(proposal.my_vote)}</p>
    )}

    {canVote && (
      <div className="proposal-votes">
        <button
          type="button"
          className={proposal.my_vote === 'yes' ? 'vote-yes active' : 'vote-yes'}
          onClick={() => vote('yes')}
        >
          <Check size={16}/> Za
        </button>
        <button
          type="button"
          className={proposal.my_vote === 'no' ? 'secondary vote-no active' : 'secondary vote-no'}
          onClick={() => vote('no')}
        >
          <X size={16}/> Przeciw
        </button>
      </div>
    )}

    {proposal.status === 'closed' && results && (
      <div className="proposal-results">
        <div className="result-row">
          <span>Za</span>
          <div className="result-bar yes"><i style={{ width: `${results.yes_percent}%` }} /></div>
          <strong>{results.yes_count} ({results.yes_percent}%)</strong>
        </div>
        <div className="result-row">
          <span>Przeciw</span>
          <div className="result-bar no"><i style={{ width: `${results.no_percent}%` }} /></div>
          <strong>{results.no_count} ({results.no_percent}%)</strong>
        </div>
      </div>
    )}

    {proposal.can_manage && (
      <div className="proposal-actions">
        {proposal.can_close && (
          <>
            <button type="button" onClick={() => end('created')} title="Zakończ głosowanie i utwórz wydarzenie">
              <CalendarCheck size={16}/> Utwórz
            </button>
            <button type="button" className="secondary" onClick={() => end('cancelled')} title="Zakończ głosowanie i odwołaj wydarzenie">
              <CalendarX size={16}/> Odwołaj
            </button>
          </>
        )}
        <button type="button" className="icon action-icon" onClick={remove} title="Usuń wydarzenie">
          <Trash2 size={16}/>
        </button>
      </div>
    )}
  </article>;
}
