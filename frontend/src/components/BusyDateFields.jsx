import { t } from '../i18n.js';
import { DATE_LIMITS, REPEATS } from '../utils/busy.js';

export default function BusyDateFields({ dates, onChange }) {
  const { start, end, isAllDay, startTime, endTime, repeat, repeatUntil } = dates;
  const change = (fields) => onChange({ ...dates, ...fields });

  return <>
    <label className="checkbox-label">
      <input type="checkbox" checked={isAllDay} onChange={(e) => change({ isAllDay: e.target.checked })} />
      {t('common.allDay')}
    </label>
    <div className="date-row">
      <label>{t('common.from')}<input type="date" {...DATE_LIMITS} value={start} onChange={(e) => change({ start: e.target.value, end: end < e.target.value ? e.target.value : end })} required /></label>
      {!isAllDay && <label>{t('common.fromTime')}<input type="time" value={startTime} onChange={(e) => change({ startTime: e.target.value })} required /></label>}
    </div>
    <div className="date-row">
      <label>{t('common.to')}<input type="date" {...DATE_LIMITS} value={end} onChange={(e) => change({ end: e.target.value, start: e.target.value && start > e.target.value ? e.target.value : start })} required /></label>
      {!isAllDay && <label>{t('common.toTime')}<input type="time" value={endTime} onChange={(e) => change({ endTime: e.target.value })} required /></label>}
    </div>
    <div className="date-row">
      <label>
        {t('repeat.label')}
        <select value={repeat} onChange={(e) => change({ repeat: e.target.value })}>
          <option value="">{t('repeat.never')}</option>
          {REPEATS.map((value) => <option value={value} key={value}>{t(`repeat.${value}`)}</option>)}
        </select>
      </label>
      {repeat && <label>{t('repeat.until')}<input type="date" min={start} max={DATE_LIMITS.max} value={repeatUntil} onChange={(e) => change({ repeatUntil: e.target.value })} /></label>}
    </div>
  </>;
}
