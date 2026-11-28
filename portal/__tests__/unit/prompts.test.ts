import { describe, expect, it } from 'vitest';
import { PROMPTS, checkOverride, promptDef } from '@/lib/prompts';

describe('prompt registry', () => {
  it('has unique keys and every default passes its own check', () => {
    expect(new Set(PROMPTS.map((p) => p.key)).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(checkOverride(p, p.template)).toBeNull();
  });
  it('covers every register', () => {
    for (const t of ['DIPLOMATIC', 'ACADEMIC', 'SOCIAL']) expect(promptDef(`draft.tone.${t}`)).toBeDefined();
  });
  it('covers every draft kind', () => {
    for (const k of ['SHORT_REPLY', 'REBUTTAL_THREAD', 'ARTICLE', 'PLATFORM_REPORT', 'SHARE_POST', 'LETTER_TO_EDITOR', 'ACADEMIC_RESPONSE', 'TRANSLATION']) expect(promptDef(`draft.kind.${k}`)).toBeDefined();
  });
  it('rejects an override that drops a placeholder or adds an unknown one', () => {
    const triage = promptDef('triage.system')!;
    expect(checkOverride(triage, triage.template.replace('{{topics}}', 'x'))).toMatch(/Keep \{\{topics\}\}/);
    expect(checkOverride(triage, `${triage.template} {{today}}`)).toMatch(/Unknown placeholder/);
  });
  it('keeps the citation rule out of the editable part', () => {
    for (const k of ['draft.system', 'factcheck.system', 'brief.system']) {
      expect(promptDef(k)!.template).not.toMatch(/never write URLs/);
      expect(promptDef(k)!.fixed).toBeTruthy();
    }
  });
});
