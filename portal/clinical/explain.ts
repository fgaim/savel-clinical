/**
 * Plain-language flag explanations (spec §4.6.3): from the flag record (rule, version, triggering
 * data, computed values) and its guideline citation. The model explains; it never recomputes the
 * flag. A guardrail drops instruction-like sentences; without a model a deterministic explanation
 * is written from the same record.
 */
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { Citations } from '@/lib/citations';
import { writeText } from '@/lib/llm';
import { versionedPrompt } from '@/lib/prompts';
import { retrieve } from '@/lib/retrieval';
import { getSetting } from '@/lib/settings';
import { createLogger } from '@/lib/logger';
import '@/clinical/prompts';
import { loadPatientSnapshot } from '@/clinical/data/snapshot';
import { medicationSource, observationSource, type Source } from '@/clinical/sources';
import { isInstruction } from '@/clinical/summary/generator';

const log = createLogger('explain');

/** The guideline passage a flag cites: a knowledge-base document with that cite key, best passage for the rule. */
export async function guidelinePassage(citationKey: string, query: string) {
  const prefix = citationKey.split('-').slice(0, 2).join('-'); // EULAR-2022-REC3 → EULAR-2022
  const doc = await prisma.kbDocument.findFirst({ where: { OR: [{ citeKey: citationKey }, { citeKey: prefix }], status: 'READY' }, select: { id: true } });
  if (!doc) return null;
  const hits = (await retrieve(query, 12)).filter((h) => h.documentId === doc.id);
  // Prefer a passage with substance over the title-and-authors block that opens an abstract.
  return hits.find((h) => !/^#?\s*\S.{0,250}(et al|PMID)/s.test(h.text.slice(0, 300))) ?? hits[0] ?? null;
}

export async function explainFlag(flagId: string): Promise<{ model: string; chars: number }> {
  const flag = await prisma.clinicalFlag.findUniqueOrThrow({ where: { id: flagId } });
  const p = await loadPatientSnapshot(flag.patientId);
  if (!p) throw new Error('patient not found');
  const cites = new Citations();
  const sources: Source[] = [];
  for (const id of flag.triggeringEventIds) {
    const o = p.observations.find((x) => x.id === id);
    const m = p.medications.find((x) => x.id === id);
    if (o) sources.push(observationSource(p.id, o));
    if (m) sources.push(medicationSource(p.id, m));
  }
  const passage = await guidelinePassage(flag.citationKey, `${flag.ruleName} ${flag.citationText}`).catch(() => null);
  const lines = sources.map((s) => `${cites.ref(s.url, s.label)} · ${s.text}`);
  const guideRef = passage ? cites.ref(`/knowledge/${passage.documentId}#p-${passage.chunkId}`, passage.title) : cites.ref(`/rules#${flag.ruleId}`, flag.citationKey);
  lines.push(`${guideRef} · Guideline ${flag.citationKey}: ${passage ? passage.text.slice(0, 1200) : flag.citationText}`);

  let text = '';
  let model = 'deterministic-template';
  let version = 'template-v2';
  if ((await getSetting<boolean>('llm.enabled')) && !(await getSetting<boolean>('llm.cacheOnly'))) {
    try {
      const pr = await versionedPrompt('clinical.explanation');
      const body = `FLAG\nRule ${flag.ruleId} "${flag.ruleName}", version ${flag.ruleVersion} (${flag.ruleValidationStatus.replace(/_/g, ' ')}), severity ${flag.severity}.\nPrompt for review: ${flag.promptForReview}\nComputed values: ${JSON.stringify(flag.computedValues)}\n\nSOURCES\n${lines.join('\n')}`;
      const r = await writeText(pr.text, body, 'explanation', 'explanation', 1500, { meta: { promptKey: pr.key, promptVersion: pr.version, subjectRef: `flag:${flag.id}` } });
      text = r.text;
      model = r.model;
      version = pr.version;
    } catch (e) {
      log.warn({ flag: flagId, err: (e as Error).message }, 'explanation model unavailable; deterministic text');
    }
  }
  if (!text) {
    const data = sources.map((s) => `[${s.label}](${cites.ref(s.url, s.label)})`).join(', ');
    text = `This flag comes from rule ${flag.ruleId} (${flag.ruleName}, version ${flag.ruleVersion}). ${flag.promptForReview}${data ? ` It is based on ${data}.` : ''} The rule follows [${flag.citationKey}](${guideRef}): ${flag.citationText}`;
  }
  // Guardrail: drop any sentence phrased as a treatment instruction.
  const kept = text.split(/(?<=[.!?])\s+/).filter((s) => !isInstruction(s)).join(' ');
  const markdown = cites.resolve(kept).markdown;
  await prisma.clinicalFlag.update({ where: { id: flag.id }, data: { explanation: markdown, explanationModel: model, explanationPromptVer: version } });
  await audit(null, 'flag.explain', `flag:${flag.id}`, { model, promptVersion: version });
  return { model, chars: markdown.length };
}
