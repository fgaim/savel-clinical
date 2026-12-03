/** Audit-log actions in plain words, for pages people read (the audit log itself keeps the codes). */
const LABELS: Record<string, string> = {
  // Patients
  'patient.register': 'Registered a patient', 'patient.update': 'Edited patient details', 'patient.assessment': 'Recorded an assessment',
  'patient.assessment_retract': 'Retracted an assessment entered in error', 'patient.close': 'Closed a patient record', 'patient.reopen': 'Reopened a patient record',
  'patient.entered_in_error': 'Marked a patient record entered in error', 'patient.purge': 'Deleted a record entered in error',
  'patient.safety_record': 'Recorded screening or prevention data', 'patient.safety_retract': 'Retracted a screening or prevention entry',
  'pro.submit': 'Submitted a questionnaire or diary entry', 'pro.review': 'Reviewed patient-reported data', 'extraction.request': 'Asked for note extraction',
  // Flags and rules
  'flag.acknowledge': 'Acknowledged a flag', 'flag.snooze': 'Snoozed a flag', 'flag.dismiss': 'Dismissed a flag', 'flag.reopen': 'Reopened a flag',
  'flag.assign': 'Assigned a flag', 'flag.unassign': 'Unassigned a flag', 'flag.explain': 'Explained a flag', 'flag.explain_request': 'Asked for a flag explanation',
  'comment.create': 'Commented', 'comment.delete': 'Deleted a comment',
  'rules.run': 'Ran the rules', 'rules.run_request': 'Asked for a rules run', 'ruleset.draft': 'Drafted a rule version', 'ruleset.save': 'Edited a rule draft',
  'ruleset.backtest': 'Backtested a rule version', 'ruleset.backtest_request': 'Asked for a backtest', 'ruleset.submit': 'Submitted a rule version for approval',
  'ruleset.approve': 'Approved a rule version', 'ruleset.return': 'Returned a rule version',
  // Briefs, evidence, evaluation
  'summary.request': 'Asked for a pre-visit brief', 'summary.generate': 'Prepared a pre-visit brief', 'summary.verify': 'Verified a pre-visit brief', 'summary.pdf': 'Exported a pre-visit brief',
  'brief.create': 'Prepared the clinic brief', 'kb.add': 'Added evidence', 'kb.reingest': 'Re-ingested evidence', 'eval.run': 'Ran the evaluation', 'eval.complete': 'Completed an evaluation', 'risk.train': 'Trained the risk model',
  'chat.share': 'Shared a chat', 'chat.unshare': 'Stopped sharing a chat', 'chat.delete': 'Deleted a chat',
  // Synthetic data and demo
  'cohort.regenerate': 'Regenerated the synthetic cohort', 'cohort.regenerate_request': 'Asked to regenerate the cohort', 'cohort.reanchor': 'Shifted the cohort to today',
  'demo.prime': 'Prepared demo content', 'demo.prime_request': 'Asked to prepare demo content', 'demo.switch': 'Loaded a demo persona', 'demo.return': 'Returned from a demo persona', 'demo.switch_refused': 'Was refused a demo persona',
  // Platform
  'config.update': 'Changed settings', 'config.reset': 'Reset a setting', 'prompt.save': 'Changed a prompt', 'prompt.reset': 'Reset a prompt',
  'schedule.save': 'Changed a schedule', 'schedule.run': 'Ran a scheduled job', 'job.retry': 'Retried a background job', 'job.retry_all': 'Retried failed background jobs',  'notifications.read': 'Marked notifications read', 'system.rekey': 'Re-keyed records to short IDs',
  // People
  'user.create': 'Invited someone', 'user.invite_link': 'Sent an invite link', 'user.reset_link': 'Sent a password reset link', 'user.invite_delete': 'Deleted an invite',
  'user.password_set_invite': 'Accepted an invite', 'user.password_set_reset': 'Reset their password', 'user.password_change': 'Changed password',
  'user.login': 'Signed in', 'user.login_mfa_failed': 'Failed a two-factor code', 'user.login_rate_limited': 'Was stopped after too many sign-in attempts',
  'user.mfa_enable': 'Turned on two-factor sign-in', 'user.mfa_disable': 'Turned off two-factor sign-in', 'user.mfa_reset': 'Reset someone’s two-factor sign-in',
  'user.name': 'Changed a member’s name', 'user.role': 'Changed a member’s role', 'user.status': 'Activated or deactivated an account', 'user.profile': 'Updated profile',
  'user.photo_set': 'Changed profile photo', 'user.photo_remove': 'Removed profile photo', 'user.datePrefs': 'Changed date & time settings',
  'user.email_notifications': 'Changed email notifications', 'user.email_weekly_brief': 'Changed brief emails',
};

export function auditLabel(action: string): string {
  return LABELS[action] ?? action.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** Where an audit target ("<kind>:<id>") lives in the Portal, if anywhere. */
export function auditHref(target: string | null): string | null {
  const [kind, id] = (target ?? '').split(':');
  if (!id) return null;
  return ({ patient: `/patients/${id}`, flag: `/flags/${id}`, ruleset: `/rules/versions/${id}`, brief: `/briefs/${id}`, kb: `/knowledge/${id}`, user: `/admin/users/${id}`, prompt: `/admin/prompts/${id}` } as Record<string, string>)[kind] ?? null;
}
