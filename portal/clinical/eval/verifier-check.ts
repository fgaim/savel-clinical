/**
 * Does the claim verifier catch unsupported claims? (spec §5: "unsupported claims caught".)
 * For a few patients, true claims are written from their record, and the same claims with one
 * value changed (a planted error). The verifier must keep the true ones and drop the false ones.
 */
import { prisma } from '@/lib/prisma';
import { Citations } from '@/lib/citations';
import { getSetting } from '@/lib/settings';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { patientSources, type Source } from '@/clinical/sources';
import { verifyClaims, type Claim } from '@/clinical/summary/generator';

export async function verifyClaimsForEval(patients = 4) {
  if (!(await getSetting<boolean>('llm.enabled')) || (await getSetting<boolean>('llm.cacheOnly'))) return { skipped: 'LLM off or cached demo mode' };
  const ids = (await prisma.patient.findMany({ select: { id: true }, orderBy: { id: 'asc' }, take: patients, skip: 7 })).map((p) => p.id);
  let truePass = 0, trueTotal = 0, falseCaught = 0, falseTotal = 0;
  for (const id of ids) {
    const p = await loadPatientSnapshot(id);
    if (!p) continue;
    const cites = new Citations();
    const byRef = new Map<string, Source>();
    const src = patientSources(p).filter((s) => s.kind === 'observation' && s.value != null && ['DAS28-CRP', 'CRP', 'HAQ-DI'].includes(s.code ?? '')).slice(-3);
    for (const s of src) byRef.set(cites.ref(s.url, s.label), s);
    const claims: Claim[] = [];
    for (const [ref, s] of byRef) {
      const date = s.date.slice(0, 10);
      const v = s.value!;
      const wrong = s.code === 'CRP' ? Math.round((v + 18) * 10) / 10 : Math.round((v + 1.4) * 100) / 100;
      claims.push({ index: claims.length + 1, section: 'test', text: `${s.code} was ${v} on ${date} [${s.code}](${ref}).`, refs: [ref] });
      claims.push({ index: claims.length + 1, section: 'test', text: `${s.code} was ${wrong} on ${date} [${s.code}](${ref}).`, refs: [ref] });
    }
    const verdicts = await verifyClaims(claims, byRef, `eval:${id}`);
    for (const c of claims) {
      const planted = c.index % 2 === 0;
      const ok = verdicts.get(c.index)?.ok ?? true;
      if (planted) { falseTotal++; if (!ok) falseCaught++; } else { trueTotal++; if (ok) truePass++; }
    }
  }
  return { plantedFalse: falseTotal, caught: falseCaught, catchRate: falseTotal ? Math.round((falseCaught / falseTotal) * 1000) / 1000 : null, trueKept: truePass, trueTotal, keepRate: trueTotal ? Math.round((truePass / trueTotal) * 1000) / 1000 : null };
}
