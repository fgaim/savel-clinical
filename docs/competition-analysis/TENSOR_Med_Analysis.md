# Tensor Med vs. Savel Clinical

*Studied 2026-12-03 from public material only:*

- *the overview video transcript ([TENSOR_Med_Overview.md](TENSOR_Med_Overview.md));*
- *tensor-med.com/app: the demo, help & FAQ, "how it works" and audit pages;*
- *the demo's public journey list and the synthetic documents for its RA journey.*

*We did not run a journey: that creates a session on their servers, so their live AI output is described here only as their own pages show it. Anyone can run one in a browser without signing in.*

---

## Executive Summary

Tensor Med is a **per-patient treatment recommender for rheumatology**.

- **What it does:** it reads a patient's documents (letters, lab reports, hospital exports) into a structured record. It then keeps a "living report" with disease scores, safety checks and an **AI-written next step**, such as "Start a TNF inhibitor", with a confidence grade and any dissent.
- **How the next step is produced:** four LLM "analysts" (treatment response, guidelines, trial evidence and drug safety) debate the case, and a moderator reconciles them.
- **Breadth:** six diseases (axSpA, RA, PsA, gout, SLE, GCA/PMR), with axSpA the deepest. The material targets UK, US, Turkish and Spanish practices.
- **Stage:** pilot, with no SLA yet.

Savel Clinical answers a different question.

- **Our question:** not "what should I do for this patient today?" but **"which of my patients needs attention, and why?"** That means monitoring a whole RA caseload between visits.
- **How we answer it:** with deterministic, versioned rules that are backtested against ground truth and approved by a clinical lead. The LLM is used only to extract, summarise and explain.
- **What we never do:** recommend a treatment.

**The two products overlap less than it first appears, and the differences mostly favour our regulatory path.** Tensor Med is clearly ahead on getting real documents in and on safety-check breadth, and we should learn from both.

---

## What Tensor Med has built

### The living report: four layers per patient

| Layer | What it holds |
| --- | --- |
| 1. Dashboard | Computed disease activity and its trend, position on the guideline pathway, monitoring due or overdue, and safety flags. |
| 2. AI read | The four analysts' recommendation, with a reasoning chain, citations, a confidence grade and named dissent. |
| 3. Record | Every encounter, lab, treatment and score behind the summary. |
| 4. Sources | The original documents, shown beside exactly what was extracted from them. |

The report regenerates about 30 seconds after new data arrives, batched so a burst of uploads triggers one run. Each version can be downloaded as a PDF.

### How the AI reasons

1. **De-identify:** names become "34F", dates become relative ("3 weeks ago"), and national IDs, MRNs and contact details become tokens. A second check blocks any call that still contains an identifier.
2. **Analyse:** each analyst gets that disease's encoded guideline, drug profiles and trial data, plus a structured summary of the patient: trends, overdue items, prior decisions, and constraints such as pregnancy plans or funding.
3. **Discuss:** the analysts respond to each other, then a moderator reconciles them. Agreement of 3 or 4 analysts is shown as a clear recommendation. A split shows each option and who argued for it, at lower confidence. When the case is unclear, the moderator prefers the safer, more reversible course.
4. **Verify:**
   - every citation is resolved against their corpus and its quote matched to the passage, then graded *verified*, *weak support* or *not found*;
   - every score in the narrative is compared with the record, and a drift is corrected back to the recorded value;
   - contradictions, such as continuing a drug that already failed, are flagged.
5. **Cache:** a journey's AI read is cached, so a repeat run replays it, and the cache refreshes when prompts or knowledge change. The dashboard is deterministic; the AI read is not.

### Clinician feedback loop

- **Recommendations:** each has Accept, Modify and Not doing this. Modifying or declining requires a reason from a fixed list: allergy, adverse reaction, patient refusal, a physiological reason such as pregnancy or renal function, ordering preference, a time-limited hold, insufficient data, or clinical disagreement.
- **Reasons become constraints:** the reason is stored as a **constraint on the patient**, so the drug isn't suggested again.
- **Safety alerts:** these can be acknowledged (stays visible) or dismissed with a reason. A dismissed alert is not raised again unless something material changes, such as a new lab, drug or comorbidity.

### Safety checks ("run on every patient")

- **Pre-biologic screening (BSR 2019):** a biologic is shown "on hold" until TB, hepatitis B and C serology, blood counts and chemistry, chest X-ray and pregnancy test are all current.
- **Drug interactions and contraindications:** brand names are resolved to the molecule. Examples include allopurinol with azathioprine, methotrexate with trimethoprim, and a live vaccine on a biologic.
- **Pregnancy and teratogens:** checks include washout periods (methotrexate 90 days, leflunomide up to two years) and an out-of-date pregnancy test, and pregnancy-compatible options are surfaced.
- **Flare and monitoring:** a possible flare is flagged when activity rises; overdue monitoring is tracked per drug.
- **Advisory only:** alerts never block; dismissing an urgent one needs a documented reason.

### Knowledge base

- **Guidelines as pathways:** guidelines are encoded as escalation steps with thresholds, not as prose. Sources include ASAS/EULAR (axSpA), ACR/EULAR (RA), GRAPPA (PsA), EULAR (SLE), ACR (gout) and GCA/PMR guidance.
- **Drug profiles:** these go down to the brand level, so originator and biosimilars are kept distinct.
- **Trial response rates:** response rates with placebo comparators, from trials such as ATLAS, ABILITY-1, COAST-V, MEASURE and SELECT-AXIS.
- **Scores computed from raw values:** ASDAS, BASDAI, BASFI, DAS28, CDAI, SDAI, DAPSA, HAQ-DI, RAPID3, MDA, PASI, SLEDAI-2K, eGFR (CKD-EPI 2021) and Child-Pugh. Their app has a calculator endpoint for each.
- **Patient context:** reproductive status, drug levels and anti-drug antibodies, insurance coverage and funding (for example NICE TA803 prior approval), and prior decisions.

### Getting data in (their strongest area)

- **Formats:** PDF letters (text or scanned, with OCR), photos of paper letters, HL7 v2, FHIR, C-CDA, CSV and Excel, and Word documents.
- **Review before saving:** every import shows a **structured preview** and nothing is saved until a clinician commits it. Documents below about 70% OCR confidence go to manual review, and unreliable fields are flagged.
- **Languages:** English, Turkish (including older non-Unicode hospital PDFs) and Spanish.
- **Normalisation:** units are converted to canonical form with the original kept, and unknown units get a "needs review" badge. Ambiguous dates are read day-first by default.
- **Duplicates:** new patients are fuzzy-matched against existing ones, with three outcomes: strong match (blocked), possible match (review) or no match.

### Practice, access and compliance

- **Practices:** multi-tenant practices with roles of owner, admin, clinician, read-only observer, and a legacy member role.
- **Scoping:** optional per-clinician scoping with care-team assignments (primary, covering, consultant) and logged **break-glass** access.
- **Audit:** an append-only audit log of every read and write, recording why the user had access. A separate clinical audit view covers LLM calls (including the de-identification and leak check), recommendation actions, adverse events and constraints. Exports are available as CSV and JSON.
- **Export and erasure:** **FHIR R4 export** per patient, plus an erasure flow (GDPR Art. 17, KVKK, HIPAA) that keeps the erasure itself in the audit log.
- **Hosting and agreements:** Postgres with row-level security, encryption at rest, and a configurable region. A DPA or BAA is offered.

### The demo and its patient journeys

- **Public, no sign-in:** the demo needs no account. Each session is private and deleted after 24 hours.
- **What a journey is:** a synthetic storyline in 2–3 phases. In each phase, realistic documents "arrive" (a GP referral letter as a PDF, HL7 lab messages, the rheumatologist's own clinic letter) and the report rebuilds.
- **Upload your own:** visitors can also upload a file of their own to a demo patient.

There are 10 journeys, chosen to show decision points:

| Journey | Disease | What it exercises |
| --- | --- | --- |
| Diagnostic odyssey | axSpA | 10-year delay → HLA-B27 and MRI → adalimumab → 3-month response review |
| Uveitis-driven switch | axSpA | Recurrent eye inflammation (uveitis) → switch to infliximab |
| Refractory disease and JAK inhibitor safety | axSpA | 4 biologics failed → upadacitinib, cardiovascular-risk counselling, NICE funding |
| Safety cascade | axSpA | Kidney function drops (eGFR 58) and new hypertension from long-term NSAIDs → stop NSAID, start ACE inhibitor |
| Pregnancy planning | axSpA | Switch from adalimumab to certolizumab before conception |
| Skin-dominant PsA | PsA | Shared care with dermatology, continuing secukinumab |
| Refractory gout | Gout | Allopurinol titrated to target urate level |
| Lupus nephritis induction | SLE | Kidney biopsy → mycophenolate, fertility-sparing |
| GCA on tocilizumab | GCA/PMR | Steroid-sparing treatment, faster taper, bone protection |
| **Early seropositive RA** | **RA** | Methotrexate with steroid bridge → 3 months: DAS28-CRP 4.7, increase methotrexate to 25 mg → 6 months: DAS28-CRP 4.2, add a TNF inhibitor (adalimumab) |

**The RA journey in detail.** Its documents are NHS-style letters, written by the "rheumatologist" in full clinical detail: the ACR/EULAR 2010 classification scoring, DAS28 components, the treatment plan, the pre-biologic screening panel, vaccination plans and the monitoring schedule. The system's job is mostly to **read** these and reason about the next step. Every journey is a visit-time decision; none is about catching a patient who has been missed between visits.

---

## Side by side

| | Tensor Med | Savel Clinical |
| --- | --- | --- |
| **Core question** | What should I do for this patient now? | Which patients need attention, and why? |
| **Unit of work** | One patient at a visit | A caseload, continuously (Today, worklist, cohort) |
| **Diseases** | 6 (axSpA deepest) | RA only, in depth |
| **Main output** | A treatment recommendation written by AI agents | A deterministic flag that prompts review ("consider treatment review"), never a directive |
| **LLM in the decision path** | Yes: four analysts and a moderator | No: rules only. LLMs extract, summarise, explain and answer questions |
| **Reproducibility** | Deterministic dashboard; the AI read is cached rather than reproducible | The same data and the same rule version give the same flags |
| **Validation** | No public metrics | Rules backtested against ground truth (precision, recall, lead time over 13 dates); extraction, summary-verifier and Q&A evals; rule versions need clinical-lead approval (two-person rule) |
| **Configurable logic** | Guidelines encoded by them | Versioned YAML rules that clinicians draft, diff, backtest and approve in the app |
| **Citations** | Verified against corpus, quote matched, three grades | Every summary sentence linked to a source, unsupported claims dropped, passage-level links to EMA, EULAR and PubMed |
| **Numbers in AI text** | Reconciled with the record | Brief claims verified against timeline data |
| **Data in** | Real documents: PDF and OCR, HL7, FHIR, C-CDA, CSV; 3 languages; preview then commit | Synthetic generator; extraction from generated notes; manual assessment entry. FHIR planned (C018) |
| **Safety checks** | Pre-biologic screening, interactions, pregnancy and teratogens, vaccinations, monitoring | Overdue safety labs (R6), glucocorticoid exposure (R5) |
| **Over-treatment and tapering** | Not mentioned | Core: R4 tapering-review candidates, R7 flare after taper, experimental flare-risk model, cohort view of tapering candidates |
| **Caseload view** | Registry with a "Needs attention" filter | Today, worklist sorted by severity, cohort insights (treat-to-target attainment, safety-lab compliance, flags by clinician) |
| **Clinician actions** | Accept, Modify or Decline with a structured reason; the reason becomes a patient constraint | Acknowledge, snooze or dismiss with a free-text reason; comments, @mentions and assignment; a dismissed flag reopens only on changed data |
| **Patients themselves** | Not involved | Patient portal: plain-language timeline, questionnaires and symptom diary that feed the clinician's Today |
| **Privacy before LLM calls** | De-identification plus leak check | Synthetic data only, so not yet needed; all calls go through the LMGuard gateway |
| **Access model** | Practices, roles, assignment scoping, break-glass | Roles (admin, clinical lead, clinician, nurse, patient), care team; no break-glass |
| **Data lifecycle** | FHIR export, erasure, retention settings | Close, entered in error, purge; audit trail; no FHIR export |
| **Demo** | Public, no sign-in, 10 multi-phase journeys | Private, persona switching, scripted 10-minute story |
| **Stated regulatory position** | "Advisory clinical decision support, not a medical device" | Research prototype, built on IEC 62304 and ISO 14971 habits, aiming at CE marking (MDR Class IIa) |

---

## What this means

### 1. Our core bet stands, and Tensor Med sharpens it

Their product puts an **LLM debate in the treatment decision**. That impresses in a demo, but it is the hardest thing to validate, reproduce and certify. They say "not a medical device", but that position looks fragile:

- **EU and UK:** under the EU MDR (Rule 11), and similarly under the UK's MHRA, software that gives patient-specific information used for therapeutic decisions is normally a medical device (Class IIa or higher).
- **US:** the FDA's 2022 guidance on clinical decision support says software that outputs one specific treatment directive is not exempt.

"Start a TNF inhibitor, confidence moderate" is exactly that kind of output. *(This is our reading, not a legal opinion; a regulatory adviser should confirm it before we use it externally.)* Our design (deterministic rules, prompts for review, backtests, approval and versioning) is the version that **can** be certified.

**Position Savel Clinical as the auditable monitoring layer, not a recommender.** "Which patients need attention" is also a population-level question that health systems pay for: treat-to-target attainment, safety-lab compliance and biologic tapering, where biologics are the single largest drug cost in RA.

### 2. Where they are clearly ahead, and it matters for a pilot

- **Real documents in.** Every real pilot starts with letters and lab exports, not a clean timeline. Their preview-then-commit import, unit normalisation, duplicate detection and OCR-confidence routing are the parts a clinic will notice first. Ours is the backlog item C018 (FHIR) plus note extraction.
- **Safety-check breadth.** Pre-biologic screening, pregnancy and teratogen washout, vaccinations and interactions are exactly the kind of **deterministic rule** we're built for, and they map onto drugs whose EMA product information we already ingest, including the 2023 EMA JAK inhibitor safety referral.
- **Privacy machinery.** We will need de-identification and a leak check before any real-data collaboration (registry work, C015 and onwards).
- **Breadth of diseases.** Six diseases and many scores, but each is shallower. We should stay RA-deep for now, and keep the rules engine and scores disease-neutral so a second disease (PsA or axSpA share most drugs with RA) is configuration plus a score module.

### 3. Where we are clearly ahead

- **Caseload monitoring, between visits.** Today, the worklist, cohort insights, data-gap and overdue flags. Their journeys are all visit-time decisions; none is about catching a patient who has drifted between visits, which is the core RA problem in our spec.
- **Tapering and over-treatment.** We have tapering-review candidates, flare after taper, and a risk-model pipeline; they don't mention these.
- **Measured performance.** We have ground-truth evaluation, backtests and published precision and recall. They show none publicly.
- **Clinician-owned logic.** Rule drafting, diffs, backtests and two-person approval inside the product.
- **Patients in the loop.** The portal, questionnaires and symptom diary.

### 4. Worth adopting (ideas, not their implementation)

| Idea | How it fits our principles | Size |
| --- | --- | --- |
| **Safety rules R9–R12**: pre-biologic screening before a biologic or targeted synthetic DMARD starts; teratogen exposure with pregnancy plans (methotrexate, leflunomide washout); vaccination status before an advanced therapy; JAK inhibitor risk factors (age 65+, cardiovascular risk, smoking, per the EMA 2023 referral) | Deterministic, cited to EMA and EULAR documents already in the knowledge base, phrased as "consider review" | Medium; needs new synthetic fields (screening labs, vaccinations, pregnancy plans) |
| **Structured dismissal reasons**: a fixed list (adverse reaction, patient preference, pregnancy or renal function, insufficient data, disagree with rule) instead of free text | Better audit; gives **alert-fatigue analytics per rule** to feed rule validation (C015) | Small |
| **Citation quote check**: grade each evidence Q&A citation *verified*, *weak* or *not found* by matching the quoted text to the passage | Extends our verifier to Q&A | Small |
| **Document import with preview then commit**: PDF letter and HL7 lab message → extraction → reviewed commit, keeping conflicts as today | Our extraction already keeps the source location and marks conflicts | Large; pairs with C018 |
| **A "journey" demo mode**: replay one patient's months, where documents and assessments arrive, the rules re-run and flags open and close | Shows our differentiator (flags appear, with lead time, before the visit) the way their demo shows theirs | Medium; the timeline slider and rule runs already exist |
| **Public sandbox demo**, 24-hour isolated sessions | For partners and investors without accounts | Medium; deploy-dependent (C017) |
| **De-identification layer** in the LLM gateway, with a leak check | Needed before real data; generic platform work, reusable for Savel | Medium |
| **FHIR R4 export per patient**, and **break-glass access** with a reason | Expected in pilots and procurement | Small to medium |

### 5. Not worth adopting

- **LLM-generated treatment recommendations, or agent "consensus".** They break principles 1 and 4 of our spec and the CE-marking path. If clinicians want "what next", the right answer is our flag plus the cited guideline passage, with the clinician deciding.
- **A "not a medical device" claim.** We should keep saying "research prototype, synthetic data", and build as if we will be certified.
- **Chasing six diseases.** Depth and validation in RA first.

---

## Suggested next steps

1. **Safety rules R9–R12** (pre-biologic screening, teratogens and pregnancy plans, vaccinations, JAK inhibitor risk), with the synthetic generator extended to produce their ground truth so the backtests cover them.
2. **Structured dismissal reasons**, plus a per-rule override rate on the Evaluation page.
3. **A "journey" replay** for the demo: one patient's year, where flags open before the visit.
4. Then, with C017 and C018: **document import with preview then commit**, **de-identification in LMGuard**, and **FHIR export**.

Open question for a clinical adviser: are pre-biologic screening and teratogen checks something rheumatologists want **flagged across the caseload** (our model), or only **at the moment of prescribing** (theirs, and the EHR's)? The answer decides whether these belong in the worklist or only on the patient page.
