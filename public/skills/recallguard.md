# RecallGuard — North American Product & VIN Recall Screening API

**Provider:** Nano Empire AI (Ontario Sole Proprietorship, Ottawa, ON · `https://www.nanoempireai.com`)
**MCP Server:** `https://www.nanoempireai.com/api/mcp` (Streamable HTTP, `v1.1.5`, `9` read-only tools, zero API keys required)
**Corpus:** **54,000+ records, rebuilt daily** (US CPSC incl. unilateral safety warnings, US FDA food/drug/device, Health Canada / Transport Canada / CFIA)
**Payment Rails:** Non-custodial x402 v1+v2 (`eip155:8453` Base Mainnet USDC, asset `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, payTo `0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01`) & Stripe Checkout (CAD/USD)
**Observability:** W3C `traceparent` supported on MCP (`params._meta.traceparent` + HTTP header fallback -> `result._meta.trace_id`) and REST tolls (`X-Trace-Id`)
**Data Policy:** Does not train on caller data. Informational recall match records only; does not constitute legal advice, statutory warranties, or physical lab certifications.

---

## Pricing Schedule (Locked Machine & Human Tiers)

| Tool / Tier | Price | Settlement Rail | Endpoint / Use Case |
| :--- | :--- | :--- | :--- |
| **RecallGuard Free Guard** | `$0.00` | Free / No Auth | `POST https://recallguard.nanoempireai.com/api/v1/guard` (1–10 items boolean `CLEAR` / `BLOCK_OR_UNLOCK`) |
| **Automotive VIN Decode** | `$0.03 USDC` | x402 (`eip155:8453`) | `POST https://www.nanoempireai.com/api/vin/decode` (11–17 char NHTSA vPIC + safety recall campaigns) |
| **Normalized Recall Feed** | `$0.005 USDC` | x402 (`eip155:8453`) | `GET https://recallguard.nanoempireai.com/api/v1/feed` (paginated CPSC/FDA/Health Canada delta stream) |
| **SKU / UPC Exact Match** | `$0.01 USDC` | x402 (`eip155:8453`) | `POST https://recallguard.nanoempireai.com/api/v1/match` (1–100 items, full hazard/remedy/agency URLs + `X-RECALLGUARD-RECEIPT-SHA256`) |
| **Recall Exposure Report** | `$30.00 USD` | Stripe Checkout | One-time batch manifest audit (`https://buy.stripe.com/6oU4gAfis2aP21Z8c0fAc0k`) |
| **Merchant Shield** | `$99.00 CAD/mo` | Stripe Subscription | Continuous automated catalog monitoring (`https://buy.stripe.com/00w5kE2vGg1F3630JyfAc0e`) |
| **Wholesale Data License** | `$2,400.00 USD/yr` | Stripe / Invoice | Flat annual bulk daily normalized feed license (`https://buy.stripe.com/9B6aEY6LWcPtbCz8c0fAc0G`) |

---

## x402 Settlement Flow (Autonomous Agents)

1. Screen consumer products free first with `POST https://recallguard.nanoempireai.com/api/v1/guard` (`$0.00`, `1–10` items).
2. Escalate flagged items to `POST https://recallguard.nanoempireai.com/api/v1/match` (`$0.01 USDC`, `1–100` items). Without a payment header, the endpoint returns `HTTP 402 Payment Required` with a base64-encoded `PAYMENT-REQUIRED` header (`x402Version: 2`, `network: eip155:8453`, `scheme: exact`, USDC on Base).
3. Sign the EIP-3009 `transferWithAuthorization` locally and retry with `PAYMENT-SIGNATURE` (x402 v2) or `X-PAYMENT` (x402 v1).
4. Receive `HTTP 200 OK` with JSON `results[]`, `PAYMENT-RESPONSE` settlement receipt, and `X-RECALLGUARD-RECEIPT-SHA256` integrity hash.

---

## Verified Quickstart Examples (`curl`)

```bash
# 1. Free pre-purchase guard check ($0.00)
curl -sS -X POST "https://recallguard.nanoempireai.com/api/v1/guard" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"name":"Snuga Swing","brand":"Fisher-Price"}]}'

# 2. Paid batch match probe (returns HTTP 402 with PAYMENT-REQUIRED v2 header + x402 v1 body)
curl -i -X POST "https://recallguard.nanoempireai.com/api/v1/match" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"name":"Snuga Swing","brand":"Fisher-Price","upc":""}]}'

# 3. Automotive VIN decode probe (returns HTTP 402 for $0.03 USDC on Base)
curl -i -X POST "https://www.nanoempireai.com/api/vin/decode" \
  -H "Content-Type: application/json" \
  -d '{"vin":"1HGCM82633A004352"}'
```

## Discovery & Machine Manifests
- **A2A Agent Card:** `https://www.nanoempireai.com/.well-known/agent-card.json`
- **MCP Discovery:** `https://www.nanoempireai.com/.well-known/mcp.json` | `https://www.nanoempireai.com/llms-install.md`
- **x402 Discovery:** `https://recallguard.nanoempireai.com/.well-known/x402` | `https://www.nanoempireai.com/.well-known/x402`
- **Commercial Offers & Docs:** `https://www.nanoempireai.com/offers.json` | `https://www.nanoempireai.com/llms.txt`
- **Verified Registries:** Glama `Grade A (3.8/5.0, 9/9 tools A)` (`https://glama.ai/mcp/connectors/com.nanoempireai/recallguard`) · ServerDex `Grade A (80/100)` (`https://serverdex.io/server/com-nanoempireai-recallguard`) · x402scan (`https://www.x402scan.com/server/91ac07e3-1a24-407a-b0f0-6afd50259881`)
