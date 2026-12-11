# CLAUDE.md — `nanoempire-web` (Canonical Dec 2026 Contract)

> Single source of truth for all agents (Claude Code, Antigravity, Hermes) working in `C:\Users\robla\empire\nanoempire-web`.
> **Rule #1:** Verify it live or it didn't happen (content check, never bare HTTP 200). Zero outbound sends, zero spend, zero unapproved prices.

## Live Production Truth (Verified 2026-12-03)
- **Live Domains:** `https://www.nanoempireai.com` (Vercel prod) · Recall API: `https://recallguard.nanoempireai.com` & `https://recallguard-api.vercel.app`
- **Separate Storefront Repo (DO NOT edit here):** `heirloomandco.shop` lives in `C:\Users\robla\heirloom-pages` (Vercel project `bobbys-projects-695dec4d/website`).
- **Recall Corpus Headline (ruled Dec 11, 2026):** **`54,000+` records, rebuilt daily** — rounded so it never goes stale. Exact count lives on the health endpoint (54,657 on Dec 11, 2026: 23,162 US CPSC+FDA + 31,495 Health Canada). Never quote `46,642` or other exact counts in copy.
- **Live MCP Tools (`POST /api/mcp`):** **`8`** tools.
- **SkillProof Pre-Audited Repos (ruled Dec 11, 2026):** headline **`70+`** repos — rounded floor so copy never goes stale. Exact count in `public/skillproof/preaudits.json` (77 on Dec 11, 2026); quote exact only with a date. Same rule for live tenders: headline **`800+`** (898 open Dec 11, 2026). Never quote `25+`/`30`/`44`/`65` repos or `853`/`875`/`882` tenders in copy.

## Locked Prices ONLY (`refs/locked-prices.md` — Drift Guard Enforced)
- RecallRadar signed report: **`$30` flat USD**
- Merchant Shield monitoring: **`$99 CAD/mo`**
- RecallGuard enterprise data license (`/licensing`): **`$2,400/yr` USD** (ONLY approved licensing tier)
- x402 per-call API: Feed **`$0.05`**, Match **`$0.10`**, VIN decode **`$0.03`** (Base USDC)
- BidShield federal RFP (adopted): Pilot **`$299`** / full 19-col matrix **`$499`** / retainer **`$999/mo`**
- **NEVER deploy or quote:** HealthShield `$499` (deleted in `1bd03d1`), SkillProof/BidShield `$1,200/yr`, Enterprise Bundle `$5,000/yr`, Delta `$500/mo`, PQC `$29 CAD` self-serve widget, or BidShield `$149/$249`.

## Hard Scope Freeze (`C:\Users\robla\empire\ops\FROZEN_UNTIL_2K_MRR.md`)
- **DO NOT** build new microservices, Docker/Tailscale stacks, PyPI packages, or overwrite `app/api/webhooks/stripe/route.ts`.
- **Before any code change**, verify: (1) Which active cash track does it serve? (2) Does `storefront_drift_guard.py` stay at `0` unapproved prices? (3) Does `node scripts/t5_live_endpoint_verification.mjs` pass `35/35`?
- **Active Sales Scoreboard:** `C:\Users\robla\empire\ops\sales_pipeline.csv`.

## Windows / Node v24 Guardrails
- Never use unescaped `$` inside PowerShell double-quoted strings when writing prices.
- `npm run build` runs `prebuild` (`scripts/fetch-episodes.mjs`) which modifies `public/podcast/episodes.json` — revert if unrelated before committing.
- Never print secrets, Stripe keys, or Turso tokens in stdout, git commits, or docs.
