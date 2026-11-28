import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Activity, AlertTriangle, FileText, FlaskConical, MessageSquareText, Pill, TestTube2 } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Badge, PageHeader, SectionPanel, SeverityBadge } from '@/components/ui';
import { TimelineChart } from '@/components/timeline-chart';

export default async function PatientTimelinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const patient = await prisma.patient.findUnique({
    where: { id },
    include: {
      observations: { orderBy: { observedAt: 'asc' } },
      medications: { orderBy: { startDate: 'asc' } },
      notes: {
        orderBy: { authoredAt: 'desc' },
        include: { extractedFacts: { orderBy: { confidence: 'desc' } } },
      },
      flags: { orderBy: [{ severity: 'desc' }, { evaluatedAt: 'desc' }] },
      riskPredictions: { orderBy: { computedAt: 'desc' }, take: 1 },
    },
  });
  if (!patient) notFound();

  const dasPoints = patient.observations
    .filter((o) => o.code === 'DAS28-CRP' && o.valueNum !== null)
    .map((o) => ({ id: o.id, date: o.observedAt.toISOString(), das28: o.valueNum! }));

  const safetyLabs = patient.observations
    .filter((o) => o.category === 'safety_lab')
    .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())
    .slice(0, 12);

  const conflicts = patient.notes.flatMap((n) => n.extractedFacts.filter((f) => f.conflictStatus === 'CONFLICT'));
  const risk = patient.riskPredictions[0];

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Patients', href: '/patients' }, { label: patient.syntheticId }]}
        title={`${patient.givenName} ${patient.familyName}`}
        subtitle={
          <span>
            <span className="font-mono">{patient.syntheticId}</span> · {patient.sex} · Born {patient.birthDate.toISOString().slice(0, 10)} · {patient.region} · Diagnosed {patient.diagnosisDate.toISOString().slice(0, 10)}
          </span>
        }
      >
        <Link href={`/patients/${patient.id}/summary`} className="btn btn-primary">
          <FileText className="h-4 w-4" />
          Pre-Visit Summary
        </Link>
        <Link href={`/qa?patientId=${patient.id}`} className="btn">
          <MessageSquareText className="h-4 w-4" />
          Evidence Q&A
        </Link>
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        {patient.rfPositive && <Badge cls="bg-secondary text-secondary-foreground">RF Positive</Badge>}
        {patient.acpaPositive && <Badge cls="bg-secondary text-secondary-foreground">ACPA Positive</Badge>}
        {patient.comorbidities.map((c) => (
          <Badge key={c} cls="bg-muted text-muted-foreground">{c.replaceAll('_', ' ')}</Badge>
        ))}
        {conflicts.length > 0 && (
          <Badge cls="bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
            {conflicts.length} Note vs. Structured Data Conflict{conflicts.length > 1 ? 's' : ''}
          </Badge>
        )}
      </div>

      {/* Active Flags */}
      <SectionPanel icon={AlertTriangle} title="Deterministic Monitoring Flags" text="Computed strictly from structured timeline values and versioned rules (no LLM in decision path).">
        <div className="space-y-2.5">
          {patient.flags.map((f) => (
            <div key={f.id} id={`flag-${f.ruleId}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/25 p-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={f.severity} compact />
                  <span className="font-mono text-xs text-muted-foreground">{f.ruleId} v{f.ruleVersion}</span>
                  <Link href={`/flags/${f.id}`} className="font-medium hover:text-primary hover:underline">{f.title}</Link>
                  <Badge cls="bg-muted text-muted-foreground">{f.status.toLowerCase()}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{f.promptForReview}</p>
                <div className="text-[11px] text-muted-foreground">
                  Citation: <span className="font-medium text-foreground">{f.citationKey}</span> · Status: <em>draft, requires clinical validation</em>
                </div>
              </div>
              <Link href={`/flags/${f.id}`} className="btn px-2.5 py-1 text-xs">Inspect & Review</Link>
            </div>
          ))}
        </div>
      </SectionPanel>

      {/* Longitudinal Disease Activity & Medications */}
      <SectionPanel icon={Activity} title="Longitudinal Disease Activity & Medication Timeline" text="DAS28-CRP trajectory overlaid with csDMARD, bDMARD, tsDMARD, and glucocorticoid exposure.">
        <TimelineChart
          points={dasPoints}
          medications={patient.medications.map((m) => ({
            id: m.id,
            drugName: m.drugName,
            drugClass: m.drugClass,
            doseLabel: `${m.dose} ${m.doseUnit} (${m.frequency})`,
            status: m.status,
            startDate: m.startDate.toISOString(),
            endDate: m.endDate?.toISOString() ?? null,
          }))}
        />
      </SectionPanel>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Safety Labs */}
        <SectionPanel icon={TestTube2} title="Recent Safety Monitoring Labs" text="Structured lab exports (CBC, ALT, Creatinine).">
          {safetyLabs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No safety labs recorded.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2">Date</th>
                  <th className="py-2">Test</th>
                  <th className="py-2">Value</th>
                  <th className="py-2">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {safetyLabs.map((l) => (
                  <tr key={l.id} id={`obs-${l.id}`}>
                    <td className="py-2 font-mono">{l.observedAt.toISOString().slice(0, 10)}</td>
                    <td className="py-2 font-medium">{l.code}</td>
                    <td className="py-2 font-mono">{l.valueNum} {l.unit}</td>
                    <td className="py-2 text-muted-foreground">{l.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionPanel>

        {/* Experimental Risk Model */}
        <SectionPanel icon={FlaskConical} title="Post-Taper Flare Risk (Experimental)" text="Experimental — trained on synthetic data — not clinically valid.">
          {risk ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                {risk.disclaimer}
              </div>
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-semibold tabular-nums">{Math.round(risk.flareRisk12m * 100)}%</span>
                <span className="text-xs text-muted-foreground">estimated 12m post-taper flare risk ({risk.riskBand} band · {risk.modelVersion})</span>
              </div>
              <div className="space-y-1">
                <div className="label">Top Feature Attributions</div>
                {((risk.topContributors as { feature: string; value: number; contribution: number }[]) ?? []).map((c) => (
                  <div key={c.feature} className="flex items-center justify-between text-xs">
                    <span className="font-mono text-muted-foreground">{c.feature} ({c.value})</span>
                    <span className={c.contribution >= 0 ? 'font-mono text-amber-700 dark:text-amber-300' : 'font-mono text-emerald-700 dark:text-emerald-300'}>
                      {c.contribution >= 0 ? '+' : ''}{c.contribution.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No risk prediction computed yet.</p>
          )}
        </SectionPanel>
      </div>

      {/* Clinical Notes & Extracted Facts */}
      <SectionPanel icon={Pill} title="Clinical Notes & Extracted Facts" text="Unstructured outpatient notes with source-linked extracted facts and conflict flags (never overwrites structured data).">
        <div className="space-y-4">
          {patient.notes.map((n) => (
            <div key={n.id} id={`note-${n.id}`} className="rounded-lg border border-border p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  <strong className="text-foreground">{n.authoredAt.toISOString().slice(0, 10)}</strong> · {n.authorRole} · lang: {n.language.toUpperCase()}
                </span>
                <span className="font-mono">{n.id}</span>
              </div>
              <p className="rounded bg-muted/40 p-3 text-sm leading-relaxed">{n.rawText}</p>
              {n.extractedFacts.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <div className="label">Extracted Facts</div>
                  <div className="flex flex-wrap gap-2">
                    {n.extractedFacts.map((ef) => (
                      <div
                        key={ef.id}
                        className={`rounded-md border px-2.5 py-1.5 text-xs ${
                          ef.conflictStatus === 'CONFLICT'
                            ? 'border-red-500/40 bg-red-500/10 text-red-900 dark:text-red-200'
                            : 'border-border bg-card'
                        }`}
                      >
                        <div className="font-medium">
                          {ef.field}: <span className="font-mono">{ef.value}</span>{' '}
                          <span className="text-[10px] text-muted-foreground">({Math.round(ef.confidence * 100)}%)</span>
                        </div>
                        <div className="text-[11px] italic text-muted-foreground">&ldquo;{ef.sourceQuote}&rdquo;</div>
                        {ef.conflictStatus === 'CONFLICT' && ef.conflictDetail && (
                          <div className="mt-1 text-[11px] font-semibold">CONFLICT: {ef.conflictDetail}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </SectionPanel>
    </div>
  );
}
