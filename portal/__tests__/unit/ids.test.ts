import { describe, expect, it } from 'vitest';
import { canonicalUrl } from '@/lib/ids';

describe('canonicalUrl', () => {
  it('gives an X post one address, whichever view of it was linked', () => {
    const post = 'https://x.com/renaissancedam/status/2121588547052249503';
    expect(canonicalUrl('https://x.com/RenaissanceDam/status/2121588547052249503/photo/1')).toBe(post);
    expect(canonicalUrl('https://twitter.com/RenaissanceDam/status/2121588547052249503/video/2?s=20')).toBe(post);
    expect(canonicalUrl('https://x.com/RenaissanceDam/status/2121588547052249503/analytics')).toBe(post);
    expect(canonicalUrl('https://x.com/RenaissanceDam')).toBe('https://x.com/RenaissanceDam');
  });
  it('normalizes host, protocol, tracking params and fragments', () => {
    expect(canonicalUrl('http://www.twitter.com/x/status/1?utm_source=a&s=20#top')).toBe('https://x.com/x/status/1');
  });
  it('keeps meaningful query params', () => {
    expect(canonicalUrl('https://www.youtube.com/watch?v=abc&lc=def&si=zzz')).toBe('https://youtube.com/watch?v=abc&lc=def');
  });
  it('gives equivalent URLs the same dedupe key', () => {
    expect(canonicalUrl('https://m.example.com/a/')).toBe(canonicalUrl('http://example.com/a?utm_medium=x'));
  });
});
