import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clapperboard, UserRound } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { PageHeader } from '@/components/ui';
import { JourneyPlayer } from '@/components/clinical/journey-player';
import { buildJourney, STORIES } from '@/clinical/journey';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `Journey replay · ${id}` };
}

export default async function JourneyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ rule?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams, requireAuth('NURSE')]);
  const j = await buildJourney(id);
  if (!j) notFound();
  const story = sp.rule ? STORIES[sp.rule] : undefined;
  return (
    <>
      <PageHeader crumbs={[{ label: 'Journey replay', href: '/journeys' }, { label: j.patient.syntheticId }]}
        title={story ? `${story.title} · ${j.patient.name}` : `${j.patient.name}: the past year`}
        subtitle={`${story ? `${story.text} ` : ''}${j.patient.age} y, ${j.patient.sex}. Press play, or step with the arrow keys. The record is synthetic; the rules are rule set ${j.ruleVersion}.`}
        icon={Clapperboard}>
        <Link href={`/patients/${j.patient.id}`} className="btn"><UserRound className="h-4 w-4" />Open patient</Link>
      </PageHeader>
      <JourneyPlayer journey={j} focusRule={sp.rule} />
    </>
  );
}
