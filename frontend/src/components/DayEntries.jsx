import { ArrowRight } from 'lucide-react';
import { t } from '../i18n.js';
import { describeRepeat } from '../utils/busy.js';
import { formatProposalDateRange, formatProposalParticipants, proposalStatusLabel } from '../utils/calendar.js';

// Everything on one day, in full: who is busy, and the events.
export default function DayEntries({ items, onOpenEvent }) {
  return <div className="events-list">
    {items.map((item) => {
      if (item.type === 'busy') {
        return (
          <article className="calendar-event busy" key={item.id}>
            <span className="event-kind busy">{t('calendar.busy')}</span>
            <div className="event-details">
              <b>{item.slot.username}</b>
              <span>{formatProposalDateRange(item.slot)}</span>
              {item.slot.repeat && <small>{describeRepeat(item.slot)}</small>}
            </div>
          </article>
        );
      }

      const { proposal } = item;
      return (
        <article className={`calendar-event ${item.status}`} key={item.id}>
          <span className={`event-kind ${item.status}`}>{proposalStatusLabel(proposal)}</span>
          <div className="event-details">
            <b>{proposal.title}</b>
            <span>{formatProposalDateRange(proposal)}</span>
            <small>{t('events.author', { name: proposal.creator_username })}</small>
            <small>{t('events.participantList', { names: formatProposalParticipants(proposal) })}</small>
            <button type="button" className="link" onClick={() => onOpenEvent(proposal.id)} aria-label={t('calendar.goToEventNamed', { title: proposal.title })}>
              {t('calendar.goToEvent')} <ArrowRight size={16}/>
            </button>
          </div>
        </article>
      );
    })}
  </div>;
}
