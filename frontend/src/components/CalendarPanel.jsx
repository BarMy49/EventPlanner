import { useState } from 'react';
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, List } from 'lucide-react';
import { CalendarLegend, EventsCalendar, MonthCalendar, YearCalendar } from './CalendarViews.jsx';
import DayDetails from './DayDetails.jsx';
import { t } from '../i18n.js';

export default function CalendarPanel({ calendarTitle, calendarView, visibleDate, slots, proposals, mobileActive, onNavigate, onToday, onViewChange, onOpenMonth, onOpenEvent }) {
  const [openedDay, setOpenedDay] = useState(null);

  return <section className={`card calendar-card calendar-${calendarView}-view ${mobileActive ? 'mobile-active' : ''}`}>
    <div className="calendar-nav">
      <div className="nav-group">
        <button type="button" className="secondary icon-label" onClick={() => onNavigate(-1)}><ChevronLeft size={18}/> {t('calendar.previous')}</button>
        <button type="button" className="secondary icon-only" onClick={onToday} title={t('calendar.today')} aria-label={t('calendar.today')}><CalendarDays size={18}/></button>
        <button type="button" className="secondary icon-label" onClick={() => onNavigate(1)}>{t('calendar.next')} <ChevronRight size={18}/></button>
      </div>
      <strong>{calendarTitle}</strong>
      <div className="view-toggle" role="group" aria-label={t('calendar.viewLabel')}>
        <button type="button" className={calendarView === 'month' ? 'toggle active' : 'toggle'} onClick={() => onViewChange('month')} aria-pressed={calendarView === 'month'} title={t('calendar.monthView')}><CalendarDays size={18}/> {t('calendar.month')}</button>
        <button type="button" className={calendarView === 'year' ? 'toggle active' : 'toggle'} onClick={() => onViewChange('year')} aria-pressed={calendarView === 'year'} title={t('calendar.yearView')}><CalendarRange size={18}/> {t('calendar.year')}</button>
        <button type="button" className={calendarView === 'events' ? 'toggle active' : 'toggle'} onClick={() => onViewChange('events')} aria-pressed={calendarView === 'events'} title={t('calendar.eventsView')}><List size={18}/> {t('calendar.events')}</button>
      </div>
    </div>
    {calendarView === 'month' && <MonthCalendar visibleDate={visibleDate} slots={slots} proposals={proposals} onOpenDay={setOpenedDay} />}
    {calendarView === 'year' && <YearCalendar visibleDate={visibleDate} slots={slots} proposals={proposals} onOpenMonth={onOpenMonth} onOpenDay={setOpenedDay} />}
    {calendarView === 'events' && <EventsCalendar visibleDate={visibleDate} slots={slots} proposals={proposals} onOpenEvent={onOpenEvent} />}
    {calendarView !== 'events' && <CalendarLegend />}
    {openedDay && <DayDetails date={openedDay} slots={slots} proposals={proposals} onOpenEvent={onOpenEvent} onClose={() => setOpenedDay(null)} />}
  </section>;
}
