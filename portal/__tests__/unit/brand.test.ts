import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MARK_PATHS } from '@/lib/brand';

describe('brand mark', () => {
  // The SVG files are copies of lib/brand.ts: fail the build if one drifts.
  it.each(['../docs/brand/erena-mark.svg', 'app/icon.svg'])('%s carries the same paths', (f) => {
    const svg = readFileSync(f, 'utf8');
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toEqual(MARK_PATHS.map((p) => p.d));
  });
});
