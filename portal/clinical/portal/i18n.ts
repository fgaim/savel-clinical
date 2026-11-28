/** Patient portal wording, English and Swedish (the patient's language in Settings → Profile). */
export type Locale = 'en' | 'sv';

const T = {
  hello: { en: 'Hello', sv: 'Hej' },
  subtitle: { en: 'Your rheumatoid arthritis care, in one place.', sv: 'Din vård för reumatoid artrit, samlad på ett ställe.' },
  activity: { en: 'Disease activity', sv: 'Sjukdomsaktivitet' },
  activityExplain: { en: 'Your care team measures how active your arthritis is with a score called DAS28. Lower is better.', sv: 'Ditt vårdteam mäter hur aktiv din artrit är med ett mått som kallas DAS28. Lägre är bättre.' },
  lastVisitScore: { en: 'At your last check on {date}, your score was {value}:', sv: 'Vid din senaste kontroll {date} var ditt värde {value}:' },
  remission: { en: 'in the remission range', sv: 'i remission' },
  low: { en: 'low activity', sv: 'låg aktivitet' },
  moderate: { en: 'moderate activity', sv: 'måttlig aktivitet' },
  high: { en: 'high activity', sv: 'hög aktivitet' },
  medicines: { en: 'Your medicines', sv: 'Dina läkemedel' },
  since: { en: 'since', sv: 'sedan' },
  reduced: { en: 'reduced dose', sv: 'minskad dos' },
  nextVisit: { en: 'Next visit', sv: 'Nästa besök' },
  noVisit: { en: 'No visit booked. Your clinic will contact you.', sv: 'Inget besök bokat. Mottagningen kontaktar dig.' },
  bloodTests: { en: 'Blood tests', sv: 'Blodprover' },
  lastTests: { en: 'Your last blood tests were on {date}.', sv: 'Dina senaste blodprover togs {date}.' },
  testsAround: { en: 'Your medicines are usually checked about every {n} days, so the next tests are due around {date}.', sv: 'Dina läkemedel kontrolleras ungefär var {n}:e dag, så nästa prover bör tas runt {date}.' },
  tellUs: { en: 'Tell your care team how you are', sv: 'Berätta för ditt vårdteam hur du mår' },
  tellUsText: { en: 'Answers go straight to your record, so your rheumatologist and nurse see them before your next visit.', sv: 'Svaren hamnar direkt i din journal, så att din läkare och sjuksköterska ser dem före nästa besök.' },
  questionnaires: { en: 'Questionnaires', sv: 'Frågeformulär' },
  diary: { en: 'Symptom diary', sv: 'Symtomdagbok' },
  minutes: { en: 'about {n} min', sv: 'cirka {n} min' },
  lastDone: { en: 'last answered {date}', sv: 'senast besvarat {date}' },
  never: { en: 'not answered yet', sv: 'inte besvarat än' },
  start: { en: 'Start', sv: 'Starta' },
  submit: { en: 'Send to my care team', sv: 'Skicka till mitt vårdteam' },
  thanks: { en: 'Thank you. Your care team will see your answers.', sv: 'Tack. Ditt vårdteam ser dina svar.' },
  recent: { en: 'Your recent answers', sv: 'Dina senaste svar' },
  visits: { en: 'Visits and labs', sv: 'Besök och prover' },
  pastVisits: { en: 'Past visits', sv: 'Tidigare besök' },
  upcoming: { en: 'Upcoming', sv: 'Kommande' },
  note: { en: 'Anything else you want your care team to know? (optional)', sv: 'Något mer du vill att vårdteamet ska veta? (valfritt)' },
  none: { en: 'None', sv: 'Ingen' },
  worst: { en: 'Worst', sv: 'Värst' },
  yes: { en: 'Yes', sv: 'Ja' },
  no: { en: 'No', sv: 'Nej' },
  urgent: { en: 'This portal is not for urgent matters. If you feel very unwell, call your clinic or 1177.', sv: 'Portalen är inte till för akuta ärenden. Om du mår mycket dåligt, ring mottagningen eller 1177.' },
  synthetic: { en: 'A demonstration with synthetic data.', sv: 'En demonstration med syntetiska data.' },
  trend: { en: 'Your scores over the last three years', sv: 'Dina värden de senaste tre åren' },
} as const;

export type Key = keyof typeof T;

export function t(locale: Locale, key: Key, vars: Record<string, string | number> = {}): string {
  let s: string = T[key][locale] ?? T[key].en;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export const fmtDate = (d: Date | string, locale: Locale) => new Intl.DateTimeFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));
