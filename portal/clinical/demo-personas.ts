/** What each synthetic demo persona is for (shown on the Demo personas page; accounts themselves come from the database). */
export const PERSONA_STORY: Record<string, string> = {
  'astrid.lindholm@clinical.savel.ai': 'Today’s clinic and visits, the worklist, pre-visit briefs, the assistant, cohort insights.',
  'mikael.sjoberg@clinical.savel.ai': 'A second clinician’s caseload: different patients and flags.',
  'amira.norberg@clinical.savel.ai': 'A rheumatologist in training; drafts rule changes for review.',
  'helena.engstrom@clinical.savel.ai': 'Approves or returns rule versions (two-person rule), weekly clinic brief.',
  'lena.berg@clinical.savel.ai': 'Safety-lab follow-up and patient-reported data on the worklist.',
  'karin.forsberg@clinical.savel.ai': 'A second nurse for assignment and @mention hand-offs.',
  'jonas.ek@clinical.savel.ai': 'Models per task, prompts, schedules, synthetic data, spend and the audit log.',
};
export const PATIENT_STORY = 'The patient portal: their own timeline in plain language (English or Swedish), questionnaires, symptom diary and visits.';
