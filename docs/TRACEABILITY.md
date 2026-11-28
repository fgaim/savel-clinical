# Requirements Traceability Matrix — Savel Clinical Prototype

Lightweight requirements → implementation → verification trace (first step toward IEC 62304 software lifecycle habits, Spec §4.8).

| Req ID | Spec Reference | Requirement Summary | Implementation | Verification |
| --- | --- | --- | --- | --- |
| REQ-01 | §1, §4.7 | Non-clinical-use footnote on exported documents (on-screen banner removed by owner, 2026-11-28) | `portal/app/api/patients/[id]/summary/pdf/route.ts` | PDF render check |
| REQ-02 | §2.1, §4.4 | Deterministic rules engine R1–R8 with zero LLM in flag decision path | `portal/clinical/rules/engine.ts`, `config/rules/ra-rules.v1.yaml` | `portal/__tests__/unit/rules-golden.test.ts` (8 golden rule suites) |
| REQ-03 | §2.2, §4.4 | Every flag links to triggering event IDs, rule version, computed values, and citation | `portal/clinical/rules/engine.ts`, `portal/app/(app)/flags/[id]/page.tsx` | `rules-golden.test.ts` assertions on `triggeringEventIds`, `ruleVersion`, `citationKey` |
| REQ-04 | §2.3 | Clinical thresholds, windows, and drug intervals in versioned config (marked unvalidated) | `config/rules/ra-rules.v1.yaml`, `config/drugs/ra-monitoring.v1.yaml`, `portal/clinical/config-loader.ts` | Zod schema validation on load + `/rules` UI viewer |
| REQ-05 | §4.1 | Reproducible cohort of 200+ synthetic RA patients with separate ground truth | `portal/clinical/synthetic/generator.ts`, `config/synthetic/ra-cohort.v1.yaml` | `clinical-pipeline.test.ts` determinism & evaluation check |
| REQ-06 | §4.2 | Note fact extraction with source quotes/spans, confidence, and non-destructive conflict flags | `portal/clinical/extraction/extractor.ts` | `clinical-pipeline.test.ts` (100% conflict detection on synthetic conflicts) |
| REQ-07 | §4.3 | Public knowledge layer (EULAR, EMA SmPC, PubMed) with passage citations, abstention, and licenses | `portal/clinical/knowledge/corpus.ts`, `portal/lib/retrieval.ts`, `portal/clinical/qa/assistant.ts` | `clinical-pipeline.test.ts` (4/4 citation match, 1/1 abstention) |
| REQ-08 | §4.5 | Experimental synthetic risk model labelled everywhere as not clinically valid | `clinical-py/app/main.py`, `portal/clinical/risk/client.ts` | `clinical-pipeline.test.ts` disclaimer & AUROC check |
| REQ-09 | §4.6 | Pre-visit summaries with 100% source-linked claims (unsupported dropped) & no-instruction guardrail | `portal/clinical/summary/generator.ts`, `portal/clinical/prompts.ts` | `clinical-pipeline.test.ts` (claim drop + imperative regex check) |
| REQ-10 | §2.4, §4.8 | Human-in-the-loop flag review (acknowledge/dismiss/comment) + append-only audit log + LLM metering | `portal/lib/audit.ts`, `portal/lib/llm.ts`, `portal/app/(app)/flags/[id]/page.tsx`, `portal/app/(app)/admin/audit/page.tsx` | Audit write on every state change & LLM call |
| REQ-11 | §2.7 | Strict separation of `clinical` layer from generic platform `lib/` | `portal/clinical/*`, `config/*`, `clinical-py/*` vs. `portal/lib/*` | Code layout + CI typecheck |
