# Nano Empire Web (`nanoempireai.com`)

Production gateway, non-custodial verification oracles (`/verify`, `/shredder`, `/api/a2a`), 11-tool Streamable HTTP MCP server (`/api/mcp`), and `x402` Base USDC payment rails for autonomous agents and B2B compliance buyers.

[![Glama Grade A](https://glama.ai/mcp/connectors/com.nanoempireai/recallguard/badges/score.svg)](https://glama.ai/mcp/connectors/com.nanoempireai/recallguard)
[![x402-conformance](https://img.shields.io/badge/x402--conformance-8%2F8%20PASS-16a34a?style=flat-square)](https://github.com/atsp-protocol/x402-conformance)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

**Live Buyer Portals:** [BidShield RFP Pilot ($299)](https://www.nanoempireai.com/bidshield?ref=github) · [Hosted RFP Shredder](/shredder → `nanoempireai.com/shredder`) · [Deliverable Verification Gate ($299/mo)](https://www.nanoempireai.com/verify?ref=github) · [Recall Compliance Report ($30)](https://www.nanoempireai.com/guides/check-product-recall-by-upc?ref=github)

---

## 1. Quickstart (15-Second Live Verification)

```bash
# 1. Inspect A2A Agent Card (v1.9.1) + pinned Ed25519 JWKS
curl -s https://www.nanoempireai.com/.well-known/agent-card.json | jq .
curl -s https://www.nanoempireai.com/.well-known/jwks.json | jq .

# 2. Run live Deliverable Verification Gate (returns Ed25519 X-Agent-Proof JWS)
curl -s -i -X POST https://www.nanoempireai.com/api/verify-deliverable \
  -H "Content-Type: application/json" \
  -d '{"spec_clauses":["Deliver OpenAPI 3.1 JSON spec"],"deliverable_text":"Delivered OpenAPI 3.1 JSON spec."}'

# 3. Trigger live HTTP 402 challenge on Base Mainnet ($0.005 USDC feed)
curl -i https://recallguard.nanoempireai.com/api/v1/feed
```

---

## 2. Machine-Readable Discovery Surfaces

| Surface | Standard | Canonical URL |
|---|---|---|
| **LLM Index** | `llms.txt` | [`https://www.nanoempireai.com/llms.txt`](https://www.nanoempireai.com/llms.txt) |
| **A2A Agent Card** | A2A `1.0` (`v1.9.1`) | [`https://www.nanoempireai.com/.well-known/agent-card.json`](https://www.nanoempireai.com/.well-known/agent-card.json) |
| **A2A JSON-RPC 2.0** | `message/send`, `SendMessage` | [`https://www.nanoempireai.com/api/a2a`](https://www.nanoempireai.com/api/a2a) |
| **Streamable HTTP MCP** | MCP `2024-11-05` (`11` tools, `v1.1.6`) | [`https://www.nanoempireai.com/api/mcp`](https://www.nanoempireai.com/api/mcp) |
| **Pinned Ed25519 JWKS** | RFC 8037 JWK Set | [`https://www.nanoempireai.com/.well-known/jwks.json`](https://www.nanoempireai.com/.well-known/jwks.json) |
| **OpenAPI 3.1 Spec** | OpenAPI `3.1.0` | [`https://www.nanoempireai.com/openapi.json`](https://www.nanoempireai.com/openapi.json) |
| **Commercial Offers** | `offers.json` | [`https://www.nanoempireai.com/offers.json`](https://www.nanoempireai.com/offers.json) |

Verified listings: [Glama (Grade A)](https://glama.ai/mcp/connectors/com.nanoempireai/recallguard) · [ServerDex (Grade A)](https://serverdex.io/server/com-nanoempireai-recallguard) · [x402scan](https://www.x402scan.com/server/28bb7562-ea9e-4f4c-ae98-f4c2f4704f80) · [Alalanet (Verified Owner)](https://alalanet.com/s/vv7xmmpj7w3yn57p)

---

## 3. Pricing & Payment Rails

### Rail A — Autonomous Machine Settlement (`x402` on Base Mainnet `eip155:8453`)
- **Asset:** USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`) · **Pay-To:** `0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01`
- **Facilitators:** Coinbase CDP + PayAI (`https://facilitator.payai.network`)

| Endpoint | Method | Price (USDC) | Atomic Units | Description |
|---|---|---|---|---|
| `https://recallguard.nanoempireai.com/api/v1/guard` | `POST` | **Free (`$0.00`)** | `0` | Pre-checkout recall guardrail (`54,000+` records, rebuilt daily) |
| `https://recallguard.nanoempireai.com/api/v1/feed` | `GET` | **`$0.005 USDC`** | `5000` | Normalized CPSC/FDA/Health Canada recall feed |
| `https://recallguard.nanoempireai.com/api/v1/match` | `POST` | **`$0.01 USDC`** | `10000` | Exact SKU/UPC/GTIN & brand/model recall matching |
| `https://www.nanoempireai.com/api/vin/decode` | `POST` | **`$0.03 USDC`** | `30000` | NHTSA vPIC VIN decode + safety recall campaigns on record |
| `https://www.nanoempireai.com/api/v1/tenders` | `GET` | **`$0.05 USDC`** | `50000` | Open Canadian federal tender feed (`800+` live tenders) |

### Rail B — Human & Metered API Subscriptions (Stripe)

| Product | Scope | Price | Surface |
|---|---|---|---|
| **Deliverable Verification Gate** | Non-custodial Spec-vs-Deliverable oracle + metered `ne_live_` API/MCP key (`5,000/day`) | **`$299/mo`** | [`/verify`](https://www.nanoempireai.com/verify?ref=github) |
| **BidShield + Hosted RFP Shredder** | 19-column compliance matrix + fatal-trap audit (`$299` pilot · `$499 USD` matrix · `$999 USD/mo` retainer) | **`$299` / `$499` / `$999/mo`** | [`/bidshield`](https://www.nanoempireai.com/bidshield?ref=github) · [`/shredder`](https://www.nanoempireai.com/shredder?ref=github) |
| **RecallGuard Commercial** | Single catalog report (`$30 USD`), Merchant Shield (`$99 CAD/mo`), Wholesale Data License (`$2,400 USD/yr`) | **`$30` / `$99 CAD/mo` / `$2,400/yr`** | [`/offers.json`](https://www.nanoempireai.com/offers.json) |
| **Tollbooth Starter Kit** | Production HTTP 402 paywall template (founding waitlist) | **`$49`** | [`/tollbooth-kit`](https://www.nanoempireai.com/tollbooth-kit?ref=github) |

---

## 4. Settlement Proof & Honest Volume Ledger

- **On-Chain Self-Test Proof (Base Mainnet Block `51961194`):** [`0x0581b819b2e5b481cbbcfb8fe81e6fe57a0d0ef9c6f8fc04952164761586da64`](https://basescan.org/tx/0x0581b819b2e5b481cbbcfb8fe81e6fe57a0d0ef9c6f8fc04952164761586da64)
- **Epistemic Volume Disclosure:** `1` operator self-test settlement on Base Mainnet; `0` outside paying customers to date.

---

## 5. Canonical Repositories (`Nano-Empire-Ai`)

- [`Nano-Empire-Ai/recallguard-mcp`](https://github.com/Nano-Empire-Ai/recallguard-mcp) — North American product-recall MCP server
- [`Nano-Empire-Ai/nano-x402-client`](https://github.com/Nano-Empire-Ai/nano-x402-client) — TypeScript/Python x402 buyer SDK (`npm i nanoempire-sdk`)
- [`Nano-Empire-Ai/nano-empire-tollbooth`](https://github.com/Nano-Empire-Ai/nano-empire-tollbooth) — Python HTTP 402 paywall SDK (`pip install nano-empire-tollbooth`)
- [`roblambert9/bidshield-rfp-shredder-lite`](https://github.com/roblambert9/bidshield-rfp-shredder-lite) — Free local Python RFP requirement extractor

---

## 6. License & Contact

- **License:** MIT · **100% non-custodial by design**
- **Operator:** Robert Lambert — `rob@nanoempireai.com` · [`https://www.nanoempireai.com`](https://www.nanoempireai.com/?ref=github)
