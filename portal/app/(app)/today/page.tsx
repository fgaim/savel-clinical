import Link from 'next/link';
import { CalendarCheck2, Siren, FlaskConical, ClipboardList, Newspaper, FileText, Stethoscope, UserRound, Phone, ArrowRight, Sparkles, Clock } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { getSetting, settingNumber } from '@/lib/settings';
import { PageHeader, Stat, SeverityBadge, ActivityBadge, Badge, Empty } from '@/components/ui';
import { Ago } from '@/components/when';
import { SubmitButton } from '@/components/submit-button';
import { requestSummary, reviewQuestionnaire } from '@/clinical/actions';
import { ageOn, dasCategory, RULE_SHORT } from '@/clinical/format';
import { questionnaireLabel } from '@/clinical/portal/labels';

export const metadata = { title: 'Today' };

const KIND_ICON = { rheumatologist: Stethoscope, nurse: UserRound, telephone: Phone, lab: FlaskConical } as Record<string, typeof Stethoscope>;
const greeting = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Europe/Stockholm' }).format(new Date())); return h < 10 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default async function Today({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth('NURSE'), searchParams]);
  const nurse = user.role === 'NURSE';
  const mineAvailable = !nurse && (await prisma.patient.count({ where: { primaryClinicianId: user.id } })) > 0;
  const mine = mineAvailable && sp.scope !== 'clinic';
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const horizon = new Date(start.getTime() + 3 * 86_400_000);
  const week = new Date(Date.now() - 7 * 86_400_000);
  const proDays = (await settingNumber('clinical.proReviewDays')) ?? 7;
  const patientScope = mine ? { primaryClinicianId: user.id } : {};

  const [appointments, newRed, labsDue, pros, brief, myFlags, briefsOn] = await Promise.all([
    prisma.appointment.findMany({
      where: { startsAt: { gte: start, lt: horizon }, status: 'booked', ...(mine ? { clinicianId: user.id } : nurse ? { kind: { in: ['nurse', 'telephone', 'lab'] } } : {}) },
      orderBy: { startsAt: 'asc' }, take: 40,
      include: { patient: { select: { id: true, givenName: true, familyName: true, birthDate: true, sex: true, flags: { where: { status: 'OPEN', severity: { not: 'INFO' } }, select: { ruleId: true, severity: true } }, observations: { where: { status: 'final', code: 'DAS28-CRP' }, orderBy: { observedAt: 'desc' }, take: 1, select: { valueNum: true } }, preVisitSummaries: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } } }, clinician: { select: { name: true } } },
    }),
    prisma.clinicalFlag.findMany({ where: { status: 'OPEN', severity: 'RED', openedAt: { gte: week }, patient: patientScope }, orderBy: { openedAt: 'desc' }, take: 8, include: { patient: { select: { givenName: true, familyName: true } } } }),
    prisma.clinicalFlag.findMany({ where: { status: 'OPEN', ruleId: 'R6', patient: patientScope }, orderBy: { onsetAt: 'asc' }, take: 8, include: { patient: { select: { givenName: true, familyName: true } } } }),
    prisma.questionnaireResponse.findMany({ where: { reviewedAt: null, patient: patientScope }, orderBy: { submittedAt: 'desc' }, take: 8, include: { patient: { select: { id: true, givenName: true, familyName: true } } } }),
    prisma.clinicBrief.findFirst({ orderBy: { createdAt: 'desc' } }),
    prisma.clinicalFlag.groupBy({ by: ['severity'], where: { status: 'OPEN', severity: { not: 'INFO' }, patient: patientScope }, _count: true }),
    getSetting<boolean>('features.briefs'),
  ]);
  const todays = appointments.filter((a) => a.startsAt < new Date(start.getTime() + 86_400_000));
  const upcoming = todays.length ? todays : appointments;
  const red = myFlags.find((f) => f.severity === 'RED')?._count ?? 0;
  const amber = myFlags.find((f) => f.severity === 'AMBER')?._count ?? 0;
  const overduePros = pros.filter((q) => q.submittedAt < new Date(Date.now() - proDays * 86_400_000)).length;
  const first = user.name?.replace(/^Dr\.?\s+/, '').split(' ')[0];
  const dateLine = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' }).format(new Date());

  return (
    <>
      <PageHeader title={`${greeting()}${first ? `, ${first}` : ''}`} subtitle={`${dateLine} · ${mine ? 'your patients' : nurse ? 'nurse clinic' : 'the whole clinic'}`} icon={CalendarCheck2}>
        {mineAvailable && (
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-sm" role="group" aria-label="Scope">
            <Link href="/today" aria-pressed={mine} className={`rounded-md px-3 py-1.5 ${mine ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'}`}>My patients</Link>
            <Link href="/today?scope=clinic" aria-pressed={!mine} className={`rounded-md px-3 py-1.5 ${!mine ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'}`}>Whole clinic</Link>
          </div>
        )}
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={todays.length ? 'Visits today' : 'Visits, next 3 days'} value={upcoming.length} hint={`${upcoming.filter((a) => a.patient.flags.some((f) => f.severity === 'RED')).length} with a red flag`} icon={CalendarCheck2} />
        <Stat label="Open flags" value={red + amber} hint={`${red} red · ${amber} amber`} tone={red ? 'text-red-600' : undefined} href={`/worklist${mine ? '?mine=1' : ''}`} icon={Siren} />
        <Stat label="Safety labs overdue" value={labsDue.length >= 8 ? '8+' : labsDue.length} hint="R6 · per-drug intervals" href="/worklist?rule=R6" icon={FlaskConical} />
        <Stat label="Patient-reported" value={pros.length} hint={overduePros ? `${overduePros} waiting > ${proDays} days` : 'waiting for review'} tone={overduePros ? 'text-amber-700 dark:text-amber-400' : undefined} icon={ClipboardList} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <section className="panel overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4 text-primary" />{todays.length ? 'Today’s visits' : 'Upcoming visits'}</h2>
            <span className="text-xs text-muted-foreground">Prepare a brief before each visit: every sentence links to its source.</span>
          </div>
          {upcoming.length === 0 ? <div className="p-6"><Empty icon={CalendarCheck2}>No visits booked in the next three days.</Empty></div> : (
            <ul className="divide-y divide-border">
              {upcoming.map((a) => {
                const Icon = KIND_ICON[a.kind] ?? Stethoscope;
                const das = a.patient.observations[0]?.valueNum ?? null;
                const brief = a.patient.preVisitSummaries[0];
                const fresh = brief && brief.createdAt > new Date(Date.now() - 7 * 86_400_000);
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/30">
                    <div className="w-20 shrink-0 tabular-nums"><div className="text-sm font-semibold">{new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }).format(a.startsAt)}</div><div className="text-[11px] text-muted-foreground">{new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'Europe/Stockholm' }).format(a.startsAt)}</div></div>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" title={a.kind}><Icon className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/patients/${a.patient.id}`} className="font-medium hover:text-primary">{a.patient.givenName} {a.patient.familyName}</Link>
                      <div className="truncate text-xs text-muted-foreground">{a.patient.id} · {ageOn(a.patient.birthDate)} y · {a.reason}{!mine && a.clinician?.name ? ` · ${a.clinician.name}` : ''}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ActivityBadge category={dasCategory(das)} value={das} />
                      {a.patient.flags.slice(0, 3).map((f) => <SeverityBadge key={f.ruleId} severity={f.severity}>{f.ruleId}</SeverityBadge>)}
                    </div>
                    {fresh ? (
                      <Link href={`/patients/${a.patient.id}/summary`} className="btn h-8 text-xs"><FileText className="h-3.5 w-3.5" />Brief ready</Link>
                    ) : (
                      <form action={requestSummary}><input type="hidden" name="patientId" value={a.patient.id} /><SubmitButton className="btn btn-primary h-8 text-xs" pendingText="Preparing…"><Sparkles className="h-3.5 w-3.5" />Prepare brief</SubmitButton></form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="panel p-4">
            <div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Siren className="h-4 w-4 text-red-600" />New red flags</h2><Link href="/worklist?severity=RED" className="text-xs text-muted-foreground hover:text-foreground">Worklist</Link></div>
            {newRed.length === 0 ? <p className="text-sm text-muted-foreground">No new red flags this week.</p> : (
              <ul className="space-y-1">
                {newRed.map((f) => (
                  <li key={f.id}><Link href={`/flags/${f.id}`} className="flex items-start gap-2 rounded-md p-1.5 text-sm hover:bg-muted"><SeverityBadge severity="RED">{f.ruleId}</SeverityBadge><span className="min-w-0 flex-1"><span className="block truncate font-medium">{f.patient.givenName} {f.patient.familyName}</span><span className="block truncate text-xs text-muted-foreground">{RULE_SHORT[f.ruleId]} · <Ago date={f.openedAt} /></span></span></Link></li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4">
            <div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="h-4 w-4 text-sky-600" />Patient-reported</h2></div>
            {pros.length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting.</p> : (
              <ul className="space-y-2">
                {pros.map((q) => (
                  <li key={q.id} className="flex items-start gap-2 text-sm">
                    <Link href={`/patients/${q.patient.id}#e-${q.id}`} className="min-w-0 flex-1 rounded-md p-1 hover:bg-muted">
                      <span className="block truncate font-medium">{q.patient.givenName} {q.patient.familyName}</span>
                      <span className="block truncate text-xs text-muted-foreground"><span>{questionnaireLabel(q.kind)}</span> · <Ago date={q.submittedAt} />{(q.scores as { flare?: boolean }).flare ? ' · reports a flare' : ''}</span>
                    </Link>
                    <form action={reviewQuestionnaire}><input type="hidden" name="id" value={q.id} /><button className="btn h-7 px-2 text-xs">Reviewed</button></form>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel p-4">
            <div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><FlaskConical className="h-4 w-4 text-primary" />Safety labs overdue</h2><Link href="/worklist?rule=R6" className="text-xs text-muted-foreground hover:text-foreground">All</Link></div>
            {labsDue.length === 0 ? <p className="text-sm text-muted-foreground">None overdue.</p> : (
              <ul className="space-y-1">{labsDue.map((f) => { const v = f.computedValues as { drug?: string; daysSinceLastLab?: number }; return <li key={f.id}><Link href={`/flags/${f.id}`} className="flex items-center justify-between gap-2 rounded-md p-1.5 text-sm hover:bg-muted"><span className="truncate">{f.patient.givenName} {f.patient.familyName} <span className="text-xs text-muted-foreground">· {v.drug}</span></span><Badge cls="bg-red-500/10 text-red-700 dark:text-red-300">{v.daysSinceLastLab} d</Badge></Link></li>; })}</ul>
            )}
          </section>

          {briefsOn && (
            <Link href={brief ? `/briefs/${brief.id}` : '/briefs'} className="panel group block p-4 transition-colors hover:border-primary/40">
              <div className="flex items-center gap-2 font-semibold"><Newspaper className="h-4 w-4 text-primary" />Clinic brief<ArrowRight className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></div>
              <p className="mt-1 text-sm text-muted-foreground">{brief ? <>{brief.title} · <Ago date={brief.createdAt} /></> : 'The weekly brief appears here every Monday.'}</p>
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
