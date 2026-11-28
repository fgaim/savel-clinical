# Requirements traceability — Savel Clinical

Requirements → implementation → verification (a first step towards IEC 62304 lifecycle habits, spec §4.8). "Eval" means the evaluation harness (`portal/clinical/eval/harness.ts`, shown at `/eval`).

| Req | Spec | Requirement | Implementation | Verification |
| --- | --- | --- | --- | --- |
| REQ-01 | §1 | Non-clinical-use notice on exported documents (on-screen banner removed by owner decision, 2026-11-28); synthetic-data notices on sign-in, landing and patient portal | `app/api/patients/[id]/summary/pdf/route.ts`, `app/login/page.tsx`, `app/page.tsx` | PDF footer; visual check |
| REQ-02 | §2.1, §4.4 | Deterministic rules R1–R8; no LLM in the decision path | `clinical/rules/engine.ts`, `clinical/rules/run.ts` | `__tests__/unit/rules-golden.test.ts`; engine has no LLM import |
| REQ-03 | §2.2, §4.4 | Every flag records triggering data, computed values, rule id/version, validation status, citation, onset | `clinical/rules/engine.ts`, `ClinicalFlag` (schema), `/flags/[id]` | golden tests; flag page |
| REQ-04 | §2.3 | Clinical thresholds, windows, drug intervals and simulation parameters as versioned configuration, marked unvalidated | `config/rules`, `config/drugs`, `config/synthetic`, `RuleSet` table | Zod schemas on load and on save (`clinical/config-loader.ts`) |
| REQ-05 | §2.3, §4.4 | Rule changes are drafted, backtested and approved by a clinical lead who did not author them; flags stamp the version | `clinical/rules/active.ts`, `clinical/rules/backtest.ts`, `decideRuleSet` in `clinical/actions.ts`, `/rules/versions/[id]` | Two-person check in `decideRuleSet`; audit `ruleset.*` |
| REQ-06 | §2.4 | Human in the loop: acknowledge, dismiss with reason, snooze, reopen, comment, assign; all audited | `clinical/actions.ts`, `/flags/[id]`, `components/discussion.tsx` | Audit entries per action; flag audit trail |
| REQ-07 | §4.1 | Reproducible synthetic cohort, 200–1,000 patients, 2–10 years, visits every 3–6 months, tapering with flares, under- and over-treatment, bilingual noisy notes | `clinical/synthetic/simulator.ts`, `clinical/synthetic/notes.ts` | `clinical-pipeline.test.ts` (determinism, depth, DAS28 consistency, scenario coverage) |
| REQ-08 | §4.1, §5 | Ground-truth labels kept separate and computed from the latent disease state, never from the rules | `groundTruth` on `Patient`; `clinical/data/snapshot.ts` strips it for the engine | `clinical-pipeline.test.ts` (rules score well but not perfectly) |
| REQ-09 | §4.2 | Note extraction with exact spans and confidence; conflicts with the record kept and marked, never overwritten | `clinical/extraction/extractor.ts`, `clinical/extraction/run.ts` | `clinical-pipeline.test.ts`; eval (baseline vs LLM P/R, conflicts detected) |
| REQ-10 | §4.3 | Public knowledge sources with licence per source and passage citations | `config/knowledge/sources.yaml`, `clinical/knowledge/sync.ts`, `lib/kb-ingest.ts`, `lib/retrieval.ts` | `/knowledge`; eval Q&A |
| REQ-11 | §4.5 | Experimental risk model, labelled everywhere, developed on a separate synthetic cohort and externally validated | `clinical/risk/model.ts`, `clinical-py/app/main.py` | eval (OOF AUROC, external AUROC, calibration) |
| REQ-12 | §4.6 | Pre-visit brief: every kept claim cites a source; unsupported and instruction-like claims dropped and shown | `clinical/summary/generator.ts`, `clinical/prompts.ts` | `clinical-pipeline.test.ts`; eval (sourced share, verifier catch rate on planted false claims) |
| REQ-13 | §4.6 | Flag explanations and the assistant never instruct treatment; the assistant declines when unsupported | `clinical/explain.ts`, `clinical/assistant/tools.ts`, prompts (fixed guardrail) | `prompts.test.ts`; eval Q&A abstention |
| REQ-14 | §4.7 | Screens: worklist, patient timeline, flag detail, pre-visit summary, evidence Q&A, rules viewer, evaluation | `/worklist`, `/patients/[id]`, `/flags/[id]`, `/patients/[id]/summary`, `/chat`, `/rules`, `/eval` | Playwright tour (screenshots per role) |
| REQ-15 | §4.8 | Audit log of every flag change, user action and LLM call (prompt key, version, model, subject by reference) | `lib/audit.ts`, `lib/llm.ts` (`CallMeta`), `LlmUsage` | `/admin/audit`, `/admin/spend` |
| REQ-16 | §4.8 | Role-based access: patient, nurse, clinician, clinical lead, admin | `lib/roles.ts`, `lib/require-auth.ts` | `roles.test.ts` |
| REQ-17 | §2.5 | Model-agnostic: every LLM call through LMGuard, model per task configurable | `lib/llm.ts`, `lib/settings.ts`, `/admin/config/models` | eval cost/latency per model |
| REQ-18 | §2.7 | Clinical layer separate from the platform layer | `portal/clinical`, `config`, `clinical-py` vs `portal/lib`, `components` | Code layout; commit prefixes |
| REQ-19 | §5 | Evaluation built alongside: rules P/R and lead time, extraction, summaries, Q&A, risk, cost and latency | `clinical/eval/harness.ts`, `/eval` | Eval run stored in `EvalRun` |
