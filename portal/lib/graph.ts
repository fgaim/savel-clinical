/**
 * Interactive Network & Actor-Narrative Knowledge Graph data builder.
 *
 * Builds a unified graph of:
 *   - Actors (confirmed/proposed Entities + active public accounts in coordination clusters)
 *   - Narratives (active storyKeys, respecting editorial merges & hidden keys)
 *   - Claims (canonical claims with multiple occurrences or linked to focused nodes)
 * connected by:
 *   - drives (actor -> narrative)
 *   - pushes_claim (actor -> claim)
 *   - claim_in_narrative (claim -> narrative)
 *   - near_duplicate / shared_claim / hashtag_burst (actor <-> actor from CoordinationCluster)
 *   - co_narrative (actor <-> actor sharing 2+ actioned narratives in the window)
 *
 * Strictly public-record only (self-stated identities & handles), honoring AGENTS.md.
 */
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { narrativeCuration, resolveKeyIn, titleOf } from '@/lib/narratives';
import { effectiveStance } from '@/lib/actor-stance';
import { trendOf } from '@/lib/pipeline/radar';
import type { Action, Stance, Veracity } from '@/generated/prisma/client';

export type GraphNodeKind = 'actor' | 'narrative' | 'claim';

export type GraphEdgeKind =
  | 'drives'
  | 'pushes_claim'
  | 'claim_in_narrative'
  | 'near_duplicate'
  | 'shared_claim'
  | 'hashtag_burst'
  | 'co_narrative';

export type GraphSampleItem = {
  id: string;
  title: string;
  platform: string;
  action: Action | null;
  occurredAt: string;
  url: string;
};

export type GraphNode = {
  id: string;
  kind: GraphNodeKind;
  label: string;
  sublabel: string;
  href: string;
  /** Entity id (for actors backed by Entity), storyKey (for narratives), or claimId. */
  refId: string;
  stance: Stance | null;
  veracity: Veracity | null;
  entityKind: string | null;
  trend: 'new' | 'rising' | 'steady' | 'fading' | null;
  flagged: boolean;
  clusterIds: string[];
  metrics: {
    items: number;
    rebut: number;
    flag: number;
    amplify: number;
    views: number;
    sources: number;
    degree: number;
  };
  samples: GraphSampleItem[];
};

/** One post of a coordination pair, with enough text to compare it with the other side. */
export type EvidencePost = GraphSampleItem & { author: string | null; excerpt: string };

/** Two posts behind a coordination edge: what each account posted, and how close in time and wording. */
export type EvidencePair = {
  a: EvidencePost;
  b: EvidencePost;
  gapMinutes: number;
  similarity?: number;
  hashtag?: string;
  claimId?: string;
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  /**
   * How strong the link is. Item links: the posts behind it. Coordination: each pair counts by how
   * close in time it was (pairWeight), so many pairs minutes apart outweigh a few hours apart.
   * Shared narratives: how many.
   */
  weight: number;
  /** Posts (item links) or pairs (coordination) behind the edge. */
  count: number;
  rebut: number;
  flag: number;
  amplify: number;
  /** Coordination metadata, when applicable: the closest gap, the highest similarity, every hashtag. */
  meta?: {
    clusterId?: string;
    similarity?: number;
    gapMinutes?: number;
    hashtags?: string[];
    sharedNarratives?: string[];
  };
  samples: GraphSampleItem[];
  /** Coordination edges: the paired posts, closest in time first (at most PAIRS_SHOWN). */
  pairs?: EvidencePair[];
};

/** Paired posts kept per coordination edge. */
export const PAIRS_SHOWN = 6;

/**
 * A coordination pair's weight by its time gap: 1 when posted together, half at an hour apart,
 * a seventh at six hours. Exported for tests.
 */
export function pairWeight(gapMinutes: number): number {
  return 1 / (1 + Math.max(0, gapMinutes) / 60);
}

export type GraphPayload = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    actors: number;
    narratives: number;
    claims: number;
    coordinationEdges: number;
    totalEdges: number;
    flaggedActors: number;
    clusters: number;
  };
  query: {
    days: number;
    mode: GraphMode;
    stance: string;
    action: string;
    focusEntityId: string | null;
    focusNarrative: string | null;
  };
};

export type GraphMode = 'all' | 'actor-narrative' | 'coordination' | 'claims';

/** The windows the graph offers, up to a year. */
export const GRAPH_DAYS = [7, 14, 30, 90, 180, 365] as const;

/**
 * How the node limit is shared: actors first (the graph is about who drives what), then the
 * narratives and claims they connect to. A kind that needs fewer slots leaves them to the others.
 */
export const NODE_SHARE: Record<GraphNodeKind, number> = { actor: 0.6, narrative: 0.25, claim: 0.15 };

export const graphQuerySchema = z.object({
  days: z.coerce.number().int().refine((v) => (GRAPH_DAYS as readonly number[]).includes(v), { message: `days must be one of ${GRAPH_DAYS.join(', ')}` }).default(30),
  mode: z.enum(['all', 'actor-narrative', 'coordination', 'claims']).default('all'),
  stance: z.enum(['ALL', 'HOSTILE', 'CRITICAL', 'NEUTRAL', 'SUPPORTIVE']).default('ALL'),
  action: z.enum(['ALL', 'REBUT', 'FLAG', 'AMPLIFY']).default('ALL'),
  focusEntityId: z.string().trim().min(1).max(40).optional(),
  focusNarrative: z.string().trim().min(1).max(160).optional(),
  // Enough for the whole picture by default (no knob to turn); the canvas labels only the hubs.
  maxNodes: z.coerce.number().int().min(20).max(1000).default(1000),
});

export type GraphQuery = z.infer<typeof graphQuerySchema>;

type ClusterEv = {
  a: string;
  b: string;
  kind: 'near_duplicate' | 'shared_claim' | 'hashtag_burst';
  itemA: string;
  itemB: string;
  similarity?: number;
  claimId?: string;
  hashtag?: string;
  gapMinutes: number;
};

type ClusterMember = { platform: string; handle: string };

function viewsOf(signals: unknown): number {
  const v = Number((signals as { views?: unknown } | null)?.views ?? 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function pushSample(list: GraphSampleItem[], sample: GraphSampleItem, limit = 5) {
  if (list.length >= limit) return;
  if (list.some((s) => s.id === sample.id)) return;
  list.push(sample);
}

/**
 * Build the knowledge graph from PostgreSQL for the requested slice.
 * Designed to stay fast (<150ms) and bounded so the 2D/3D canvas stays crisp at 60fps.
 */
export async function buildKnowledgeGraph(rawQuery: Partial<GraphQuery> = {}): Promise<GraphPayload> {
  const q = graphQuerySchema.parse(rawQuery);
  const now = new Date();
  const since = new Date(now.getTime() - q.days * 86_400_000);
  const curation = await narrativeCuration();

  const focusNarrativeKey = q.focusNarrative ? resolveKeyIn(q.focusNarrative, curation.mergedInto) : null;

  // 1. Fetch relevant items in the time window (or scoped to focus entity/narrative).
  const itemWhere: Record<string, unknown> = {
    occurredAt: { gte: since },
    relevance: { gte: 4 },
    reviewStatus: { not: 'REJECTED' },
  };
  if (q.action !== 'ALL') {
    itemWhere.OR = [
      { finalAction: q.action },
      { finalAction: null, action: q.action },
    ];
  }
  if (q.focusEntityId) {
    // For actor focus, fetch items from this entity AND items sharing its stories/claims.
    const ownItems = await prisma.item.findMany({
      where: { entityId: q.focusEntityId, occurredAt: { gte: since }, relevance: { gte: 4 }, reviewStatus: { not: 'REJECTED' } },
      select: { storyKey: true },
      take: 300,
    });
    const ownKeys = [...new Set(ownItems.map((i) => i.storyKey).filter(Boolean) as string[])];
    itemWhere.OR = [
      { entityId: q.focusEntityId },
      ...(ownKeys.length ? [{ storyKey: { in: ownKeys.slice(0, 25) } }] : []),
    ];
  } else if (focusNarrativeKey) {
    // Include any keys merged into the focused narrative.
    const aliases = [focusNarrativeKey, ...[...curation.mergedInto.entries()].filter(([, t]) => t === focusNarrativeKey).map(([s]) => s)];
    itemWhere.storyKey = { in: aliases };
  }

  const [items, clusters, activeFlags] = await Promise.all([
    prisma.item.findMany({
      where: itemWhere,
      select: {
        id: true,
        title: true,
        oneLiner: true,
        url: true,
        platform: true,
        authorName: true,
        authorHandle: true,
        occurredAt: true,
        storyKey: true,
        action: true,
        finalAction: true,
        stance: true,
        veracity: true,
        signals: true,
        entityId: true,
        entity: {
          select: {
            id: true,
            displayName: true,
            kind: true,
            statedAffiliation: true,
            status: true,
            stance: true,
            postStance: true,
          },
        },
        claimOccurrences: {
          select: {
            claimId: true,
            claim: {
              select: {
                id: true,
                canonicalText: true,
                veracity: true,
                status: true,
                storyKey: true,
                occurrenceCount: true,
                sourceCount: true,
              },
            },
          },
        },
      },
      orderBy: [{ score: 'desc' }, { occurredAt: 'desc' }],
      take: 6000,
    }),
    prisma.coordinationCluster.findMany({
      where: { status: { not: 'DISMISSED' }, lastSeen: { gte: since } },
      orderBy: { score: 'desc' },
      take: 40,
    }),
    prisma.accountFlag.findMany({
      where: { status: { in: ['PROPOSED', 'ACTIVE'] } },
      select: { platform: true, handle: true, entityId: true },
    }),
  ]);

  const flaggedEntityIds = new Set(activeFlags.map((f) => f.entityId).filter(Boolean) as string[]);
  const flaggedAccts = new Set(activeFlags.map((f) => `${f.platform}:${f.handle}`.toLowerCase()));

  // Resolve platform:handle -> Entity for cluster members so coordination edges connect to the same Actor node.
  const clusterHandles = new Set<string>();
  for (const c of clusters) {
    for (const m of (c.members as ClusterMember[]) ?? []) {
      clusterHandles.add(m.handle.toLowerCase());
    }
  }
  const linkedAccounts = clusterHandles.size
    ? await prisma.entityAccount.findMany({
        where: { handle: { in: [...clusterHandles], mode: 'insensitive' }, entity: { status: { not: 'DISMISSED' } } },
        select: {
          platform: true,
          handle: true,
          entity: {
            select: { id: true, displayName: true, kind: true, statedAffiliation: true, stance: true, postStance: true },
          },
        },
      })
    : [];
  const acctToEntity = new Map(
    linkedAccounts.map((a) => [`${a.platform}:${a.handle}`.toLowerCase(), a.entity]),
  );

  // Also fetch items referenced in coordination evidence so clicking an edge shows real excerpts.
  const clusterItemIds = [...new Set(clusters.flatMap((c) => c.itemIds))].slice(0, 400);
  const clusterItems = clusterItemIds.length
    ? await prisma.item.findMany({
        where: { id: { in: clusterItemIds } },
        select: { id: true, title: true, oneLiner: true, text: true, url: true, platform: true, action: true, finalAction: true, occurredAt: true, authorName: true, authorHandle: true },
      })
    : [];
  const clusterItemById = new Map(clusterItems.map((i) => [i.id, i]));

  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  // Track weekly narrative counts to compute trend badges.
  const narrativeWeekly = new Map<string, number[]>();
  const narrativeSources = new Map<string, Set<string>>();
  // Track actor -> set of actioned narratives for co-narrative edges.
  const actorActionedNarratives = new Map<string, Set<string>>();

  const ensureActor = (params: {
    id: string;
    refId: string;
    label: string;
    sublabel: string;
    href: string;
    stance: Stance | null;
    entityKind: string | null;
    flagged: boolean;
  }): GraphNode => {
    let n = nodes.get(params.id);
    if (!n) {
      n = {
        id: params.id,
        kind: 'actor',
        label: params.label,
        sublabel: params.sublabel,
        href: params.href,
        refId: params.refId,
        stance: params.stance,
        veracity: null,
        entityKind: params.entityKind,
        trend: null,
        flagged: params.flagged,
        clusterIds: [],
        metrics: { items: 0, rebut: 0, flag: 0, amplify: 0, views: 0, sources: 1, degree: 0 },
        samples: [],
      };
      nodes.set(params.id, n);
    }
    return n;
  };

  const ensureNarrative = (storyKey: string): GraphNode => {
    const id = `narrative:${storyKey}`;
    let n = nodes.get(id);
    if (!n) {
      n = {
        id,
        kind: 'narrative',
        label: titleOf(storyKey, curation),
        sublabel: 'narrative',
        href: `/narratives/${encodeURIComponent(storyKey)}`,
        refId: storyKey,
        stance: null,
        veracity: null,
        entityKind: null,
        trend: null,
        flagged: false,
        clusterIds: [],
        metrics: { items: 0, rebut: 0, flag: 0, amplify: 0, views: 0, sources: 0, degree: 0 },
        samples: [],
      };
      nodes.set(id, n);
    }
    return n;
  };

  const ensureClaim = (c: { id: string; canonicalText: string; veracity: Veracity | null; occurrenceCount: number; sourceCount: number }): GraphNode => {
    const id = `claim:${c.id}`;
    let n = nodes.get(id);
    if (!n) {
      const short = c.canonicalText.length > 78 ? `${c.canonicalText.slice(0, 75)}…` : c.canonicalText;
      n = {
        id,
        kind: 'claim',
        label: short,
        sublabel: c.veracity ? c.veracity.toLowerCase().replace('_', ' ') : 'claim',
        href: `/claims/${c.id}`,
        refId: c.id,
        stance: null,
        veracity: c.veracity,
        entityKind: null,
        trend: null,
        flagged: false,
        clusterIds: [],
        metrics: { items: c.occurrenceCount, rebut: 0, flag: 0, amplify: 0, views: 0, sources: c.sourceCount, degree: 0 },
        samples: [],
      };
      nodes.set(id, n);
    }
    return n;
  };

  const upsertEdge = (
    key: string,
    base: Omit<GraphEdge, 'weight' | 'count' | 'rebut' | 'flag' | 'amplify' | 'samples'>,
    effAction: Action | null,
    sample?: GraphSampleItem,
  ) => {
    let e = edges.get(key);
    if (!e) {
      e = { ...base, weight: 0, count: 0, rebut: 0, flag: 0, amplify: 0, samples: [] };
      edges.set(key, e);
    }
    e.weight++;
    e.count++;
    if (effAction === 'REBUT') e.rebut++;
    else if (effAction === 'FLAG') e.flag++;
    else if (effAction === 'AMPLIFY') e.amplify++;
    if (sample) pushSample(e.samples, sample, 2);
  };

  const includeNarratives = q.mode === 'all' || q.mode === 'actor-narrative' || q.mode === 'claims';
  const includeClaims = q.mode === 'claims' || q.mode === 'all' || !!q.focusEntityId || !!focusNarrativeKey;
  const includeCoordination = q.mode === 'all' || q.mode === 'coordination' || !!q.focusEntityId;

  // 2. Populate actor, narrative, and claim nodes + edges from items.
  if (q.mode !== 'coordination') {
    const weeks = Math.max(2, Math.min(8, Math.ceil(q.days / 7)));
    const weekStart = now.getTime() - weeks * 7 * 86_400_000;

    for (const it of items) {
      const effAction = it.finalAction ?? it.action;
      const views = viewsOf(it.signals);
      const sample: GraphSampleItem = {
        id: it.id,
        title: clip(it.title || it.oneLiner || 'Untitled post', 140),
        platform: it.platform,
        action: effAction,
        occurredAt: it.occurredAt.toISOString(),
        url: it.url,
      };

      // Actor node (Entity preferred; fallback to public handle)
      let actorNode: GraphNode | null = null;
      if (it.entity && it.entity.status !== 'DISMISSED') {
        const st = effectiveStance(it.entity);
        if (q.stance === 'ALL' || st === q.stance || it.entity.id === q.focusEntityId) {
          actorNode = ensureActor({
            id: `entity:${it.entity.id}`,
            refId: it.entity.id,
            label: it.entity.displayName,
            sublabel: [it.entity.kind.toLowerCase(), it.entity.statedAffiliation].filter(Boolean).join(' · '),
            href: `/entities/${it.entity.id}`,
            stance: st,
            entityKind: it.entity.kind,
            flagged: flaggedEntityIds.has(it.entity.id),
          });
        }
      } else if (it.authorHandle) {
        const acctKey = `${it.platform}:${it.authorHandle}`.toLowerCase();
        const mapped = acctToEntity.get(acctKey);
        if (mapped) {
          const st = effectiveStance(mapped);
          if (q.stance === 'ALL' || st === q.stance || mapped.id === q.focusEntityId) {
            actorNode = ensureActor({
              id: `entity:${mapped.id}`,
              refId: mapped.id,
              label: mapped.displayName,
              sublabel: [mapped.kind.toLowerCase(), mapped.statedAffiliation].filter(Boolean).join(' · '),
              href: `/entities/${mapped.id}`,
              stance: st,
              entityKind: mapped.kind,
              flagged: flaggedEntityIds.has(mapped.id) || flaggedAccts.has(acctKey),
            });
          }
        } else if (q.stance === 'ALL' || it.stance === q.stance) {
          actorNode = ensureActor({
            id: `acct:${acctKey}`,
            refId: acctKey,
            label: it.authorName || `@${it.authorHandle}`,
            sublabel: `${it.platform} · @${it.authorHandle}`,
            href: `/feed?q=${encodeURIComponent(it.authorHandle)}`,
            stance: it.stance,
            entityKind: 'ACCOUNT',
            flagged: flaggedAccts.has(acctKey),
          });
        }
      }

      if (actorNode) {
        actorNode.metrics.items++;
        actorNode.metrics.views += views;
        if (effAction === 'REBUT') actorNode.metrics.rebut++;
        else if (effAction === 'FLAG') actorNode.metrics.flag++;
        else if (effAction === 'AMPLIFY') actorNode.metrics.amplify++;
        pushSample(actorNode.samples, sample, 3);
      }

      // Narrative node
      let narNode: GraphNode | null = null;
      if (includeNarratives && it.storyKey) {
        const resolved = resolveKeyIn(it.storyKey, curation.mergedInto);
        if (!curation.hidden.has(resolved)) {
          narNode = ensureNarrative(resolved);
          narNode.metrics.items++;
          narNode.metrics.views += views;
          if (effAction === 'REBUT') narNode.metrics.rebut++;
          else if (effAction === 'FLAG') narNode.metrics.flag++;
          else if (effAction === 'AMPLIFY') narNode.metrics.amplify++;
          pushSample(narNode.samples, sample, 3);

          const w = Math.max(0, Math.min(weeks - 1, Math.floor((it.occurredAt.getTime() - weekStart) / (7 * 86_400_000))));
          const arr = narrativeWeekly.get(resolved) ?? Array<number>(weeks).fill(0);
          arr[w]++;
          narrativeWeekly.set(resolved, arr);

          const srcSet = narrativeSources.get(resolved) ?? new Set<string>();
          srcSet.add(actorNode?.id ?? it.platform);
          narrativeSources.set(resolved, srcSet);

          if (actorNode) {
            upsertEdge(
              `drives:${actorNode.id}->${narNode.id}`,
              { id: `drives:${actorNode.id}->${narNode.id}`, source: actorNode.id, target: narNode.id, kind: 'drives' },
              effAction,
              sample,
            );
            if (effAction === 'REBUT' || effAction === 'FLAG') {
              const set = actorActionedNarratives.get(actorNode.id) ?? new Set<string>();
              set.add(resolved);
              actorActionedNarratives.set(actorNode.id, set);
            }
          }
        }
      }

      // Claim nodes
      if (includeClaims && it.claimOccurrences.length) {
        for (const occ of it.claimOccurrences) {
          const c = occ.claim;
          if (!c || c.status === 'DISMISSED') continue;
          // In global 'all' mode, only surface claims with 2+ occurrences to keep the graph clean.
          if (q.mode === 'all' && !q.focusEntityId && !focusNarrativeKey && c.occurrenceCount < 2) continue;
          const claimNode = ensureClaim(c);
          if (effAction === 'REBUT') claimNode.metrics.rebut++;
          else if (effAction === 'FLAG') claimNode.metrics.flag++;
          else if (effAction === 'AMPLIFY') claimNode.metrics.amplify++;
          pushSample(claimNode.samples, sample, 3);

          if (actorNode) {
            upsertEdge(
              `pushes:${actorNode.id}->${claimNode.id}`,
              { id: `pushes:${actorNode.id}->${claimNode.id}`, source: actorNode.id, target: claimNode.id, kind: 'pushes_claim' },
              effAction,
              sample,
            );
          }
          if (narNode) {
            upsertEdge(
              `in_nar:${claimNode.id}->${narNode.id}`,
              { id: `in_nar:${claimNode.id}->${narNode.id}`, source: claimNode.id, target: narNode.id, kind: 'claim_in_narrative' },
              effAction,
            );
          }
        }
      }
    }

    // Finalize narrative trends and source counts.
    for (const [key, weekly] of narrativeWeekly) {
      const n = nodes.get(`narrative:${key}`);
      if (n) {
        n.trend = trendOf(weekly);
        n.sublabel = `${n.trend} narrative`;
        n.metrics.sources = narrativeSources.get(key)?.size ?? 0;
      }
    }

    // Add implicit co-narrative edges between actors sharing >= 2 actioned narratives (capped for clarity).
    if (q.mode === 'all' || q.mode === 'actor-narrative') {
      const actorIds = [...actorActionedNarratives.keys()].slice(0, 60);
      let added = 0;
      for (let i = 0; i < actorIds.length && added < 40; i++) {
        const aId = actorIds[i];
        const aSet = actorActionedNarratives.get(aId)!;
        if (aSet.size < 2) continue;
        for (let j = i + 1; j < actorIds.length && added < 40; j++) {
          const bId = actorIds[j];
          const bSet = actorActionedNarratives.get(bId)!;
          const shared = [...aSet].filter((k) => bSet.has(k));
          if (shared.length >= 2) {
            const pair = [aId, bId].sort().join('<->');
            const edgeKey = `co_nar:${pair}`;
            if (!edges.has(edgeKey)) {
              edges.set(edgeKey, {
                id: edgeKey,
                source: aId,
                target: bId,
                kind: 'co_narrative',
                weight: shared.length,
                count: shared.length,
                rebut: 0,
                flag: 0,
                amplify: 0,
                meta: { sharedNarratives: shared.map((k) => titleOf(k, curation)) },
                samples: [],
              });
              added++;
            }
          }
        }
      }
    }
  }

  // 3. Add coordination cluster nodes & edges.
  let activeClusters = 0;
  if (includeCoordination) {
    const resolveAcctNode = (rawAcct: string, clusterId: string): GraphNode => {
      const low = rawAcct.toLowerCase();
      const mapped = acctToEntity.get(low);
      if (mapped) {
        const node = ensureActor({
          id: `entity:${mapped.id}`,
          refId: mapped.id,
          label: mapped.displayName,
          sublabel: [mapped.kind.toLowerCase(), mapped.statedAffiliation].filter(Boolean).join(' · '),
          href: `/entities/${mapped.id}`,
          stance: effectiveStance(mapped),
          entityKind: mapped.kind,
          flagged: flaggedEntityIds.has(mapped.id) || flaggedAccts.has(low),
        });
        if (!node.clusterIds.includes(clusterId)) node.clusterIds.push(clusterId);
        return node;
      }
      const sep = rawAcct.indexOf(':');
      const platform = sep > 0 ? rawAcct.slice(0, sep) : 'social';
      const handle = sep > 0 ? rawAcct.slice(sep + 1) : rawAcct;
      const node = ensureActor({
        id: `acct:${low}`,
        refId: low,
        label: `@${handle}`,
        sublabel: `${platform} · in a coordination cluster`,
        href: `/feed?q=${encodeURIComponent(handle)}`,
        // Not linked to an actor: no stance is known. Posting together is behavior, not a position.
        stance: null,
        entityKind: 'ACCOUNT',
        flagged: flaggedAccts.has(low),
      });
      if (!node.clusterIds.includes(clusterId)) node.clusterIds.push(clusterId);
      return node;
    };

    // Posts already counted into an edge's rebut/flag/amplify, by edge.
    const countedPosts = new Map<string, Set<string>>();
    for (const c of clusters) {
      const evList = ((c.evidence as ClusterEv[]) ?? []).slice(0, 60);
      if (!evList.length) continue;

      // If focusing on one entity, only include clusters involving that entity.
      if (q.focusEntityId) {
        const touchesFocus = evList.some((ev) => {
          const a = acctToEntity.get(ev.a.toLowerCase())?.id;
          const b = acctToEntity.get(ev.b.toLowerCase())?.id;
          return a === q.focusEntityId || b === q.focusEntityId;
        });
        if (!touchesFocus) continue;
      }

      activeClusters++;
      for (const ev of evList) {
        const na = resolveAcctNode(ev.a, c.id);
        const nb = resolveAcctNode(ev.b, c.id);
        if (na.id === nb.id) continue;
        const pair = [na.id, nb.id].sort();
        const edgeKey = `coord:${ev.kind}:${pair[0]}<->${pair[1]}`;
        // Each side as the account posted it, so the panel can set the two side by side.
        const post = (itemId: string, acct: string): EvidencePost | null => {
          const it = clusterItemById.get(itemId);
          if (!it) return null;
          const body = (it.text || it.oneLiner || it.title || '').replace(/\s+/g, ' ').trim();
          return {
            id: it.id,
            title: it.title || it.oneLiner || 'Post',
            platform: it.platform,
            action: it.finalAction ?? it.action,
            occurredAt: it.occurredAt.toISOString(),
            url: it.url,
            author: it.authorHandle ? `@${it.authorHandle.replace(/^@/, '')}` : it.authorName ?? acct,
            excerpt: body.length > 420 ? `${body.slice(0, 417)}…` : body,
          };
        };
        const [pa, pb] = [post(ev.itemA, ev.a), post(ev.itemB, ev.b)];
        // Sides follow the edge's direction (source first), whichever account the evidence named first.
        const flip = pair[0] !== na.id;
        let e = edges.get(edgeKey);
        if (!e) {
          e = { id: edgeKey, source: pair[0], target: pair[1], kind: ev.kind, weight: 0, count: 0, rebut: 0, flag: 0, amplify: 0, meta: { clusterId: c.id, hashtags: [] }, samples: [], pairs: [] };
          edges.set(edgeKey, e);
        }
        e.count++;
        e.weight += pairWeight(ev.gapMinutes);
        const m = e.meta!;
        m.gapMinutes = m.gapMinutes === undefined ? ev.gapMinutes : Math.min(m.gapMinutes, ev.gapMinutes);
        if (ev.similarity !== undefined) m.similarity = Math.max(m.similarity ?? 0, ev.similarity);
        if (ev.hashtag && !m.hashtags!.includes(ev.hashtag)) m.hashtags!.push(ev.hashtag);
        const counted = countedPosts.get(edgeKey) ?? new Set<string>();
        countedPosts.set(edgeKey, counted);
        for (const p of [pa, pb]) {
          if (!p) continue;
          if (!counted.has(p.id)) {
            counted.add(p.id);
            if (p.action === 'REBUT') e.rebut++;
            else if (p.action === 'FLAG') e.flag++;
            else if (p.action === 'AMPLIFY') e.amplify++;
          }
          pushSample(e.samples, p, 8);
        }
        if (pa && pb) {
          const [left, right] = flip ? [pb, pa] : [pa, pb];
          e.pairs!.push({ a: left, b: right, gapMinutes: ev.gapMinutes, similarity: ev.similarity, hashtag: ev.hashtag, claimId: ev.claimId });
          e.pairs!.sort((x, y) => x.gapMinutes - y.gapMinutes);
          if (e.pairs!.length > PAIRS_SHOWN) e.pairs!.length = PAIRS_SHOWN;
        }
      }
    }
  }

  // 4. Prune isolated nodes (unless focused) and cap to `maxNodes` keeping the highest-signal nodes.
  const degree = new Map<string, number>();
  for (const e of edges.values()) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  for (const n of nodes.values()) n.metrics.degree = degree.get(n.id) ?? 0;

  const focusNodeId = q.focusEntityId
    ? `entity:${q.focusEntityId}`
    : focusNarrativeKey
      ? `narrative:${focusNarrativeKey}`
      : null;

  const importance = (n: GraphNode): number => {
    if (n.id === focusNodeId) return 1e9;
    return (
      n.metrics.degree * 12 +
      n.metrics.rebut * 5 +
      n.metrics.flag * 6 +
      n.metrics.items * 2 +
      (n.clusterIds.length > 0 ? 40 : 0) +
      (n.flagged ? 30 : 0) +
      (n.kind === 'narrative' ? 15 : 0)
    );
  };

  const candidates = [...nodes.values()].filter((n) => n.metrics.degree > 0 || n.id === focusNodeId);
  let keptNodes = candidates;
  if (candidates.length > q.maxNodes) {
    // Each kind ranked by importance and given its share (NODE_SHARE); slots a kind leaves unused
    // go to the best remaining nodes of any kind.
    const byKind = new Map<GraphNodeKind, GraphNode[]>();
    for (const n of candidates) byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]);
    const chosen = new Set<GraphNode>();
    for (const [kind, list] of byKind) {
      list.sort((a, b) => importance(b) - importance(a));
      for (const n of list.slice(0, Math.floor(q.maxNodes * NODE_SHARE[kind]))) chosen.add(n);
    }
    const rest = candidates.filter((n) => !chosen.has(n)).sort((a, b) => importance(b) - importance(a));
    for (const n of rest) { if (chosen.size >= q.maxNodes) break; chosen.add(n); }
    keptNodes = [...chosen];
  }
  let keptSet = new Set(keptNodes.map((n) => n.id));
  let keptEdges = [...edges.values()].filter((e) => keptSet.has(e.source) && keptSet.has(e.target));
  // A node whose every neighbour was left out would float alone: leave it out too.
  const linked = new Set(keptEdges.flatMap((e) => [e.source, e.target]));
  keptNodes = keptNodes.filter((n) => linked.has(n.id) || n.id === focusNodeId);
  keptSet = new Set(keptNodes.map((n) => n.id));
  keptEdges = keptEdges.filter((e) => keptSet.has(e.source) && keptSet.has(e.target));

  // Recompute exact degree after pruning.
  const finalDeg = new Map<string, number>();
  for (const e of keptEdges) {
    finalDeg.set(e.source, (finalDeg.get(e.source) ?? 0) + 1);
    finalDeg.set(e.target, (finalDeg.get(e.target) ?? 0) + 1);
  }
  for (const n of keptNodes) n.metrics.degree = finalDeg.get(n.id) ?? 0;

  const coordKinds = new Set<GraphEdgeKind>(['near_duplicate', 'shared_claim', 'hashtag_burst']);

  return {
    nodes: keptNodes,
    edges: keptEdges,
    stats: {
      actors: keptNodes.filter((n) => n.kind === 'actor').length,
      narratives: keptNodes.filter((n) => n.kind === 'narrative').length,
      claims: keptNodes.filter((n) => n.kind === 'claim').length,
      coordinationEdges: keptEdges.filter((e) => coordKinds.has(e.kind)).length,
      totalEdges: keptEdges.length,
      flaggedActors: keptNodes.filter((n) => n.kind === 'actor' && n.flagged).length,
      clusters: activeClusters,
    },
    query: {
      days: q.days,
      mode: q.mode,
      stance: q.stance,
      action: q.action,
      focusEntityId: q.focusEntityId ?? null,
      focusNarrative: focusNarrativeKey,
    },
  };
}
