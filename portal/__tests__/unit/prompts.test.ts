import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
const { PROMPTS, checkOverride, promptDef } = await import('@/lib/prompts');
await import('@/clinical/prompts');

describe('prompt registry', () => {
  it('has unique keys and every default passes its own check', () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(PROMPTS.map((p) => p.key)).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(checkOverride(p, p.template)).toBeNull();
  });
  it('registers every clinical LLM task', () => {
    for (const k of ['clinical.extraction', 'clinical.summary', 'clinical.verifier', 'clinical.explanation', 'clinical.assistant', 'clinical.brief']) expect(promptDef(k)).toBeDefined();
  });
  it('rejects an override that drops a placeholder or adds an unknown one', () => {
    const s = promptDef('clinical.summary')!;
    expect(checkOverride(s, s.template.replace('{{patient}}', 'x'))).toMatch(/Keep \{\{patient\}\}/);
    expect(checkOverride(s, `${s.template} {{today}}`)).toMatch(/Unknown placeholder/);
  });
  it('locks the no-instruction guardrail and the citation rule in code, outside the editable part', () => {
    for (const k of ['clinical.summary', 'clinical.explanation', 'clinical.assistant', 'clinical.brief']) {
      expect(promptDef(k)!.fixed).toMatch(/never instructs treatment/);
      expect(promptDef(k)!.template).not.toMatch(/never write URLs/);
    }
  });
});
