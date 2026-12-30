import { TriangleAlert } from 'lucide-react';
import { useAnswer } from '../hooks/useAnswer.js';
import { formatProposalDateRange } from '../utils/calendar.js';

// Shows who is busy between two ISO times. The times are null while the form is incomplete.
export default function ConflictWarning({ api, participantIds, startTime, endTime, busy }) {
  const question = participantIds.length > 0 && startTime && endTime
    ? { participant_user_ids: participantIds.map(Number), start_time: startTime, end_time: endTime }
    : null;
  const { data: conflicts, error } = useAnswer(api, '/availability/conflicts', question, busy);

  // 422 means a date that is still being typed, such as the year 0002.
  if (error) return error.status === 422 ? null : <p className="conflict-note">Nie udało się sprawdzić, czy wszyscy są wolni.</p>;
  if (!conflicts) return null;
  if (conflicts.length === 0) return <p className="conflict-note">W tym terminie wszyscy są wolni.</p>;

  return <div className="conflict-warning" role="status">
    <TriangleAlert size={18} />
    <div>
      <b>Zajęte osoby w tym terminie:</b>
      <ul>
        {conflicts.map((conflict) => (
          <li key={`${conflict.user_id}-${conflict.start_time}-${conflict.end_time}-${conflict.event_title}`}>
            {conflict.username}: {conflict.event_title && `${conflict.event_title}, `}{formatProposalDateRange(conflict)}
          </li>
        ))}
      </ul>
      <span>Możesz mimo to dodać wydarzenie.</span>
    </div>
  </div>;
}
