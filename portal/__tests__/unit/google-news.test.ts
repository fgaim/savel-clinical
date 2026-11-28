import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { isGoogleNews } = await import('@/lib/pipeline/ingest');

describe('Google News links (E173)', () => {
  it('recognises the redirect links, and only those', () => {
    expect(isGoogleNews('https://news.google.com/rss/articles/CBMi4AFBVV95cUxO?oc=5')).toBe(true);
    expect(isGoogleNews('https://www.google.com/search?q=eritrea')).toBe(false);
    expect(isGoogleNews('https://eastleighvoice.co.ke/regional/423757/x')).toBe(false);
  });
});
