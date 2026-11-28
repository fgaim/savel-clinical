/**
 * Database synchronization helpers for Savel Clinical.
 * Loads a PatientTimelineSnapshot from Prisma, runs deterministic rules/extraction/risk,
 * and persists results cleanly with audit logging.
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { evaluatePatientRules } from '@/clinical/rules/engine';
import { detectFactConflicts, extractFactsDeterministic } from '@/clinical/extraction/extractor';
import { CLINICAL_KB_CORPUS } from '@/clinical/knowledge/corpus';
import { generateSyntheticCohort } from '@/clinical/synthetic/generator';
import { runRiskPipeline } from '@/clinical/risk/client';
import { runFullEvaluation } from '@/clinical/eval/harness';
import type { PatientTimelineSnapshot } from '@/clinical/types';
import type { Prisma } from '@/generated/prisma/client';

export async function loadPatientSnapshot(patientId: string): Promise<PatientTimelineSnapshot | null> {
  const p = await prisma.patient.findUnique({
    where: { id: patientId },
    include: {
      encounters: { orderBy: { occurredAt: 'asc' } },
      observations: { orderBy: { observedAt: 'asc' } },
      medications: { orderBy: { startDate: 'asc' } },
      notes: { orderBy: { authoredAt: 'asc' } },
    },
  });
  if (!p) return null;

  return {
    id: p.id,
    syntheticId: p.syntheticId,
    givenName: p.givenName,
    familyName: p.familyName,
    birthDate: p.birthDate.toISOString().slice(0, 10),
    sex: p.sex === 'male' ? 'male' : 'female',
    region: p.region,
    diagnosisDate: p.diagnosisDate.toISOString().slice(0, 10),
    rfPositive: p.rfPositive,
    acpaPositive: p.acpaPositive,
    comorbidities: p.comorbidities,
    scenarioTag: p.scenarioTag,
    encounters: p.encounters.map((e) => ({
      id: e.id,
      occurredAt: e.occurredAt.toISOString(),
      encounterType: e.encounterType,
      clinicianName: e.clinicianName,
      location: e.location,
      summary: e.summary ?? undefined,
    })),
    observations: p.observations.map((o) => ({
      id: o.id,
      encounterId: o.encounterId,
      observedAt: o.observedAt.toISOString(),
      category: o.category as 'disease_activity' | 'pro' | 'safety_lab',
      code: o.code,
      valueNum: o.valueNum,
      valueText: o.valueText,
      unit: o.unit,
      source: o.source,
      provenance: o.provenance,
    })),
    medications: p.medications.map((m) => ({
      id: m.id,
      drugName: m.drugName,
      drugClass: m.drugClass as 'csDMARD' | 'glucocorticoid' | 'bDMARD' | 'tsDMARD',
      dose: m.dose,
      doseUnit: m.doseUnit,
      frequency: m.frequency,
      route: m.route,
      startDate: m.startDate.toISOString(),
      endDate: m.endDate?.toISOString() ?? null,
      status: m.status as 'active' | 'tapered' | 'stopped',
      isFullDose: m.isFullDose,
      taperingReviewAt: m.taperingReviewAt?.toISOString() ?? null,
      changeReason: m.changeReason,
      source: m.source,
    })),
    notes: p.notes.map((n) => ({
      id: n.id,
      encounterId: n.encounterId,
      authoredAt: n.authoredAt.toISOString(),
      authorRole: n.authorRole,
      language: n.language === 'sv' ? 'sv' : 'en',
      rawText: n.rawText,
    })),
    groundTruth: p.groundTruth as unknown as PatientTimelineSnapshot['groundTruth'],
  };
}

export async function seedKnowledgeBase() {
  for (const doc of CLINICAL_KB_CORPUS) {
    const fullText = doc.chunks.map((c) => `${c.section}\n${c.text}`).join('\n\n');
    const saved = await prisma.kbDocument.upsert({
      where: { slug: doc.slug },
      update: {
        title: doc.title,
        sourceType: doc.sourceType,
        citation: doc.citation,
        url: doc.url,
        license: doc.license,
        reliabilityTier: doc.reliabilityTier,
        publishedAt: new Date(doc.publishedAt),
        text: fullText,
        status: 'READY',
      },
      create: {
        slug: doc.slug,
        title: doc.title,
        sourceType: doc.sourceType,
        citation: doc.citation,
        url: doc.url,
        license: doc.license,
        reliabilityTier: doc.reliabilityTier,
        publishedAt: new Date(doc.publishedAt),
        text: fullText,
        status: 'READY',
      },
    });
    const existingChunks = await prisma.kbChunk.count({ where: { documentId: saved.id } });
    if (existingChunks === 0) {
      await prisma.kbChunk.createMany({
        data: doc.chunks.map((c, idx) => ({
          documentId: saved.id,
          ordinal: idx + 1,
          section: c.section,
          page: c.page,
          text: c.text,
        })),
      });
    }
  }
}

export async function seedSyntheticCohortIfEmpty(count = 200) {
  const existing = await prisma.patient.count();
  if (existing >= count) return { seeded: false, count: existing };

  const cohort = generateSyntheticCohort(count, 20261128);
  const risk = await runRiskPipeline(cohort);
  const riskById = new Map(risk.predictions.map((r) => [r.patientId, r]));

  for (const p of cohort) {
    const exists = await prisma.patient.findUnique({ where: { syntheticId: p.syntheticId }, select: { id: true } });
    if (exists) continue;

    const flags = evaluatePatientRules(p);
    const extracted = p.notes.flatMap((n) => detectFactConflicts(extractFactsDeterministic(n), p));
    const pred = riskById.get(p.id);

    await prisma.patient.create({
      data: {
        id: p.id,
        syntheticId: p.syntheticId,
        givenName: p.givenName,
        familyName: p.familyName,
        birthDate: new Date(p.birthDate),
        sex: p.sex,
        region: p.region,
        diagnosisDate: new Date(p.diagnosisDate),
        rfPositive: p.rfPositive,
        acpaPositive: p.acpaPositive,
        comorbidities: p.comorbidities,
        scenarioTag: p.scenarioTag,
        syntheticSeed: 20261128,
        groundTruth: (p.groundTruth ?? {}) as unknown as Prisma.InputJsonValue,
        encounters: {
          create: p.encounters.map((e) => ({
            id: e.id,
            occurredAt: new Date(e.occurredAt),
            encounterType: e.encounterType,
            clinicianName: e.clinicianName,
            location: e.location,
            summary: e.summary ?? null,
          })),
        },
        observations: {
          create: p.observations.map((o) => ({
            id: o.id,
            encounterId: o.encounterId ?? null,
            observedAt: new Date(o.observedAt),
            category: o.category,
            code: o.code,
            valueNum: o.valueNum,
            valueText: o.valueText ?? null,
            unit: o.unit ?? null,
            source: o.source,
            provenance: o.provenance,
          })),
        },
        medications: {
          create: p.medications.map((m) => ({
            id: m.id,
            drugName: m.drugName,
            drugClass: m.drugClass,
            dose: m.dose,
            doseUnit: m.doseUnit,
            frequency: m.frequency,
            route: m.route,
            startDate: new Date(m.startDate),
            endDate: m.endDate ? new Date(m.endDate) : null,
            status: m.status,
            isFullDose: m.isFullDose,
            taperingReviewAt: m.taperingReviewAt ? new Date(m.taperingReviewAt) : null,
            changeReason: m.changeReason ?? null,
            source: m.source,
          })),
        },
        notes: {
          create: p.notes.map((n) => ({
            id: n.id,
            encounterId: n.encounterId ?? null,
            authoredAt: new Date(n.authoredAt),
            authorRole: n.authorRole,
            language: n.language,
            rawText: n.rawText,
            extractedAt: new Date(),
          })),
        },
        extractedFacts: {
          create: extracted.map((f) => ({
            noteId: f.noteId,
            factType: f.factType,
            field: f.field,
            value: f.value,
            unit: f.unit ?? null,
            sourceSpanStart: f.sourceSpanStart,
            sourceSpanEnd: f.sourceSpanEnd,
            sourceQuote: f.sourceQuote,
            confidence: f.confidence,
            conflictStatus: f.conflictStatus,
            conflictDetail: f.conflictDetail ?? null,
            extractorModel: 'deterministic-v1',
            promptVersion: '1.0.0',
          })),
        },
        flags: {
          create: flags.map((fl) => ({
            ruleId: fl.ruleId,
            ruleVersion: fl.ruleVersion,
            ruleName: fl.ruleName,
            ruleValidationStatus: fl.ruleValidationStatus,
            severity: fl.severity,
            title: fl.title,
            promptForReview: fl.promptForReview,
            citationKey: fl.citationKey,
            citationText: fl.citationText,
            triggeringEventIds: fl.triggeringEventIds,
            computedValues: fl.computedValues as unknown as Prisma.InputJsonValue,
          })),
        },
        ...(pred
          ? {
              riskPredictions: {
                create: {
                  modelVersion: pred.modelVersion,
                  flareRisk12m: pred.flareRisk12m,
                  riskBand: pred.riskBand,
                  topContributors: pred.topContributors as unknown as Prisma.InputJsonValue,
                  disclaimer: pred.disclaimer,
                },
              },
            }
          : {}),
      },
    });
  }

  const evalRes = await runFullEvaluation(cohort);
  await prisma.evalRun.create({
    data: {
      kind: 'full',
      model: 'deterministic-baseline',
      rulesVer: evalRes.rulesVer,
      passed: evalRes.passed,
      metrics: evalRes as unknown as Prisma.InputJsonValue,
      report: evalRes.report,
    },
  });

  await audit(null, 'cohort.seeded', `patients:${cohort.length}`, { seed: 20261128, evalPassed: evalRes.passed });
  return { seeded: true, count: cohort.length };
}
