import { describe, expect, it } from 'vitest';
import { toPostText } from '@/lib/plain-text';

describe('toPostText', () => {
  it('keeps citations as text (url)', () => {
    expect(toPostText('The ruling is final ([EEBC 2002](https://pca-cpa.org/en/cases/99/)).'))
      .toBe('The ruling is final (EEBC 2002 (https://pca-cpa.org/en/cases/99/)).');
  });
  it('writes a link whose text is its URL once', () => {
    expect(toPostText('See [https://x.org/a_b](https://x.org/a_b)')).toBe('See https://x.org/a_b');
  });
  it('drops emphasis, headings and quotes but not underscores in URLs', () => {
    expect(toPostText('## Facts\n\n**Assab** is *Eritrean*.\n\n> quoted\n\nhttps://e.org/a_b_c'))
      .toBe('Facts\n\nAssab is Eritrean.\n\nquoted\n\nhttps://e.org/a_b_c');
  });
  it('keeps lists readable', () => {
    expect(toPostText('* one\n* two\n1. first')).toBe('- one\n- two\n1. first');
  });
  it('unescapes Markdown escapes', () => {
    expect(toPostText('1\\. Not a list \\*really\\*')).toBe('1. Not a list *really*');
  });
});
