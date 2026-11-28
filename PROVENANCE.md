# Provenance Record — Savel Clinical

This repository is an independent prototype fork built from `erena.fyi` with conventions aligned to `savel-core`. There are **no runtime dependencies or cross-repo imports** on either source repository.

## Base Platform Source

| Repository | Commit SHA | Role |
| --- | --- | --- |
| `erena.fyi` | `462c76966a13c3c45a9502e80b394ea69d3d3f73` | Base platform architecture, portal/worker pattern, LMGuard, WeasyPrint, citation resolution, prompt registry, audit log, evaluation harness, and UI building blocks |
| `savel-core` | `53815947023cb302026037d8b19e8194ea298211` | Design conventions, multi-theme CSS system, Dokploy deployment conventions |

## Copied Modules

### From `erena.fyi` (`462c76966a13c3c45a9502e80b394ea69d3d3f73`)

| Destination | Source Path | Modification |
| --- | --- | --- |
| `lmguard/` | `lmguard/` | Adapted header/comments for Savel Clinical; kept LiteLLM routing, spend caps, Redis cache |
| `weasyprint/` | `weasyprint/` | Copied as-is for PDF export of pre-visit summaries |
| `portal/lib/citations.ts` | `portal/lib/citations.ts` | Copied as-is (ref-based citation resolution `R1..Rn`) |
| `portal/lib/audit.ts` | `portal/lib/audit.ts` | Copied as-is (append-only `AuditLog`) |
| `portal/lib/prisma.ts` | `portal/lib/prisma.ts` | Copied as-is (`@prisma/adapter-pg` singleton) |
| `portal/lib/logger.ts` | `portal/lib/logger.ts` | Adapted app name to `savel-clinical` |
| `portal/lib/api-error.ts` | `portal/lib/api-error.ts` | Copied as-is |
| `portal/lib/datetime.ts` | `portal/lib/datetime.ts` | Copied as-is |
| `portal/lib/mfa.ts` | `portal/lib/mfa.ts` | Copied as-is (TOTP MFA) |
| `portal/lib/login-ticket.ts` | `portal/lib/login-ticket.ts` | Copied as-is |
| `portal/lib/themes.ts` | `portal/lib/themes.ts` | Copied as-is (multi-theme system) |
| `portal/components/{toast,auto-form,search-input,theme-picker,copy-button,submit-button,markdown}.tsx` | `portal/components/*` | Copied as-is |
| `portal/prisma.config.ts`, `portal/vitest.config.ts`, `portal/tsconfig.json`, `portal/next.config.ts`, `portal/entrypoint.sh`, `portal/postcss.config.mjs`, `portal/eslint.config.mjs` | `portal/*` | Adapted branding/paths for Savel Clinical |

## Disabled / Removed from `erena.fyi`

The following services, routes, and domain modules from `erena.fyi` were intentionally omitted because Savel Clinical does not need them:

- **Services:** `searxng`, `phonon` (TTS), and social/news scrapers in `collector/` (RSS, GDELT, Reddit, Telegram, YouTube, Wikipedia, Wayback).
- **App routes & features:** `extension/` (browser capture), `articles/`, public site `/p/*`, community directory, email subscribers/newsletters, web-push notifications, narrative radar, actor/entity registry, network coordination analysis, social drafting/posting.
- **Database tables:** `Source`, `Item`, `UrlAlias`, `ItemBookmark`, `ItemVote`, `ItemResponse`, `Entity`, `EntityMerge`, `EntityAccount`, `EntityAttribute`, `Draft`, `Brief`, `Subscriber`, `Claim`, `ClaimOccurrence`, `Narrative`, `NetworkRun`, `ScanRun`, `WatchTopic`, `BootstrapRun`.
