import { describe, expect, it } from 'vitest';
import { occurredAt } from '@/lib/occurred';

const collected = new Date('2026-11-06T12:00:00Z');

describe('occurredAt', () => {
  it('uses the publication date when plausible', () => expect(occurredAt(new Date('2026-10-12T08:00:00Z'), collected).toISOString()).toBe('2026-10-12T08:00:00.000Z'));
  it('falls back to collection without a date', () => expect(occurredAt(null, collected)).toBe(collected));
  it('clamps clock skew to the collection time', () => expect(occurredAt(new Date('2026-11-06T15:00:00Z'), collected)).toBe(collected));
  it('ignores dates far in the future or before 2000', () => {
    expect(occurredAt(new Date('2026-11-09T00:00:00Z'), collected)).toBe(collected);
    expect(occurredAt(new Date('1970-01-01T00:00:00Z'), collected)).toBe(collected);
  });
  it('ignores invalid dates', () => expect(occurredAt(new Date('nope'), collected)).toBe(collected));
});
