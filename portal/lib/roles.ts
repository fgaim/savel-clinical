import type { Role } from '@/generated/prisma/client';

/**
 * The roles and what each may do: the single source for the matrix in the Guide and in
 * Admin → Users. Staff roles are cumulative (each capability names the lowest staff role that
 * has it); PATIENT is separate and only reaches the patient portal. The checks themselves are
 * requireAuth()/hasRole() in the actions and pages, so keep the two in step when either changes.
 */
export const ROLES: { role: Role; label: string; summary: string }[] = [
  { role: 'PATIENT', label: 'Patient', summary: 'Sees their own record in plain language, answers questionnaires and keeps a symptom diary. Never sees flags or risk scores.' },
  { role: 'NURSE', label: 'Specialist nurse', summary: 'Works the worklist: safety-lab monitoring, patient-reported data follow-up, flag review.' },
  { role: 'CLINICIAN', label: 'Rheumatologist', summary: 'Everything clinical: patients, flags, pre-visit briefs, the assistant and cohort insights. Drafts rule changes.' },
  { role: 'CLINICAL_LEAD', label: 'Clinical lead', summary: 'Approves rule versions for clinical use (two-person rule: never their own).' },
  { role: 'ADMIN', label: 'Admin', summary: 'Runs the platform: people, models, prompts, schedules, data, spend and the audit log.' },
];

export const STAFF_ROLES = ['NURSE', 'CLINICIAN', 'CLINICAL_LEAD', 'ADMIN'] as const satisfies readonly Role[];

export const roleLabel = (r: Role) => ROLES.find((x) => x.role === r)?.label ?? r;

export const ROLE_MATRIX: { area: string; rows: { can: string; min: Role; note?: string }[] }[] = [
  { area: 'Patients', rows: [
    { can: 'See their own timeline, answer questionnaires and keep a diary', min: 'PATIENT', note: 'Patients only see their own record' },
    { can: 'Read the patient list, timelines, notes and extracted facts', min: 'NURSE' },
    { can: 'Generate and export pre-visit briefs', min: 'NURSE' },
    { can: 'Ask the assistant about a patient or the evidence', min: 'NURSE' },
    { can: 'Mark patient-reported data as reviewed', min: 'NURSE' },
    { can: 'Register a patient and edit their details', min: 'NURSE' },
    { can: 'Record an assessment (DAS28-CRP and CDAI are computed from the components)', min: 'NURSE' },
    { can: 'Retract an assessment entered in error, with a reason', min: 'NURSE', note: 'Your own; a rheumatologist can retract any. It stays in the record, struck through' },
    { can: 'Record screening results, vaccinations, pregnancy status and teriflunomide levels', min: 'NURSE', note: 'Retractable with a reason when entered in the Portal; kept, marked entered in error' },
    { can: 'Invite a patient to the patient portal, or turn their access off', min: 'NURSE' },
    { can: 'Close a record (left monitoring) or reopen it; mark one entered in error', min: 'CLINICIAN', note: 'Records are never deleted to correct them' },
    { can: 'Permanently delete a record marked entered in error', min: 'ADMIN', note: 'Only that state; the audit log keeps that it existed' },
  ] },
  { area: 'Flags', rows: [
    { can: 'Read the worklist and flag details', min: 'NURSE' },
    { can: 'Acknowledge, snooze, comment and assign flags', min: 'NURSE' },
    { can: 'Dismiss a flag with a reason', min: 'CLINICIAN' },
    { can: 'See the experimental risk model', min: 'CLINICIAN', note: 'Synthetic data, not clinically valid' },
  ] },
  { area: 'Rules', rows: [
    { can: 'Read the active rules, thresholds and versions', min: 'NURSE' },
    { can: 'Draft a new rule version, backtest it and submit it for approval', min: 'CLINICIAN' },
    { can: 'Approve or return a rule version; activate it', min: 'CLINICAL_LEAD', note: 'Two-person rule: not a version you authored' },
  ] },
  { area: 'Evidence', rows: [
    { can: 'Search and read the knowledge base', min: 'NURSE' },
    { can: 'Add and re-ingest knowledge base documents', min: 'CLINICIAN' },
    { can: 'Cohort insights and the evaluation dashboard', min: 'CLINICIAN' },
  ] },
  { area: 'Admin Area', rows: [
    { can: 'Configuration: models per task, features, pipeline, budgets, schedules', min: 'ADMIN' },
    { can: 'Prompts: view versions, edit (guardrails stay code-locked)', min: 'ADMIN' },
    { can: 'People: invite staff, change roles, disable, reset passwords and two-factor', min: 'ADMIN', note: 'Patient accounts are invited from the patient record' },
    { can: 'Synthetic data: regenerate the cohort', min: 'ADMIN' },
    { can: 'Jobs, schedules, LLM spend and the audit log', min: 'ADMIN' },
  ] },
];

const RANK: Record<Role, number> = { PATIENT: 0, NURSE: 1, CLINICIAN: 2, CLINICAL_LEAD: 3, ADMIN: 4 };
/** Staff ranks are cumulative; a patient has no staff capability and staff are never "patients". */
export const roleHas = (role: Role, min: Role) => (min === 'PATIENT' ? role === 'PATIENT' : RANK[role] >= RANK[min]);
export const isStaff = (role: Role) => role !== 'PATIENT';
