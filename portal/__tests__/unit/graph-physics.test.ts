import { describe, expect, it } from 'vitest';
import { createSimulation, nodeRadius, projectPoint, screenDeltaToWorld, stepSimulation, type Camera3D } from '@/components/graph/physics';
import { graphQuerySchema, type GraphEdge, type GraphNode } from '@/lib/graph';

function makeNode(id: string, kind: GraphNode['kind'] = 'actor', items = 4): GraphNode {
  return {
    id,
    kind,
    label: id,
    sublabel: kind,
    href: `/entities/${id}`,
    refId: id,
    stance: kind === 'actor' ? 'HOSTILE' : null,
    veracity: kind === 'claim' ? 'REFUTED' : null,
    entityKind: kind === 'actor' ? 'PERSON' : null,
    trend: kind === 'narrative' ? 'rising' : null,
    flagged: false,
    clusterIds: [],
    metrics: { items, rebut: 2, flag: 0, amplify: 0, views: 0, sources: 1, degree: 1 },
    samples: [],
  };
}

describe('graph physics & 3D projection', () => {
  it('places the focused node at the origin and settles connected nodes in 3D and 2D', () => {
    const nodes = [makeNode('entity:a', 'actor', 10), makeNode('narrative:red-sea', 'narrative', 15), makeNode('entity:b', 'actor', 5)];
    const edges: GraphEdge[] = [
      { id: 'e1', source: 'entity:a', target: 'narrative:red-sea', kind: 'drives', weight: 4, count: 4, rebut: 3, flag: 0, amplify: 0, samples: [] },
      { id: 'e2', source: 'entity:b', target: 'narrative:red-sea', kind: 'drives', weight: 2, count: 2, rebut: 1, flag: 0, amplify: 0, samples: [] },
    ];
    const sim = createSimulation(nodes, edges, 'entity:a');
    expect(sim.byId.get('entity:a')?.x).toBe(0);
    expect(sim.byId.get('entity:a')?.y).toBe(0);
    expect(sim.byId.get('entity:a')?.z).toBe(0);

    for (let i = 0; i < 60; i++) stepSimulation(sim, true);
    for (const n of sim.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(Number.isFinite(n.z)).toBe(true);
    }

    // Switching to 2D flattens z toward 0
    sim.alpha = 0.8;
    for (let i = 0; i < 60; i++) stepSimulation(sim, false);
    const maxZ = Math.max(...sim.nodes.map((n) => Math.abs(n.z)));
    expect(maxZ).toBeLessThan(20);
  });

  it('projects points cleanly in 2D (zMix=0) and 3D (zMix=1) and inverts screen drags', () => {
    const cam: Camera3D = { yaw: 0.5, pitch: 0.25, zoom: 1, panX: 0, panY: 0, targetX: 0, targetY: 0, targetZ: 0 };
    const p2d = projectPoint(50, -30, 100, cam, 800, 600, 0);
    const p3d = projectPoint(50, -30, 100, cam, 800, 600, 1);
    expect(p2d.visible).toBe(true);
    expect(p3d.visible).toBe(true);
    expect(p3d.sx).not.toBe(p2d.sx);

    const delta = screenDeltaToWorld(20, -10, p3d.scale, cam, 1);
    expect(Number.isFinite(delta.wx)).toBe(true);
    expect(Number.isFinite(delta.wy)).toBe(true);
    expect(Number.isFinite(delta.wz)).toBe(true);
  });

  it('scales node radius smoothly within bounds', () => {
    const small = nodeRadius(makeNode('a', 'actor', 1));
    const large = nodeRadius(makeNode('b', 'actor', 500));
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(26);
  });

  it('validates graph query parameters with zod', () => {
    const ok = graphQuerySchema.parse({ days: '30', mode: 'actor-narrative', stance: 'HOSTILE' });
    expect(ok.days).toBe(30);
    expect(ok.mode).toBe('actor-narrative');
    expect(graphQuerySchema.safeParse({ days: '45' }).success).toBe(false);
  });
});
