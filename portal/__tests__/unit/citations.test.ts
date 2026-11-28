import { describe, expect, it } from 'vitest';
import { Citations } from '@/lib/citations';

describe('Citations.resolve', () => {
  const make = () => {
    const c = new Citations();
    c.ref('https://a.example/1', 'BBC');
    c.ref('https://b.example/2', 'Reuters');
    return c;
  };

  it('resolves link refs to URLs', () => {
    expect(make().resolve('See [BBC](R1).').markdown).toBe('See [BBC](https://a.example/1).');
  });

  it('uses the label when the anchor is the ref itself', () => {
    expect(make().resolve('[R2](R2)').markdown).toBe('[Reuters](https://b.example/2)');
  });

  it('turns a bracketed list of bare refs into labelled links', () => {
    expect(make().resolve('Eritrea says so [R1, R2].').markdown).toBe('Eritrea says so ([BBC](https://a.example/1), [Reuters](https://b.example/2)).');
  });

  it('unlinks unknown refs and model-written URLs', () => {
    const r = make().resolve('[x](R9) and [y](https://evil.example)');
    expect(r.markdown).toBe('x and y');
    expect(r.rejected).toEqual(['R9', 'https://evil.example']);
  });

  it('turns bare refs into links instead of leaving empty parentheses', () => {
    expect(make().resolve('claims ([R1], [R2]).').markdown).toBe('claims ([BBC](https://a.example/1), [Reuters](https://b.example/2)).');
    expect(make().resolve('claims (R1, R2).').markdown).toBe('claims ([BBC](https://a.example/1), [Reuters](https://b.example/2)).');
  });

  it('drops parentheses left empty by unknown bare refs', () => {
    expect(make().resolve('claims (R8, R9).').markdown).toBe('claims .');
  });
  it('separates citations written back to back', () => {
    const c = new Citations();
    const a = c.ref('https://a.example/x', 'A');
    const b = c.ref('https://b.example/y', 'B');
    expect(c.resolve(`Seen in [Reuters](${a})[AP](${b}).`).markdown).toBe('Seen in [Reuters](https://a.example/x), [AP](https://b.example/y).');
  });
  it('turns known links back into refs for a revision, and unlinks the rest', () => {
    const c = new Citations();
    const r = c.ref('https://un.org/res/390', 'UN Resolution 390');
    expect(c.toRefs('Per [the resolution](https://un.org/res/390) and [a blog](https://x.example/y).')).toBe(`Per [the resolution](${r}) and a blog.`);
  });
});
