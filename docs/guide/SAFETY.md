# Safety and trust

## No language model decides a flag

Flags come from deterministic rules over structured data (scores, labs, medications), with thresholds in versioned configuration. Language models are used only to read notes, write briefs and explanations, answer questions, and write the clinic brief, and always with their sources.

## Every output is traceable

- Each flag records its triggering data points, the rule and its version, the rule set's validation status, and the guideline citation.
- Each brief sentence links to its source; the verifier's removals are shown.
- Each language-model call records the model, the prompt and its version, and what it was about (by reference, never the clinical text).
- Every action by a person is in the audit log.

## Prompts, not prescriptions

Flags are worded as prompts for review ("consider a tapering review"), never as instructions ("reduce the dose"). Generated text is checked for instruction-like wording, which is removed.

## Clinical validation

Default thresholds follow published EULAR and EMA concepts and are marked **unvalidated** until a clinical lead approves a rule-set version. Simulation parameters, drug monitoring intervals and questionnaire wording are also listed for clinical review.

## Privacy

EU hosting by default, role-based access, two-factor sign-in, an append-only audit log, and a model gateway (LMGuard) that can route every task to local open-weight models, so data need not leave the server.

## What this prototype is not

A research prototype on **synthetic patients**. It is not a medical device and must not be used for clinical decisions. The experimental risk model is trained on synthetic data and is not clinically valid.

The path from here: validation on registry data through research collaborations, a pilot at a clinic, and then CE marking as medical device software (MDR class IIa, IEC 62304, ISO 14971).
