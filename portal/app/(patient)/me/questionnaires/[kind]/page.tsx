import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/require-auth';
import { Breadcrumbs } from '@/components/ui';
import { Toast } from '@/components/toast';
import { QuestionnaireForm } from '@/components/clinical/questionnaire-form';
import { submitQuestionnaire } from '@/clinical/actions';
import { QUESTIONNAIRES, SCALE4_LABELS, type QuestionnaireKind } from '@/clinical/portal/questionnaires';
import { t, type Locale } from '@/clinical/portal/i18n';

export default async function Questionnaire({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<{ error?: string }> }) {
  const [user, { kind }, sp] = await Promise.all([requireAuth('PATIENT'), params, searchParams]);
  const L = (user.locale === 'sv' ? 'sv' : 'en') as Locale;
  const q = QUESTIONNAIRES[kind as QuestionnaireKind];
  if (!q) notFound();
  return (
    <div className="mx-auto max-w-2xl">
      {sp.error && <Toast variant="error">{sp.error}</Toast>}
      <Breadcrumbs crumbs={[{ label: t(L, 'questionnaires'), href: '/me/questionnaires' }, { label: L === 'sv' ? q.sv : q.title }]} />
      <h1 className="text-2xl font-semibold tracking-tight">{L === 'sv' ? q.sv : q.title}</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">{q.intro}</p>
      <QuestionnaireForm kind={kind} items={q.items} scale={SCALE4_LABELS[L]} locale={L} action={submitQuestionnaire}
        labels={{ submit: t(L, 'submit'), note: t(L, 'note'), none: t(L, 'none'), worst: t(L, 'worst'), yes: t(L, 'yes'), no: t(L, 'no') }} />
    </div>
  );
}
