import { describe, expect, it } from 'vitest';
import { mentionToken, mentionedIds, renderMentions, plainMentions } from '@/lib/mentions';

describe('mentions', () => {
  const body = `Can ${mentionToken('Selam T', 'u1')} check this? cc ${mentionToken('Abel', 'u2')} and ${mentionToken('Selam T', 'u1')}`;
  it('finds each mentioned id once', () => expect(mentionedIds(body)).toEqual(['u1', 'u2']));
  it('renders names, not tokens', () => {
    expect(renderMentions(body)).toBe('Can **@Selam T** check this? cc **@Abel** and **@Selam T**');
    expect(plainMentions(body)).toBe('Can @Selam T check this? cc @Abel and @Selam T');
  });
  it('strips brackets from names so a token cannot be broken', () => expect(mentionToken('a]b[c', 'x')).toBe('@[abc](user:x)'));
  it('ignores look-alikes without an id', () => expect(mentionedIds('@[Name](https://x.y)')).toEqual([]));
});
