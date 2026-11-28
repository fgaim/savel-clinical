/**
 * Recurring work (BullMQ job schedulers on the scheduler queue) and what admins see of it in
 * Admin → Schedules. Collection and network analysis run on fixed intervals; the brief times
 * come from settings and are re-registered whenever an admin changes them.
 */
import { QUEUES, queue, BRIEF_RETRY } from '@/lib/queue';
import { getSetting } from '@/lib/settings';

export type ScheduleKey = 'tick' | 'network' | 'brief-daily' | 'brief-weekly' | 'audio-sweep' | 'factcheck-sweep' | 'fulltext-sweep';

export const SCHEDULES: { key: ScheduleKey; label: string; what: string; setting?: 'schedule.dailyBrief' | 'schedule.weeklyBrief'; everyMs?: number }[] = [
  { key: 'tick', label: 'Collect and triage', what: 'Collects from every source that is due (each source has its own interval), then triages anything new: labels, fact-checks and agent drafts follow from there.', everyMs: 5 * 60_000 },
  { key: 'network', label: 'Network analysis', what: 'Looks for accounts posting the same content at nearly the same time and proposes coordination clusters for editors to review. Also recounts each actor’s stance from its last 90 days of posts.', everyMs: 6 * 60 * 60_000 },
  { key: 'brief-daily', label: 'Daily brief', what: 'Writes the situation brief for the last day and emails it to members who asked for it.', setting: 'schedule.dailyBrief' },
  { key: 'brief-weekly', label: 'Weekly digest', what: 'Writes the digest of the week’s main events and emails it to members who asked for it.', setting: 'schedule.weeklyBrief' },
  { key: 'factcheck-sweep', label: 'Fact-check sweep', what: 'Checks the posts in Check the fact-checking agent has not looked at yet (the daily budget was spent when they arrived), within today’s budget. People see only what the agent could not settle.', everyMs: 60 * 60_000 },
  { key: 'fulltext-sweep', label: 'Full-text sweep', what: 'Reads the page of relevant posts that hold only a search snippet, so readers and triage see the whole post. A post nobody has decided yet is triaged again on its full text; the others get their synopsis written separately.', everyMs: 60 * 60_000 },
  { key: 'audio-sweep', label: 'Audio clean-up', what: 'Deletes brief and article recordings that no longer match their text (edited, rebuilt or removed), draft recordings after 48 hours, and recordings left unfinished.', everyMs: 6 * 60 * 60_000 },
];

/** (Re)register the brief schedules from settings. Called at worker start and after an admin edits them. */
export async function applyBriefSchedules() {
  const q = queue(QUEUES.scheduler);
  await q.upsertJobScheduler('brief-daily', { pattern: await getSetting<string>('schedule.dailyBrief'), tz: 'UTC' }, { name: 'brief-daily', opts: BRIEF_RETRY });
  await q.upsertJobScheduler('brief-weekly', { pattern: await getSetting<string>('schedule.weeklyBrief'), tz: 'UTC' }, { name: 'brief-weekly', opts: BRIEF_RETRY });
}

/**
 * When a scheduled job was due. BullMQ stamps a scheduler's job with the time it was queued (the
 * previous run, or the worker's start), not when it fires: a brief built "as of" that stamp
 * covers the wrong period and lands on yesterday's date. The due time is in `prevMillis`
 * (equivalently timestamp + delay), and it stays the same across retries.
 */
export function scheduledFor(job: { timestamp: number; opts: { prevMillis?: number; delay?: number } }): Date {
  return new Date(job.opts.prevMillis ?? job.timestamp + (job.opts.delay ?? 0));
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "30 5 * * *" → { time: "05:30" }; "0 9 * * 5" → { time: "09:00", weekday: 5 }; anything else → null (custom cron). */
export function parseSimpleCron(cron: string): { time: string; weekday?: number } | null {
  const m = cron.trim().match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+(\*|[0-6])$/);
  if (!m) return null;
  const [min, hour] = [Number(m[1]), Number(m[2])];
  if (min > 59 || hour > 23) return null;
  const time = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  return m[3] === '*' ? { time } : { time, weekday: Number(m[3]) };
}

/** The inverse: a time ("HH:MM", UTC) and optional weekday (0 = Sunday) as a cron pattern. */
export function simpleCron(time: string, weekday?: number): string {
  const m = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) throw new Error('Choose a time as HH:MM.');
  if (weekday !== undefined && !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) throw new Error('Choose a weekday.');
  return `${Number(m[2])} ${Number(m[1])} * * ${weekday ?? '*'}`;
}

/** Eritrea keeps UTC+3 all year (no daylight saving), so Asmara time is a fixed offset. */
export function asmaraTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return `${String((h + 3) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}${h + 3 >= 24 ? ' (next day)' : ''}`;
}

export function everyLabel(ms: number): string {
  return ms % 3_600_000 === 0 ? `Every ${ms / 3_600_000} hours` : `Every ${ms / 60_000} minutes`;
}

export type ScheduleStatus = { key: ScheduleKey; next: Date | null; last: { at: Date; ok: boolean; error?: string } | null };

/** Next run from the registered scheduler; last run from the queue's recent finished jobs. */
export async function scheduleStatus(): Promise<ScheduleStatus[]> {
  const q = queue(QUEUES.scheduler);
  const [schedulers, done, failed] = await Promise.all([
    q.getJobSchedulers(0, 50).catch(() => []),
    q.getJobs(['completed'], 0, 300).catch(() => []),
    q.getJobs(['failed'], 0, 100).catch(() => []),
  ]);
  return SCHEDULES.map(({ key }) => {
    const s = schedulers.find((x) => x.key === key);
    const runs = [...done.map((j) => ({ j, ok: true })), ...failed.map((j) => ({ j, ok: false }))]
      .filter((r) => r.j?.name === key && r.j.finishedOn)
      .sort((a, b) => (b.j.finishedOn ?? 0) - (a.j.finishedOn ?? 0));
    const r = runs[0];
    return {
      key,
      next: s?.next ? new Date(s.next) : null,
      last: r ? { at: new Date(r.j.finishedOn!), ok: r.ok, ...(r.ok ? {} : { error: String(r.j.failedReason ?? '').slice(0, 200) }) } : null,
    };
  });
}
