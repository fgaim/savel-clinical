import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { heatmapOf } = await import('@/lib/actor-heatmap');
const { pairWeight } = await import('@/lib/graph');

const cur = { hidden: new Set(['daily-edition']), mergedInto: new Map([['assab-claim', 'assab-historical-claim']]), titles: new Map([['assab-historical-claim', 'Assab historical claim']]) };
const actors = new Map([
  ['A', { name: 'Borkena', kind: 'OUTLET' as const }],
  ['B', { name: 'Amhara Media Corporation', kind: 'OUTLET' as const }],
  ['C', { name: 'Someone', kind: 'PERSON' as const }],
]);
const row = (entityId: string, storyKey: string, n: number, action: 'REBUT' | 'FLAG' | 'AMPLIFY' | null = 'REBUT', finalAction: 'REBUT' | 'FLAG' | 'AMPLIFY' | null = null) => ({ entityId, storyKey, action, finalAction, n });

describe('actor × narrative heatmap', () => {
  it('counts merged keys under their narrative, leaves hidden keys and dismissed actors out, and ranks by posts', () => {
    const m = heatmapOf([
      row('A', 'assab-historical-claim', 3),
      row('A', 'assab-claim', 2, 'REBUT', 'FLAG'),
      row('B', 'assab-historical-claim', 1),
      row('B', 'red-sea-access', 4, 'AMPLIFY'),
      row('C', 'daily-edition', 9),
      row('X', 'red-sea-access', 50),
    ], cur, actors, 30);
    expect(m.narratives.map((n) => n.key)).toEqual(['assab-historical-claim', 'red-sea-access']);
    expect(m.narratives[0]).toMatchObject({ title: 'Assab historical claim', posts: 6 });
    expect(m.actors.map((a) => a.name)).toEqual(['Borkena', 'Amhara Media Corporation']);
    // The editor's call (finalAction) wins over triage's.
    expect(m.cells[0][0]).toEqual({ posts: 5, rebut: 3, flag: 2, amplify: 0 });
    expect(m.cells[0][1].posts).toBe(0);
    expect(m.cells[1]).toEqual([{ posts: 1, rebut: 1, flag: 0, amplify: 0 }, { posts: 4, rebut: 0, flag: 0, amplify: 4 }]);
    expect(m.max).toBe(5);
  });
  it('caps narratives first, then actors by their posts on the narratives shown', () => {
    const m = heatmapOf([row('A', 'k1', 10), row('B', 'k2', 1), row('C', 'k1', 2)], { hidden: new Set(), mergedInto: new Map(), titles: new Map() }, actors, 90, 1, 1);
    expect(m.narratives.map((n) => n.key)).toEqual(['k1']);
    expect(m.actors.map((a) => a.id)).toEqual(['A']);
  });
});

describe('coordination pair weight', () => {
  it('weighs pairs posted close together more than pairs hours apart', () => {
    expect(pairWeight(0)).toBe(1);
    expect(pairWeight(60)).toBeCloseTo(0.5);
    expect(pairWeight(360)).toBeCloseTo(1 / 7);
    expect(pairWeight(5)).toBeGreaterThan(pairWeight(90));
  });
});
