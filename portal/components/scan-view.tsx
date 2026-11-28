import Link from 'next/link';
import { Sparkles, ScanSearch, GitMerge, Trash2, Check } from 'lucide-react';
import { resolveIssue, removeAllIssues, startScan } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, Empty, PageHeader } from '@/components/ui';
import type { Issue, Scope } from '@/lib/scan';
import { Ago } from '@/components/when';

export type Subject = { name: string; href: string; meta: string };
type Run = { status: string; createdAt: Date; finishedAt: Date | null; checked: number; found: number; error: string | null } | null;

const GROUPS: Record<Scope, { kind: Issue['kind']; title: string; hint: string; bulk?: boolean }[]> = {
  actors: [
    { kind: 'not_actor', title: 'Don’t look like actors', hint: 'Placeholders, roles, headlines and addresses picked up as authors.', bulk: true },
    { kind: 'duplicate', title: 'Likely duplicates', hint: 'The same actor under two names. Merging keeps the first and moves the rest to it.' },
    { kind: 'wrong_kind', title: 'Possibly the wrong kind', hint: 'A person filed as an outlet, an outlet as an account, and so on.' },
  ],
  narratives: [
    { kind: 'not_narrative', title: 'Not narratives', hint: 'Publications, listings and labels the model named a story. Removing keeps them off the radar and the briefs; posts are kept.', bulk: true },
    { kind: 'duplicate', title: 'Likely the same narrative', hint: 'Keys that tell one story. Merging keeps the first, moves the posts, and files later posts under it.' },
  ],
};
const KIND_WORD: Record<string, string> = { PERSON: 'a person', ORGANIZATION: 'an organization', OUTLET: 'an outlet', ACCOUNT: 'an account' };
const DONE: Record<string, string> = { remove: 'Removed.', merge: 'Merged.', kind: 'Kind changed.', keep: 'Kept: it will not be flagged again.', not_same: 'Kept apart: they will not be suggested again.' };

/**
 * "Scan for issues" (E152) for actors or narratives: rule findings (live) and AI findings
 * (on request), grouped with their reasons; every one is applied or kept by an editor.
 */
export function ScanView({ scope, issues, subjects, run, editor, sp, back }: {
  scope: Scope; issues: Issue[]; subjects: Map<string, Subject>; run: Run; editor: boolean; back: { label: string; href: string };
  sp: { started?: string; error?: string; done?: string; removed?: string };
}) {
  const noun = scope === 'actors' ? 'actors' : 'narratives';
  const S = (id: string) => subjects.get(id) ?? { name: id, href: '#', meta: '' };
  const hidden = (fields: Record<string, string | string[] | undefined>) => Object.entries(fields).flatMap(([k, v]) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x, i) => <input key={`${k}${i}`} type="hidden" name={k} value={x} />)));
  const running = run?.status === 'RUNNING';
  return (
    <>
      <PageHeader crumbs={[back, { label: 'Scan for issues' }]} title="Scan for issues" subtitle={`Problems in the ${noun} that rules or the AI found, each with its reason. Nothing changes until you act; whatever you keep is not flagged again.`} icon={ScanSearch}>
        {editor && (
          <form action={startScan}>
            <input type="hidden" name="scope" value={scope} />
            <button className="btn btn-primary" disabled={running} title={`One AI pass over ${noun} nobody has reviewed yet`}><Sparkles className="h-4 w-4" />{running ? 'AI check running…' : 'Run AI check'}</button>
          </form>
        )}
      </PageHeader>
      {sp.started && <Toast variant="info">The AI check is running. Refresh in a minute to see what it found.</Toast>}
      {sp.error === 'wait' && <Toast variant="error">An AI check ran in the last ten minutes. Work through its findings first.</Toast>}
      {sp.error === 'llm' && <Toast variant="error">AI is switched off (Admin → Configuration → Pipeline).</Toast>}
      {sp.error === 'gone' && <Toast variant="error">That entry changed in the meantime; the suggestion was closed.</Toast>}
      {sp.done && <Toast>{DONE[sp.done] ?? 'Done.'}</Toast>}
      {sp.removed && <Toast>{`${sp.removed} removed.`}</Toast>}
      <p className="muted mb-4 text-sm">
        {run ? <>Last AI check <Ago date={run.createdAt} />: {run.status === 'RUNNING' ? 'running…' : run.status === 'FAILED' ? `failed (${run.error ?? 'unknown error'})` : `${run.checked} ${noun} checked, ${run.found} suggestion${run.found === 1 ? '' : 's'}`}.</> : 'No AI check yet.'} Rules run every time you open this page.
      </p>
      {!issues.length ? <Empty icon={ScanSearch}>No issues found. {editor ? 'Run the AI check to look deeper.' : ''}</Empty> : GROUPS[scope].map((g) => {
        const list = issues.filter((i) => i.kind === g.kind);
        if (!list.length) return null;
        const all = [...new Set(list.flatMap((i) => i.subjects))];
        return (
          <section key={g.kind} className="mb-6">
            <div className="mb-2 flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1"><h2 className="font-semibold">{g.title} <span className="muted tabular-nums">{list.length}</span></h2><p className="muted text-xs">{g.hint}</p></div>
              {editor && g.bulk && list.length > 1 && (
                <form action={removeAllIssues}>{hidden({ scope, subject: all, findingId: list.flatMap((i) => (i.findingId ? [i.findingId] : [])) })}<button className="btn h-8 text-xs"><Trash2 className="h-3.5 w-3.5" />Remove all {list.length}</button></form>
              )}
            </div>
            <ul className="panel divide-y divide-border text-sm">
              {list.map((i) => {
                const base = { scope, subject: i.subjects, findingId: i.findingId };
                const [first, second] = i.subjects;
                return (
                  <li key={`${i.source}-${i.subjects.join('|')}`} className="flex flex-wrap items-start gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {i.subjects.map((id) => <div key={id}><Link className="font-medium hover:underline" href={S(id).href}>{S(id).name}</Link> <span className="muted text-xs">{S(id).meta}</span></div>)}
                      <div className="muted flex items-center gap-1.5 text-xs"><Badge cls={i.source === 'ai' ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300' : 'bg-zinc-500/10'}>{i.source === 'ai' ? 'AI' : 'rule'}</Badge>{i.reason}</div>
                    </div>
                    {editor && (
                      <div className="flex flex-wrap gap-1">
                        {(i.kind === 'not_actor' || i.kind === 'not_narrative') && (
                          <form action={resolveIssue}>{hidden({ ...base, op: 'remove' })}<button className="btn btn-primary h-8 text-xs"><Trash2 className="h-3.5 w-3.5" />Remove</button></form>
                        )}
                        {i.kind === 'duplicate' && (
                          <>
                            <form action={resolveIssue}>{hidden({ ...base, op: 'merge' })}<button className="btn btn-primary h-8 text-xs" title={`Keep ${S(first).name}`}><GitMerge className="h-3.5 w-3.5" />Merge into {S(first).name.length > 26 ? `${S(first).name.slice(0, 26)}…` : S(first).name}</button></form>
                            {i.subjects.length === 2 && <form action={resolveIssue}>{hidden({ scope, subject: [second, first], findingId: i.findingId, op: 'merge' })}<button className="btn btn-ghost h-8 text-xs" title={`Keep ${S(second).name} instead`}>Keep the other</button></form>}
                            <form action={resolveIssue}>{hidden({ ...base, op: 'not_same' })}<button className="btn btn-ghost h-8 text-xs">Not the same</button></form>
                          </>
                        )}
                        {i.kind === 'wrong_kind' && i.suggestion && (
                          <form action={resolveIssue}>{hidden({ ...base, op: 'kind', kind: i.suggestion })}<button className="btn btn-primary h-8 text-xs">Make it {KIND_WORD[i.suggestion] ?? i.suggestion.toLowerCase()}</button></form>
                        )}
                        {i.kind !== 'duplicate' && <form action={resolveIssue}>{hidden({ ...base, op: 'keep' })}<button className="btn btn-ghost h-8 text-xs"><Check className="h-3.5 w-3.5" />Keep</button></form>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
