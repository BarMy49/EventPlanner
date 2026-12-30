import ProposalForm from './ProposalForm.jsx';
import ProposalItem from './ProposalItem.jsx';

export default function ProposalsPanel({ className, proposals, busy, users, currentUser, api, save }) {
  return <section className={`card proposals-card side-card ${className}`}>
    <ProposalForm users={users} currentUser={currentUser} busy={busy} api={api} save={save} />

    <div className="proposal-list">
      {proposals.length === 0 && <p className="empty-state">Brak wydarzeń.</p>}
      {proposals.map((proposal) => (
        <ProposalItem proposal={proposal} currentUser={currentUser} api={api} save={save} key={proposal.id} />
      ))}
    </div>
  </section>;
}
