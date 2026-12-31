import { CalendarDays, CalendarRange, Plus, User, Users } from 'lucide-react';
import { t } from '../i18n.js';

export const SIDE_TABS = [
  { id: 'slots', labelKey: 'tabs.busy', Icon: Plus },
  { id: 'proposals', labelKey: 'tabs.events', Icon: CalendarRange },
  { id: 'groups', labelKey: 'tabs.groups', Icon: Users },
  { id: 'users', labelKey: 'tabs.users', Icon: User },
];

export const MOBILE_TABS = [
  { id: 'slots', labelKey: 'tabs.busyMobile', Icon: Plus },
  { id: 'proposals', labelKey: 'tabs.events', Icon: CalendarRange },
  { id: 'groups', labelKey: 'tabs.groups', Icon: Users },
  { id: 'users', labelKey: 'tabs.users', Icon: User },
  { id: 'calendar', labelKey: 'tabs.calendar', Icon: CalendarDays },
];

export default function PanelTabs({ tabs, active, onChange, className, label }) {
  return <div className={className} role="group" aria-label={label}>
    {tabs.map(({ id, labelKey, Icon }) => (
      <button
        type="button"
        className={active === id ? 'toggle active' : 'toggle'}
        onClick={() => onChange(id)}
        aria-pressed={active === id}
        key={id}
      >
        <Icon size={18}/> {t(labelKey)}
      </button>
    ))}
  </div>;
}
