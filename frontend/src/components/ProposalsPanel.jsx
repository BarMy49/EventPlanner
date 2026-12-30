import ProposalForm from './ProposalForm.jsx';
import ProposalItem from './ProposalItem.jsx';

export default function ProposalsPanel({ className, proposals, openedEvent, ...shared }) {
  return <section className={`card proposals-card side-card ${className}`}>
    <ProposalForm {...shared} />

    <div className="proposal-list">
      {proposals.length === 0 && <p className="empty-state">Brak wydarzeń.</p>}
      {proposals.map((proposal) => (
        <ProposalItem proposal={proposal} opened={openedEvent?.id === proposal.id ? openedEvent : null} {...shared} key={proposal.id} />
      ))}
    </div>
  </section>;
}
