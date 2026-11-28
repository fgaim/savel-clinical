# Reuse map — Savel Clinical (v2)

| Capability (spec) | Reused | Adapted | Built new |
| --- | --- | --- | --- |
| Platform core: auth, MFA, RBAC, CSP, audit, settings, jobs, schedules, spend, notifications | erena portal | Five clinical roles, patient area, role-based home | — |
| UI shell and design system | erena shell, savel-core themes and conventions | Clinical navigation, teal theme, Savel Clinical mark, ⌘K (cmdk + Radix) | ECharts timeline and charts |
| 4.1 Synthetic patients | — | — | Latent-state simulator, clinician model, bilingual notes, independent ground truth |
| 4.2 Ingestion and extraction | erena LLM JSON parsing | — | LLM + baseline extractors, spans, conflict detection |
| 4.3 Knowledge | erena retrieval, ingestion, citations; erena collector extraction | Clinical kinds, licences, cite keys, sections | Registry for EULAR, EMA EPARs, PubMed |
| 4.4 Rules engine | — | v1 engine kept and extended (as-of evaluation, onsets, lookbacks) | Versioned RuleSets, backtest, approval, flag lifecycle |
| 4.5 Risk model | — | — | Development-cohort training, external validation, attributions |
| 4.6 LLM services | erena Warsay, prompt registry, LMGuard | Generic assistant, versioned prompts | Clinical tools, brief generator + verifier, explanations, clinic brief |
| 4.7 Screens | erena knowledge, chat, notifications, settings, admin pages | Clinical wording and data | Today, Worklist, Patient 360, Flag detail, Brief, Cohort insights, Rules studio, Evaluation, Briefs, patient portal |
| 4.8 Governance | erena audit, LLM metering | Prompt version and subject reference per call | Traceability matrix, rule-version stamping |
| 5 Evaluation | erena eval run storage | — | Harness and dashboard |

Disabled or removed: see PROVENANCE.md.
