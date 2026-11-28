# Open Clinical Questions & Technical Risks (Spec §7)

Use this list during clinician walkthroughs and SRQ / hospital research discussions.

## Questions Requiring Clinical Rheumatology Input

1. **Disease-activity indices in Swedish practice:** Which indices do Swedish rheumatology clinics and SRQ (Svensk Reumatologis Kvalitetsregister) rely on most consistently in routine care — DAS28-CRP, DAS28-ESR, CDAI, or SDAI — and how should IL-6 inhibitors (e.g., tocilizumab) be handled where CRP is suppressed?
2. **Sustained remission definition for tapering review (R4):** Should the default threshold be 6 months or 12 months of sustained remission? Should it require Boolean/CDAI remission in addition to DAS28-CRP < 2.6, and must glucocorticoids be fully discontinued first?
3. **Drug-specific safety monitoring intervals (R6):** Confirm Swedish regional clinic intervals for CBC, ALT, and creatinine across methotrexate, leflunomide, sulfasalazine, TNFis, IL-6is, rituximab, and JAK inhibitors (initiation vs. stable maintenance).
4. **Alert fatigue & workflow ownership:** Which of R1–R8 would rheumatologists vs. specialist nurses actually act on, and which should be muted or downgraded to Info? What flag volume per clinic day is tolerable?
5. **Swedish clinical note conventions:** What abbreviations, dictation patterns, and EHR templates (Cambio Cosmic, TakeCare, Millennium) are most common in Swedish rheumatology notes?
6. **Registry variables for a future real risk model:** Which longitudinal variables (serology titers, erosions, smoking, BMI, prior bDMARD failures, PRO trajectories, adherence) would SRQ or regional data lakes reliably provide for a clinically valid flare-prediction model?

## Technical Risks Tracked

- **Extraction accuracy on messy real-world notes:** Synthetic notes follow clean patterns; real Swedish clinical notes contain shorthand, negation ("ingen svullnad"), and copy-pasted medication lists. Mitigation: keep extracted facts separate from structured records, store exact spans/quotes, and require clinician verification on conflicts.
- **Flag volume / alert fatigue:** Default rules may over-fire if patients have multiple concurrent issues (e.g., R3 + R5 + R6). Mitigation: consolidate safety lab flags per patient (implemented in R6) and make all rule thresholds/windows versioned YAML config.
- **Commercial vs. local open-weight models:** EU hospital pilots may require zero external API calls. Mitigation: all LLM traffic routes through LMGuard (LiteLLM), allowing drop-in swap to local Ollama/vLLM endpoints via `OLLAMA_API_BASE` with zero portal code changes.
- **Risk model explainability & validity:** Synthetic ML metrics only validate pipeline mechanics. Mitigation: prominent *"Experimental — trained on synthetic data — not clinically valid"* watermark on every API response and UI card, plus per-feature attributions.
