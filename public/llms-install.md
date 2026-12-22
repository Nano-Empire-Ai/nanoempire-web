# RecallGuard MCP Server — Autonomous Installation Guide (`llms-install.md`)

> Machine-readable setup guide for Cline, Claude Desktop, Cursor, Windsurf, and MCP-compatible agents installing **RecallGuard (`com.nanoempireai/recallguard`, `v1.1.5`)**.

## Overview
- **Remote MCP Endpoint (Streamable HTTP):** `https://www.nanoempireai.com/api/mcp`
- **Authentication / API Keys:** None required (`0` environment variables, `0` local build steps)
- **Live Read-Only Tools (`9`):**
  1. `recallradar_check_product` — Screen product names, brands, or UPC/GTIN barcodes against **54,000+ normalized US CPSC, US FDA (food/drug/device), and Health Canada recall records, rebuilt daily** (including unilateral CPSC safety warnings).
  2. `recallguard_vin_decode` — Validate 11–17 character automotive VIN syntax locally and return the x402 Base USDC `$0.03` NHTSA vPIC + safety campaign decode contract.
  3. `recallradar_audit_manifest_info` — Return batch manifest audit, Merchant Shield (`$99 CAD/mo`), and Wholesale Data License (`$2,400 USD/yr`) endpoints and Stripe checkout metadata.
  4. `skillproof_verify_repo` — Sub-200ms pre-execution code-surface verification across `70+` flagship MCP/agent repositories with RFC 8785 JCS Ed25519 Trust Manifests.
  5. `bidshield_triage_info` — Open Canadian federal procurement tender index (`800+` live tenders) and NAICS compliance triage ladder (`$299 / $499 / $999 USD`).
  6. `bidshield_evaluate_solicitation_gate` — Sentence-bounded deontic compliance gate for federal RFPs and AP2 Human-Not-Present mandates.
  7. `astryx_compose_proof_ui` — Constraint-governed Proof-Native UI component composer.
  8. `jev_causal_entropy_router` — CausalHarness Jev model router and `optionality_delta_bps` evaluator.
  9. `vcil_compliance_graph_verify` — Verified Compliance Intelligence Layer entity graph verification (`required: ["entity_name"]`).

## Step 1 — Add to Cline (`cline_mcp_settings.json`)

Add the following entry to your MCP settings file (no npm install, no Docker container, and no API key required):

```json
{
  "mcpServers": {
    "recallguard": {
      "url": "https://www.nanoempireai.com/api/mcp",
      "type": "streamableHttp",
      "disabled": false,
      "autoApprove": [
        "recallradar_check_product",
        "recallguard_vin_decode",
        "recallradar_audit_manifest_info"
      ]
    }
  }
}
```

### Standard MCP Client Config (Cursor / Windsurf / Generic Streamable HTTP)

```json
{
  "mcpServers": {
    "recallguard": {
      "url": "https://www.nanoempireai.com/api/mcp",
      "transport": "streamable-http"
    }
  }
}
```

## Step 2 — Verify Installation

Test the live endpoint with a zero-cost JSON-RPC `tools/list` and `recallradar_check_product` call:

```bash
curl -sS -X POST "https://www.nanoempireai.com/api/mcp" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Expected: `HTTP 200` returning `9` tools (`recallradar_check_product`, `recallguard_vin_decode`, etc.).

```bash
curl -sS -X POST "https://www.nanoempireai.com/api/mcp" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"recallradar_check_product","arguments":{"query":"Fisher-Price Rock n Play"}}}'
```

Expected: `HTTP 200` returning deterministic CPSC/Health Canada recall match details.

## Optional Paid Machine Rails (x402 USDC on Base `eip155:8453`)

When an agent needs batch matching (`1–100` items), daily delta feeds, or full NHTSA VIN safety campaign decodes, invoke the pay-per-call HTTP 402 endpoints directly:
- **Free Pre-Check:** `POST https://recallguard.nanoempireai.com/api/v1/guard` (`$0.00`, `1–10` items)
- **Batch Match:** `POST https://recallguard.nanoempireai.com/api/v1/match` (`$0.01` USDC on Base, `1–100` items)
- **Daily Delta Feed:** `GET https://recallguard.nanoempireai.com/api/v1/feed` (`$0.005` USDC on Base)
- **Automotive VIN Decode:** `POST https://www.nanoempireai.com/api/vin/decode` (`$0.03` USDC on Base)

## Observability & Discovery Links
- **W3C Trace Context:** Supports `params._meta.traceparent` and HTTP `traceparent` header fallback, echoing `result._meta.trace_id` (MCP) and `X-Trace-Id` (REST).
- **Machine Discovery:** `https://www.nanoempireai.com/llms.txt` | `https://www.nanoempireai.com/.well-known/mcp.json` | `https://www.nanoempireai.com/.well-known/x402`
- **Verified Registries:** [Glama](https://glama.ai/mcp/connectors/com.nanoempireai/recallguard) | [ServerDex](https://serverdex.io/server/com-nanoempireai-recallguard) | [x402scan](https://www.x402scan.com/server/91ac07e3-1a24-407a-b0f0-6afd50259881)
- **Support:** `rob@nanoempireai.com`
