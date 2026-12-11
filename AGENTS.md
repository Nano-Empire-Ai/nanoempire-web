# AGENTS.md — `nanoempire-web` (Swarm & Multi-Agent Operating Contract)

## Project
Next.js 16 (`App Router`, Turbopack) production storefront & API hub for **Nano Empire AI** (`https://www.nanoempireai.com`), paired with `recallguard-api` (`https://recallguard.nanoempireai.com`, `54,000+` US CPSC+FDA & Health Canada recalls). Separate storefront `heirloomandco.shop` lives in `C:\Users\robla\heirloom-pages` (DO NOT edit here).

## Commands (Safe to Run Without Asking)
- Build: `npm run build` *(revert `public/podcast/episodes.json` if touched by `prebuild`)*
- Live security/endpoint sweep (`35/35` must pass): `node scripts/t5_live_endpoint_verification.mjs`
- Licensing unit tests: `node --test lib/licensing/__tests__/*.test.ts`
- Storefront drift guard (`0` unapproved prices): `python C:\Users\robla\empire\ops\tools\storefront_drift_guard.py --locked-prices C:\Users\robla\Downloads\antigravity-gauntlet-2026-12-01\your_files\antigravity-gauntlet-2026-12-01\refs\locked-prices.md`

## Ownership & Forbidden Paths
- `app/` & `components/` -> UI & locked-price pages ONLY
- `app/api/licensing/` & `lib/licensing/` -> T6 `$2,400/yr` licensing (requires `@verifier` sign-off)
- `app/api/webhooks/stripe/route.ts` -> **LOCKED** (never overwrite without explicit owner approval)
- `.env*` -> **FORBIDDEN** (never read/print/commit secrets)

## Locked Prices & Counts (`refs/locked-prices.md`)
- RecallRadar report: `$30` flat | Merchant Shield: `$99 CAD/mo` | Data License: `$2,400/yr` (ONLY licensing tier) | x402: `$0.05` feed / `$0.10` match / `$0.03` VIN | BidShield: `$299` pilot / `$499` matrix / `$999/mo`
- Corpus count: `54,000+` (never `46,642`) | MCP tools: `8` | SkillProof pre-audited repos: `70+` | Live tenders: `800+` — rounded floors ruled Dec 11, 2026, so copy never goes stale; exact counts only with a date (77 pre-audited repos, 898 tenders, both Dec 11, 2026). Never quote `25+`/`30`/`44`/`65` repos or `853`/`875`/`882` tenders in copy.
- Respect `C:\Users\robla\empire\ops\FROZEN_UNTIL_2K_MRR.md` before building any new feature.

## Shell Tooling (`gemini-api`)
If `gemini-api` is installed and authenticated in the user's keychain, agents may invoke it for stateless media/PDF analysis (`--dry-run` first; `--stream=false --output-format json` for structured output). Never print API keys.

## Done Means
- Build & relevant tests pass (`exit 0`)
- Live deploy verified by content-grep (never bare HTTP `200`)
- `@verifier` posts `[ACCEPTED]` with exact file:line & command output.
