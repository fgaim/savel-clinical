# Savel Clinical — 10-Minute Scripted Demo & Cost/Latency Report

> **Reminder:** State clearly at the start of every demo: *"This is a research prototype running on synthetic data only. It is not a medical device and is not for clinical use."*

## Demo Credentials (Local Docker Compose — `http://localhost:3200`)

- **Admin:** `CLINICAL_ADMIN_EMAIL` / `CLINICAL_ADMIN_PASSWORD` from `.env`
- **Demo Clinician:** `clinician@clinical.savel.ai` / `clinician1234`

---

## 10-Minute Walkthrough Script

### 1. Clinical Worklist (2 min) — `/worklist`
- Mention once that all data is synthetic and the prototype is not for clinical use.
- Show the prioritized list sorted by severity (**Red · High Priority** → **Amber · Review** → **Green · Info**, always with text labels).
- Filter by **Rule = R4** (*Candidate for tapering review*) and **Region = Stockholm**, then switch to **Rule = R3** (*Possible under-treatment*) and **Rule = R6** (*Safety labs overdue*).
- Highlight the core design principle: **every flag is computed deterministically from structured data — no LLM is in the decision path.**

### 2. Flag Detail & Human-in-the-Loop Review (2 min) — `/flags/[id]`
- Open a **Red R3** or **Amber R4** flag.
- Show:
  1. Exact triggering structured records (`DAS28-CRP` observations and `MedicationStatement` dates).
  2. Versioned rule ID (`R4 · v1.0.0-draft · draft, requires clinical validation`) and guideline citation (`EULAR-2022-REC10`).
  3. Click **Generate Plain-Language Explanation** (routes through LMGuard).
  4. **Acknowledge** or **Dismiss with reason** and add a clinician comment — explain that every action writes to the append-only audit log.

### 3. Longitudinal Patient Timeline & Note Conflicts (2 min) — `/patients/[id]`
- Open the patient timeline from the flag detail page.
- Walk through the **DAS28-CRP longitudinal chart** (remission / low / moderate / high bands) overlaid with the **Medication Timeline** (csDMARD, bDMARD, tsDMARD, glucocorticoid, taper dates).
- Scroll to **Clinical Notes & Extracted Facts**: highlight a patient with a **red CONFLICT badge** where free text says *"Patient reports self-reducing methotrexate to 10 mg/wk due to mild nausea"* while structured EHR still lists `15 mg/wk`. Both are preserved — structured data is never silently overwritten.
- Point out the **Post-Taper Flare Risk (Experimental)** card with its explicit *"Experimental — trained on synthetic data — not clinically valid"* warning and per-feature attributions.

### 4. Pre-Visit Summary & PDF Export (1.5 min) — `/patients/[id]/summary`
- Open **Pre-Visit Summary**.
- Highlight the grounding telemetry badge: **100% of retained claims linked to source refs**, unsupported claims automatically dropped, and **no-instruction guardrail PASS**.
- Click **Export PDF** (WeasyPrint) to show a clean one-page outpatient brief.

### 5. Evidence Q&A & Knowledge Base (1.5 min) — `/qa` & `/knowledge`
- Ask a grounded clinical question: *"When does EULAR recommend considering bDMARD tapering, and what safety labs are needed for methotrexate?"* — show passage-level citations (`R1`, `R2`) and license attribution.
- Ask an out-of-scope question — show explicit **abstention** when sources do not support an answer.

### 6. Rules Viewer, Evaluation Dashboard & Governance (1 min) — `/rules`, `/eval`, `/admin/audit`
- Show `/rules`: all thresholds and drug monitoring intervals live in versioned YAML, visibly marked *draft, requires clinical validation*.
- Show `/eval`: live precision/recall/F1 per rule against synthetic ground truth, 100% conflict detection, 100% summary source-link rate, and projected LLM costs.
- Show `/admin/audit`: append-only audit trail and LMGuard spend/latency metering.

---

## Performance, Latency & Cost Report (200 Synthetic RA Patients)

- **Deterministic rules evaluation (`R1–R8`):** `< 0.5 ms / patient` (200 patients evaluated in `< 100 ms` on a single CPU core, zero LLM cost).
- **Projected LLM cost per patient per month** (assuming ~1 outpatient visit per 3 months: ~0.33 note extractions + ~0.33 pre-visit summaries + ~0.5 Q&A turns/month ≈ 4,000 input + 1,200 output tokens/patient/month via LMGuard):

| Model Alias (LMGuard) | Provider | Est. USD / Patient / Month | Est. USD / 1,000 Patients / Month |
| --- | --- | --- | --- |
| `glm-5.3-flash` | OpenRouter | \$0.0006 | \$0.60 |
| `deepseek-v4-flash` | OpenRouter | \$0.0009 | \$0.90 |
| `claude-haiku-5.5` | OpenRouter | \$0.0010 | \$1.00 |
| `glm-5.2` | OpenRouter | \$0.0071 | \$7.10 |
| `claude-sonnet-5.5` | OpenRouter | \$0.0200 | \$20.00 |
| `qwen3-14b` (local) | Self-hosted Ollama | \$0.0000 | \$0.00 (infra only) |
