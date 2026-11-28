# Savel Clinical — Engineering Backlog

Task tracking for the Savel Clinical research prototype (convention aligned with `savel-core` / `erena.fyi`).
Every commit references its task ID (`C###`) and layer prefix (`[platform]`, `[clinical]`, or `[docs]`).

## Status Legend

- `[x]` Done
- `[ ]` Planned

---

## M0 — Base Fork, Provenance & Platform Infrastructure

- [x] **C001** `[platform]` Fork `erena.fyi` base (`462c769`), strip unneeded services, add `PROVENANCE.md`, `REUSE_MAP.md`, `docker-compose*.yml` (ports `3200`/`92xx`), `lmguard/`, `weasyprint/`, `.env.example`, and GitHub Actions CI.
- [x] **C002** `[platform]` Port and adapt generic platform core: NextAuth v5 + TOTP MFA, `CLINICIAN`/`ADMIN` RBAC, strict nonce CSP (`proxy.ts`), append-only `AuditLog`, LMGuard client (`lib/llm.ts`), prompt registry with code-locked guardrails (`lib/prompts.ts`), Postgres FTS retrieval (`lib/retrieval.ts`), and multi-theme UI shell (persistent disclaimer banner later removed by owner decision, 2026-11-28).
- [x] **C003** `[platform]` Define FHIR-aligned Prisma schema (`Patient`, `Encounter`, `Observation`, `MedicationStatement`, `ClinicalNote`, `ExtractedFact`, `ClinicalFlag`, `PreVisitSummary`, `RiskPrediction`, `KbDocument`, `EvalRun`, `AuditLog`) and initial SQL migration with `KbChunk` GIN full-text index.

## M1 — Synthetic Cohort & Longitudinal Patient Timeline

- [x] **C004** `[clinical]` Add versioned YAML clinical configurations (`config/rules/ra-rules.v1.yaml`, `config/drugs/ra-monitoring.v1.yaml`, `config/synthetic/ra-cohort.v1.yaml`, `config/knowledge/sources.yaml`) and Zod-validated config loader (`portal/clinical/config-loader.ts`).
- [x] **C005** `[clinical]` Build deterministic seeded synthetic RA cohort generator (`portal/clinical/synthetic/generator.ts`): 200–1,000 patients across Swedish regions, DAS28-CRP & CDAI computation, DMARD/GC trajectories, EN/SV messy clinical notes with intentional conflicts, and separate ground-truth manifest.
- [x] **C006** `[clinical]` Build Patient Directory (`/patients`), SVG longitudinal disease-activity & medication timeline chart (`portal/components/timeline-chart.tsx`), and Patient Timeline screen (`/patients/[id]`).

## M2 — Deterministic Rules Engine (R1–R8), Worklist & Flag Detail

- [x] **C007** `[clinical]` Implement pure deterministic rules engine (`R1–R8`) in `portal/clinical/rules/engine.ts` (zero LLM in decision path), golden patient test suite (`portal/__tests__/unit/rules-golden.test.ts`), and Rules Viewer (`/rules`).
- [x] **C008** `[clinical]` Build Clinical Worklist (`/worklist`, filterable by severity, rule, drug class, Swedish region, status) and Flag Detail (`/flags/[id]`) with triggering records, citations, plain-language explanation, and audited acknowledge/dismiss/comment actions.

## M3 — Note Extraction & Source-Linked Pre-Visit Summaries

- [x] **C009** `[clinical]` Implement clinical note fact extraction with verbatim source quotes, character offsets, confidence scores, and non-destructive structured-vs-note conflict detection (`portal/clinical/extraction/extractor.ts`).
- [x] **C010** `[clinical]` Implement Pre-Visit Summary generator (`portal/clinical/summary/generator.ts`) with automated sentence-level source-link verification (unsupported claims dropped), no-instruction guardrail, UI screen (`/patients/[id]/summary`), and WeasyPrint PDF export (`/api/patients/[id]/summary/pdf`).

## M4 — Public Clinical Knowledge Layer & Evidence Q&A

- [x] **C011** `[clinical]` Seed public, license-attributed clinical knowledge base (EULAR 2022 RA Recommendations, EMA SmPC/EPAR summaries, curated PubMed syntheses) and build `/knowledge` viewer + patient-scoped Evidence Q&A (`/qa`) with passage citations and explicit abstention when unsupported.

## M5 — Experimental Risk Model, Evaluation Harness & Governance

- [x] **C012** `[clinical]` Build `clinical-py` Python 3.12 FastAPI sidecar (PubMed NCBI E-utilities + experimental synthetic post-taper flare risk model), end-to-end evaluation harness (`portal/clinical/eval/harness.ts`), pipeline tests, Evaluation Dashboard (`/eval`), BullMQ worker (`portal/workers/index.ts`), idempotent DB seed (`portal/prisma/seed.ts`), and Admin Audit & Spend (`/admin/audit`).

## M6 — Demo Script, Traceability & Clinical Validation Pack

- [x] **C013** `[docs]` Write IEC 62304-style `docs/TRACEABILITY.md`, 10-minute scripted `docs/DEMO_SCRIPT.md` with latency & $/patient/month cost report, `docs/OPEN_CLINICAL_QUESTIONS.md`, `README.md`, and `docs/BACKLOG.md`.
- [x] **C014** `[platform]` Port `erena.fyi` viewport-fixed collapsible `AppShell` sidebar with foldable groups and `UserMenu` (`ThemeMenu`, settings, sign-out), TanStack Table v9 `DataTable` on Worklist & Patients, `/settings/appearance`, and complete Admin Area (`/admin`, `/admin/users`, `/admin/spend`, `/admin/prompts`, `/admin/jobs`, `/admin/audit`, `/admin/config`).

---

## Next Phase (Planned)

- [ ] **C015** `[clinical]` Run clinician validation sessions with Swedish rheumatologists to calibrate R1–R8 thresholds, per-drug lab monitoring intervals, and alert fatigue.
- [ ] **C016** `[clinical]` Add Playwright E2E smoke suite against the live Docker Compose stack (`http://localhost:3200`).
- [ ] **C017** `[platform]` Deploy research prototype to `clinical.savel.ai` (Dokploy, EU hosting, TLS, TOTP MFA enforcement).
- [ ] **C018** `[clinical]` Build HL7 FHIR R4 Bundle ingestion adapter to prepare for future research collaborations on real registry data (SRQ).
