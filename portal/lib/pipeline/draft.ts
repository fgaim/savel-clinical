/**
 * Grounded drafting assistant: rebuttals, replies, articles and platform reports for one item.
 *
 * 1. Retrieve evidence passages from the knowledge base for the item and each of its claims.
 * 2. Draft with every passage (and the item itself) available only as a ref (R1, R2, ...).
 * 3. Verify: a second, cheap pass checks each factual sentence against the cited passages and
 *    reports the unsupported ones, which the Portal highlights for the reviewer.
 * 4. Resolve refs to real URLs (PDF passages link to their page).
 * Drafts are always reviewed and edited by a person before anything is used.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseJson, writeText } from '@/lib/llm';
import { Citations } from '@/lib/citations';
import { prompt } from '@/lib/prompts';
import { retrieve, passageUrl, type Passage } from '@/lib/retrieval';
import { PLATFORM_POLICY } from '@/lib/packets';
import { createLogger } from '@/lib/logger';
import { LANGUAGES, type Language, type Tone } from '@/lib/draft-options';
import type { DraftKind, Prisma } from '@/generated/prisma/client';

const log = createLogger('draft');
const MAX_PASSAGES = 10;

/** `text` is what the drafter saw for this ref (passage or accepted-source snippet), kept so an edited draft is re-checked against the same evidence. */
export type Evidence = { ref: string; documentId: string; title: string; citation: string | null; url: string | null; page: number | null; kind: string; text?: string };
type AcceptedWebEvidence = { kind: string; title: string; url: string; published?: string | null; snippet?: string };

/** Evidence for an item: passages for the item as a whole plus each extracted claim. */
export async function gatherEvidence(item: { title: string; oneLiner: string | null; claims: string[]; text: string }): Promise<Passage[]> {
  const queries = [[item.title, item.oneLiner, ...item.claims].filter(Boolean).join(' '), ...item.claims, item.text.slice(0, 600)];
  const seen = new Map<string, Passage>();
  for (const q of queries) {
    for (const p of await retrieve(q, 5)) if (!seen.has(p.chunkId)) seen.set(p.chunkId, p);
  }
  return [...seen.values()].sort((a, b) => b.rank - a.rank).slice(0, MAX_PASSAGES);
}

const Verdict = z.object({
  sentences: z.array(z.object({
    sentence: z.string(),
    factual: z.boolean(),
    refs: z.array(z.string()),
    supported: z.boolean(),
    note: z.string().max(300),
  })),
});

/** Check every factual sentence against the cited evidence. Never throws: a failed check is reported as unchecked. */
async function verify(draftWithRefs: string, evidenceBlock: string) {
  try {
    const { data } = await parseJson(await prompt('draft.verifier'), `EVIDENCE\n${evidenceBlock}\n\nDRAFT\n${draftWithRefs}`, Verdict, 'draft-verify', 'verifier', 16000);
    const factual = data.sentences.filter((s) => s.factual);
    const unsupported = factual.filter((s) => !s.supported).map((s) => ({ sentence: s.sentence, note: s.note }));
    return { checked: true, factual: factual.length, supported: factual.length - unsupported.length, unsupported };
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'verifier failed');
    return { checked: false, factual: 0, supported: 0, unsupported: [], error: (e as Error).message.slice(0, 200) };
  }
}


/** Kinds that only restate the item, so there is nothing to check against the knowledge base. */
const NO_EVIDENCE: DraftKind[] = ['PLATFORM_REPORT', 'TRANSLATION'];

export type DraftOptions = { userId?: string; tone?: Tone; instruction?: string; baseDraftId?: string; lang?: Language };

export async function createDraft(itemId: string, kind: DraftKind, opts: DraftOptions = {}): Promise<string> {
  const { userId, tone, baseDraftId } = opts;
  const instruction = opts.instruction?.trim().slice(0, 600) || undefined;
  const lang: Language = opts.lang ?? (kind === 'TRANSLATION' ? 'ti' : 'en');
  const it = await prisma.item.findUniqueOrThrow({
    where: { id: itemId },
    include: {
      source: { select: { name: true } },
      factChecks: { where: { status: 'ACCEPTED' }, orderBy: { reviewedAt: 'desc' }, take: 1 },
    },
  });
  const base = baseDraftId ? await prisma.draft.findFirst({ where: { id: baseDraftId, itemId }, select: { body: true } }) : null;
  const passages = NO_EVIDENCE.includes(kind) ? [] : await gatherEvidence(it);
  const acceptedFc = NO_EVIDENCE.includes(kind) ? null : it.factChecks[0] ?? null;
  const acceptedWeb = ((acceptedFc?.evidence as AcceptedWebEvidence[] | null) ?? []).filter((e) => e.kind === 'web' && e.url);

  const cites = new Citations();
  const itemRef = cites.ref(it.url, it.authorName ?? it.source?.name ?? it.platform);
  const evidence: Evidence[] = [
    ...passages.map((p) => {
      const label = `${p.citation ?? p.title}${p.page ? `, p. ${p.page}` : ''}`;
      const ref = cites.ref(passageUrl(p) ?? `/knowledge/${p.documentId}`, label);
      return { ref, documentId: p.documentId, title: p.title, citation: p.citation, url: passageUrl(p), page: p.page, kind: p.kind, text: p.text };
    }),
    ...acceptedWeb.map((w) => {
      const ref = cites.ref(w.url, w.title || 'verified source');
      return { ref, documentId: '', title: w.title || w.url, citation: w.title || null, url: w.url, page: null, kind: 'FACTCHECK_WEB', text: w.snippet ?? w.title };
    }),
  ];
  const evidenceBlock = [
    `[${itemRef}] ${kind === 'SHARE_POST' ? 'THE ITEM BEING SHARED' : 'THE ITEM BEING ANSWERED'} (${it.platform}${it.authorName ? `, ${it.authorName}` : ''}): ${it.title}\n${it.text.slice(0, 3000)}`,
    ...passages.map((p, i) => `[${evidence[i].ref}] ${p.kind} · ${p.citation ?? p.title}${p.page ? ` · p. ${p.page}` : ''}\n${p.text}`),
    ...acceptedWeb.map((w, i) => `[${evidence[passages.length + i].ref}] EDITOR-ACCEPTED FACT-CHECK SOURCE · ${w.title}${w.published ? ` (${w.published.slice(0, 10)})` : ''}\n${w.snippet ?? w.title}`),
    acceptedFc ? `EDITOR-ACCEPTED FACT-CHECK SUMMARY (${acceptedFc.verdict}): ${cites.toRefs(acceptedFc.summary)}\n${cites.toRefs(acceptedFc.reasoning)}` : '',
  ].filter(Boolean).join('\n\n');

  const pol = PLATFORM_POLICY[it.platform];
  const tosClause = kind === 'PLATFORM_REPORT' && pol && it.harm && it.harm !== 'NONE'
    ? `Hosting platform policy mapping: ${pol.policies[it.harm] ?? it.harm} (report endpoint: ${pol.reportAt})\n`
    : '';

  const system = await prompt('draft.system');
  const revise = [
    tone ? await prompt(`draft.tone.${tone}`) : '',
    instruction ? `Editor's instruction (follow it unless it asks you to drop citations or invent facts): ${instruction}` : '',
    base ? `PREVIOUS DRAFT, to revise rather than start over (keep what is right and its citations; where it breaks the rules above, for example by disputing a claim the evidence does not contradict, fix it):\n${cites.toRefs(base.body)}` : '',
  ].filter(Boolean).join('\n\n');
  const user = `${await prompt(`draft.kind.${kind}`, { language: LANGUAGES[lang] })}
${revise ? `\n${revise}\n` : ''}
Triage of the item: target=${it.target}, harm=${it.harm}, veracity=${it.veracity}
${tosClause}Claims to address: ${it.claims.join(' | ') || '(none extracted)'}
${it.reviewNote ? `Reviewer note: ${it.reviewNote}\n` : ''}${it.analystNote ? `Analyst note: ${it.analystNote}\n` : ''}
EVIDENCE
${evidenceBlock}`;

  const out = await writeText(system, user, `draft-${kind.toLowerCase()}`, 'writer');
  const report = NO_EVIDENCE.includes(kind) ? { checked: false, factual: 0, supported: 0, unsupported: [], skipped: kind === 'TRANSLATION' ? 'a translation restates the item' : 'platform reports quote the item' } : await verify(out.text, evidenceBlock);
  const body = cites.resolve(out.text).markdown;

  const draft = await prisma.draft.create({
    data: { itemId, kind, lang, tone, instruction, body, model: out.model, createdById: userId, evidence: evidence as unknown as Prisma.InputJsonValue, verifierReport: report as unknown as Prisma.InputJsonValue },
  });
  log.info({ itemId, kind, tone, lang, redraft: !!base, passages: passages.length, unsupported: report.unsupported.length }, 'draft created');
  return draft.id;
}

/**
 * Re-run the citation verifier after a person edits a draft's body, so stale badges never persist.
 * Runs in the draft-verify queue. It checks against the evidence the draft was written from
 * (knowledge-base passages and editor-accepted fact-check sources), not a fresh retrieval.
 * A result for text that has since been edited again is dropped: the newer edit's job reports.
 */
export async function reverifyDraft(draftId: string): Promise<void> {
  const d = await prisma.draft.findUnique({
    where: { id: draftId },
    include: { item: { include: { source: { select: { name: true } }, factChecks: { where: { status: 'ACCEPTED' }, orderBy: { reviewedAt: 'desc' }, take: 1 } } } },
  });
  if (!d || NO_EVIDENCE.includes(d.kind)) return;
  const stored = (d.evidence ?? []) as Evidence[];
  const cites = new Citations();
  const itemRef = cites.ref(d.item.url, d.item.authorName ?? d.item.source?.name ?? d.item.platform);
  let blocks: string[];
  if (stored.length && stored.every((e) => e.text)) {
    blocks = stored.map((e) => {
      const ref = cites.ref(e.url ?? `/knowledge/${e.documentId}`, e.citation ?? e.title);
      return e.kind === 'FACTCHECK_WEB'
        ? `[${ref}] EDITOR-ACCEPTED FACT-CHECK SOURCE · ${e.title}\n${e.text}`
        : `[${ref}] ${e.kind} · ${e.citation ?? e.title}${e.page ? ` · p. ${e.page}` : ''}\n${e.text}`;
    });
  } else {
    // Drafts written before evidence text was stored: retrieve again, and keep their accepted sources.
    const passages = await gatherEvidence(d.item);
    const web = ((d.item.factChecks[0]?.evidence as AcceptedWebEvidence[] | null) ?? []).filter((e) => e.kind === 'web' && e.url);
    blocks = [
      ...passages.map((p) => `[${cites.ref(passageUrl(p) ?? `/knowledge/${p.documentId}`, p.citation ?? p.title)}] ${p.kind} · ${p.citation ?? p.title}${p.page ? ` · p. ${p.page}` : ''}\n${p.text}`),
      ...web.map((w) => `[${cites.ref(w.url, w.title || 'verified source')}] EDITOR-ACCEPTED FACT-CHECK SOURCE · ${w.title}\n${w.snippet ?? w.title}`),
    ];
  }
  const fc = d.item.factChecks[0];
  const evidenceBlock = [
    `[${itemRef}] ${d.kind === 'SHARE_POST' ? 'THE ITEM BEING SHARED' : 'THE ITEM BEING ANSWERED'} (${d.item.platform}): ${d.item.title}\n${d.item.text.slice(0, 3000)}`,
    ...blocks,
    fc ? `EDITOR-ACCEPTED FACT-CHECK SUMMARY (${fc.verdict}): ${cites.toRefs(fc.summary)}\n${cites.toRefs(fc.reasoning)}` : '',
  ].filter(Boolean).join('\n\n');
  const body = d.body;
  const report = await verify(cites.toRefs(body), evidenceBlock);
  await prisma.draft.updateMany({ where: { id: draftId, body }, data: { verifierReport: report as unknown as Prisma.InputJsonValue } });
}
