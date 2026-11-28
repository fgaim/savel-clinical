/**
 * Patient-reported questionnaires for the patient portal (FHIR QuestionnaireResponse). Scored by
 * code; the scores become patient-reported observations in the clinical timeline. Simplified
 * forms for a synthetic-data prototype: the validated instruments' licensing and exact wording are
 * listed as an open question for the clinical advisor (docs/OPEN_CLINICAL_QUESTIONS.md).
 */
export type QuestionnaireKind = 'haq_di' | 'rapid3' | 'vas' | 'flare_diary';

type Item = { id: string; text: string; sv: string; kind: 'scale4' | 'vas' | 'yesno' | 'number'; max?: number };

const SCALE4 = ['Without any difficulty', 'With some difficulty', 'With much difficulty', 'Unable to do'];
const SCALE4_SV = ['Utan svårighet', 'Med viss svårighet', 'Med stor svårighet', 'Kan inte'];

export const QUESTIONNAIRES: Record<QuestionnaireKind, { title: string; sv: string; minutes: number; intro: string; items: Item[] }> = {
  haq_di: {
    title: 'Daily activities (HAQ)', sv: 'Dagliga aktiviteter (HAQ)', minutes: 3,
    intro: 'Over the past week, are you able to…',
    items: [
      { id: 'dressing', text: 'Dress yourself, including tying shoelaces and doing buttons?', sv: 'Klä dig, inklusive knyta skosnören och knäppa knappar?', kind: 'scale4' },
      { id: 'arising', text: 'Stand up from a straight chair?', sv: 'Resa dig från en stol utan armstöd?', kind: 'scale4' },
      { id: 'eating', text: 'Cut your meat?', sv: 'Skära kött?', kind: 'scale4' },
      { id: 'walking', text: 'Walk outdoors on flat ground?', sv: 'Gå utomhus på plan mark?', kind: 'scale4' },
      { id: 'hygiene', text: 'Wash and dry your entire body?', sv: 'Tvätta och torka hela kroppen?', kind: 'scale4' },
      { id: 'reach', text: 'Reach and get down a 2 kg object from just above your head?', sv: 'Sträcka dig och ta ner ett 2 kg föremål från strax ovanför huvudet?', kind: 'scale4' },
      { id: 'grip', text: 'Open car doors?', sv: 'Öppna bildörrar?', kind: 'scale4' },
      { id: 'activities', text: 'Run errands and shop?', sv: 'Uträtta ärenden och handla?', kind: 'scale4' },
    ],
  },
  rapid3: {
    title: 'RAPID3', sv: 'RAPID3', minutes: 2,
    intro: 'Function, pain and overall wellbeing over the past week.',
    items: [
      { id: 'f_dress', text: 'Dress yourself?', sv: 'Klä dig?', kind: 'scale4' },
      { id: 'f_bed', text: 'Get in and out of bed?', sv: 'Gå i och ur sängen?', kind: 'scale4' },
      { id: 'f_cup', text: 'Lift a full cup or glass to your mouth?', sv: 'Lyfta en full kopp eller ett glas till munnen?', kind: 'scale4' },
      { id: 'f_walk', text: 'Walk outdoors on flat ground?', sv: 'Gå utomhus på plan mark?', kind: 'scale4' },
      { id: 'f_wash', text: 'Wash and dry your entire body?', sv: 'Tvätta och torka hela kroppen?', kind: 'scale4' },
      { id: 'f_bend', text: 'Bend down to pick up clothing from the floor?', sv: 'Böja dig ner och plocka upp kläder från golvet?', kind: 'scale4' },
      { id: 'f_tap', text: 'Turn regular taps on and off?', sv: 'Vrida på och av vanliga kranar?', kind: 'scale4' },
      { id: 'f_car', text: 'Get in and out of a car?', sv: 'Gå i och ur en bil?', kind: 'scale4' },
      { id: 'f_walk3', text: 'Walk two kilometres?', sv: 'Gå två kilometer?', kind: 'scale4' },
      { id: 'f_sport', text: 'Participate in recreation and sports as you would like?', sv: 'Delta i fritidsaktiviteter och idrott som du vill?', kind: 'scale4' },
      { id: 'pain', text: 'How much pain have you had? (0 = none, 100 = as bad as it could be)', sv: 'Hur mycket smärta har du haft? (0 = ingen, 100 = värsta tänkbara)', kind: 'vas' },
      { id: 'global', text: 'Considering everything, how are you doing? (0 = very well, 100 = very poorly)', sv: 'Med allt inräknat, hur mår du? (0 = mycket bra, 100 = mycket dåligt)', kind: 'vas' },
    ],
  },
  vas: {
    title: 'Pain, fatigue and wellbeing', sv: 'Smärta, trötthet och välbefinnande', minutes: 1,
    intro: 'Slide to show how you have felt over the past week.',
    items: [
      { id: 'pain', text: 'Pain', sv: 'Smärta', kind: 'vas' },
      { id: 'fatigue', text: 'Fatigue', sv: 'Trötthet', kind: 'vas' },
      { id: 'global', text: 'Overall, how much does your arthritis affect you?', sv: 'Hur mycket påverkar din artrit dig totalt sett?', kind: 'vas' },
    ],
  },
  flare_diary: {
    title: 'Symptom diary', sv: 'Symtomdagbok', minutes: 1,
    intro: 'Tell your care team how you are today. They will see it before your next visit.',
    items: [
      { id: 'flare', text: 'Do you think you are having a flare?', sv: 'Tror du att du har ett skov?', kind: 'yesno' },
      { id: 'stiffness', text: 'Morning stiffness today (minutes)', sv: 'Morgonstelhet idag (minuter)', kind: 'number', max: 600 },
      { id: 'swollen', text: 'How many joints are swollen?', sv: 'Hur många leder är svullna?', kind: 'number', max: 28 },
      { id: 'pain', text: 'Pain today', sv: 'Smärta idag', kind: 'vas' },
    ],
  },
};

export const SCALE4_LABELS = { en: SCALE4, sv: SCALE4_SV };

type Scored = { scores: Record<string, number | boolean>; observations: { code: string; value: number; unit: string }[]; summary: string; error?: string };

export function scoreQuestionnaire(kind: QuestionnaireKind, answers: Record<string, string>): Scored {
  const def = QUESTIONNAIRES[kind];
  const val = (id: string) => answers[id];
  for (const it of def.items) {
    const v = val(it.id);
    if (v === undefined || v === '') return { scores: {}, observations: [], summary: '', error: 'Please answer every question.' };
    const n = Number(v);
    if (it.kind === 'scale4' && !(n >= 0 && n <= 3)) return { scores: {}, observations: [], summary: '', error: 'Invalid answer.' };
    if (it.kind === 'vas' && !(n >= 0 && n <= 100)) return { scores: {}, observations: [], summary: '', error: 'Invalid answer.' };
    if (it.kind === 'number' && !(n >= 0 && n <= (it.max ?? 1000))) return { scores: {}, observations: [], summary: '', error: `${it.text}: a number from 0 to ${it.max}.` };
  }
  const n = (id: string) => Number(val(id));
  if (kind === 'haq_di') {
    const haq = Math.round((def.items.reduce((s, it) => s + n(it.id), 0) / def.items.length) * 8) / 8;
    return { scores: { haq_di: haq }, observations: [{ code: 'HAQ-DI', value: haq, unit: 'score' }], summary: `HAQ-DI ${haq.toFixed(3)}` };
  }
  if (kind === 'rapid3') {
    const fn = def.items.filter((i) => i.id.startsWith('f_')).reduce((s, it) => s + n(it.id), 0) / 3; // 0-10
    const pain = n('pain') / 10;
    const global = n('global') / 10;
    const total = Math.round((fn + pain + global) * 10) / 10;
    const band = total <= 3 ? 'near remission' : total <= 6 ? 'low severity' : total <= 12 ? 'moderate severity' : 'high severity';
    return { scores: { rapid3: total, function: Math.round(fn * 10) / 10, pain: n('pain'), global: n('global'), band: 0 }, observations: [{ code: 'RAPID3', value: total, unit: 'score' }, { code: 'PAIN-VAS', value: n('pain'), unit: 'mm' }, { code: 'PGA', value: n('global'), unit: 'mm' }], summary: `RAPID3 ${total} (${band})` };
  }
  if (kind === 'vas') {
    return { scores: { pain: n('pain'), fatigue: n('fatigue'), global: n('global') }, observations: [{ code: 'PAIN-VAS', value: n('pain'), unit: 'mm' }, { code: 'FATIGUE-VAS', value: n('fatigue'), unit: 'mm' }, { code: 'PGA', value: n('global'), unit: 'mm' }], summary: `Pain ${n('pain')}, fatigue ${n('fatigue')}, global ${n('global')}` };
  }
  const flare = val('flare') === '1';
  return {
    scores: { flare, stiffness_min: n('stiffness'), swollen_self: n('swollen'), pain: n('pain') },
    observations: [{ code: 'PAIN-VAS', value: n('pain'), unit: 'mm' }, { code: 'MORNING-STIFFNESS', value: n('stiffness'), unit: 'min' }],
    summary: `${flare ? 'Reports a flare. ' : ''}Stiffness ${n('stiffness')} min, ${n('swollen')} swollen joints (self-reported), pain ${n('pain')}`,
  };
}
