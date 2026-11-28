# Savel Clinical — Engineering Conventions

Research prototype for longitudinal monitoring of chronic autoimmune disease (starting with rheumatoid arthritis). **Synthetic data only. Not for clinical use.**

## Core Rules

1. **Clinical layer vs. platform layer:** Keep all clinical logic, schemas, config, prompts, synthetic generators, and evaluations inside `portal/clinical/`, `config/`, and `clinical-py/`. Keep `portal/lib/` generic and reusable across Savel/Erena.
2. **Deterministic rules only — no LLM in flag computation:** `portal/clinical/rules/` is pure TypeScript over timeline data + versioned YAML config. LLMs are used only for note extraction, pre-visit summary drafting, flag explanations, and evidence Q&A.
3. **Every output is traceable:** Every flag links to triggering event IDs, rule ID/version, and guideline citation. Every summary sentence links to a source ref (`R1..Rn`); unsupported claims are dropped.
4. **No treatment instructions:** Never phrase LLM or UI copy as clinical directives ("reduce dose"). Always frame as prompts for clinician review ("consider tapering review").
5. **No real patient data:** Synthetic data and public knowledge sources (EULAR, EMA, PubMed) only.
6. **Tooling:** Use `bun` / `bunx` for portal, `uv` for Python sidecars. No `Co-authored-by` lines in commit messages. Prefix commits with `[platform]` or `[clinical]` (or `[docs]`).

## Commands

```bash
docker compose up -d --build          # Full local stack on http://localhost:3200
cd portal && bun install
cd portal && bun run typecheck        # tsc --noEmit
cd portal && bun run test             # vitest unit + golden tests
cd portal && bun run build            # prisma generate + next build
```
