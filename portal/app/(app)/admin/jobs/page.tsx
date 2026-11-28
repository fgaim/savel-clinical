import { revalidatePath } from 'next/cache';
import { Activity, Play } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { enqueueEvalRun, enqueueRulesEvaluation, getQueue, QUEUE_NAMES } from '@/lib/queue';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';

export default async function AdminJobsPage() {
  await requireAuth('ADMIN');

  const queues = await Promise.all(
    Object.entries(QUEUE_NAMES).map(async ([label, name]) => {
      try {
        const q = getQueue(name);
        const counts = await q.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
        return { label, name, counts, error: null as string | null };
      } catch (e) {
        return { label, name, counts: null, error: (e as Error).message };
      }
    }),
  );

  async function triggerRules() {
    'use server';
    const admin = await requireAuth('ADMIN');
    await enqueueRulesEvaluation();
    await audit(admin.id, 'jobs.enqueue_rules', 'cohort:all');
    revalidatePath('/admin/jobs');
  }

  async function triggerEval() {
    'use server';
    const admin = await requireAuth('ADMIN');
    await enqueueEvalRun('full');
    await audit(admin.id, 'jobs.enqueue_eval', 'cohort:200');
    revalidatePath('/admin/jobs');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Background Jobs' }]}
        title="Background Jobs (BullMQ)"
        subtitle="Monitor worker queues and trigger batch rules re-evaluation or evaluation runs."
      >
        <form action={triggerRules}><button type="submit" className="btn"><Play className="h-4 w-4" />Re-evaluate All Rules</button></form>
        <form action={triggerEval}><button type="submit" className="btn btn-primary"><Play className="h-4 w-4" />Enqueue Eval Run</button></form>
      </PageHeader>

      <SectionPanel icon={Activity} title="Registered Queues">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Queue</th>
                <th className="py-2 pr-4">Waiting</th>
                <th className="py-2 pr-4">Active</th>
                <th className="py-2 pr-4">Completed</th>
                <th className="py-2 pr-4">Failed</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-xs">
              {queues.map((q) => (
                <tr key={q.name}>
                  <td className="py-3 pr-4 font-semibold">{q.name}</td>
                  <td className="py-3 pr-4">{q.counts?.waiting ?? '—'}</td>
                  <td className="py-3 pr-4">{q.counts?.active ?? '—'}</td>
                  <td className="py-3 pr-4">{q.counts?.completed ?? '—'}</td>
                  <td className="py-3 pr-4">{q.counts?.failed ?? '—'}</td>
                  <td className="py-3">
                    {q.error
                      ? <Badge cls="bg-red-500/15 text-red-700">{q.error.slice(0, 40)}</Badge>
                      : <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">connected</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
