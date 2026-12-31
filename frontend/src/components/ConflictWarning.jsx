import { TriangleAlert } from 'lucide-react';
import { useAnswer } from '../hooks/useAnswer.js';
import { t } from '../i18n.js';
import { formatProposalDateRange } from '../utils/calendar.js';

// Shows who is busy between two times or plain dates. They are null while the form is incomplete.
export default function ConflictWarning({ api, participantIds, startTime, endTime, busy }) {
  const question = participantIds.length > 0 && startTime && endTime
    ? { participant_user_ids: participantIds.map(Number), start_time: startTime, end_time: endTime }
    : null;
  const { data: conflicts, error } = useAnswer(api, '/availability/conflicts', question, busy);

  // 422 means a date that is still being typed, such as the year 0002.
  if (error) return error.status === 422 ? null : <p className="conflict-note">{t('conflicts.checkFailed')}</p>;
  if (!conflicts) return null;
  if (conflicts.length === 0) return <p className="conflict-note">{t('conflicts.none')}</p>;

  return <div className="conflict-warning" role="status">
    <TriangleAlert size={18} />
    <div>
      <b>{t('conflicts.title')}</b>
      <ul>
        {conflicts.map((conflict) => (
          <li key={`${conflict.user_id}-${conflict.start_time}-${conflict.end_time}-${conflict.event_title}`}>
            {conflict.username}: {conflict.event_title && `${conflict.event_title}, `}{formatProposalDateRange(conflict)}
          </li>
        ))}
      </ul>
      <span>{t('conflicts.canStillAdd')}</span>
    </div>
  </div>;
}
