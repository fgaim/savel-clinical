import Link from 'next/link';
import { MessageSquareText } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { PROMPTS } from '@/lib/prompts';
// The clinical layer registers its prompts on import; the platform registry stays generic.
import '@/clinical/prompts';
import { Badge, PageHeader, timeAgo } from '@/components/ui';

export default async function Prompts() {
  await requireAuth('ADMIN');
  // Groups in the order prompts were registered, so every registered prompt shows.
  const groups = [...new Set(PROMPTS.map((p) => p.group))];
  const overrides = new Map((await prisma.promptOverride.findMany()).map((o) => [o.key, o]));
  return (
    <>
      <PageHeader title="Prompts" subtitle="What the agents are asked to do. Change a prompt here and it takes effect within a minute, with no release. The code default stays one click away." icon={MessageSquareText} />
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g}>
            <h2 className="label mb-2">{g}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {PROMPTS.filter((p) => p.group === g).map((p) => {
                const o = overrides.get(p.key);
                return (
                  <Link key={p.key} href={`/admin/prompts/${encodeURIComponent(p.key)}`} className="panel block p-4 transition-colors hover:border-primary/40">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{p.label}</span>
                      {o ? <Badge cls="bg-amber-500/15 text-amber-700 dark:text-amber-300">customized</Badge> : <Badge cls="bg-muted text-muted-foreground">default</Badge>}
                      {p.gated && <Badge cls="bg-sky-500/15 text-sky-700 dark:text-sky-300">evaluated</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
                    <p className="mt-2 text-xs text-muted-foreground"><code>{p.key}</code>{o ? ` · changed ${timeAgo(o.updatedAt)}` : ''}</p>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
