/**
 * Clinical note writer for the synthetic cohort (spec §4.1: free-text notes generated from the
 * structured truth, realistic style, abbreviations, missing details and occasional contradictions;
 * English first, Swedish as an option). Every fact a note states is recorded as ground truth, and a
 * deliberate contradiction is recorded with the value the structured record holds.
 */
import type { GroundTruthNoteFact } from '@/clinical/types';

export type NoteVisit = {
  noteId: string;
  date: Date;
  kind: 'outpatient_rheumatology' | 'nurse_followup' | 'telephone';
  authorShort: string;
  lang: 'en' | 'sv';
  tjc: number | null;
  sjc: number | null;
  crp: number | null;
  esr: number | null;
  das28: number | null;
  cdai: number | null;
  haq: number | null;
  painVas: number | null;
  stiffnessMin: number;
  /** Current regimen as the record holds it. */
  meds: { drug: string; dose: number; unit: string; freq: string; tapered: boolean }[];
  /** What changed at this visit, in words, with the fact to record. */
  change: { kind: 'start' | 'increase' | 'add' | 'switch' | 'taper' | 'stop' | 're_escalate' | 'gc_bridge' | 'gc_stop' | 'gc_taper' | 'none'; drug?: string; detail?: string } | null;
  plan: 'continue' | 'escalate' | 'taper' | 'reassess' | 'taper_review_declined';
  adverseEvent: string | null;
  labsNote: string | null;
  nextVisitWeeks: number;
};

type Rng = () => number;

const ABBR: Record<string, string> = {
  methotrexate: 'MTX', sulfasalazine: 'SSZ', hydroxychloroquine: 'HCQ', leflunomide: 'LEF', adalimumab: 'ADA', etanercept: 'ETN',
  certolizumab: 'CZP', tocilizumab: 'TCZ', abatacept: 'ABA', rituximab: 'RTX', tofacitinib: 'tofa', baricitinib: 'bari', upadacitinib: 'upa', prednisolone: 'pred',
};

const SV_FREQ: Record<string, string> = { weekly: '/v', 'every 2 weeks': ' varannan vecka', 'every 3 weeks': ' var 3:e vecka', daily: '/d', 'twice daily': ' x2', 'every 6 months': ' var 6:e månad', 'every 4 weeks': ' var 4:e vecka' };

function pick<T>(rng: Rng, a: readonly T[]): T {
  return a[Math.floor(rng() * a.length)]!;
}

function medText(m: NoteVisit['meds'][number], lang: 'en' | 'sv', abbreviate: boolean): string {
  const name = abbreviate ? (ABBR[m.drug] ?? m.drug) : m.drug;
  const dose = Number.isInteger(m.dose) ? String(m.dose) : m.dose.toFixed(1).replace('.0', '');
  if (lang === 'sv') return `${name} ${dose} mg${SV_FREQ[m.freq] ?? ` ${m.freq}`}`;
  const f = m.freq === 'weekly' ? '/wk' : m.freq === 'daily' ? '/day' : m.freq === 'twice daily' ? ' BID' : ` ${m.freq}`;
  return `${name} ${dose} mg${f}`;
}

function stiffnessText(min: number, lang: 'en' | 'sv', rng: Rng): string {
  if (lang === 'sv') return min <= 5 ? 'ingen morgonstelhet' : `morgonstelhet ca ${min} min`;
  if (min <= 5) return pick(rng, ['no morning stiffness', 'no EMS']);
  return `morning stiffness ~${min} min`;
}

/** Writes one note. Returns the text and the facts it states (with conflicts marked). */
export function writeNote(v: NoteVisit, rng: Rng, opts: { omissionRate: number; conflictRate: number; abbreviationRate: number }): { text: string; facts: GroundTruthNoteFact[] } {
  const facts: GroundTruthNoteFact[] = [];
  const fact = (factType: GroundTruthNoteFact['factType'], field: string, value: string, conflict?: string) =>
    facts.push({ noteId: v.noteId, factType, field, value, isConflict: conflict !== undefined, ...(conflict !== undefined ? { recordValue: conflict } : {}) });
  const ab = rng() < opts.abbreviationRate;
  const omit = () => rng() < opts.omissionRate;
  const conflictHere = rng() < opts.conflictRate;
  const conflictTarget = conflictHere ? pick(rng, ['sjc', 'dose', 'steroid'] as const) : null;
  const sv = v.lang === 'sv';
  const date = v.date.toISOString().slice(0, 10);
  const parts: string[] = [];

  // Header
  if (v.kind === 'telephone') parts.push(sv ? `Telefonkontakt ${date}.` : pick(rng, [`Telephone follow-up ${date}.`, `Tel. f/u ${date}.`, `Phone review (${date}).`]));
  else if (v.kind === 'nurse_followup') parts.push(sv ? `Sjuksköterskebesök reumatologi ${date}.` : pick(rng, [`Nurse-led review ${date}.`, `RN follow-up ${date}.`, `Specialist nurse clinic, ${date}.`]));
  else parts.push(sv ? `Reumatologbesök ${date}.` : pick(rng, [`Rheumatology follow-up ${date}.`, `Rheum OPD ${date}.`, `Seen in rheumatology clinic ${date}.`, `RA review ${date}.`]));

  // Subjective
  const stiff = stiffnessText(v.stiffnessMin, v.lang, rng);
  fact('symptom', 'morning_stiffness_min', String(v.stiffnessMin));
  if (v.painVas !== null) {
    const p = Math.round(v.painVas);
    parts.push(sv ? `Pat. uppger ${stiff}, smärta VAS ${p}.` : pick(rng, [`Pt reports ${stiff}, pain VAS ${p}.`, `${stiff[0]!.toUpperCase()}${stiff.slice(1)}. Pain ${p}/100.`, `Reports ${stiff}; pain VAS ${p}.`]));
    fact('symptom', 'pain_vas', String(p));
  } else parts.push(sv ? `Pat. uppger ${stiff}.` : `Reports ${stiff}.`);

  // Exam
  if (v.kind !== 'telephone' && v.tjc !== null && v.sjc !== null) {
    if (!omit()) {
      const sjcStated = conflictTarget === 'sjc' ? Math.max(0, v.sjc + (v.sjc > 2 ? -2 : 2)) : v.sjc;
      parts.push(sv ? `Status: ${v.tjc} ömma och ${sjcStated} svullna leder (28).` : pick(rng, [`Exam: TJC28 ${v.tjc}, SJC28 ${sjcStated}.`, `${v.tjc} tender / ${sjcStated} swollen joints (28-joint count).`, `TJC ${v.tjc} SJC ${sjcStated}.`]));
      fact('joint_count', 'TJC28', String(v.tjc));
      fact('joint_count', 'SJC28', String(sjcStated), conflictTarget === 'sjc' ? String(v.sjc) : undefined);
    } else {
      parts.push(sv ? 'Ledstatus utan anmärkning enligt journalmall.' : pick(rng, ['Joint exam documented in template.', 'Joints examined, see structured form.']));
    }
  }

  // Labs and score
  if (v.crp !== null && !omit()) {
    parts.push(sv ? `CRP ${v.crp} mg/L${v.esr !== null ? `, SR ${v.esr}` : ''}.` : `CRP ${v.crp}${pick(rng, [' mg/L', ''])}${v.esr !== null && rng() < 0.5 ? `, ESR ${v.esr}` : ''}.`);
    fact('lab_value', 'CRP', String(v.crp));
  }
  if (v.das28 !== null && !omit()) {
    parts.push(sv ? `DAS28-CRP ${v.das28.toFixed(2)}.` : pick(rng, [`DAS28-CRP ${v.das28.toFixed(2)}.`, `DAS28 ${v.das28.toFixed(1)}.`, `DAS28-CRP = ${v.das28.toFixed(2)}.`]));
    fact('score', 'DAS28-CRP', v.das28.toFixed(2));
  }
  if (v.haq !== null && rng() < 0.4) {
    parts.push(sv ? `HAQ ${v.haq.toFixed(2)}.` : `HAQ ${v.haq.toFixed(2)}.`);
    fact('score', 'HAQ-DI', v.haq.toFixed(2));
  }
  if (v.labsNote) parts.push(v.labsNote);

  // Current meds
  const dmards = v.meds.filter((m) => m.drug !== 'prednisolone');
  const gc = v.meds.find((m) => m.drug === 'prednisolone');
  if (dmards.length && !omit()) {
    const shown = dmards.map((m, i) => {
      if (conflictTarget === 'dose' && i === 0 && m.drug === 'methotrexate') {
        const stated = { ...m, dose: m.dose >= 20 ? m.dose - 5 : m.dose + 5 };
        fact('medication', m.drug, `${stated.dose} mg`, `${m.dose} mg`);
        return medText(stated, v.lang, ab);
      }
      fact('medication', m.drug, `${m.dose} mg`);
      return medText(m, v.lang, ab);
    });
    parts.push(sv ? `Aktuell behandling: ${shown.join(' + ')}.` : pick(rng, [`Current meds: ${shown.join(' + ')}.`, `On ${shown.join(' + ')}.`, `Rx: ${shown.join(', ')}.`]));
  }
  if (gc) {
    if (conflictTarget === 'steroid') {
      parts.push(sv ? 'Ingen kortison.' : pick(rng, ['No steroids.', 'Off prednisolone.']));
      fact('medication', 'prednisolone', '0 mg', `${gc.dose} mg`);
    } else if (!omit()) {
      parts.push(sv ? `Prednisolon ${gc.dose} mg/d.` : `${ab ? 'Pred' : 'Prednisolone'} ${gc.dose} mg/day.`);
      fact('medication', 'prednisolone', `${gc.dose} mg`);
    }
  }
  if (v.adverseEvent) {
    parts.push(sv ? `Biverkan: ${v.adverseEvent}.` : `AE: ${v.adverseEvent}.`);
    fact('adverse_event', 'adverse_event', v.adverseEvent);
  }

  // Assessment and plan
  const c = v.change;
  const name = (d?: string) => (d ? (ab ? (ABBR[d] ?? d) : d) : '');
  const svDetail = (x?: string) => (x ?? '').replace('with folic acid', '+ folsyra').replace(/\bweekly\b/g, '/v').replace(/\bdaily\b/g, '/d').replace('every 2 weeks', 'varannan vecka').replace('every 3 weeks', 'var 3:e vecka').replace('every 4 weeks', 'var 4:e vecka').replace('every 6 months', 'var 6:e månad').replace('twice /d', 'x2').replace('(reduced for raised ALT)', '(minskad pga förhöjt ALAT)').replace('(triple therapy)', '(trippelterapi)').replace(' mg /', ' mg/');
  if (sv && c) c.detail = svDetail(c.detail);
  if (c && c.kind !== 'none') {
    const en: Record<string, string> = {
      start: `Start ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''}.`,
      increase: `Increase ${name(c.drug)} to ${c.detail}.`,
      add: `Add ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''}.`,
      switch: `Switch to ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''} due to insufficient response.`,
      taper: `Sustained remission; agreed to taper ${name(c.drug)} (${c.detail}).`,
      stop: `Stop ${name(c.drug)}${c.detail ? ` (${c.detail})` : ''}.`,
      re_escalate: `Flare after dose reduction; back to full-dose ${name(c.drug)}.`,
      gc_bridge: `Prednisolone ${c.detail} as bridge, taper over 3 months.`,
      gc_stop: 'Prednisolone stopped.',
      gc_taper: `Reduce prednisolone to ${c.detail}.`,
    };
    const svT: Record<string, string> = {
      start: `Insätter ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''}.`,
      increase: `Höjer ${name(c.drug)} till ${c.detail}.`,
      add: `Lägger till ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''}.`,
      switch: `Byter till ${name(c.drug)}${c.detail ? ` ${c.detail}` : ''} pga otillräcklig effekt.`,
      taper: `Stabil remission, nedtrappning av ${name(c.drug)} (${c.detail}).`,
      stop: `Sätter ut ${name(c.drug)}${c.detail ? ` (${c.detail})` : ''}.`,
      re_escalate: `Skov efter nedtrappning, åter full dos ${name(c.drug)}.`,
      gc_bridge: `Prednisolon ${c.detail} som brygga, trappas ut över 3 mån.`,
      gc_stop: 'Prednisolon utsatt.',
      gc_taper: `Minskar prednisolon till ${c.detail}.`,
    };
    parts.push(sv ? svT[c.kind]! : en[c.kind]!);
    fact('medication_change', c.kind, c.drug ?? 'prednisolone');
  }
  const planEn: Record<NoteVisit['plan'], string[]> = {
    continue: ['Plan: continue current treatment, routine labs.', 'Continue unchanged. Bloods as per protocol.', 'Plan: no change.'],
    escalate: ['Plan: treatment adjusted as above, review in 3 months.', 'Escalated as above; re-assess response.'],
    taper: ['Plan: monitor closely after dose reduction.', 'Review sooner if symptoms return.'],
    reassess: ['Not at target; pt prefers to wait, reassess next visit.', 'Activity persists, will reconsider treatment at next visit.', 'Discussed options, continue for now and reassess.'],
    taper_review_declined: ['Tapering discussed; pt prefers to continue full dose for now.', 'In remission, tapering considered and deferred.'],
  };
  const planSv: Record<NoteVisit['plan'], string> = {
    continue: 'Plan: oförändrad behandling, kontroll av labb enligt rutin.',
    escalate: 'Plan: justerad behandling enligt ovan, återbesök om 3 mån.',
    taper: 'Plan: tät uppföljning efter dosminskning.',
    reassess: 'Ej i mål, pat. vill avvakta, omvärdering vid nästa besök.',
    taper_review_declined: 'Nedtrappning diskuterad, pat. önskar fortsätta full dos tills vidare.',
  };
  parts.push(sv ? planSv[v.plan] : pick(rng, planEn[v.plan]));
  fact('plan', 'plan', v.plan);
  parts.push(sv ? `Återbesök om ${v.nextVisitWeeks} veckor. /${v.authorShort}` : `${pick(rng, ['F/u', 'Next review', 'Return'])} in ${v.nextVisitWeeks} wks. ${v.authorShort}`);

  return { text: parts.join(' ').replace(/\s+/g, ' ').trim(), facts };
}
