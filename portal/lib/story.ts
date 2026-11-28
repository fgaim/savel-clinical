const UPPER = new Set(['eebc', 'tplf', 'tdf', 'enf', 'un', 'au', 'igad', 'eu', 'us', 'uk', 'uae', 'unhcr', 'ohchr', 'icc', 'ngo', 'eplf', 'pfdj', 'gerd', 'g7', 'g20']);
/** Names in story keys that a reader expects capitalised. */
const PROPER = new Set(['eritrea', 'eritrean', 'eritreans', 'ethiopia', 'ethiopian', 'ethiopians', 'asmara', 'assab', 'massawa', 'badme', 'tigray', 'tigrayan', 'amhara', 'afar', 'oromia', 'mekelle', 'addis', 'ababa', 'egypt', 'egyptian', 'sudan', 'sudanese', 'somalia', 'somaliland', 'djibouti', 'kenya', 'yemen', 'israel', 'russia', 'china', 'chinese', 'turkey', 'saudi', 'arabia', 'qatar', 'italy', 'italian', 'america', 'american', 'washington', 'abiy', 'isaias', 'afwerki', 'algiers', 'nile', 'africa', 'african', 'horn', 'rubio', 'trump']);

/** A story key ("ethiopia-red-sea-access-rhetoric") as words a reader expects ("Ethiopia Red Sea access rhetoric"). */
export function storyTitle(key: string): string {
  const raw = key.split('-').filter(Boolean);
  const words = raw.map((w, i) => {
    if (UPPER.has(w)) return w.toUpperCase();
    if (PROPER.has(w)) return w.charAt(0).toUpperCase() + w.slice(1);
    // "red sea": the sea, not the colour.
    if ((w === 'red' && raw[i + 1] === 'sea') || (w === 'sea' && raw[i - 1] === 'red')) return w.charAt(0).toUpperCase() + w.slice(1);
    return w;
  });
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
