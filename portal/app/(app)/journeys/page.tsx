import Link from 'next/link';
import { Clapperboard, Play } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader, Badge } from '@/components/ui';
import { journeyStories } from '@/clinical/journey';
import { RULE_SHORT } from '@/clinical/format';

export const metadata = { title: 'Journey replay' };

/** Curated journeys: one patient per rule, picked from the synthetic ground truth. */
export default async function JourneysPage() {
  await requireAuth('NURSE');
  const stories = await journeyStories();
  return (
    <>
      <PageHeader title="Journey replay" icon={Clapperboard}
        subtitle="Replay a patient’s past year week by week: data arrives, the rules re-run every night on what was known that day, and flags open before the visit. One story per rule, picked from the synthetic cohort. Read-only: nothing is written and no AI is called." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stories.map((s) => (
          <Link key={s.ruleId} href={`/journeys/${s.patientId}?rule=${s.ruleId}`} className="panel group flex flex-col gap-2 p-4 transition-colors hover:border-primary/40">
            <div className="flex items-center gap-2"><Badge cls="bg-primary/10 text-primary">{s.ruleId}</Badge><span className="text-xs text-muted-foreground">{RULE_SHORT[s.ruleId]}</span></div>
            <div className="font-semibold">{s.title}</div>
            <p className="flex-1 text-sm text-muted-foreground">{s.text}</p>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{s.name} · {s.syntheticId}</span>
              <span className="inline-flex items-center gap-1 font-medium text-primary group-hover:underline"><Play className="h-3.5 w-3.5" />Replay</span>
            </div>
          </Link>
        ))}
      </div>
      {!stories.length && <p className="text-sm text-muted-foreground">No stories in this cohort yet. Any patient can still be replayed from their page.</p>}
    </>
  );
}
