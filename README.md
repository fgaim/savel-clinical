# Savel Clinical

> **Research prototype. Synthetic data. Not for clinical use.**

Savel Clinical is a clinician-facing intelligence prototype for the longitudinal monitoring of chronic autoimmune disease, starting with **rheumatoid arthritis (RA)**. It assembles each synthetic patient's history into a FHIR-aligned timeline and runs a **deterministic, versioned rules engine (R1–R8)** to surface traceable review prompts (under-treatment, tapering review candidates, glucocorticoid exposure, overdue safety labs, post-taper flares, and data gaps).

LLMs are routed strictly through **LMGuard (LiteLLM)** and used only for note fact extraction, source-linked pre-visit summaries, plain-language flag explanations, and passage-cited Evidence Q&A — **never** to compute clinical flags.

## Quick Start (Local Docker Compose)

```bash
cp .env.example .env      # or use your configured .env with API keys
docker compose up -d --build
open http://localhost:3200
```

On first start, the portal automatically runs database migrations and seeds:
- Admin account (`CLINICAL_ADMIN_EMAIL` / `CLINICAL_ADMIN_PASSWORD`) + demo clinician (`clinician@clinical.savel.ai` / `clinician1234`)
- 200 reproducible synthetic RA patients across Swedish regions (`SYN-RA-0001`..`SYN-RA-0200`)
- Deterministic flags (`R1–R8`), extracted note facts with conflict detection, experimental synthetic risk predictions, public clinical knowledge base (EULAR, EMA SmPC, PubMed), and an initial evaluation run.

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
- [PROVENANCE.md](PROVENANCE.md) — Fork provenance (`erena.fyi` base + conventions from `savel-core`)
- [docs/REUSE_MAP.md](docs/REUSE_MAP.md) — Platform vs. clinical layer reuse map
- [docs/TRACEABILITY.md](docs/TRACEABILITY.md) — Requirements → code → tests trace
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — 10-minute scripted demo & cost/latency report
- [docs/OPEN_CLINICAL_QUESTIONS.md](docs/OPEN_CLINICAL_QUESTIONS.md) — Clinical validation questions & technical risks
