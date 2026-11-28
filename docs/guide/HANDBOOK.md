# How it works

## Today

Your visits for the next days, each with the patient's latest disease activity, open flags and whether a pre-visit brief is ready. **Prepare brief** builds one in under a minute. Beside it: new red flags this week, patient-reported data waiting for review, and patients whose safety labs are overdue. Clinicians can switch between **My patients** and **Whole clinic**.

## The worklist

Every open flag, most severe and most recent first. Filter by rule, severity, drug class, region and status, or by **My patients** and **Assigned to me**. Save a filter as a view. Select several flags to acknowledge or snooze them together.

Severity always comes with a word, never colour alone: **Red** (review soon), **Amber** (review at the next opportunity), **Info** (current disease-activity category).

## Flags and their rules

| Rule | Prompts a review when | Severity |
| --- | --- | --- |
| R1 | Current activity category from the latest DAS28-CRP or CDAI | Info |
| R2 | No meaningful improvement about 3 months after starting or changing a DMARD | Amber |
| R3 | Remission or low activity not reached 6 months after the last change | Red |
| R4 | Remission for 6+ months on full-dose biologic or JAK inhibitor, no tapering review recorded | Amber |
| R5 | Glucocorticoids continued beyond 90 days | Amber |
| R6 | Safety labs overdue for a current drug (intervals per drug) | Red |
| R7 | Disease activity rose within 180 days of a dose reduction | Red |
| R8 | No disease-activity score for more than 7 months | Amber |

Rules run every night and whenever a patient's record changes. A flag **resolves itself** when its condition no longer holds. A dismissed or snoozed flag **reopens** if its triggering data changes.

On a flag you can **acknowledge** it (it stays on the patient until the condition clears), **snooze** it, **dismiss** it with a reason (clinicians), **comment** with @mentions, and **assign** it to a colleague. Every action is in the audit trail with the rule version that produced the flag.

## Rule versions

Thresholds and windows are configuration, not code. A clinician drafts a new version, sees the difference from the active one, and runs a **backtest** over the whole cohort: how many flags it adds and removes, and how precision and recall move against the synthetic ground truth. A **clinical lead who did not author it** approves it; only then does it become active and clinically validated.

## Pre-visit brief

Built only from the patient's record and open flags. Every sentence cites the data point it came from. A verifier checks each sentence against its sources: unsupported sentences and anything phrased as a treatment instruction are removed and listed. Export it as a PDF.

## Notes and extracted facts

Notes are read into structured facts (joint counts, CRP, scores, medications and doses, changes, symptoms, adverse events, plans), each with the exact quote it came from. Where a note disagrees with the structured record, both are kept and the conflict is marked; nothing is overwritten.

## Clinic brief

Every Monday: new and resolved flags, patients who reached or left target, tapering-review candidates, overdue monitoring and patient-reported data. Code computes every figure.

## Patient-reported data

Patients answer questionnaires (HAQ, RAPID3, pain and fatigue) and keep a symptom diary in the patient portal. Their answers appear in the timeline as patient-reported, and on Today until a nurse marks them reviewed. Patients never see flags or risk scores.
