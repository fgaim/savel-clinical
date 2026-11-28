import { describe, expect, it } from 'vitest';
import { storyTitle } from '@/lib/story';

describe('storyTitle', () => {
  it('reads like words, with names capitalised and known acronyms upper-case', () => {
    expect(storyTitle('ethiopia-red-sea-access-rhetoric')).toBe('Ethiopia Red Sea access rhetoric');
    expect(storyTitle('eebc-badme-ruling')).toBe('EEBC Badme ruling');
    expect(storyTitle('tplf-decline-tigray')).toBe('TPLF decline Tigray');
    expect(storyTitle('us-warning-ethiopia-assab')).toBe('US warning Ethiopia Assab');
    expect(storyTitle('red-tape-delays')).toBe('Red tape delays');
  });
});
