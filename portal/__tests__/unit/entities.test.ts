import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { normName, duplicateReason, similarSpelling, survivor } = await import('@/lib/entities');

const e = (displayName: string, extra: Record<string, unknown> = {}) => ({
  id: displayName, displayName, aliases: [normName(displayName)], kind: 'OUTLET' as const, status: 'PROPOSED' as const,
  notSameAs: [], editedAt: null, createdAt: new Date('2026-11-01'), items: 1, ...extra,
});

describe('actor duplicates', () => {
  it('finds the same outlet written differently or in another order', () => {
    expect(duplicateReason(e('Eritrea Ministry Of Information'), e('Eritrea Ministry of Information'))).toBeTruthy();
    expect(duplicateReason(e('Ministry of Information, Eritrea'), e('Eritrea Ministry Of Information'))).toBe('the same words in another order');
    expect(duplicateReason(e('Shabait Admin'), e('shabait admin'))).toBeTruthy();
  });
  it('finds near spellings and shared aliases', () => {
    expect(similarSpelling('Isaias Afwerki', 'Isaias Afewerki')).toBe(true);
    expect(duplicateReason(e('Shabait'), e('Ministry of Information', { aliases: ['ministry of information', 'shabait'] }))).toBe('both go by “shabait”');
  });
  it('matches a site to its domain, a bracketed name and a name with its handle', () => {
    expect(duplicateReason(e('Africanews'), e('africanews.com'))).toMatch(/website/);
    expect(duplicateReason(e('ChimpReports'), e('chimpreports.com'))).toMatch(/website/);
    expect(duplicateReason(e('BBC'), e('bbc.com'))).toMatch(/website/);
    expect(duplicateReason(e('Shabait (Eritrea Ministry of Information)'), e('Eritrea Ministry Of Information'))).toMatch(/brackets/);
    expect(duplicateReason(e('Shabait (Eritrea Ministry of Information)'), e('shabait admin'))).toMatch(/brackets/);
    expect(duplicateReason(e('Roha @roha_tv'), e('Roha'))).toMatch(/handle/);
  });
  it('keeps different actors apart', () => {
    expect(duplicateReason(e('BBC'), e('BBC Amharic'))).toBeNull();
    expect(duplicateReason(e('The Rio Times'), e('riotimesonline.com'))).toBeNull();
    expect(duplicateReason(e('France 24'), e('The Guardian'))).toBeNull();
    expect(duplicateReason(e('BBC Tigrinya'), e('BBC Amharic'))).toBeNull();
    expect(duplicateReason(e('Awate'), e('Asena'))).toBeNull();
    expect(similarSpelling('Mark', 'Mary')).toBe(false);
  });
  it('keeps the confirmed, curated, more used actor', () => {
    const [keep] = survivor(e('A', { items: 9 }), e('B', { status: 'CONFIRMED', items: 1 }));
    expect(keep.id).toBe('B');
    expect(survivor(e('A', { items: 2 }), e('B', { items: 7 }))[0].id).toBe('B');
  });
});
