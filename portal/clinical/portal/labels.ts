/** Display names for questionnaire kinds (staff views). */
export const QUESTIONNAIRE_LABEL: Record<string, string> = { haq_di: 'HAQ-DI', rapid3: 'RAPID3', vas: 'Pain, fatigue and global VAS', flare_diary: 'Symptom diary' };
export const questionnaireLabel = (k: string) => QUESTIONNAIRE_LABEL[k] ?? k;
