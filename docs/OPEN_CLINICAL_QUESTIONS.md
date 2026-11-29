# Open Clinical Questions & Technical Risks (Spec §7)

Use this list during clinician walkthroughs and SRQ / hospital research discussions.

## Questions Requiring Clinical Rheumatology Input

1. **Disease-activity indices in Swedish practice:** Which indices do Swedish rheumatology clinics and SRQ (Svensk Reumatologis Kvalitetsregister) rely on most consistently in routine care — DAS28-CRP, DAS28-ESR, CDAI, or SDAI — and how should IL-6 inhibitors (e.g., tocilizumab) be handled where CRP is suppressed?
2. **Sustained remission definition for tapering review (R4):** Should the default threshold be 6 months or 12 months of sustained remission? Should it require Boolean/CDAI remission in addition to DAS28-CRP < 2.6, and must glucocorticoids be fully discontinued first?
3. **Drug-specific safety monitoring intervals (R6):** Confirm Swedish regional clinic intervals for CBC, ALT, and creatinine across methotrexate, leflunomide, sulfasalazine, TNFis, IL-6is, rituximab, and JAK inhibitors (initiation vs. stable maintenance).
4. **Alert fatigue & workflow ownership:** Which of R1–R8 would rheumatologists vs. specialist nurses actually act on, and which should be muted or downgraded to Info? What flag volume per clinic day is tolerable?
5. **Swedish clinical note conventions:** What abbreviations, dictation patterns, and EHR templates (Cambio Cosmic, TakeCare, Millennium) are most common in Swedish rheumatology notes?
6. **Registry variables for a future real risk model:** Which longitudinal variables (serology titers, erosions, smoking, BMI, prior bDMARD failures, PRO trajectories, adherence) would SRQ or regional data lakes reliably provide for a clinically valid flare-prediction model?

7. **Simulation realism (v2):** The cohort is calibrated to roughly 44% on advanced therapy, about 80% at target, 22% on glucocorticoids, and about 50% flare within 12 months of a taper. Are these right for a Swedish university clinic? The parameters are in `config/synthetic/ra-cohort.v2.yaml`: inertia, response rates, flare risk factors after tapering (ACPA, remission duration, csDMARD co-therapy, smoking).
8. **EULAR 2022 recommendation wording and numbering:** Rule citations name the concepts but not verbatim recommendation numbers. Confirm them against the publication, and upload the full open-access PDF to the knowledge base.
9. **Patient-reported instruments:** The portal uses simplified HAQ-DI and RAPID3 wording. Which validated Swedish versions and licences should replace them (and which does SRQ use)?
10. **What patients should see:** The portal shows the patient's own DAS28 in plain language and their next blood-test window, never flags or risk. Is that the right line for patients and for MDR classification?
11. **Who acts on what:** By default, monitoring flags (R6, R8) suggest a specialist nurse and treatment flags (R2–R5, R7) a rheumatologist. Does that match clinic workflow?
12. **R3 v1.1, combining DAS28-CRP and CDAI:** v1.1 scores the latest visit as (DAS28-CRP − 3.2) + (CDAI − 10) / 7 and flags above 0.15, or above −0.4 when the previous visit was above target. Is a composite of two indices acceptable for a treat-to-target prompt, and is 7 CDAI points per DAS28 point a sensible scale?
13. **R4 v1.1, transient readings:** Sustained remission now tolerates one reading in low activity (2.6–3.2) between remission readings, over at least 150 days. Does that match how clinicians judge "sustained"?
14. **R2 v1.1, response not yet assessed:** When disease was above target (DAS28-CRP > 3.2) at a treatment change and there is no follow-up assessment 90 days later, R2 now prompts "consider response assessment". Against the synthetic ground truth only about half of these patients have truly not improved, so it is a process prompt, not an outcome one. Is 90 days right, should the baseline cut-off be higher (e.g. 4.0 trades recall for precision), and should it be a separate rule?

## Technical Risks Tracked

- **Extraction accuracy on messy real-world notes:** Synthetic notes follow clean patterns; real Swedish clinical notes contain shorthand, negation ("ingen svullnad"), and copy-pasted medication lists. Mitigation: keep extracted facts separate from structured records, store exact spans/quotes, and require clinician verification on conflicts.
- **Flag volume / alert fatigue:** Default rules may over-fire if patients have multiple concurrent issues (e.g., R3 + R5 + R6). Mitigation: consolidate safety lab flags per patient (implemented in R6) and make all rule thresholds/windows versioned YAML config.
- **Commercial vs. local open-weight models:** EU hospital pilots may require zero external API calls. Mitigation: all LLM traffic routes through LMGuard (LiteLLM), allowing drop-in swap to local Ollama/vLLM endpoints via `OLLAMA_API_BASE` with zero portal code changes.
- **Risk model explainability & validity:** Synthetic ML metrics only validate pipeline mechanics. Mitigation: prominent *"Experimental — trained on synthetic data — not clinically valid"* watermark on every API response and UI card, plus per-feature attributions.
- **Pre-visit brief verification:** An LLM verifier checks each claim against its cited sources. In the first live runs it removed about 10% of drafted claims, mostly absence statements and unsupported trends. Mitigation: keep the claim-level verifier on by default, show removals to the reader, and measure its catch rate on planted false claims in every evaluation.
- **Small-event risk models:** About 70 tapers in a 1,000-patient clinic is too few to train on. Mitigation (implemented): develop on a separate synthetic development cohort, select the model by out-of-fold AUROC, and validate externally on the clinic's own tapers. With registry data, the same pipeline applies.
