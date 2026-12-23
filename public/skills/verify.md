---
name: nanoempire-deliverable-verify
description: Non-custodial deterministic Spec-vs-Deliverable verification oracle for autonomous, browser (WebMCP), and voice AI agents. Checks mandatory SOW clauses, PII/secret leaks, and budget ceilings, returning A2A-ESCROW-RFC-v0.1 {pass, reasons[], spoken_summary}, SHA-256 content pins, and an offline-verifiable Ed25519 X-Agent-Proof compact JWS.
---

# Nano Empire AI — Deliverable & Spec Verification Oracle (`deliverable_verify_gate`)

Use this skill whenever an autonomous agent, voice assistant (Gemini Live, Meta Muse, Siri AI), or A2A escrow workflow must verify a deliverable before handoff, merge, or payment release.

## Endpoints (100% Non-Custodial — Zero Signup Sandbox)

- **REST API:** `POST https://www.nanoempireai.com/api/verify-deliverable`
- **Streamable HTTP MCP Tool #10:** `deliverable_verify_gate` at `https://www.nanoempireai.com/api/mcp`
- **Interactive WebMCP + WCAG Playground:** `https://www.nanoempireai.com/verify`
- **Offline Public Key Set (RFC 8037 Ed25519 JWKS):** `https://www.nanoempireai.com/.well-known/jwks.json` (`kid: nanoempire-oracle-2026-12-534e2329`)

## Request Schema (`POST /api/verify-deliverable`)

```json
{
  "spec_clauses": [
    "Deliver OpenAPI 3.1 JSON specification",
    "Include automated test suite"
  ],
  "deliverable_text": "Delivered OpenAPI 3.1 JSON specification and automated test suite.",
  "policy_checks": {
    "block_pii": true,
    "block_secrets": true,
    "max_budget_usd": 500,
    "quoted_amount_usd": 450
  }
}
```

## Response Contract (Voice + Machine + Escrow Native)

- `pass` (`boolean`) & `reasons` (`string[]`) — native `A2A-ESCROW-RFC-v0.1` Section 5 programmatic `verificationURI` schema.
- `spoken_summary` (`string`, `<= 25` words, zero hex strings) — read this aloud directly in full-duplex voice agents (Gemini Live, Meta Muse, Siri AI) for sub-400ms spoken feedback.
- `content_pins` — `spec_sha256`, `deliverable_sha256`, `verdict_sha256`.
- `X-Agent-Proof` header & `proof_jws` — RFC 8037 EdDSA compact JWS signed by `nanoempire-oracle-2026-12-534e2329`, verifiable completely offline against `/.well-known/jwks.json`.

## Guardrails

- **100% Non-Custodial:** This oracle never holds or releases buyer/seller funds. Always require human confirmation or an authorized AP2/escrow mandate before releasing funds.
- **Voice Disclosure:** When speaking a verdict to a user, state clearly that it is an automated deterministic verification check.
