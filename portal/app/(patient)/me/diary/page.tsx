import { NotebookPen } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { QuestionnaireForm } from '@/components/clinical/questionnaire-form';
import { submitQuestionnaire } from '@/clinical/actions';
import { QUESTIONNAIRES, SCALE4_LABELS } from '@/clinical/portal/questionnaires';
import { t, fmtDate, type Locale } from '@/clinical/portal/i18n';

export const metadata = { title: 'Symptom diary' };

export default async function Diary() {
  const user = await requireAuth('PATIENT');
  const L = (user.locale === 'sv' ? 'sv' : 'en') as Locale;
  const q = QUESTIONNAIRES.flare_diary;
  const entries = user.patientId ? await prisma.questionnaireResponse.findMany({ where: { patientId: user.patientId, kind: 'flare_diary' }, orderBy: { submittedAt: 'desc' }, take: 10 }) : [];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><NotebookPen className="h-6 w-6 text-primary" />{L === 'sv' ? q.sv : q.title}</h1>
        <p className="mt-1 mb-5 text-sm text-muted-foreground">{q.intro}</p>
        <QuestionnaireForm kind="flare_diary" items={q.items} scale={SCALE4_LABELS[L]} locale={L} action={submitQuestionnaire}
          labels={{ submit: t(L, 'submit'), note: t(L, 'note'), none: t(L, 'none'), worst: t(L, 'worst'), yes: t(L, 'yes'), no: t(L, 'no') }} />
      </div>
      <aside className="panel h-fit p-5">
        <h2 className="font-semibold">{t(L, 'recent')}</h2>
        {entries.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{t(L, 'never')}</p> : (
          <ul className="mt-3 space-y-2 text-sm">{entries.map((e) => { const s = e.scores as { flare?: boolean; stiffness_min?: number; pain?: number }; return <li key={e.id} className="rounded-lg bg-muted/40 p-2.5"><div className="font-medium">{fmtDate(e.submittedAt, L)}{s.flare ? <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300">flare</span> : null}</div><div className="text-xs text-muted-foreground">{s.stiffness_min} min · {s.pain}/100</div></li>; })}</ul>
        )}
      </aside>
    </div>
  );
}
