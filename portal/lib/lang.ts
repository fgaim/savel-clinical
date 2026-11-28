/**
 * Cheap, local language and relevance signals (no LLM). Ge'ez script is shared by Tigrinya
 * and Amharic, so they are told apart by frequent function words.
 */
const ETHIOPIC = /[ሀ-፿]/g;
const ARABIC = /[؀-ۿ]/g;
const LATIN = /[A-Za-z]/g;

// Frequent words that are distinctive for each language.
const TI = [
  'ኣብ', 'ናይ', 'እዩ', 'ኢዩ', 'ምስ', 'ከኣ', 'ኣሎ', 'ኣለዉ', 'ኣይ', 'እዚ', 'ስለ', 'ዝኾነ', 'ብዛዕባ', 'ኣዝዩ', 'ኣሕዋት',
  'ንም', 'ድማ', 'ካብ', 'ናብ', 'ከም', 'እቲ', 'እታ', 'እቶም', 'ነይሩ', 'ይኹን', 'መንግስቲ', 'ህዝቢ',
];
const AM = [
  'ነው', 'እና', 'ላይ', 'ወደ', 'ውስጥ', 'ይህ', 'ናቸው', 'ነበር', 'ግን', 'ስለ', 'ደግሞ', 'እንደ', 'የኢትዮጵያ', 'ሲሆን', 'ይሆናል',
  'ከ', 'ጋር', 'ሁሉ', 'ብቻ', 'እንጂ', 'ነገር', 'መንግስት', 'ህዝብ', 'አቶ', 'ጠቅላይ',
];

/** ISO 639-1 guess for non-Latin text; null for Latin script (left to the model). */
export function detectLang(text: string): string | null {
  const sample = text.slice(0, 4000);
  const eth = sample.match(ETHIOPIC)?.length ?? 0;
  const ar = sample.match(ARABIC)?.length ?? 0;
  const lat = sample.match(LATIN)?.length ?? 0;
  if (ar > eth && ar > lat) return 'ar';
  if (eth <= lat || eth < 10) return null;
  const words = sample.split(/[\s፡።፣፤!?.,:;()«»"']+/);
  let ti = 0, am = 0;
  for (const w of words) {
    if (TI.includes(w)) ti++;
    if (AM.includes(w)) am++;
  }
  if (ti === am) return null; // ambiguous Ge'ez text: let the model decide
  return ti > am ? 'ti' : 'am';
}

/** Terms that make an item worth an LLM look, in the scripts we monitor. */
export const ERITREA_TERMS = [
  'eritrea', 'eritrean', 'asmara', 'assab', 'massawa', 'isaias', 'afwerki', 'afewerki', 'pfdj', 'eplf', 'badme', 'red sea', 'eebc',
  'keren', 'barentu', 'senafe', 'tesseney', 'teseney', 'nakfa', 'dekemhare', 'sawa', 'adi keyh', 'mendefera', 'ghinda', 'dahlak', 'hanish', 'zalanbessa', 'tsorona', 'algiers agreement',
  'ኤርትራ', 'ኤርትራዊ', 'ኤርትራውያን', 'ኤርትራዊያን', 'ኣስመራ', 'አስመራ', 'ዓሰብ', 'አሰብ', 'ኣሰብ', 'ምጽዋዕ', 'ምፅዋ', 'ኢሳይያስ', 'ሻዕቢያ', 'ሻዕብያ', 'ህግደፍ', 'ህዝባዊ ግንባር', 'ቀይ ባሕር', 'ቀይ ባህር', 'ቀይሕ ባሕሪ', 'ባድመ',
  'ከረን', 'ባረንቱ', 'ሰነፈ', 'ተሰነይ', 'ናቕፋ', 'ደቀምሓረ', 'ሳዋ', 'ዓዲ ቐይሕ', 'መንደፈራ', 'ጊንዳዕ', 'ዳህላክ', 'ዛላንበሳ', 'ጾሮና', 'ቡረ',
  'إريتريا', 'ارتريا', 'إرتريا', 'أسمرة', 'أسمرا', 'عصب', 'مصوع', 'أفورقي', 'أسياس', 'البحر الأحمر', 'ساوا', 'بادمي', 'دهلك', 'الجبهة الشعبية',
];

export function mentionsEritrea(text: string): boolean {
  const t = text.toLowerCase();
  return ERITREA_TERMS.some((term) => t.includes(term));
}
