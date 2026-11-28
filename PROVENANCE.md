# Provenance — Savel Clinical

Savel Clinical is an independent fork. There are **no runtime dependencies on, or imports from**, the Savel or erena.fyi repositories: everything needed was copied, and is recorded here.

## Base

| Source | Commit | How |
| --- | --- | --- |
| `erena.fyi` portal | `462c76966a13c3c45a9502e80b394ea69d3d3f73` | Imported **verbatim** (commit `6a8ec57`), then domain modules removed and the remainder adapted (commit `dbfbaad`) |
| `erena.fyi` `lmguard/`, `weasyprint/` | `462c769…` | Copied with branding changes |
| `savel-core` | `53815947023cb302026037d8b19e8194ea298211` | Design conventions, theme system, landing and sign-in layout, omni-search pattern, logo mark |

## Kept from erena (platform), adapted where noted

| Area | Files | Changes |
| --- | --- | --- |
| Shell | `components/layout/sidebar.tsx`, `section-nav.tsx`, `ui.tsx`, `data-table.tsx`, `toast.tsx`, `theme-picker.tsx`, `when.tsx`, `avatar.tsx`, `photo-field.tsx`, `markdown*.tsx`, `editor/*` | Clinical navigation (staff, admin, patient areas), ⌘K search button; clinical badges replace erena's |
| Auth & security | `lib/auth*.ts`, `mfa.ts`, `login-ticket.ts`, `rate-limit.ts`, `require-auth.ts`, `proxy.ts` | Five roles, `ANY` access, role-based home; cookie/salt names; public paths |
| Settings registry | `lib/settings.ts`, `config-groups.ts`, admin config pages | Clinical model tasks, features, pipeline, clinical and schedule settings |
| LLM gateway client | `lib/llm.ts`, `spend.ts`, `budget.ts` | Governance metadata (prompt key/version, subject reference) on every call |
| Prompt registry | `lib/prompts.ts` | Pluggable (`registerPrompts`), content-hash versions |
| Assistant | `lib/warsay/*` → `lib/assistant/*`, `components/chat/*`, chat routes | Generic tools injected by the caller; clinical starters; no proposals |
| Collaboration | `components/discussion.tsx`, `comment-box.tsx`, `lib/notify.ts`, notifications pages | Comments and assignment on flags; clinical notification types |
| Operations | `lib/queue.ts`, `jobs.ts`, `schedules.ts`, admin jobs/schedules/spend/audit/users/prompts pages | Clinical queues and schedules |
| Knowledge | `lib/retrieval.ts`, `lib/pipeline/kb.ts` → `lib/kb-ingest.ts`, knowledge pages | Clinical source kinds, licence and cite key, sections; no web search |
| Citations | `lib/citations.ts` | Unchanged |
| Sidecar extraction | `collector/app/main.py` (`/extract`, `/extract-pdf`, SSRF guard) → `clinical-py/app/main.py` | Trimmed to extraction only |

## Removed from erena

Items and triage, actors, narratives, networks, claims and fact-checks, sources and collection, drafts, articles and publishing, the public site, subscribers and community, bookmarks, watch topics, web push, speech, MCP server, web search, and their tables, routes, tests and scripts.

## Built new (clinical layer)

`portal/clinical/*` (simulator, rules runtime, extraction, summaries, explanations, briefs, assistant tools, risk model, evaluation, patient portal, actions), `config/*`, clinical screens under `app/(app)`, `app/(patient)`, `app/(admin)/admin/data`, `components/clinical/*`, and the clinical-py risk and PubMed endpoints.

The v1 rewrite (commits up to `71c65ab`) was replaced. Its database is kept as `clinical_db_v1_backup`.
