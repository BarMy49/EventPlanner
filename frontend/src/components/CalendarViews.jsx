import { useMemo } from 'react';
import { t } from '../i18n.js';
import {
  DAY_NAME_FORMATTER,
  MONTH_NAME_FORMATTER,
  addDays,
  formatDate,
  formatProposalParticipants,
  formatProposalDateRange,
  getCalendarItemsForDate,
  getMonthActualDays,
  getMonthDays,
  getProposalsForDate,
  getSlotsBetween,
  isSameDay,
  proposalStatusLabel,
  startOfDay,
} from '../utils/calendar.js';
import { describeBusyPerson, describeRepeat, getBusyPeople } from '../utils/busy.js';

export function MonthCalendar({ visibleDate, slots, proposals }) {
  const today = startOfDay(new Date());
  const days = useMemo(() => getMonthDays(visibleDate), [visibleDate]);

  return (
    <div className="month-calendar">
      <div className="weekday-row">
        {t('calendar.weekdays').map((day) => <div className="weekday" key={day}>{day}</div>)}
      </div>
      <div className="month-grid">
        {days.map((day) => {
          const people = getBusyPeople(slots, day);
          const dayProposals = getProposalsForDate(proposals, day);
          const outside = day.getMonth() !== visibleDate.getMonth();
          const className = [
            'day-cell',
            outside ? 'outside-month' : '',
            people.some((person) => !person.hours) ? 'busy-day' : '',
            dayProposals.some((proposal) => proposal.calendarStatus === 'pending') ? 'proposal-pending-day' : '',
            dayProposals.some((proposal) => proposal.calendarStatus === 'accepted') ? 'proposal-accepted-day' : '',
            isSameDay(day, today) ? 'today' : '',
          ].filter(Boolean).join(' ');

          return (
            <div className={className} key={day.toISOString()}>
              <div className="day-number">{day.getDate()}</div>
              {people.length > 0 && (
                <div className="busy-users">
                  {people.map((person) => (
                    <span className={person.hours ? 'busy-hours' : ''} key={person.username} title={describeBusyPerson(person)}>
                      {describeBusyPerson(person)}
                    </span>
                  ))}
                </div>
              )}
              {dayProposals.length > 0 && (
                <div className="calendar-proposals">
                  {dayProposals.map((proposal) => (
                    <span
                      className={`calendar-proposal ${proposal.calendarStatus}`}
                      key={proposal.calendarKey}
                      title={`${proposal.title}: ${formatProposalDateRange(proposal)}`}
                    >
                      {proposal.title}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MiniMonth({ date, slots, onOpenMonth }) {
  const days = useMemo(() => {
    const monthDays = getMonthDays(date);
    // A year of repeating slots is long, so each month first picks its own.
    const monthSlots = getSlotsBetween(slots, monthDays[0], addDays(monthDays.at(-1), 1));
    return monthDays.map((day) => ({ day, people: getBusyPeople(monthSlots, day) }));
  }, [date, slots]);

  return (
    <section className="mini-month">
      <button type="button" className="mini-month-title" onClick={() => onOpenMonth(date)}>
        {MONTH_NAME_FORMATTER.format(date)}
      </button>
      <div className="mini-weekdays">
        {t('calendar.weekdayLetters').map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
      </div>
      <div className="mini-grid">
        {days.map(({ day, people }) => {
          const outside = day.getMonth() !== date.getMonth();
          const title = people.length ? `${formatDate(day)}: ${people.map(describeBusyPerson).join(', ')}` : formatDate(day);

          return (
            <div
              className={[
                'mini-day',
                outside ? 'outside-month' : '',
                people.length ? 'busy-hours-marker' : '',
                people.some((person) => !person.hours) ? 'busy-marker' : '',
              ].filter(Boolean).join(' ')}
              key={day.toISOString()}
              title={title}
              aria-label={title}
            >
              {day.getDate()}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function YearCalendar({ visibleDate, slots, onOpenMonth }) {
  const months = useMemo(
    () => Array.from({ length: 12 }, (_, month) => new Date(visibleDate.getFullYear(), month, 1)),
    [visibleDate],
  );

  return (
    <div className="year-calendar">
      {months.map((month) => (
        <MiniMonth
          key={month.getMonth()}
          date={month}
          slots={slots}
          onOpenMonth={onOpenMonth}
        />
      ))}
    </div>
  );
}

export function EventsCalendar({ visibleDate, slots, proposals }) {
  const days = useMemo(
    () => getMonthActualDays(visibleDate)
      .map((date) => ({ date, items: getCalendarItemsForDate(slots, proposals, date) }))
      .filter((day) => day.items.length > 0),
    [visibleDate, slots, proposals],
  );

  return (
    <div className="events-calendar">
      {days.length === 0 && (
        <p className="empty-state events-empty">{t('calendar.empty')}</p>
      )}
      {days.map((day) => (
        <section className="events-day" key={day.date.toISOString()}>
          <div className="events-day-header">
            <div>
              <strong>{formatDate(day.date)}</strong>
              <span>{DAY_NAME_FORMATTER.format(day.date)}</span>
            </div>
            <small>{t('calendar.entryCount', { count: day.items.length })}</small>
          </div>
          <div className="events-list">
            {day.items.map((item) => {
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

              return (
                <article className={`calendar-event ${item.status}`} key={item.id}>
                  <span className={`event-kind ${item.status}`}>
                    {proposalStatusLabel(item.proposal)}
                  </span>
                  <div className="event-details">
                    <b>{item.proposal.title}</b>
                    <span>{formatProposalDateRange(item.proposal)}</span>
                    <small>{t('events.author', { name: item.proposal.creator_username })}</small>
                    <small>{t('events.participantList', { names: formatProposalParticipants(item.proposal) })}</small>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
