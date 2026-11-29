import { describe, it, expect } from 'vitest';
import { resolveModelChain, SECONDARY_MODEL_CHOICE } from '@/lib/settings';

// Ported from savel-core __tests__/unit/task-model-routing.test.ts (T1151), with clinical parent tasks.
describe('task model routing', () => {
  it('runs a task with no choice on the primary, falling back to the secondary', () => {
    expect(resolveModelChain('', '', 'luna-pro', 'haiku')).toEqual(['luna-pro', 'haiku']);
    expect(resolveModelChain('', '', 'luna-pro', '')).toEqual(['luna-pro']);
  });
  it('runs a task routed to the secondary on it, falling back to the primary', () => {
    expect(resolveModelChain(SECONDARY_MODEL_CHOICE, '', 'luna-pro', 'haiku')).toEqual(['haiku', 'luna-pro']);
  });
  it('uses the primary when routed to a secondary that is not set', () => {
    expect(resolveModelChain(SECONDARY_MODEL_CHOICE, '', 'luna-pro', '')).toEqual(['luna-pro']);
  });
  it('runs a task on its own model, then the primary, then the secondary', () => {
    expect(resolveModelChain('inkling-2-mini', '', 'luna-pro', 'haiku')).toEqual(['inkling-2-mini', 'luna-pro', 'haiku']);
  });
  it('inherits its parent task’s choice, including the secondary, unless it has its own', () => {
    expect(resolveModelChain('', SECONDARY_MODEL_CHOICE, 'luna-pro', 'haiku')).toEqual(['haiku', 'luna-pro']);
    expect(resolveModelChain('inkling-2-mini', SECONDARY_MODEL_CHOICE, 'luna-pro', 'haiku')[0]).toBe('inkling-2-mini');
  });
});
