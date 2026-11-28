# Savel Clinical — Architecture Review & Rebuild Plan

**Date:** 2026-11-28 · **Authors:** Fitsum Gaim (founder-CTO), Claude (co-architect) · **Status:** Proposal, awaiting owner decisions (§8)

---

## 1. Verdict in one paragraph

The spec is strong: clinical logic on structured data, LLMs only for extraction and explanation, traceability, and a clinical/platform split. This is the right foundation for a company on an MDR path. The current build is not a fork: it is a ~8.5k-line rewrite that kept the clinical *skeleton* (rules R1–R8, flag model, the screens the spec names) but dropped almost all of the platform quality of Erena (~29.5k lines) and Savel (~200k lines). The data underneath is too thin to demo, and the evaluation is circular. The fix is to re-fork the platform properly and rebuild the synthetic cohort as a real simulation. Keep the clinical package, which is the part worth keeping.

---

## 2. What is actually in the repo today (evidence)

| Area | Finding | Evidence |
| --- | --- | --- |
| Fork fidelity | Most "copied" platform files were rewritten and stripped. `prompts.ts` 380→74 lines, `queue.ts` 200→55, `llm.ts` and `retrieval.ts` rewritten, `toast.tsx` differs although PROVENANCE says "as-is". Erena has 82 lib modules; Clinical has 21. | `diff` against `erena.fyi@462c769` |
| Missing Erena building blocks | Dashboard, settings registry (per-task model routing, feature flags, budgets), admin config groups, schedules, periodic briefs pipeline, Warsay agent chat (tools + streaming), fact-check/claim verification, notifications, profile/security/notifications settings, roles matrix, bulk actions, comments/discussion, MCP, API tokens. | `erena.fyi/portal/app`, `lib/settings.ts` |
| Missing Savel building blocks | Public landing page, multi-step auth (password / OTP / magic link / MFA / invite / forgot password / activate), onboarding guide, ⌘K omni-search, notification bell, feedback widget, StickyPageHeader / PageSidebar, settings shell, admin analytics / usage / background jobs / feedback / broadcast. | `savel-core/portal/app/(auth)`, `components/*` |
| Home and login | `/` redirects to `/worklist`. Login is a 60-line single form. | `app/page.tsx`, `app/login/page.tsx` |
| Roles | `ADMIN` and `CLINICIAN` only. No nurse, patient or clinical-lead (rule approver). | `lib/roles.ts` |
| Synthetic cohort | **2–4 encounters per patient (median 3)**; the spec needs 2–10 years at 3–6-month visits (8–40). Each scenario is a hard-coded script of 3–4 visits, and `followupYears` is computed but never used. | DB query; `clinical/synthetic/generator.ts:274-532` |
| Ground truth & eval | Labels are the scenario names, so rules are scored against the script that produced them. Reported rule recall = 1.0 everywhere, risk-model AUROC = 1.0 on 21 test patients. Any clinical advisor will dismiss this. | `EvalRun.metrics` |
| LLMs | `LlmUsage` has **0 rows**: no LLM has ever run. Extraction is regex over notes produced by the same templates. | DB query; `clinical/extraction/extractor.ts` |
| Knowledge | 7 documents, 13 chunks, apparently hand-written summaries, not ingested EULAR/EMA/PubMed. | DB query |
| Tests | 10 tests (golden rules + pipeline). Typecheck and tests green. | `bun run test` |

**What is worth keeping:** the `clinical/` package boundary, the rule YAML format and engine structure, the flag record shape (rule id/version, triggering events, citation), the Prisma clinical models (FHIR-aligned), golden-test pattern, `clinical-py` sidecar, and the LMGuard / WeasyPrint services.

---

## 3. Does it have a shot as a business?

**Yes, with a specific framing.** "AI for RA" is not a business. **Treat-to-target stewardship for chronic immune-mediated disease** is one: RA first, then PsA, axSpA, IBD, MS and SLE, which share the same pattern of disease-activity scores, escalation/taper decisions, expensive advanced therapies and lab safety monitoring.

**Value case for the buyer (clinics and regions):**

1. **Advanced-therapy spend.** Biologics and JAK inhibitors are among the largest outpatient drug budgets in rheumatology. Systematic tapering review in sustained remission (EULAR-endorsed) is money on the table, and the R4 worklist is the product here.
2. **Quality and safety.** Treat-to-target attainment and drug-monitoring compliance are measurable quality indicators that regions already report on.
3. **Clinician time.** Pre-visit preparation from scattered notes, labs and registry entries.
4. **Registry burden.** In Sweden, clinics re-enter visit data into the national quality register (SRQ). Extracting registry-ready fields from notes is a non-device, administrative wedge that can sell before CE marking.

**Hard truths to plan around:**

- **Regulatory.** Patient-specific flags ("possible under-treatment") are almost certainly medical-device software under MDR Rule 11 (≥ Class IIa). That means ISO 13485 QMS, IEC 62304 and ISO 14971, a notified body, roughly 18–36 months and meaningful cost. The architecture already anticipates this. The *commercial* plan needs a non-device first product: registry extraction, cohort and quality analytics at aggregate level, and research tooling.
- **Incumbents.** SRQ already gives clinicians a per-patient DAS28 history and some overview, and EHR vendors can add rules. Our moat is fusion across notes, labs, registry and PROs, explainable population-level prioritisation, and validated clinical content, not the UI.
- **Distribution.** Swedish regional procurement (LOU) is slow. Research collaborations (Karolinska / SRQ), grants (Vinnova, Swelife, EIC Accelerator) and a pilot clinic are the realistic path, and exactly what this demo is for.
- **Team.** A rheumatologist co-founder or named clinical advisor is the single highest-leverage addition for investors and for validating §7 open questions.

**What investors need to see in 10 minutes:** a credible clinical story on realistic longitudinal data, visible trust mechanics (every flag explains itself; nothing is unsourced), a population view that shows money and quality impact, a patient-side hook, and evidence the team can build regulated software (versioning, audit, eval, traceability).

---

## 4. Base decision (revisited)

Keep **Erena as the base**, as previously recommended. It runs the same stack (Next 16 server components, Prisma 7, BullMQ, LMGuard, WeasyPrint), is the right size (~30k lines), and already has the clinically relevant primitives: periodic briefs, schedules, claim verification, evidence linking and agent chat. Bring in **Savel's user-facing shell**: auth flows, landing page, onboarding, ⌘K search, notifications, admin analytics and usage, and settings shell. Savel as a base would mean deleting ~170k lines of meeting/org/desktop code.

**But re-fork properly.** Re-import Erena's `portal/` wholesale at current HEAD and subtract domain modules. Then port Savel components in, keeping both repos' shared design tokens (both use Plus Jakarta Sans and the same `--primary`/`--card`/… token names). Then move the existing `clinical/` package on top. This is faster and higher-fidelity than adding missing pieces one by one to the stripped rewrite.

---

## 5. Target product

### 5.1 Personas and surfaces

| Role | Who | Primary surfaces |
| --- | --- | --- |
| `CLINICIAN` | Rheumatologist | Today, Worklist, Patients, Patient 360, Flag detail, Pre-visit brief, Assistant, Cohort insights |
| `NURSE` | Specialist nurse | Same as clinician; Today defaults to lab-monitoring and PRO follow-up queues |
| `CLINICAL_LEAD` | Clinical expert (clinician + approver) | Everything above, plus **approving rule versions** (draft → under review → clinically approved), two-person rule |
| `ADMIN` | Platform / IT | Admin console: users, roles, config, models, prompts, jobs, schedules, spend, audit, eval, data |
| `PATIENT` | Person with RA (synthetic) | Patient portal: my timeline in plain language, questionnaires, symptom/flare diary, upcoming labs and visits. **Never sees flags or risk scores.** |

Demo sign-in offers one-click personas (Dr. Lindholm, Nurse Berg, Clinical lead, Admin, and a patient), all on synthetic accounts.

### 5.2 Screens

**Public:** a clinical landing page modelled on Savel's (hero, the problem, how it works, trust and safety, roadmap, request demo). Then multi-step login (password / email OTP / TOTP MFA), invite, forgot password and demo personas.

**Clinician app**

- **Today:** visits scheduled today/this week with pre-visit brief status, new red/amber flags, PROs received, labs due, and the weekly clinic brief.
- **Worklist:** saved views, bulk acknowledge/snooze, assign to nurse, filters (flag, drug class, region, clinician), and alert-fatigue stats.
- **Patient 360:** a multi-lane timeline with a zoomable time axis. Lanes are DAS28/CDAI with activity bands, therapy swimlanes (dose steps, switches, tapers), labs with reference ranges, PROs, visits and notes, and flag markers. A click on any point opens its source. Side panels hold active flags, risk (experimental), the problem list and the care team.
- **Flag detail:** triggering data highlighted on the mini-timeline, a rule card with version and approval status, the citation passage, an LLM explanation verified against the flag record, and a threaded discussion plus audit trail.
- **Pre-visit brief:** sentence-level source chips, a claim-verification panel (Erena fact-check pattern) listing dropped claims, and PDF export.
- **Assistant:** the Erena Warsay agent re-tooled as a clinical assistant. It uses tools over patient timeline, flags, knowledge and cohort; streams; cites passages; declines when unsupported; and runs the non-instruction guardrail.
- **Cohort insights:** the buyer view. Treat-to-target attainment over time, % in remission/LDA, tapering-review opportunities (the advanced-therapy spend story), safety-lab compliance, and flags by region/clinician.
- **Knowledge:** source library with licence per source, passage viewer, and ingestion status.
- **⌘K omni-search** over patients, flags, rules and knowledge. **Notifications.** **Settings:** profile, security (MFA), appearance, notifications.

**Admin console:** users and roles matrix, invites, **Models** (per-task routing for extraction, summary, explanation, assistant and verifier; primary/fallback; local model option via LMGuard), **Features** (toggle modules), **Budgets**, **Prompts** (versioned, diff, code-locked guardrails), **Clinical configuration studio** (rules, thresholds and drug monitoring intervals as versioned YAML with diff, validation status and approval history), **Synthetic data** (regenerate cohort with seed/size/scenario mix), jobs and schedules, spend and latency, audit log, evaluation runs, and platform health.

**Patient portal:** a lay-language timeline ("your disease activity has been low for 9 months"), questionnaires (HAQ-DI, pain/fatigue VAS, RAPID3), a flare diary, and reminders. Submissions land in the clinician timeline with `patient_reported` provenance and may trigger the existing review flow, never a patient-facing alert.

### 5.3 Clinical core upgrades

1. **Synthetic cohort v2: a simulation, not scripts.** A latent disease-activity process per patient responds to drug-class efficacy, adherence, glucocorticoid bridging and taper-flare hazard. A clinician-behaviour model includes configurable *therapeutic inertia*, which produces under-treatment naturally. Labs follow per-drug schedules with miss probabilities. Follow-up runs 2–10 years with 8–40 visits. Notes are templated with real variety (abbreviations, omissions, contradictions, Swedish share), plus an optional offline LLM paraphrase pass cached into the seed. **Ground-truth labels come from the latent state, independently of the rules**, so evaluation is meaningful and imperfect. The default cohort is 1,000 patients.
2. **Extraction:** run the LLM path for real (via LMGuard) and cache outputs for deterministic demos. Keep regex as the baseline. The eval reports LLM vs. baseline F1 per field.
3. **Rules:** add a flag lifecycle (snooze, suppress-until-data-changes, re-open), rule-version approval and backtesting a draft version against the cohort before approval ("this change adds 31 flags, removes 4").
4. **Risk model:** train on 1,000 patients with a proper held-out split, calibration plot and per-feature attributions, reported honestly.
5. **Knowledge:** real ingestion of the spec-listed sources: the EULAR 2022 RA recommendations, EMA SmPC/EPAR for the listed drugs, and a curated PubMed set via NCBI E-utilities. Licence recorded per source, hybrid retrieval with passage citations.
6. **Evaluation v2:** everything in spec §5, plus cost and latency per model option and alert volume per patient-year.

### 5.4 Tech stack decisions

The core is sound and identical to Erena's: Next 16 (server components), React 19, TypeScript, Bun, Prisma 7 + Postgres, BullMQ + Redis, Tailwind 4 with the shared token/theme system, Zod 4, TanStack Table, pino, Vitest, LMGuard (LiteLLM), WeasyPrint, and a FastAPI + uv sidecar. **Keep all of it**, so platform work can flow back to Savel and Erena. The weak spots are at the edges:

| Area | Today | Change to | Why |
| --- | --- | --- | --- |
| Charts | Hand-rolled SVG (`timeline-chart.tsx`, 161 lines) | **Apache ECharts** | Linked multi-lane grids, brush/zoom (`dataZoom`), activity bands (`markArea`), canvas rendering for 1,000-patient cohort views, theming from our CSS tokens. The Patient 360 timeline and Cohort insights depend on it. |
| Accessible primitives | Hand-rolled menus/dialogs | **Radix UI primitives** (Dialog, Popover, DropdownMenu, Tooltip, Tabs) under the existing tokens, plus **cmdk** for ⌘K | Focus management, keyboard navigation and ARIA for free. Clinical software gets accessibility audits. Ported Savel/Erena components keep their look; only internals swap where there is an a11y gap. |
| Auth | NextAuth v5 (still beta; Auth.js is now in maintenance under the Better Auth team) | **Better Auth** | First-class TOTP, email OTP, magic link, passkeys, session management, admin and RBAC plugins, rate limiting. Fits the five-role model and patient sign-in. *Decision needed (§8): it diverges from Savel/Erena until they migrate too.* |
| Retrieval | Postgres FTS only | **Hybrid: FTS + pgvector**, merged by reciprocal-rank fusion; embeddings via LMGuard with a multilingual local option | Passage-level citations need semantic recall, especially Swedish questions over English guidelines. Stays inside Postgres, so there is no new service. |
| Clinical data types | Hand-written FHIR-ish types | **`@medplum/fhirtypes`** at the boundary, plus FHIR R4 Bundle import/export | Prisma stays the store; canonical FHIR types and a Bundle endpoint make "real data can replace synthetic" demonstrable. |
| i18n | None | **next-intl** | Swedish for the patient portal and clinician UI; Swedish notes are already in the spec. |
| E2E testing | None | **Playwright** (Savel already uses it) | Demo path and visual regression screenshots in CI. |
| Observability | pino logs only | **OpenTelemetry tracing + Sentry** (EU region or self-hosted GlitchTip) | Per-patient latency and LLM cost tracing for the §5 performance metrics; Savel already ships Sentry. |
| Motion | None | **framer-motion** (both Savel and Erena use it) | Needed by the ported Savel components; no new choice. |
| Risk model | scikit-learn logistic regression | Keep it as the baseline; add **HistGradientBoosting + isotonic calibration + SHAP** | Proper per-feature explanations and calibration plots; still pure scikit-learn plus shap. |
| Email | Resend (US) | Email adapter: Resend for dev, **SMTP to an EU provider** for EU-hosted deployments | Matches the EU-hosting requirement in §4.8. |
| Config | Env-only `lib/config.ts` (32 lines) | **Erena's DB-backed typed settings registry** | Port, not a new choice: per-task model routing, feature flags and budgets editable in Admin. |

Not adopting: a separate vector database, a separate auth service, or GraphQL. Each adds a service without earning it at this scale.

---

## 6. Execution plan

Each phase ends demoable on `main`, with CI green and Playwright screenshots of every touched page reviewed before merge.

| Phase | Scope | Acceptance |
| --- | --- | --- |
| **P0 Foundation re-fork** | Re-import Erena portal at HEAD; stack changes from §5.4 (Better Auth if approved, Radix/cmdk, ECharts, next-intl, Playwright, pgvector); strip domain modules; port Savel auth/landing/onboarding/⌘K/notifications/settings shell; roles `ADMIN`/`CLINICAL_LEAD`/`CLINICIAN`/`NURSE`/`PATIENT`; move `clinical/` across; correct PROVENANCE and REUSE_MAP | All current clinical screens work inside the new shell; login, MFA, invites and personas work; provenance diff-verified |
| **P1 Data** | Cohort simulation v2, independent ground truth, 1,000 patients, Patient 360 timeline | Median ≥ 12 visits/patient; charts match latent truth; golden tests extended |
| **P2 Clinician experience** | Today, worklist v2, flag detail v2, pre-visit brief with claim verification, Assistant (agent), Cohort insights, weekly clinic brief (Erena briefs + schedules) | 10-minute clinician story runs end to end |
| **P3 Admin & config studio** | Settings registry (models/features/budgets), prompt versions, rules studio with diff/backtest/approval, synthetic data controls, analytics/usage | A rule threshold change is drafted, backtested, approved by a second user and stamped on new flags |
| **P4 Patient portal** | Lay timeline, questionnaires, flare diary, PRO ingestion into the clinician timeline | A patient submission appears in the clinician timeline with provenance |
| **P5 Knowledge & live LLMs** | Real EULAR/EMA/PubMed ingestion; LLM extraction, summaries, explanations and Q&A live with cached demo outputs; eval v2 with cost/latency per model | `LlmUsage` populated; eval shows non-trivial, honest metrics |
| **P6 Investor polish** | Guided tour, demo personas, Swedish locale for notes and patient portal, demo script v2, Playwright e2e of the demo path, performance pass | Scripted demo runs cleanly twice in a row on a fresh `docker compose up` |

### Working agreements

- **Layers stay separate:** platform code in `portal/lib`, `components`, `app/(admin)`; clinical code in `portal/clinical`, `config/`, `clinical-py`. Commits are prefixed `[platform]`, `[clinical]` or `[docs]`.
- **Copy, then adapt:** a ported file lands first as an exact copy (recorded in PROVENANCE with source SHA), then changes in a separate commit, so provenance stays verifiable.
- **Visual QA is part of done:** every page gets screenshots at 1440px and 390px in light and dark mode, reviewed against the Savel/Erena equivalent.
- **Tests with every feature:** unit, golden and Playwright for the demo path.

---

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| Re-fork churn breaks working clinical features | Clinical package moves intact; existing golden tests gate the move |
| Simulation realism questioned by clinicians | All realism parameters in YAML, marked unvalidated; listed in OPEN_CLINICAL_QUESTIONS for the clinical advisor |
| LLM non-determinism in a live demo | Cache LLM outputs into the seed; live mode is a toggle |
| Patient portal read as a medical device for patients | Patients see only their own data and questionnaires, with no flags, scores or advice; synthetic-data notice on login and exports |
| Scope creep | Phases are independently demoable; P0–P2 alone is investor-ready |

---

## 8. Decisions needed from the owner

1. **Re-fork (recommended) or evolve the current code in place?**
2. **Patient role in this prototype?** Recommended: yes, a light portal (P4).
3. **Add `NURSE` and `CLINICAL_LEAD` roles?** Recommended: yes; the approval workflow is a strong regulatory-readiness signal.
4. **LLM models for the demo:** which providers LMGuard should route to, and whether a local model (Ollama) should be shown as the "data never leaves the region" option.
5. **Cache LLM outputs in the seed** for deterministic demos? Recommended: yes.
6. **Auth: migrate to Better Auth** (recommended), or stay on NextAuth v5 for parity with Savel/Erena?
7. **Branding:** keep "Savel Clinical" with a distinct clinical accent colour, or sit under the Savel brand palette?
