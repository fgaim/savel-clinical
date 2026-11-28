/**
 * Curating the actor registry: names and aliases, duplicate suggestions and merges.
 *
 * Extraction proposes an actor per stated byline or account, so the same outlet arrives as
 * "Eritrea Ministry Of Information" and "Ministry of Information, Eritrea", or a channel under
 * two spellings. Editors fix a name, merge duplicates or mark a proposal "not an actor"; the
 * aliases make each decision stick, because later posts under any known name resolve to the
 * surviving actor (lib/pipeline/entities.ts).
 *
 * Duplicate suggestions are deterministic (pattern from savel-core's entity cleanup): instant,
 * free and explainable, each with the reason it was made. Nothing changes until an editor acts.
 */
import { prisma } from '@/lib/prisma';
import type { Entity, EntityStatus, Prisma, Stance } from '@/generated/prisma/client';
import { refreshActorStance, stanceWhere, STANCES } from '@/lib/actor-stance';
import { postUrlPrefix } from '@/lib/accounts';

/** How names are stored in `aliases` and matched: lower case, single spaces. */
export function normName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** For comparing spellings: no accents, punctuation or case. */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const STOP = new Set(['the', 'of', 'and', 'a', 'an', 'on', 'for', 'in', 'official', 'channel', 'admin']);
/** The distinctive words of a name, order ignored: "Ministry of Information, Eritrea" = "Eritrea Ministry Of Information". */
export function wordSet(s: string): string {
  return [...new Set(fold(s).split(' ').filter((w) => w && !STOP.has(w)))].sort().join(' ');
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** Spellings close enough to be one name ("Afwerki"/"Afewerki"); short names only by an added or dropped letter. */
export function similarSpelling(a: string, b: string): boolean {
  return similarFolded(fold(a), fold(b));
}

/** similarSpelling on names already folded. */
function similarFolded(x: string, y: string): boolean {
  if (x === y) return true;
  const shorter = Math.min(x.length, y.length);
  if (shorter < 4 || Math.abs(x.length - y.length) > 2 || x[0] !== y[0]) return false;
  const d = editDistance(x, y);
  if (shorter >= 10) return d <= 2;
  if (shorter >= 6) return d <= 1;
  return d === 1 && x.length !== y.length;
}

type Candidate = Pick<Entity, 'id' | 'displayName' | 'kind' | 'status' | 'aliases' | 'notSameAs' | 'editedAt' | 'createdAt'> & { items: number };
export type DuplicatePair = { a: Candidate; b: Candidate; reason: string };

const DOMAIN = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)\.[a-z]{2,}(?:\.[a-z]{2})?\/?$/i;

/**
 * The forms one name takes in bylines: as written, its site's domain without the ending
 * ("africanews.com" → "africanews"), each side of a parenthesis ("Shabait (Eritrea Ministry of
 * Information)"), and without a trailing @handle ("Roha @roha_tv"). Exported for tests.
 */
export function nameForms(name: string): { form: string; how: string }[] {
  const out = [{ form: name, how: '' }];
  const d = name.trim().match(DOMAIN);
  if (d && !/\s/.test(name.trim())) out.push({ form: d[1].split('.').at(-1)!, how: 'its website' });
  const paren = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (paren) out.push({ form: paren[1], how: 'a name in brackets' }, { form: paren[2], how: 'a name in brackets' });
  const handle = name.match(/^(.*?)\s+@[\w.]+$/);
  if (handle) out.push({ form: handle[1], how: 'a name with its handle' });
  return out.filter((f) => fold(f.form).length >= 2);
}

/** Letters and digits only, without a leading "the": "The Rio Times" → "riotimes". */
const compact = (s: string) => fold(s).replace(/^the /, '').replace(/ /g, '');

/** A name's forms with what the comparison needs, worked out once per name (Unicode folding is the cost). */
type Prepared = { how: string; compact: string; words: string; folded: string }[];
const preparedCache = new Map<string, Prepared>();
function prepared(name: string): Prepared {
  let p = preparedCache.get(name);
  if (!p) {
    p = nameForms(name).map((f) => ({ how: f.how, compact: compact(f.form), words: wordSet(f.form), folded: fold(f.form) }));
    if (preparedCache.size >= 20_000) preparedCache.clear();
    preparedCache.set(name, p);
  }
  return p;
}

/** Why two actors look like one, or null. */
export function duplicateReason(a: Pick<Candidate, 'displayName' | 'aliases'>, b: Pick<Candidate, 'displayName' | 'aliases'>): string | null {
  const shared = a.aliases.find((x) => b.aliases.includes(x));
  if (shared) return `both go by “${shared}”`;
  for (const fa of prepared(a.displayName)) {
    for (const fb of prepared(b.displayName)) {
      const via = fa.how || fb.how ? ` (${fa.how || fb.how})` : '';
      if (fa.compact === fb.compact) return `the same name, written differently${via}`;
      if (fa.words && fa.words === fb.words && (fa.words.includes(' ') || via)) return `the same words in another order${via}`;
      if (!via && similarFolded(fa.folded, fb.folded)) return 'nearly the same spelling';
    }
  }
  return null;
}

/** Which of two actors survives a merge: the confirmed, curated, more used, older one. */
export function survivor(a: Candidate, b: Candidate): [keep: Candidate, absorb: Candidate] {
  const rank = (e: Candidate) => [e.status === 'CONFIRMED' ? 1 : 0, e.editedAt ? 1 : 0, e.items, -e.createdAt.getTime()];
  const [ra, rb] = [rank(a), rank(b)];
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i] ? [a, b] : [b, a];
  return a.id < b.id ? [a, b] : [b, a];
}

/** Likely duplicates among actors that are not marked "not an actor". `forId` limits the pairs to one actor. */
export async function duplicatePairs(forId?: string): Promise<DuplicatePair[]> {
  const rows = await prisma.entity.findMany({
    where: { status: { not: 'DISMISSED' } },
    select: { id: true, displayName: true, kind: true, status: true, aliases: true, notSameAs: true, editedAt: true, createdAt: true, _count: { select: { items: true } } },
  });
  const all: Candidate[] = rows.map(({ _count, ...e }) => ({ ...e, items: _count.items }));
  const pool = forId ? all.filter((e) => e.id === forId) : all;
  const out: DuplicatePair[] = [];
  const seen = new Set<string>();
  for (const a of pool) {
    for (const b of all) {
      if (a.id === b.id || a.notSameAs.includes(b.id) || b.notSameAs.includes(a.id)) continue;
      // Each pair once: in a full scan, b after a has been (or will be) checked as (a, b).
      if (!forId && b.id < a.id) continue;
      const key = [a.id, b.id].sort().join(':');
      if (seen.has(key)) continue;
      const reason = duplicateReason(a, b);
      if (!reason) continue;
      seen.add(key);
      const [keep, absorb] = survivor(a, b);
      out.push({ a: keep, b: absorb, reason });
    }
  }
  return out.sort((x, y) => y.a.items + y.b.items - (x.a.items + x.b.items) || (x.a.id + x.b.id).localeCompare(y.a.id + y.b.id));
}

/**
 * Attach posts collected before an actor was known: unattached posts from its accounts (by
 * handle, or by post link for X and TikTok, whose collectors leave the handle empty) or under
 * one of its names. Never moves a post that already belongs to another actor.
 */
export async function linkActorPosts(entityId: string): Promise<number> {
  const e = await prisma.entity.findUnique({ where: { id: entityId }, select: { status: true, aliases: true, accounts: { select: { platform: true, handle: true } } } });
  if (!e || e.status === 'DISMISSED') return 0;
  const or: Prisma.ItemWhereInput[] = [
    ...e.accounts.map((a) => ({ platform: a.platform, authorHandle: { equals: a.handle, mode: 'insensitive' as const } })),
    ...e.accounts.map((a) => postUrlPrefix(a)).filter((p): p is string => !!p).map((p) => ({ canonicalUrl: { startsWith: p, mode: 'insensitive' as const } })),
    ...e.aliases.filter((a) => a.length >= 3).map((a) => ({ authorName: { equals: a, mode: 'insensitive' as const } })),
  ];
  if (!or.length) return 0;
  const n = (await prisma.item.updateMany({ where: { entityId: null, platform: { not: 'wikipedia' }, OR: or }, data: { entityId } })).count;
  await refreshActorStance(entityId);
  return n;
}

/** The actor already known by this name (any of its aliases), or null. */
export function findByName(name: string, exceptId?: string) {
  return prisma.entity.findFirst({ where: { aliases: { has: normName(name) }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true, displayName: true, status: true, kind: true } });
}

/** How long a merge can be undone. */
export const MERGE_UNDO_DAYS = 30;

/**
 * Merge `sourceId` into `targetId`: its posts, accounts, provenance and flags move over, its names
 * become aliases of the target, and the source is removed. What moved and what changed is kept
 * (EntityMerge) so the merge can be undone. One transaction, so a failure changes nothing.
 * Returns how many posts moved.
 */
export async function mergeEntities(sourceId: string, targetId: string, userId: string): Promise<{ moved: number; source: Pick<Entity, 'id' | 'displayName'> }> {
  if (sourceId === targetId) throw new Error('An actor cannot be merged into itself.');
  const r = await mergeTx(sourceId, targetId, userId);
  await refreshActorStance(targetId);
  return r;
}

function mergeTx(sourceId: string, targetId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const [s, t] = await Promise.all([tx.entity.findUniqueOrThrow({ where: { id: sourceId } }), tx.entity.findUniqueOrThrow({ where: { id: targetId } })]);
    const ids = async (rows: Promise<{ id: string }[]>) => (await rows).map((r) => r.id);
    const [itemIds, accountIds, attributeIds, flagIds, sourceIds] = await Promise.all([
      ids(tx.item.findMany({ where: { entityId: s.id }, select: { id: true } })),
      ids(tx.entityAccount.findMany({ where: { entityId: s.id }, select: { id: true } })),
      ids(tx.entityAttribute.findMany({ where: { entityId: s.id }, select: { id: true } })),
      ids(tx.accountFlag.findMany({ where: { entityId: s.id }, select: { id: true } })),
      ids(tx.source.findMany({ where: { entityId: s.id }, select: { id: true } })),
    ]);
    const { count: moved } = await tx.item.updateMany({ where: { id: { in: itemIds } }, data: { entityId: t.id } });
    await tx.entityAccount.updateMany({ where: { id: { in: accountIds } }, data: { entityId: t.id } });
    await tx.entityAttribute.updateMany({ where: { id: { in: attributeIds } }, data: { entityId: t.id } });
    await tx.accountFlag.updateMany({ where: { id: { in: flagIds } }, data: { entityId: t.id } });
    await tx.source.updateMany({ where: { id: { in: sourceIds } }, data: { entityId: t.id } });
    const confirmed = t.status === 'CONFIRMED' || s.status === 'CONFIRMED';
    const status: EntityStatus = confirmed ? 'CONFIRMED' : t.status;
    const aliases = [...new Set([...t.aliases, normName(t.displayName), normName(s.displayName), ...s.aliases])];
    const notSameAs = [...new Set([...t.notSameAs, ...s.notSameAs])].filter((x) => x !== t.id && x !== s.id);
    const editedAt = new Date();
    await tx.entity.update({
      where: { id: t.id },
      data: {
        aliases,
        notSameAs,
        status,
        confirmedById: confirmed ? (t.confirmedById ?? s.confirmedById ?? userId) : t.confirmedById,
        statedAffiliation: t.statedAffiliation ?? s.statedAffiliation,
        publicBio: t.publicBio ?? s.publicBio,
        ...(t.stance || !s.stance ? {} : stanceData(stanceOf(s))),
        editedById: userId,
        editedAt,
      },
    });
    await tx.entityMerge.create({
      data: {
        targetId: t.id, sourceId: s.id, sourceName: s.displayName,
        source: {
          kind: s.kind, displayName: s.displayName, statedAffiliation: s.statedAffiliation, publicBio: s.publicBio, status: s.status,
          confirmedById: s.confirmedById, aliases: s.aliases, notSameAs: s.notSameAs, editedById: s.editedById,
          editedAt: s.editedAt?.toISOString() ?? null, scanKeptAt: s.scanKeptAt?.toISOString() ?? null, createdAt: s.createdAt.toISOString(), ...stanceOf(s),
        },
        targetBefore: {
          status: t.status, confirmedById: t.confirmedById, statedAffiliation: t.statedAffiliation, publicBio: t.publicBio,
          editedById: t.editedById, editedAt: t.editedAt?.toISOString() ?? null, ...stanceOf(t),
        },
        targetEditedAt: editedAt,
        addedAliases: aliases.filter((x) => !t.aliases.includes(x)),
        addedNotSameAs: notSameAs.filter((x) => !t.notSameAs.includes(x)),
        itemIds, accountIds, attributeIds, flagIds, sourceIds,
        mergedById: userId,
      },
    });
    await tx.entity.delete({ where: { id: s.id } });
    return { moved, source: { id: s.id, displayName: s.displayName } };
  });
}

type SourceSnapshot = {
  kind: Entity['kind']; displayName: string; statedAffiliation: string | null; publicBio: string | null; status: EntityStatus;
  confirmedById: string | null; aliases: string[]; notSameAs: string[]; editedById: string | null; editedAt: string | null; scanKeptAt: string | null; createdAt: string;
} & Partial<StanceSnapshot>;
/** An editor's stance label (E162); absent from merges made before it existed. */
type StanceSnapshot = { stance: Stance | null; stanceReason: string | null; stanceById: string | null; stanceAt: string | null };
type TargetBefore = { status: EntityStatus; confirmedById: string | null; statedAffiliation: string | null; publicBio: string | null; editedById: string | null; editedAt: string | null } & Partial<StanceSnapshot>;
const stanceOf = (e: Pick<Entity, 'stance' | 'stanceReason' | 'stanceById' | 'stanceAt'>): StanceSnapshot => ({ stance: e.stance, stanceReason: e.stanceReason, stanceById: e.stanceById, stanceAt: e.stanceAt?.toISOString() ?? null });
const stanceData = (x: Partial<StanceSnapshot>) => ({ stance: x.stance ?? null, stanceReason: x.stanceReason ?? null, stanceById: x.stanceById ?? null, stanceAt: x.stanceAt ? new Date(x.stanceAt) : null });

/**
 * Undo a merge: the merged actor comes back under its own id, with the posts, accounts, attributes
 * and flags that moved (those still on the target), and the target loses the names the merge gave
 * it. The target's other fields go back only if nobody edited it since. The two are then marked
 * "not the same", so they are not suggested as duplicates again. Returns the restored actor's id.
 */
export async function undoMerge(mergeId: string, userId: string): Promise<{ sourceId: string; name: string }> {
  const r = await undoTx(mergeId, userId);
  const m = await prisma.entityMerge.findUnique({ where: { id: mergeId }, select: { targetId: true } });
  await Promise.all([refreshActorStance(r.sourceId), m ? refreshActorStance(m.targetId) : null]);
  return r;
}

function undoTx(mergeId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const m = await tx.entityMerge.findUnique({ where: { id: mergeId } });
    if (!m || m.undoneAt) throw new Error('This merge was already undone.');
    if (Date.now() - m.createdAt.getTime() > MERGE_UNDO_DAYS * 86_400_000) throw new Error(`A merge can be undone for ${MERGE_UNDO_DAYS} days.`);
    const t = await tx.entity.findUnique({ where: { id: m.targetId } });
    if (!t) throw new Error('The actor it was merged into is gone (merged again or removed), so this merge cannot be undone.');
    if (await tx.entity.findUnique({ where: { id: m.sourceId }, select: { id: true } })) throw new Error('That actor already exists again.');
    const s = m.source as unknown as SourceSnapshot;
    const before = m.targetBefore as unknown as TargetBefore;
    await tx.entity.create({
      data: {
        id: m.sourceId, kind: s.kind, displayName: s.displayName, statedAffiliation: s.statedAffiliation, publicBio: s.publicBio,
        status: s.status, confirmedById: s.confirmedById, aliases: s.aliases, notSameAs: [...new Set([...s.notSameAs, t.id])],
        editedById: s.editedById, editedAt: s.editedAt ? new Date(s.editedAt) : null, scanKeptAt: s.scanKeptAt ? new Date(s.scanKeptAt) : null,
        createdAt: new Date(s.createdAt), ...stanceData(s),
      },
    });
    const back = { entityId: m.sourceId };
    await tx.item.updateMany({ where: { id: { in: m.itemIds }, entityId: t.id }, data: back });
    await tx.entityAccount.updateMany({ where: { id: { in: m.accountIds }, entityId: t.id }, data: back });
    await tx.entityAttribute.updateMany({ where: { id: { in: m.attributeIds }, entityId: t.id }, data: back });
    await tx.accountFlag.updateMany({ where: { id: { in: m.flagIds }, entityId: t.id }, data: back });
    await tx.source.updateMany({ where: { id: { in: m.sourceIds }, entityId: t.id }, data: back });
    const untouched = t.editedAt?.getTime() === m.targetEditedAt.getTime();
    await tx.entity.update({
      where: { id: t.id },
      data: {
        aliases: t.aliases.filter((x) => !m.addedAliases.includes(x)),
        notSameAs: [...new Set([...t.notSameAs.filter((x) => !m.addedNotSameAs.includes(x)), m.sourceId])],
        ...(untouched
          ? { status: before.status, confirmedById: before.confirmedById, statedAffiliation: before.statedAffiliation, publicBio: before.publicBio, editedById: before.editedById, editedAt: before.editedAt ? new Date(before.editedAt) : null, ...('stance' in before ? stanceData(before) : {}) }
          : {}),
      },
    });
    await tx.entityMerge.update({ where: { id: m.id }, data: { undoneAt: new Date(), undoneById: userId } });
    return { sourceId: m.sourceId, name: s.displayName };
  });
}

/** The actors list's filters as a query, shared by the page and its batch actions ("all matching"). */
export function actorWhere(f: { status?: string; q?: string; stance?: string }): Prisma.EntityWhereInput {
  const status = (['PROPOSED', 'CONFIRMED', 'DISMISSED'] as const).find((s) => s === f.status);
  const stance = STANCES.find((s) => s === f.stance);
  return { status: status ?? { not: 'DISMISSED' as const }, ...(f.q ? { displayName: { contains: f.q, mode: 'insensitive' as const } } : {}), ...(stance ? stanceWhere(stance) : {}) };
}
