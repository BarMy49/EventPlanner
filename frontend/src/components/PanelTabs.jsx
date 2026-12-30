import { CalendarDays, CalendarRange, Plus, User, Users } from 'lucide-react';

export const SIDE_TABS = [
  { id: 'slots', label: 'Zajęte', Icon: Plus },
  { id: 'proposals', label: 'Wydarzenia', Icon: CalendarRange },
  { id: 'groups', label: 'Grupy', Icon: Users },
  { id: 'users', label: 'Użytkownicy', Icon: User },
];

export const MOBILE_TABS = [
  { id: 'slots', label: 'Terminy', Icon: Plus },
  { id: 'proposals', label: 'Wydarzenia', Icon: CalendarRange },
  { id: 'groups', label: 'Grupy', Icon: Users },
  { id: 'users', label: 'Użytkownicy', Icon: User },
  { id: 'calendar', label: 'Kalendarz', Icon: CalendarDays },
];

export default function PanelTabs({ tabs, active, onChange, className, label }) {
  return <div className={className} role="group" aria-label={label}>
    {tabs.map(({ id, label: tabLabel, Icon }) => (
      <button
        type="button"
        className={active === id ? 'toggle active' : 'toggle'}
        onClick={() => onChange(id)}
        aria-pressed={active === id}
        key={id}
      >
        <Icon size={18}/> {tabLabel}
      </button>
    ))}
  </div>;
}
