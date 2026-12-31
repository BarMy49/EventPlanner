import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { t } from '../i18n.js';
import { LONG_DATE_FORMATTER, getCalendarItemsForDate } from '../utils/calendar.js';
import DayEntries from './DayEntries.jsx';

// A window over the calendar with everything on one day.
export default function DayDetails({ date, slots, proposals, onOpenEvent, onClose }) {
  const dialog = useRef(null);
  const items = getCalendarItemsForDate(slots, proposals, date);
  // Closing it this way, and not only removing it, returns the focus to the day in the calendar.
  const close = () => dialog.current.close();

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  function openEvent(id) {
    close();
    onOpenEvent(id);
  }

  return <dialog
    className="card day-details"
    ref={dialog}
    aria-labelledby="day-details-title"
    onClose={onClose}
    onClick={(event) => { if (event.target === dialog.current) close(); }}
  >
    <div className="day-details-body">
      <div className="day-details-head">
        <h2 id="day-details-title">{LONG_DATE_FORMATTER.format(date)}</h2>
        <button type="button" className="secondary action-icon" onClick={close} title={t('common.close')} aria-label={t('common.close')}><X size={16}/></button>
      </div>
      {items.length === 0 && <p className="empty-state">{t('calendar.emptyDay')}</p>}
      <DayEntries items={items} onOpenEvent={openEvent} />
    </div>
  </dialog>;
}
