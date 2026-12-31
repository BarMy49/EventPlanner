import { Trash2 } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';

// Asks `question` first. `label` says what the button deletes, for people who cannot see its row.
export default function DeleteButton({ title, label, question, onDelete }) {
  const [isDeleting, run] = useOneAtATime(onDelete);

  function askAndDelete() {
    if (!isDeleting && window.confirm(question)) run();
  }

  return <button type="button" className="icon action-icon" onClick={askAndDelete} aria-disabled={isDeleting} title={title} aria-label={label}>
    <Trash2 size={16}/>
  </button>;
}
