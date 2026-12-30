import { Check, X } from 'lucide-react';
import { voteLabel } from '../utils/calendar.js';

function ResultRow({ kind, label, count, percent }) {
  return <div className="result-row">
    <span>{label}</span>
    <div className={`result-bar ${kind}`}><i style={{ width: `${percent}%` }} /></div>
    <strong>{count} ({percent}%)</strong>
  </div>;
}

// Voting on one date of an event, and its results. `label` is null if the event has only one date.
export default function ProposalDate({ date, label, isChosen, canVote, onVote }) {
  const { my_vote: myVote, results } = date;
  if (!label && !canVote && !results) return null;

  return <div className={`proposal-date ${label ? 'listed' : ''} ${label && isChosen ? 'chosen' : ''}`} role="group" aria-label={label}>
    {label && (
      <div className="proposal-date-label">
        <b>{label}</b>
        {isChosen && <span className="status-pill created">Wybrany</span>}
        {results && !isChosen && <span>{results.yes_count} za, {results.no_count} przeciw</span>}
      </div>
    )}
    {canVote && myVote && !label && <p className="proposal-vote-note">Twój głos: {voteLabel(myVote)}</p>}
    {canVote && (
      <div className="proposal-votes">
        <button type="button" className={myVote === 'yes' ? 'vote-yes active' : `vote-yes ${label ? 'secondary' : ''}`} onClick={() => onVote('yes')} aria-pressed={myVote === 'yes'}>
          <Check size={16}/> Za
        </button>
        <button type="button" className={myVote === 'no' ? 'secondary vote-no active' : 'secondary vote-no'} onClick={() => onVote('no')} aria-pressed={myVote === 'no'}>
          <X size={16}/> Przeciw
        </button>
      </div>
    )}
    {results && (!label || isChosen) && (
      <div className="proposal-results">
        <ResultRow kind="yes" label="Za" count={results.yes_count} percent={results.yes_percent} />
        <ResultRow kind="no" label="Przeciw" count={results.no_count} percent={results.no_percent} />
      </div>
    )}
  </div>;
}
