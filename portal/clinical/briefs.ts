/**
 * The weekly clinic brief (erena's periodic briefs, re-purposed; spec §0 "periodic briefs and
 * worklists"). Code computes every figure over the week; the model only writes the prose around
 * them, and a deterministic brief is written when no model is available. Emails never carry
 * patient details: a title and a link.
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { writeText } from '@/lib/llm';
import { versionedPrompt } from '@/lib/prompts';
import { getSetting } from '@/lib/settings';
import { sendEmail } from '@/lib/email';
import { notify } from '@/lib/notify';
import { config } from '@/lib/config';
import { createLogger } from '@/lib/logger';
import type { Prisma } from '@/generated/prisma/client';
import '@/clinical/prompts';

const log = createLogger('brief');
const DAY = 86_400_000;

export type BriefStats = {
  period: { start: string; end: string };
  opened: { ruleId: string; ruleName: string; severity: string; n: number; patients: string[] }[];
  resolved: number;
  reviewed: { acknowledged: number; dismissed: number; snoozed: number };
  open: { red: number; amber: number; byRule: Record<string, number> };
  reachedTarget: string[];
  lostTarget: string[];
  proSubmitted: number;
  proUnreviewed: number;
  visitsNextWeek: number;
  visitsWithRedFlags: number;
};

export async function computeBriefStats(end: Date): Promise<BriefStats> {
  const start = new Date(end.getTime() - 7 * DAY);
  const [opened, resolved, reviews, openFlags, pros, proOpen, appts] = await Promise.all([
    prisma.clinicalFlag.findMany({ where: { openedAt: { gte: start, lt: end }, severity: { not: 'INFO' } }, select: { ruleId: true, ruleName: true, severity: true, patientId: true } }),
    prisma.clinicalFlag.count({ where: { resolvedAt: { gte: start, lt: end } } }),
    prisma.auditLog.groupBy({ by: ['action'], where: { at: { gte: start, lt: end }, action: { in: ['flag.acknowledge', 'flag.dismiss', 'flag.snooze'] } }, _count: true }),
    prisma.clinicalFlag.groupBy({ by: ['ruleId', 'severity'], where: { status: 'OPEN', severity: { not: 'INFO' } }, _count: true }),
    prisma.questionnaireResponse.count({ where: { submittedAt: { gte: start, lt: end } } }),
    prisma.questionnaireResponse.count({ where: { reviewedAt: null } }),
    prisma.appointment.findMany({ where: { startsAt: { gte: end, lt: new Date(end.getTime() + 7 * DAY) }, status: 'booked' }, select: { patientId: true } }),
  ]);
  const groups = new Map<string, BriefStats['opened'][number]>();
  for (const f of opened) {
    const g = groups.get(f.ruleId) ?? { ruleId: f.ruleId, ruleName: f.ruleName, severity: f.severity, n: 0, patients: [] };
    g.n++;
    if (g.patients.length < 5) g.patients.push(f.patientId);
    groups.set(f.ruleId, g);
  }
  // Target transitions: the latest DAS28-CRP in the week against the previous one.
  const das = await prisma.$queryRaw<{ patientId: string; cur: number; prev: number | null }[]>`
    WITH w AS (
      SELECT "patientId", "valueNum", "observedAt", lag("valueNum") OVER (PARTITION BY "patientId" ORDER BY "observedAt") AS prev
      FROM "Observation" WHERE code = 'DAS28-CRP' AND status = 'final' AND "observedAt" < ${end}
    )
    SELECT DISTINCT ON ("patientId") "patientId", "valueNum" AS cur, prev FROM w WHERE "observedAt" >= ${start} ORDER BY "patientId", "observedAt" DESC`;
  const redPatients = new Set((await prisma.clinicalFlag.findMany({ where: { status: 'OPEN', severity: 'RED', patientId: { in: appts.map((a) => a.patientId) } }, select: { patientId: true } })).map((f) => f.patientId));
  const count = (a: string) => reviews.find((r) => r.action === a)?._count ?? 0;
  return {
    period: { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) },
    opened: [...groups.values()].sort((a, b) => (a.severity === b.severity ? b.n - a.n : a.severity === 'RED' ? -1 : 1)),
    resolved,
    reviewed: { acknowledged: count('flag.acknowledge'), dismissed: count('flag.dismiss'), snoozed: count('flag.snooze') },
    open: {
      red: openFlags.filter((f) => f.severity === 'RED').reduce((s, f) => s + f._count, 0),
      amber: openFlags.filter((f) => f.severity === 'AMBER').reduce((s, f) => s + f._count, 0),
      byRule: Object.fromEntries(openFlags.map((f) => [f.ruleId, f._count])),
    },
    reachedTarget: das.filter((d) => d.prev !== null && d.prev > 3.2 && d.cur <= 3.2).map((d) => d.patientId),
    lostTarget: das.filter((d) => d.prev !== null && d.prev <= 3.2 && d.cur > 3.2).map((d) => d.patientId),
    proSubmitted: pros,
    proUnreviewed: proOpen,
    visitsNextWeek: appts.length,
    visitsWithRedFlags: redPatients.size,
  };
}

const RULE_PLAIN: Record<string, string> = { R2: 'no improvement 3 months after a change', R3: 'target not reached at 6 months', R4: 'tapering-review candidates', R5: 'prolonged glucocorticoids', R6: 'overdue safety labs', R7: 'possible flare after taper', R8: 'missing follow-up', R9: 'pre-treatment screening not documented', R10: 'drugs contraindicated in pregnancy with pregnancy plans', R11: 'vaccinations not documented', R12: 'JAK inhibitors with EMA risk factors' };

export function deterministicBriefMarkdown(s: BriefStats): string {
  const red = s.opened.filter((o) => o.severity === 'RED');
  const amber = s.opened.filter((o) => o.severity === 'AMBER');
  const total = s.opened.reduce((a, o) => a + o.n, 0);
  const out = [`This week ${total} new flag${total === 1 ? '' : 's'} opened (${red.reduce((a, o) => a + o.n, 0)} red) and ${s.resolved} resolved as patients' data changed. ${s.reachedTarget.length} patient${s.reachedTarget.length === 1 ? '' : 's'} reached the treat-to-target goal and ${s.lostTarget.length} moved out of it. ${s.visitsNextWeek} visits are booked next week, ${s.visitsWithRedFlags} with an open red flag.`];
  if (red.length) out.push('## New red flags', ...red.map((o) => `- **${o.n}** ${RULE_PLAIN[o.ruleId] ?? o.ruleName} (${o.ruleId}), e.g. ${o.patients.slice(0, 3).join(', ')}`));
  if (amber.length) out.push('## New amber flags', ...amber.map((o) => `- **${o.n}** ${RULE_PLAIN[o.ruleId] ?? o.ruleName} (${o.ruleId})`));
  out.push('## Treat to target', `- Reached target: ${s.reachedTarget.length ? s.reachedTarget.slice(0, 8).join(', ') : 'none'}${s.reachedTarget.length > 8 ? ` and ${s.reachedTarget.length - 8} more` : ''}`, `- Moved out of target: ${s.lostTarget.length ? s.lostTarget.slice(0, 8).join(', ') : 'none'}${s.lostTarget.length > 8 ? ` and ${s.lostTarget.length - 8} more` : ''}`);
  out.push('## Open across the cohort', `- ${s.open.red} red and ${s.open.amber} amber flags open`, ...Object.entries(s.open.byRule).sort().map(([r, n]) => `- ${r} ${RULE_PLAIN[r] ?? ''}: ${n}`));
  out.push('## Team activity', `- Flags reviewed: ${s.reviewed.acknowledged} acknowledged, ${s.reviewed.dismissed} dismissed, ${s.reviewed.snoozed} snoozed`, `- Patient-reported submissions: ${s.proSubmitted} this week, ${s.proUnreviewed} waiting for review`);
  return out.join('\n');
}

export async function buildClinicBrief(end: Date, opts: { email: boolean }): Promise<string> {
  const day = new Date(end.toISOString().slice(0, 10) + 'T00:00:00Z');
  const stats = await computeBriefStats(day);
  const title = `Clinic brief, week ending ${stats.period.end}`;
  let markdown = '';
  let model: string | null = null;
  if ((await getSetting<boolean>('llm.enabled')) && !(await getSetting<boolean>('llm.cacheOnly'))) {
    try {
      const pr = await versionedPrompt('clinical.brief', { period: `${stats.period.start} to ${stats.period.end}` });
      const r = await writeText(pr.text, `FIGURES (computed by code)\n${JSON.stringify({ ...stats, rulePlainNames: RULE_PLAIN }, null, 1)}`, 'brief', 'brief', 4000, { meta: { promptKey: pr.key, promptVersion: pr.version, subjectRef: 'cohort' } });
      markdown = r.text;
      model = r.model;
    } catch (e) {
      log.warn({ err: (e as Error).message }, 'brief model unavailable; deterministic brief');
    }
  }
  if (!markdown) markdown = deterministicBriefMarkdown(stats);
  const brief = await prisma.clinicBrief.create({ data: { kind: 'weekly', periodStart: new Date(stats.period.start), periodEnd: day, title, markdown, stats: stats as unknown as Prisma.InputJsonValue, model } });
  await audit(null, 'brief.create', `brief:${brief.id}`, { model });
  const staff = await prisma.user.findMany({ where: { status: 'ACTIVE', role: { not: 'PATIENT' } }, select: { id: true, email: true, emailWeeklyBrief: true } });
  await notify(staff.map((s) => s.id), { type: 'BRIEF_READY', title, body: `${stats.opened.reduce((a, o) => a + o.n, 0)} new flags, ${stats.reachedTarget.length} patients reached target.`, href: `/briefs/${brief.id}` });
  if (opts.email && (await getSetting<boolean>('email.briefs'))) {
    for (const u of staff.filter((s) => s.emailWeeklyBrief)) await sendEmail(u.email, title, `The weekly clinic brief is ready.\n\n[Open it in Savel Clinical](${config.appUrl()}/briefs/${brief.id})\n\n---\nTurn this email off in Settings → Notifications.`);
  }
  return brief.id;
}
