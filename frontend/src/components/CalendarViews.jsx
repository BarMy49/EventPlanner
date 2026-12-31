import { useMemo } from 'react';
import { useElementHeight } from '../hooks/useElementHeight.js';
import { t } from '../i18n.js';
import {
  DAY_NAME_FORMATTER,
  MONTH_NAME_FORMATTER,
  formatDate,
  formatProposalDateRange,
  getCalendarItemsForDate,
  getMonthActualDays,
  getMonthDays,
  isSameDay,
  startOfDay,
} from '../utils/calendar.js';
import { describeBusyPerson } from '../utils/busy.js';
import { describeDay, describeEvent, getDayContents } from '../utils/days.js';
import DayEntries from './DayEntries.jsx';

// The heights in calendar.css: the day number with the padding around it, and one entry with its gap.
const DAY_HEAD_PX = 31;
const DAY_ENTRY_PX = 22;

// A day with something on it opens its details.
function Day({ content, className, children, onOpenDay, ...props }) {
  if (content.people.length === 0 && content.events.length === 0) return <div className={className} {...props}>{children}</div>;
  return <button type="button" className={className} onClick={() => onOpenDay(content.day)} aria-label={describeDay(content)} aria-haspopup="dialog" {...props}>
    {children}
  </button>;
}

export function MonthCalendar({ visibleDate, slots, proposals, onOpenDay }) {
  const today = startOfDay(new Date());
  const contents = useMemo(() => getDayContents(getMonthDays(visibleDate), slots, proposals), [visibleDate, slots, proposals]);
  const [grid, gridHeight] = useElementHeight();
  const maxEntries = gridHeight === null ? Infinity : Math.floor((gridHeight / 6 - DAY_HEAD_PX) / DAY_ENTRY_PX);

  return (
    <div className="month-calendar">
      <div className="weekday-row">
        {t('calendar.weekdays').map((day) => <div className="weekday" key={day}>{day}</div>)}
      </div>
      <div className="month-grid" ref={grid}>
        {contents.map((content) => {
          const { day, people, events } = content;
          const hiddenCount = events.length + people.length - maxEntries;
          // Entries without room stay in the page, because phones show every entry as a dot.
          const entryClass = (name, index) => (index < maxEntries ? name : `${name} no-room`);
          const className = [
            'day-cell',
            day.getMonth() !== visibleDate.getMonth() ? 'outside-month' : '',
            people.some((person) => !person.hours) ? 'busy-day' : '',
            events.some((event) => event.calendarStatus === 'pending') ? 'proposal-pending-day' : '',
            events.some((event) => event.calendarStatus === 'accepted') ? 'proposal-accepted-day' : '',
            isSameDay(day, today) ? 'today' : '',
          ].filter(Boolean).join(' ');

          return (
            <Day content={content} className={className} onOpenDay={onOpenDay} key={day.toISOString()}>
              <span className="day-head">
                <span className="day-number">{day.getDate()}</span>
                {hiddenCount > 0 && <span className="day-more">+{hiddenCount}</span>}
              </span>
              {events.length > 0 && (
                <span className="calendar-proposals">
                  {events.map((event, index) => (
                    <span
                      className={entryClass(`calendar-proposal ${event.calendarStatus}`, index)}
                      key={event.calendarKey}
                      title={`${event.title}: ${formatProposalDateRange(event)}`}
                    >
                      {describeEvent(event)}
                    </span>
                  ))}
                </span>
              )}
              {people.length > 0 && (
                <span className="busy-users">
                  {people.map((person, index) => (
                    <span
                      className={entryClass(person.hours ? 'busy-hours' : '', events.length + index)}
                      key={person.username}
                      title={describeBusyPerson(person)}
                    >
                      {describeBusyPerson(person)}
                    </span>
                  ))}
                </span>
              )}
            </Day>
          );
        })}
      </div>
    </div>
  );
}

function MiniMonth({ date, slots, proposals, onOpenMonth, onOpenDay }) {
  const contents = useMemo(() => {
    const isOutside = (day) => day.getMonth() !== date.getMonth();
    // The days around the month belong to its neighbours, which show what is on them.
    return getDayContents(getMonthDays(date), slots, proposals)
      .map((content) => (isOutside(content.day) ? { day: content.day, people: [], events: [], isOutside: true } : content));
  }, [date, slots, proposals]);

  return (
    <section className="mini-month">
      <button type="button" className="mini-month-title" onClick={() => onOpenMonth(date)}>
        {MONTH_NAME_FORMATTER.format(date)}
      </button>
      <div className="mini-weekdays">
        {t('calendar.weekdayLetters').map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
      </div>
      <div className="mini-grid">
        {contents.map((content) => {
          const { day, people, events, isOutside } = content;
          const marks = [...new Set(events.map((event) => event.calendarStatus)), ...(people.length > 0 ? ['busy'] : [])];

          return (
            <Day
              content={content}
              className={[
                'mini-day',
                isOutside ? 'outside-month' : '',
                people.some((person) => !person.hours) ? 'busy-marker' : '',
              ].filter(Boolean).join(' ')}
              onOpenDay={onOpenDay}
              title={marks.length > 0 ? describeDay(content) : formatDate(day)}
              // The Tab key skips up to 500 days here. The same days open from the month view.
              tabIndex={marks.length > 0 ? -1 : undefined}
              key={day.toISOString()}
            >
              {day.getDate()}
              {marks.length > 0 && <span className="mini-marks">{marks.map((mark) => <i className={`mark ${mark}`} key={mark} />)}</span>}
            </Day>
          );
        })}
      </div>
    </section>
  );
}

export function YearCalendar({ visibleDate, slots, proposals, onOpenMonth, onOpenDay }) {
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
          proposals={proposals}
          onOpenMonth={onOpenMonth}
          onOpenDay={onOpenDay}
        />
      ))}
    </div>
  );
}

// What the colours mean, where there is no room for names.
export function CalendarLegend() {
  return <ul className="calendar-legend">
    <li><i className="mark pending" /> {t('events.status.voting')}</li>
    <li><i className="mark accepted" /> {t('events.status.created')}</li>
    <li><i className="mark busy" /> {t('calendar.busy')}</li>
  </ul>;
}

export function EventsCalendar({ visibleDate, slots, proposals, onOpenEvent }) {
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
          <DayEntries items={day.items} onOpenEvent={onOpenEvent} />
        </section>
      ))}
    </div>
  );
}
