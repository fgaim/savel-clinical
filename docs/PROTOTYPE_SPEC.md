# Savel Clinical Prototype: Technical Specification

**Owner:** Fitsum Gaim · **Status:** Research prototype, synthetic data only

> Read this whole document before writing code. Start with Section 0 and report back before building any clinical feature.

---

## What is Savel Clinical?

Savel Clinical is a clinical intelligence platform for the long-term care of patients with chronic disease, starting with rheumatoid arthritis.

**The problem**: Autoimmune patients stay in care for life. Disease activity shifts, and flares can come after years of stability. Their records (notes, labs, disease-activity scores, imaging, medication history) are scattered, so clinicians rebuild the picture at every visit. Treatment is a balance: too little lets joint damage progress, too much adds risks such as infection. Guidelines support escalating treatment when targets aren't met and tapering in sustained remission, but spotting which patients need attention, and when, is hard with fragmented data and limited specialist time.

**The users**: Rheumatologists and specialist nurses, typically preparing for a visit with a few minutes per patient, or reviewing a patient list to decide who needs attention first. They need a fast, trustworthy picture. Every flag must show its reasons, and a false alarm costs trust.

**The direction**: This prototype is the first step. Later steps are validation on real registry data through research collaborations, a pilot at a clinic, and eventually a regulated product (CE-marked medical device software), extended to other chronic diseases. Design choices that keep the clinical logic traceable, configurable and separate from the platform serve that path.

---

## 0. Where to start

You have access to two existing platforms built by the owner. Both are microservices-based web platforms with production-grade UI/UX, agentic workflows, CI/CD and DevSecOps, in testing with early users:

- **Savel AI**: meeting intelligence, transcription, structured notes, action points, decisions, notebooks, knowledge graph, source-grounded chat with citations, AI gateway. Repo: '../../savel-core/'.
- **Erena.fyi**: media forensics and claim verification, multi-source ingestion pipelines, scheduled processing, evidence linking, daily forensic reports. Repo '../../erena.fyi/'

Before building anything:

1. **Study both platforms** and understand their architecture, data models, pipelines, agent workflows, UI and infrastructure.
2. **Recommend which one to fork as the base** for this prototype, and why. Judge against what the prototype needs most: batch ingestion of many records per patient, a longitudinal timeline per patient, retrieval with citations, evidence linking for generated text, periodic briefs and worklists, a dashboard and timeline UI, and mature auth, audit, CI/CD and security.
3. **Fork the chosen base into a new repository, and bring in what you need from the other platform by copying it.** Do not create runtime dependencies on, or imports from, the Savel or Erena repositories: the fork evolves independently.
4. **Keep a provenance record**: the fork's source and commit, and the source and commit of every module copied in from the other platform.
5. **Write a reuse map** of what is reused as-is, adapted, copied or built new for each capability in Section 4, preferring reuse.
6. **Disable or remove** what the prototype doesn't need, and note it.

**Wait for the owner's approval of the base recommendation and the reuse map before building clinical features.**

---

## 1. Goal

Build an **advanced, functional prototype** of a clinician-facing system for **longitudinal monitoring of patients with rheumatoid arthritis (RA)**. It assembles each patient's history into one timeline and flags patients who may be **under-treated** (disease not controlled), **candidates for tapering review** (sustained remission), or **due for safety monitoring**. Every flag shows its reasons and sources.

The prototype exists to:

- explore what is technically possible and where the hard problems are;
- give a hands-on feel for the final product;
- serve later as a demo for partners, incubators and grant applications.

### Non-goals

- **No real patient data**, ever. Synthetic data only.
- **No clinical use.** It is not a medical device and must not be presented as one. (Owner decision 2026-11-28: no persistent on-screen banner; exported documents carry a "Synthetic data. Not for clinical use." footnote.)
- No treatment recommendations phrased as instructions. Flags are prompts for clinician review, e.g. "consider tapering review", never "reduce dose".
- No integration with real hospital systems in this phase.

---

## 2. Design principles

1. **The differentiator is clinical logic on structured data, not the LLM.** Guideline rules and (later) predictive models work on structured values: scores, labs, medications. LLMs are used for extraction, summarisation and explanation only. **LLMs never compute a flag.**
2. **Every output is traceable.** Each flag links to the data points, the rule version and the guideline citation that produced it.
3. **Everything clinical is configurable.** Thresholds, time windows and rule definitions are versioned configuration, not code, so a clinical expert can review and change them.
4. **Human in the loop.** The clinician acknowledges, dismisses or comments on each flag, and every action is logged.
5. **Model-agnostic.** LLM calls go through the AI gateway, swappable between commercial APIs and local open-weight models.
6. **Regulatory-ready habits from day one.** Version rules, models and prompts; keep audit logs and reproducible builds; trace requirements to tests. That avoids a rebuild if this moves towards CE marking (MDR Class IIa, IEC 62304, ISO 14971).
7. **Clinical layer vs. platform layer.** Keep clinical-specific logic, configuration, prompts, data and models together in a package named `clinical`, out of the platform services. Keep improvements to the platform generic, not entangled with clinical logic, so they can be brought back to Savel or Erena later. Commit messages should make clear which layer a change belongs to.

---

## 3. Architecture

```
┌──────────────────────────────────────────────────────────────┐
│ 5. Governance: audit log · rule/model versioning           │
├──────────────────────────────────────────────────────────────┤
│ 4. Application: worklist · patient timeline · flag detail   │
│    · pre-visit summary · evidence Q&A                       │
├──────────────────────────────────────────────────────────────┤
│ 3. Clinical logic: rules engine (deterministic)             │
│                    + risk model (experimental, synthetic)    │
├──────────────────────────────────────────────────────────────┤
│ 2. Knowledge: guidelines · drug info · PubMed (cited)       │
├──────────────────────────────────────────────────────────────┤
│ 1. Data: synthetic patients → ingestion → note extraction   │
│          → longitudinal patient timeline                    │
└──────────────────────────────────────────────────────────────┘
```

Layers 1, 2, 4 and 5 are mostly platform capabilities to reuse and adapt. Layer 3, the synthetic patient generator, the clinical data model, the clinical prompts and the clinical screens make up the clinical layer.

---

## 4. Capabilities

### 4.1 Synthetic patients

A reproducible cohort of **200–1,000 synthetic RA patients** with 2–10 years of follow-up each.

**Per patient:**

- Demographics: age, sex, region (Swedish regions), diagnosis date, seropositivity (RF/ACPA), comorbidities (e.g. cardiovascular disease, diabetes, prior malignancy).
- **A disease-activity trajectory** over time across remission, low, moderate and high activity, with flares. Activity responds to treatment and adherence.
- **Treatment history**: csDMARDs (methotrexate, sulfasalazine, leflunomide, hydroxychloroquine), glucocorticoids, bDMARDs and tsDMARDs (TNF inhibitors, abatacept, tocilizumab, rituximab, JAK inhibitors), with dates, doses, switches and tapering. The cohort must include:
  - **tapering** after sustained remission, with some flares afterwards;
  - **under-treatment**: patients staying at moderate or high activity without timely escalation;
  - **over-treatment**: patients in long remission on a full-dose biologic with no tapering review.
- **Visits** every 3–6 months, more often when active, with:
  - disease-activity measures: tender and swollen joint counts (28), patient global assessment, CRP and ESR, with DAS28-CRP and CDAI derived from them;
  - patient-reported outcomes: HAQ-DI, pain VAS, fatigue;
  - safety labs where relevant: blood count, liver enzymes, creatinine.
- **Free-text clinical notes** per visit, generated from the structured truth in realistic clinical style. English first, Swedish as an option. Include realistic noise: abbreviations, missing details, occasional contradictions.
- **Ground-truth labels** kept separately (e.g. "under-treated from visit X", "eligible for tapering review from date Y", "lab check overdue") for evaluation.

Prefer a data model aligned with FHIR, so real data could replace synthetic data later. Realism parameters are configuration, marked **to be validated by a clinical expert**.

### 4.2 Ingestion and extraction

- Ingest structured records, lab exports and free-text notes or documents.
- **Extract structured facts from notes**: medications and dose changes, joint counts, symptoms, adverse events, stated plans.
  - Each extracted fact keeps its **source location** and a confidence score.
  - Where extracted facts conflict with structured data, keep both and mark the conflict. Never overwrite silently.
- Build one **longitudinal timeline per patient**: events with time, type, value, unit, source and provenance.

### 4.3 Knowledge

Public sources only:

- **EULAR recommendations for RA management** (open access, latest update).
- **Drug product information** from public EMA documents (SmPC/EPAR) for the drugs above.
- **PubMed abstracts** via the public NCBI API, for a curated set of topics (tapering, treat-to-target, flare prediction, safety monitoring).

Requirements: retrieval with **passage-level citations**; answers say so when the sources don't support one; licence terms recorded per source.

### 4.4 Rules engine (core differentiator)

A **deterministic, explainable rules engine**:

- Rules are versioned configuration: id, version, description, inputs, logic, time windows, output flag, severity (green/amber/red), guideline citation, and a status of *draft, requires clinical validation*.
- Inputs come from the timeline only. **No LLM in the decision path.**
- Each evaluation produces a **flag record**: patient, rule id and version, triggering data points, computed values, citation, timestamp.

**Starter rules.** Defaults are standard published cut-offs; all are configurable and must be validated by a clinical expert.

| Rule | Default logic | Flag |
| --- | --- | --- |
| R1 Disease activity category | DAS28-CRP: remission <2.6, low ≤3.2, high >5.1; CDAI: remission ≤2.8, low ≤10, high >22 | Info |
| R2 Treat-to-target, no improvement | No meaningful improvement within ~3 months of starting or changing treatment | Amber: "review treatment" |
| R3 Treat-to-target, target not reached | Not at remission or low activity within ~6 months of starting or changing treatment | Red: "possible under-treatment, review" |
| R4 Sustained remission on full-dose advanced therapy | Remission for ≥ N months (default 6) on a bDMARD or tsDMARD, with no tapering review recorded | Amber: "candidate for tapering review" |
| R5 Glucocorticoid exposure | Ongoing glucocorticoids beyond a set duration | Amber: "review glucocorticoid taper" |
| R6 Safety monitoring overdue | Monitoring labs overdue for the current drug (intervals set per drug) | Red: "safety labs overdue" |
| R7 Flare after taper | Rise in activity category within a set period after a dose reduction | Red: "possible flare after taper" |
| R8 Data gap | No disease-activity measure for more than N months | Amber: "missing follow-up data" |

> These rules turn published guideline concepts into **prompts for review**, not treatment decisions. The UI shows defaults as unvalidated until a clinical expert approves them.

### 4.5 Risk model (experimental)

- A **baseline model on structured data** predicting **flare within 6–12 months after tapering**, and optionally **non-response to the current therapy**.
- Trained **on synthetic data only**, so it learns only what the generator encoded. Its purpose is to build and test the pipeline (features, training, calibration, per-feature explanations), not to make clinically meaningful predictions.
- Labelled everywhere as **"Experimental — trained on synthetic data — not clinically valid."**
- Designed so real registry data could replace synthetic data later without rework.

### 4.6 LLM services

LLMs are used **only** for:

1. Extracting structured facts from notes (4.2).
2. A **pre-visit summary**: what happened since the last visit, built only from timeline data and active flags, with every sentence linked to its source.
3. **Flag explanations** in plain language, from the flag record and citation.
4. **Evidence Q&A** over the knowledge layer, with citations.

Guardrails:

- No treatment advice phrased as instructions; outputs are checked for it.
- Every summary claim must map to a source, and unsupported claims are dropped. Erena's claim-verification capability is a natural fit here.
- Prompts and their versions are logged.

### 4.7 Application

Screens:

1. **Worklist**: patients sorted by flag severity and recency, filterable by flag type, drug class and region, with a traffic-light status that always has a text label too.
2. **Patient timeline**: disease activity over time, with medications (doses and changes), labs, visits and notes, and flags overlaid.
3. **Flag detail**: the triggering data points, the rule and its version, the guideline citation, a plain-language explanation, and actions (acknowledge, dismiss with reason, comment).
4. **Pre-visit summary**: a one-page brief per patient with source links.
5. **Evidence Q&A**: a chat scoped to the patient and the knowledge base.
6. **Rules viewer**: the active rules, thresholds and versions, with their validation status.
7. **Evaluation dashboard**: see Section 5.

Exported documents (e.g. pre-visit PDF) carry the footnote *"Synthetic data. Not for clinical use."* The persistent on-screen banner was removed by owner decision (2026-11-28).

### 4.8 Governance

- **Audit log** of every flag, every user action and every LLM call (prompt version, model, inputs by reference).
- Rules, models and prompts versioned; every flag records the versions that produced it.
- EU hosting by default; role-based access (clinician and admin).
- A lightweight trace from requirements to code to tests, as a first step towards IEC 62304 habits.

---

## 5. Evaluation (built alongside, not after)

Measure against the synthetic ground truth:

| What | Metric |
| --- | --- |
| Rules engine | Precision and recall per flag; how early each flag fires relative to the labelled onset |
| Extraction | Field-level precision and recall of facts from notes; conflict-detection rate |
| Summaries | Share of claims linked to a valid source (target: 100%); unsupported claims caught |
| Evidence Q&A | Citation correctness on a small hand-written question set |
| Risk model | AUROC and calibration on held-out synthetic patients (pipeline check only) |
| Performance | Latency per patient; LLM cost per patient per month, per model option including local models |

Include **golden test cases**: hand-built patients per rule that must and must not trigger, run in CI.

---

## 6. Milestones

| # | Deliverable | Acceptance |
| --- | --- | --- |
| M0 | Base recommendation and reuse map approved; fork created with provenance record; unneeded services disabled | Owner sign-off; CI green |
| M1 | Synthetic patients + timeline + patient timeline screen | 200 patients browsable; charts match ground truth |
| M2 | Rules R1–R8 + worklist + flag detail | Golden tests pass; flags traceable to data and citations |
| M3 | Note extraction + pre-visit summary with sources | Extraction metrics reported; no unsourced summary claims |
| M4 | Knowledge layer + evidence Q&A | Answers cite passages; declines when unsupported |
| M5 | Experimental risk model + evaluation dashboard | Pipeline runs end to end; metrics shown |
| M6 | Demo script + cost and latency report + open clinical questions | A 10-minute scripted demo runs cleanly |

---

## 7. Open questions and risks

Keep a running list of questions that need clinical input. Starting points:

- Which disease-activity measures are used in Swedish practice, and which do national quality registers record?
- How should "sustained remission" be defined for tapering review: duration, and which index?
- What monitoring intervals per drug do Swedish clinics use?
- Which flags would clinicians act on, and which would they ignore? (alert fatigue)
- What does a realistic note look like in Swedish clinical style and the record systems in use?
- Which variables would registry data provide for a real risk model?

Report on technical risks as you go: extraction accuracy on messy notes, flag volume per patient, cost per patient with commercial vs. local models, and explainability of the risk model.

---

## 8. Rules for agents

- Never use real patient data, scraped patient forums, or any non-public dataset.
- Never phrase output as a treatment instruction.
- Keep clinical values in configuration, marked unvalidated until the owner changes that.
- No runtime dependencies on, or imports from, the Savel or Erena repositories: copy what you need and record its provenance.
- Keep clinical logic in the `clinical` package; keep platform improvements generic.
- Prefer reuse, and justify anything built new.
- Write tests with every feature; CI stays green.
- Ask the owner before adding paid external services or new data sources.
