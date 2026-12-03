import Link from 'next/link';
import { ShieldCheck, Plus } from 'lucide-react';
import { retractSafetyEntry } from '@/clinical/patient-actions';
import { PORTAL_SOURCE } from '@/clinical/patients';
import { REPRO_STATUS, SCREENING, TERIFLUNOMIDE, VACCINES, safetyValue } from '@/clinical/safety';

type Obs = { id: string; code: string; valueText: string | null; valueNum: number | null; observedAt: Date; source: string };

/**
 * Screening and prevention (rules R9–R12): the latest pre-treatment screening result per test,
 * vaccinations, reproductive status and teriflunomide levels. Each row is anchored (#e-<id>) so
 * flags and briefs can link to it; entries made in the Portal can be retracted with a reason.
 */
export function SafetyPanel({ patientId, observations, showRepro, showLevels, canRecord }: { patientId: string; observations: Obs[]; showRepro: boolean; showLevels: boolean; canRecord: boolean }) {
  const latest = (code: string) => observations.filter((o) => o.code === code).at(-1);
  const levels = observations.filter((o) => o.code === TERIFLUNOMIDE).slice(-3);
  const repro = latest(REPRO_STATUS);
  const row = (label: string, o: Obs | undefined, emptyText = 'not recorded') => {
    const v = o ? safetyValue(o.code, o.valueText, o.valueNum) : null;
    const alert = o && (o.valueText === 'positive' || o.valueText === 'indeterminate');
    return (
      <tr key={label + (o?.id ?? '')} id={o ? `e-${o.id}` : undefined} className="scroll-mt-24 border-b border-border/60 align-top last:border-0 target:bg-primary/10">
        <td className="py-1.5 pr-2">{label}</td>
        <td className={`py-1.5 pr-2 text-right font-medium ${!o ? 'font-normal text-muted-foreground italic' : alert ? 'text-red-600' : ''}`}>{v ?? emptyText}{o?.code === TERIFLUNOMIDE ? ' mg/L' : ''}</td>
        <td className="py-1.5 text-right text-xs text-muted-foreground tabular-nums">
          {o?.observedAt.toISOString().slice(0, 10)}
          {o && o.source === PORTAL_SOURCE && canRecord && (
            <details className="mt-0.5 text-left">
              <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">Retract</summary>
              <form action={retractSafetyEntry} className="mt-1 flex gap-1">
                <input type="hidden" name="observationId" value={o.id} />
                <input name="reason" required minLength={3} maxLength={300} placeholder="Reason" className="input h-7 w-28 text-xs" aria-label="Reason for retraction" />
                <button className="btn h-7 px-2 text-xs">Retract</button>
              </form>
            </details>
          )}
        </td>
      </tr>
    );
  };
  return (
    <section id="safety" className="panel scroll-mt-24 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />Screening and prevention</h2>
        {canRecord && <Link href={`/patients/${patientId}/safety`} className="btn btn-ghost h-7 px-2 text-xs"><Plus className="h-3.5 w-3.5" />Record</Link>}
      </div>
      <div className="label mb-1">Before advanced therapy</div>
      <table className="mb-3 w-full text-sm"><tbody>{Object.entries(SCREENING).map(([code, label]) => row(label.replace(/ \(.*\)$/, '').replace('Hepatitis B surface antigen', 'HBsAg').replace('Hepatitis B core antibody', 'Anti-HBc').replace('Hepatitis C antibody', 'Anti-HCV'), latest(code)))}</tbody></table>
      <div className="label mb-1">Vaccinations</div>
      <table className="w-full text-sm"><tbody>{Object.entries(VACCINES).map(([code, label]) => row(label.replace(' vaccination', ''), latest(code)))}</tbody></table>
      {(showRepro || repro) && (<><div className="label mt-3 mb-1">Pregnancy</div><table className="w-full text-sm"><tbody>{row('Reproductive status', repro)}</tbody></table></>)}
      {(showLevels || levels.length > 0) && (<><div className="label mt-3 mb-1">Leflunomide elimination</div><table className="w-full text-sm"><tbody>{levels.length ? levels.map((l) => row('Teriflunomide', l)) : row('Teriflunomide', undefined)}</tbody></table></>)}
    </section>
  );
}
