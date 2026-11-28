# Savel Clinical

> Research prototype on synthetic patients. Not a medical device; not for clinical use.

Savel Clinical is a clinical intelligence prototype for the longitudinal monitoring of chronic autoimmune disease, starting with **rheumatoid arthritis (RA)**. It assembles each synthetic patient's history into a FHIR-aligned timeline and runs a **deterministic, versioned rules engine (R1–R8)** to surface traceable review prompts (under-treatment, tapering review candidates, glucocorticoid exposure, overdue safety labs, post-taper flares, and data gaps).

LLMs are routed strictly through **LMGuard (LiteLLM)** and used only for note fact extraction, source-linked pre-visit summaries, plain-language flag explanations, and passage-cited Evidence Q&A — **never** to compute clinical flags.

## Quick start

```bash
cp .env.example .env      # add OPENROUTER_API_KEY (or route LMGuard to local models)
docker compose up -d --build
open http://localhost:3200
```

The first start migrates the database and seeds:
- the admin (`CLINICAL_ADMIN_EMAIL` / `CLINICAL_ADMIN_PASSWORD`, use an address outside the demo domain), plus the synthetic care team and demo patients on `@clinical.savel.ai`. These persona accounts have no password and are not listed anywhere before sign-in: signed-in staff open **Demo personas** in the sidebar to view the product as any role up to their own, for up to 2 hours. Set `CLINICAL_DEMO_PERSONAS=false` in real deployments;
- **1,000 synthetic RA patients** simulated over 2–10 years each, with baseline note extraction and a first rules run.

The worker then ingests the knowledge base (EULAR 2022 abstract, EMA product information, curated PubMed abstracts) and trains the experimental risk model. For a demo, sign in with the admin account and use **Admin → Synthetic data → Prepare demo content**: it pre-generates pre-visit briefs, flag explanations, the clinic brief and an evaluation with the live models.

## Local Development & Tests

```bash
cd portal
bun install
bun run typecheck         # tsc --noEmit
bun run test              # Vitest unit + golden patient rule tests (R1–R8)
bun run build             # prisma generate + next build
```

## Documentation

- [PROTOTYPE_SPEC.md](docs/PROTOTYPE_SPEC.md) — Technical specification
- [ARCHITECTURE_REVIEW.md](docs/ARCHITECTURE_REVIEW.md) — Review of v1, business case and rebuild plan (v2)
- [docs/guide/](docs/guide/) — In-app guide (why, how it works, safety, assistant)
- [PROVENANCE.md](PROVENANCE.md) — Fork provenance (`erena.fyi` base + conventions from `savel-core`)
- [docs/REUSE_MAP.md](docs/REUSE_MAP.md) — Platform vs. clinical layer reuse map
- [docs/TRACEABILITY.md](docs/TRACEABILITY.md) — Requirements → code → tests trace
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — 10-minute scripted demo & cost/latency report
- [docs/OPEN_CLINICAL_QUESTIONS.md](docs/OPEN_CLINICAL_QUESTIONS.md) — Clinical validation questions & technical risks
