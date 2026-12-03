# Savel Clinical — 10-minute demo

For partners, incubators, grant reviewers and investors. Every patient is synthetic; say so once, at the start.

## Before the demo (5 minutes, once)

1. `docker compose up -d` and open <http://localhost:3200>.
2. Sign in with **your own admin account** (the sign-in page lists no demo accounts) → Admin → Synthetic data:
   - if the cohort is behind today, **Shift … days forward**;
   - **Prepare demo content** (pre-visit briefs, explanations, clinic brief, evaluation, and a synthetic review history for the override rates; about 5 minutes and well under a dollar with the default models).
3. Optional, for a frozen demo: Admin → Configuration → Pipeline → **Demo mode: serve cached AI outputs**.

Every role below is reached from **Demo personas** in the sidebar: *Load* a persona, and **Return to …** in the amber banner. Switches last up to 2 hours and are audited under your own account.

## The story

### 1. The problem, in one screen (1 min) · landing page `/`

"A rheumatologist sees hundreds of patients who stay in care for life. The record is scattered; guidelines say when to escalate and when to consider tapering; knowing *which* patient needs that, and *when*, is the hard part."

### 2. Monday morning (2 min) · load **Dr. Astrid Lindholm**

- **Today**: her visits, each with latest activity, open flags and a brief already prepared; new red flags; patient-reported data from the portal; overdue safety labs.
- **⌘K**: type a name to jump to any patient or flag.

### 3. One patient, years in one view (2 min) · open a patient from Today

- **Timeline**: DAS28-CRP over years on activity bands, every regimen as a swimlane (tapers lighter), visits and patient-reported entries, flag pins at their onset. Drag the slider back to diagnosis.
- **Visits and notes**: facts highlighted in the note where they were read; a note that disagrees with the record is marked, and both are kept.
- **Pre-visit brief**: one page; every bullet links to its data point; the verifier panel lists what it removed and why. Export as PDF.

- **Record an assessment** (optional, 30 s): enter joint counts, CRP and the globals; DAS28-CRP and CDAI compute as you type. Save: the rules re-run and a flag opens or resolves on the spot. A mistyped entry is retracted with a reason and stays in the record, struck through. Edit shows the record's lifecycle: details, patient-portal invite, close or mark entered in error (never deleted to correct it).

### 3b. A year in a minute (1 min) · **Journey replay**

- Pick a story (one per rule, e.g. **Safety labs slipping** or **Flare after tapering**) and press **Play** at 4×. The record fills in week by week; the rules re-run every night on what was known that day; playback pauses when a flag opens.
- The flag card says when it opened relative to the next rheumatologist visit ("raised 7 days before the visit"), and, because the cohort is synthetic, when the simulated condition really began. The faint purple line is the simulation's true disease activity: what the measurements are noisy readings of.
- Read-only and deterministic: no model is called, nothing is written. Any patient can be replayed from **Replay year** on their page.

### 4. Why is this patient flagged? (2 min) · open a red flag

- The prompt for review ("possible under-treatment, consider treatment review"), the computed values, the triggering data, the **rule and its version**, the guideline passage, and a plain-language explanation.
- **Acknowledge / snooze / dismiss** with a reason from a fixed list (patient's choice, contraindication, already addressed, record incomplete, rule does not fit…), comment with @mention, assign to the nurse: everything in the audit trail.
- **Ask the assistant**: "What does the guideline say, and has this happened before?" It answers with citations, and says so when the sources don't support an answer.

### 5. The clinic, and the money (1 min) · **Cohort insights**

- Treat-to-target attainment over 24 months; **tapering-review candidates** (patients in sustained remission on full-dose biologics with no tapering review); safety-lab compliance; flags by clinician.

### 6. Trust, governance and validation (1.5 min)

- **Rules**: thresholds are versioned configuration. The version history shows 1.2.0 (R2 response assessment) and 1.3.0 (safety rules R9–R12: pre-treatment screening, pregnancy and teratogens, vaccinations, JAK inhibitor risk), each drafted, backtested and approved. As a clinician, draft your own (e.g. tapering review after 12 months instead of 6). Show the diff and the **backtest** (flags added and removed; precision and recall against ground truth). Then load **Dr. Helena Engström (Clinical lead)** to approve: the two-person rule.
- **Evaluation**: rules precision, recall and lead time against ground truth from the latent simulation, pooled over 13 dates across the past year; extraction baseline vs LLM; 100% of kept summary claims sourced; verifier catch rate on planted false claims; Q&A citation accuracy; cost per patient-month per model, including local models. **Clinician overrides**: per rule, how often flags are dismissed and why, next to precision; "rule or record" dismissals point at what to fix (the demo history is synthetic and labelled so).

### 7. The patient side (30 s) · load a **patient** persona

- Their own timeline in plain language (English or Swedish), questionnaires and a symptom diary. No flags or risk scores. Their answers appear on the clinician's Today.

## Close

"Clinical logic on structured data, language models only where language is, every output traceable, and the habits of regulated software from day one. Next: registry validation with a research partner, then a clinic pilot."

## If something goes wrong

- No briefs or explanations: the deterministic fallback still writes them (labelled "deterministic-template"); or switch on demo mode.
- Models unreachable: rules, flags, timelines and cohort insights never use a model and keep working.
