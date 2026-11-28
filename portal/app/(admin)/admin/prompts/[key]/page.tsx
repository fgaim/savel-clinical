import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MessageSquareText, RotateCcw, Lock, FlaskConical } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { promptDef } from '@/lib/prompts';
import { savePrompt, resetPrompt } from '@/app/actions';
import { Toast } from '@/components/toast';
import { Badge, PageHeader, timeAgo } from '@/components/ui';
import { Ago } from '@/components/when';

export default async function PromptPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireAuth('ADMIN');
  const [{ key: raw }, sp] = await Promise.all([params, searchParams]);
  const key = decodeURIComponent(raw);
  const def = promptDef(key);
  if (!def) notFound();
  const [override, lastEval] = await Promise.all([
    prisma.promptOverride.findUnique({ where: { key } }),
    def.gated ? prisma.evalRun.findFirst({ orderBy: { createdAt: 'desc' } }) : Promise.resolve(null),
  ]);
  const by = override?.updatedById ? await prisma.user.findUnique({ where: { id: override.updatedById }, select: { name: true, email: true } }) : null;
  const current = override?.template ?? def.template;
  return (
    <>
      <PageHeader title={def.label} subtitle={def.description} icon={MessageSquareText} crumbs={[{ label: 'Prompts', href: '/admin/prompts' }, { label: def.label }]}>
        {override ? <Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">customized</Badge> : <Badge cls="bg-muted text-muted-foreground">code default</Badge>}
      </PageHeader>

      {sp.saved && (
        <Toast action={sp.saved === 'eval' ? <Link className="text-xs font-semibold underline" href="/admin/eval">See result</Link> : undefined}>
          {sp.saved === 'eval' ? 'Saved. The evaluation is checking the change; both release gates must pass.' : sp.saved === 'reset' ? 'Back to the code default.' : 'Saved. The agents use it within a minute.'}
        </Toast>
      )}
      {sp.error && <Toast variant="error">{sp.error}</Toast>}

      {def.gated && (
        <div className="mb-4 flex flex-wrap items-start gap-2 rounded-lg bg-sky-500/10 p-3 text-sm">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span className="min-w-0 flex-1">This prompt decides the labels every item gets. Saving or resetting it runs the evaluation; if a release gate fails, reset it. The labels only suggest: the code still decides where an item goes.
            {lastEval && <> Last run <Ago date={lastEval.createdAt} />: <Link className="underline" href={`/admin/eval?run=${lastEval.id}`}>{lastEval.gatesPassed ? 'gates pass' : 'gates fail'}</Link>.</>}
          </span>
        </div>
      )}

      <form action={savePrompt} className="panel p-4">
        <input type="hidden" name="key" value={def.key} />
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{override ? `Changed ${timeAgo(override.updatedAt)}${by ? ` by ${by.name ?? by.email}` : ''}` : 'Using the code default.'}</span>
          {def.placeholders.length > 0 && <span>Keep {def.placeholders.map((p) => <code key={p} className="mx-0.5 rounded bg-muted px-1">{p}</code>)}: filled in at run time.</span>}
        </div>
        <textarea name="template" defaultValue={current} rows={Math.min(28, Math.max(6, current.split('\n').length + Math.ceil(current.length / 140)))} spellCheck={false} aria-label="Prompt" className="input block w-full resize-y font-mono text-xs leading-relaxed" />
        {def.fixed && (
          <details className="mt-3 text-sm">
            <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground"><Lock className="h-3.5 w-3.5" />Always added by the code (not editable)</summary>
            <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 font-mono text-xs">{def.fixed}</pre>
            <p className="mt-1 text-xs text-muted-foreground">The citation rule and the reply format the pipeline reads. Keeping them in code means an edit here cannot break links or parsing.</p>
          </details>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn btn-primary">Save</button>
          {override && <button className="btn" formAction={resetPrompt}><RotateCcw className="h-4 w-4" />Reset to code default</button>}
        </div>
      </form>

      {override && (
        <details className="panel mt-4 p-4 text-sm">
          <summary className="disclosure font-medium">Code default</summary>
          <pre className="mt-2 max-h-[32rem] overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">{def.template}</pre>
        </details>
      )}
    </>
  );
}
