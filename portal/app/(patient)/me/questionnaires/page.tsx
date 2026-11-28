import Link from 'next/link';
import { ClipboardList, ArrowRight } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { QUESTIONNAIRES, type QuestionnaireKind } from '@/clinical/portal/questionnaires';
import { t, fmtDate, type Locale } from '@/clinical/portal/i18n';

export const metadata = { title: 'Questionnaires' };

export default async function Questionnaires() {
  const user = await requireAuth('PATIENT');
  const L = (user.locale === 'sv' ? 'sv' : 'en') as Locale;
  const last = user.patientId ? await prisma.questionnaireResponse.groupBy({ by: ['kind'], where: { patientId: user.patientId }, _max: { submittedAt: true } }) : [];
  const kinds = (Object.keys(QUESTIONNAIRES) as QuestionnaireKind[]).filter((k) => k !== 'flare_diary');
  return (
    <>
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><ClipboardList className="h-6 w-6 text-primary" />{t(L, 'questionnaires')}</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">{t(L, 'tellUsText')}</p>
      <div className="grid gap-3 md:grid-cols-3">
        {kinds.map((k) => {
          const q = QUESTIONNAIRES[k];
          const at = last.find((l) => l.kind === k)?._max.submittedAt;
          return (
            <Link key={k} href={`/me/questionnaires/${k}`} className="panel group flex flex-col p-5 transition-colors hover:border-primary/40">
              <span className="font-semibold">{L === 'sv' ? q.sv : q.title}</span>
              <span className="mt-1 text-xs text-muted-foreground">{t(L, 'minutes', { n: q.minutes })} · {at ? t(L, 'lastDone', { date: fmtDate(at, L) }) : t(L, 'never')}</span>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">{t(L, 'start')}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
