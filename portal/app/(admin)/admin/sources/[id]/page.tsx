import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Activity, Play, Power, Rss, Settings2, History, ListChecks, ArrowRight } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { runSourceNow, toggleSource, updateSource } from '@/app/actions';
import { Badge, PageHeader, SectionPanel, crumbText } from '@/components/ui';
import { Toast } from '@/components/toast';
import { ItemRow } from '@/components/item-row';
import { SourceForm } from '@/components/source-form';
import { Ago, When } from '@/components/when';
import { auditLabel } from '@/lib/audit-label';
import { KIND_META, SOURCE_KINDS, mainField } from '@/lib/source-kinds';

const SAVED: Record<string, string> = { '1': 'Saved. Changes to this source in config/sources.yaml no longer apply to it.', none: 'Nothing changed.', created: 'Source added.', ran: 'Queued to run. New posts appear in a few minutes.' };
const ERRORS: Record<string, string> = { youtube: 'Could not find that YouTube channel. Use the channel’s link, such as https://www.youtube.com/@channelname.', form: 'Some fields were missing or out of range. Nothing was saved.', url: 'The feed address must be a full web address starting with http:// or https://.' };

/** One source: is it working, what has it brought in, and its settings. Admins only. */
export default async function SourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams, requireAuth('ADMIN')]);
  const s = await prisma.source.findUnique({ where: { id } });
  if (!s) notFound();
  const kind = SOURCE_KINDS.find((k) => k === s.kind) ?? 'rss';
  const p = (s.params ?? {}) as Record<string, unknown>;
  const [recent, total, relevant, byAction, history, people] = await Promise.all([
    prisma.item.findMany({ where: { sourceId: id }, include: { source: { select: { name: true } }, entity: { select: { id: true, displayName: true } } }, orderBy: { occurredAt: 'desc' }, take: 8 }),
    prisma.item.count({ where: { sourceId: id } }),
    prisma.item.count({ where: { sourceId: id, relevance: { gte: 4 } } }),
    prisma.item.groupBy({ by: ['action'], where: { sourceId: id, action: { in: ['REBUT', 'FLAG', 'AMPLIFY'] } }, _count: true }),
    prisma.auditLog.findMany({ where: { target: `source:${id}` }, orderBy: { at: 'desc' }, take: 8, include: { actor: { select: { name: true, email: true } } } }),
    prisma.user.findMany({ where: { id: { in: [s.createdById, s.editedById].filter((x): x is string => !!x) } }, select: { id: true, name: true, email: true } }),
  ]);
  const who = (uid: string | null) => { const u = people.find((x) => x.id === uid); return u ? (u.name ?? u.email) : 'an admin'; };
  const count = (a: string) => byAction.find((r) => r.action === a)?._count ?? 0;
  const health = !s.lastRunAt ? <Badge cls="bg-zinc-500/15">not run yet</Badge> : s.consecutiveFailures ? <Badge cls="bg-red-500/15 text-red-700 dark:text-red-300">failing {s.consecutiveFailures}×</Badge> : <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">working</Badge>;
  const back = <input type="hidden" name="back" value={`/admin/sources/${id}?saved=ran`} />;
  return (
    <>
      <PageHeader title={s.name} icon={Rss} crumbs={[{ label: 'Sources', href: '/admin/sources' }, { label: crumbText(s.name) }]}
        subtitle={<span className="flex flex-wrap items-center gap-1.5">{KIND_META[kind].label} · {s.category} · tier {s.tier} {s.enabled ? <Badge cls="bg-primary/10 text-primary">on</Badge> : <Badge cls="bg-muted text-muted-foreground">off</Badge>} {health}</span>}>
        <form action={runSourceNow}><input type="hidden" name="id" value={id} />{back}<button className="btn" disabled={!s.enabled} title={s.enabled ? 'Collect from it now' : 'Turn it on first'}><Play className="h-4 w-4" />Run now</button></form>
        <form action={toggleSource}><input type="hidden" name="id" value={id} /><button className="btn"><Power className="h-4 w-4" />{s.enabled ? 'Turn off' : 'Turn on'}</button></form>
      </PageHeader>
      {sp.saved && SAVED[sp.saved] && <Toast>{SAVED[sp.saved]}</Toast>}
      {sp.error && <Toast variant="error">{ERRORS[sp.error] ?? 'That did not work.'}</Toast>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="min-w-0 space-y-6">
          <SectionPanel icon={Activity} title="Health">
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="label">Last run</dt><dd className="mt-0.5">{s.lastRunAt ? <><Ago date={s.lastRunAt} /><When date={s.lastRunAt} time className="block text-xs text-muted-foreground" /></> : 'Never'}</dd></div>
              <div><dt className="label">Last worked</dt><dd className="mt-0.5">{s.lastOkAt ? <Ago date={s.lastOkAt} /> : 'Never'}</dd></div>
              <div><dt className="label">Found last run</dt><dd className="mt-0.5">{s.lastCount} post{s.lastCount === 1 ? '' : 's'}</dd></div>
            </dl>
            {s.lastError && <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-red-500/5 p-2 text-xs whitespace-pre-wrap text-red-700 dark:text-red-300">{s.lastError}</pre>}
          </SectionPanel>

          <SectionPanel icon={ListChecks} title="What it brought in">
            <dl className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
              <div><dt className="label">All</dt><dd className="text-lg font-semibold">{total}</dd></div>
              <div><dt className="label">Relevant</dt><dd className="text-lg font-semibold">{relevant}</dd></div>
              <div><dt className="label">Rebut</dt><dd className="text-lg font-semibold text-amber-600">{count('REBUT')}</dd></div>
              <div><dt className="label">Flag</dt><dd className="text-lg font-semibold text-red-600">{count('FLAG')}</dd></div>
              <div><dt className="label">Amplify</dt><dd className="text-lg font-semibold text-emerald-600">{count('AMPLIFY')}</dd></div>
            </dl>
            {recent.length ? (
              <>
                <ul className="space-y-3">{recent.map((it) => <ItemRow key={it.id} it={it} />)}</ul>
                <Link href={`/feed?source=${id}&all=1`} className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline">All {total} posts in the Live Feed<ArrowRight className="h-3.5 w-3.5" /></Link>
              </>
            ) : <p className="muted text-sm">Nothing yet.{s.enabled ? ' Run it now, or wait for its next scheduled run.' : ' Turn it on to start collecting.'}</p>}
          </SectionPanel>
        </div>

        <div className="min-w-0 space-y-6">
          <SectionPanel icon={Settings2} title="Settings"
            text={s.createdById ? `Added by ${who(s.createdById)} in the Portal.` : s.editedAt ? `From config/sources.yaml, edited here by ${who(s.editedById)}: changes to it in the YAML file no longer apply.` : 'From config/sources.yaml. Saving here takes it over: later changes in the YAML file will no longer apply to it.'}>
            <SourceForm kind={kind} id={id} action={updateSource}
              values={{ name: s.name, category: s.category, tier: s.tier, main: mainField(kind, s.url, p), query: typeof p.query === 'string' && kind === 'reddit' ? p.query : '', timeRange: typeof p.time_range === 'string' ? p.time_range : 'day', prefilter: p.prefilter === true, maxItems: s.maxItems, maxAgeDays: s.maxAgeDays, intervalMinutes: s.intervalMinutes }} />
          </SectionPanel>

          {history.length > 0 && (
            <SectionPanel icon={History} title="History">
              <ul className="space-y-2 text-sm">
                {history.map((h) => <li key={h.id} className="flex justify-between gap-2"><span>{auditLabel(h.action)} <span className="muted">· {h.actor?.name ?? h.actor?.email ?? 'system'}</span></span><Ago date={h.at} className="muted shrink-0 text-xs" /></li>)}
              </ul>
            </SectionPanel>
          )}
        </div>
      </div>
    </>
  );
}
