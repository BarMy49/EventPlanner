import { Check, X } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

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
  const [isVoting, voteOnce] = useOneAtATime(onVote);
  if (!label && !canVote && !results) return null;

  return <div className={`proposal-date ${label ? 'listed' : ''} ${label && isChosen ? 'chosen' : ''}`} role="group" aria-label={label}>
    {label && (
      <div className="proposal-date-label">
        <b>{label}</b>
        {isChosen && <span className="status-pill created">{t('votes.chosenDate')}</span>}
        {results && !isChosen && <span>{t('votes.summary', { yes: results.yes_count, no: results.no_count })}</span>}
      </div>
    )}
    {canVote && myVote && !label && <p className="proposal-vote-note">{t(myVote === 'yes' ? 'votes.votedYes' : 'votes.votedNo')}</p>}
    {canVote && (
      <div className="proposal-votes">
        <button type="button" className={myVote === 'yes' ? 'vote-yes active' : `vote-yes ${label ? 'secondary' : ''}`} onClick={() => voteOnce('yes')} aria-disabled={isVoting} aria-pressed={myVote === 'yes'}>
          <Check size={16}/> {t('votes.yes')}
        </button>
        <button type="button" className={myVote === 'no' ? 'secondary vote-no active' : 'secondary vote-no'} onClick={() => voteOnce('no')} aria-disabled={isVoting} aria-pressed={myVote === 'no'}>
          <X size={16}/> {t('votes.no')}
        </button>
      </div>
    )}
    {results && (!label || isChosen) && (
      <div className="proposal-results">
        <ResultRow kind="yes" label={t('votes.yes')} count={results.yes_count} percent={results.yes_percent} />
        <ResultRow kind="no" label={t('votes.no')} count={results.no_count} percent={results.no_percent} />
      </div>
    )}
  </div>;
}
