import { describe, expect, it } from 'vitest';
import { detectLang, mentionsEritrea } from '@/lib/lang';

describe('detectLang', () => {
  it('tells Tigrinya from Amharic', () => {
    expect(detectLang('ኣብ ኤርትራ ዝርከብ ህዝቢ ናይ ሰላም ድሌት ኣለዎ እዩ ከኣ ብዛዕባ እዚ ኣዝዩ ይሓስብ')).toBe('ti');
    expect(detectLang('የኢትዮጵያ መንግስት ወደ ቀይ ባህር ለመድረስ እንደሚፈልግ ገልጿል ይህ ጉዳይ ውስጥ ግን ነው')).toBe('am');
  });
  it('detects Arabic and leaves Latin to the model', () => {
    expect(detectLang('إريتريا دولة تقع على البحر الأحمر')).toBe('ar');
    expect(detectLang('Eritrea is on the Red Sea')).toBeNull();
  });
});

describe('mentionsEritrea', () => {
  it('matches terms in every monitored script', () => {
    expect(mentionsEritrea('Port of ASSAB')).toBe(true);
    expect(mentionsEritrea('ዜና ኤርትራ')).toBe(true);
    expect(mentionsEritrea('أخبار إريتريا')).toBe(true);
    expect(mentionsEritrea('Kenya election results')).toBe(false);
  });
});
