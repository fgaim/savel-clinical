import { saveSchedule } from '@/app/actions';
import { WEEKDAYS, parseSimpleCron } from '@/lib/schedules';

/**
 * When a scheduled job runs (erena brief-schedule-form): a time (and a day, for weekly jobs), or the
 * raw cron when it is not a simple daily or weekly time.
 */
export function ScheduleForm({ kind, pattern }: { kind: 'rules' | 'brief-weekly'; pattern: string | null }) {
  const simple = pattern ? parseSimpleCron(pattern) : null;
  return (
    <form action={saveSchedule} className="flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="key" value={kind} />
      {kind === 'brief-weekly' && (
        <label className="grid gap-1"><span className="label">Day</span>
          <select name="weekday" className="input h-9 w-auto py-1" defaultValue={simple?.weekday ?? 1}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
        </label>
      )}
      <label className="grid gap-1"><span className="label">Time (UTC)</span>
        <input type="time" name="time" className="input h-9 w-auto py-1" defaultValue={simple?.time ?? '05:30'} required={!!simple} />
      </label>
      {!simple && (
        <label className="grid gap-1"><span className="label">Custom cron</span>
          <input name="cron" className="input h-9 w-44 py-1 font-mono" defaultValue={pattern ?? ''} placeholder="30 5 * * *" />
        </label>
      )}
      <button className="btn h-9">Save</button>
    </form>
  );
}
