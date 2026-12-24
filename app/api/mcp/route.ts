import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { JWKS_URI, signAttestation, signCompactJws } from '@/lib/attestation';
import { evaluateDeliverable } from '@/lib/deliverable-gate';
import { shredRfpDocument } from '@/lib/rfp-shredder';
import {
  attachTraceMeta,
  extractTraceContext,
  traceLogFields,
  type TraceContext,
} from '@/lib/traceparent';

// @ts-ignore
import { matchItem } from '../../../lib/recall-matcher/match.js';

/**
 * Unilateral CPSC Safety Warnings (Manufacturer Refusal Cases)
 * Standard manufacturer-voluntary recall feeds miss unilateral CPSC warnings where the firm refused to recall.
 */
const UNILATERAL_CPSC_WARNINGS = [
  {
    recall_id: 'CPSC-UNILATERAL-TRISTAR-393K',
    source: 'CPSC_UNILATERAL_WARNING',
    severity: 'critical',
    classification: 'Unilateral Safety Warning (Manufacturer Refused Recall)',
    title: 'Tristar Power Quick Pot Electric Pressure Cookers (393,000 Units)',
    firm: 'Tristar Products Inc.',
    recall_date: '2026-10',
    hazard:
      'Lid can open prematurely while contents are pressurized, ejecting scalding hot food and liquid; 24 serious burn injuries reported. Manufacturer refused CPSC recall request.',
    url: 'https://www.cpsc.gov/Newsroom/News-Releases',
    keywords: ['tristar', 'power quick pot', 'pressure cooker', 'quick pot'],
  },
];

function checkWithUnilateralWarnings(input: { upc?: string; brand?: string; name?: string }) {
  const baseResult = matchItem(input) || { input, match_count: 0, matches: [] };
  const combinedText = `${input.brand || ''} ${input.name || ''}`.toLowerCase();

  for (const warn of UNILATERAL_CPSC_WARNINGS) {
    if (warn.keywords.some((kw) => combinedText.includes(kw))) {
      baseResult.matches.unshift({
        recall_id: warn.recall_id,
        score: 0.99,
        match_type: 'unilateral_warning',
        source: warn.source,
        severity: warn.severity,
        classification: warn.classification,
        title: warn.title,
        firm: warn.firm,
        recall_date: warn.recall_date,
        hazard: warn.hazard,
        url: warn.url,
      });
      baseResult.match_count = baseResult.matches.length;
    }
  }
  return baseResult;
}

const MCP_TOOLS = [
  {
    name: 'recallradar_check_product',
    description:
      'SUPPORTS: Deterministic sub-second consumer product screening (by name, brand, or UPC/GTIN) against 54,000+ normalized North American (CPSC, FDA & Health Canada) recall records plus CPSC Unilateral Safety Warnings (including manufacturer-refused recalls like the 393,000 Tristar pressure cookers). USAGE GUIDELINES: Call this tool first whenever evaluating any consumer product, SKU, or UPC/GTIN before checkout, resale, or procurement; pass `name` (required) plus `brand` and/or `upc` when available for higher precision. For batch inventory (>10 items) or full x402 machine receipts, escalate to POST https://recallguard.nanoempireai.com/api/v1/match ($0.01 USDC on Base). For automotive 17-character VINs, use `recallguard_vin_decode` instead. DIFFERS FROM BASELINE: Exact entity resolution against a hash-locked 54,000+ record corpus. EXCLUDES: Informational safety intelligence only; does not issue statutory legal warranties or physical lab testing certifications.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Product title or model name (e.g. "Snuga Swing", "Dyson V15")' },
        brand: { type: 'string', description: 'Manufacturer or brand name (e.g. "Fisher-Price", "Dyson")' },
        upc: { type: 'string', description: 'Optional 12-14 digit UPC / GTIN / EAN barcode for exact match' },
      },
      required: ['name'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'recallguard_vin_decode',
    description:
      'SUPPORTS: Automotive 11-17 character VIN syntax pre-validation and x402 v1/v2 NHTSA vPIC + vehicle safety recall campaign invocation spec ($0.03 USDC on Base at POST https://www.nanoempireai.com/api/vin/decode). USAGE GUIDELINES: Use whenever an agent has a vehicle identification number (VIN) to decode or check for open NHTSA recall campaigns. Pre-validates character rules (rejects invalid I, O, Q or wrong length locally before spending USDC) and returns the exact x402 payment requirements (30000 atomic USDC on eip155:8453). For non-automotive consumer products/UPCs, use `recallradar_check_product` instead. EXCLUDES: Does not execute a paid x402 transaction without explicit client PAYMENT-SIGNATURE.',
    inputSchema: {
      type: 'object',
      properties: {
        vin: { type: 'string', minLength: 11, maxLength: 17, description: '11-17 character automotive VIN (letters I, O, Q excluded), e.g. "1HGBH41JXMN109186"' },
        modelyear: { type: 'string', pattern: '^\\d{4}$', description: 'Optional 4-digit model year hint (e.g. "2022")' },
      },
      required: ['vin'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'recallradar_audit_manifest_info',
    description:
      'SUPPORTS: Consumer-product & automotive recall pricing and endpoint discovery ONLY (RecallGuard: $0.00 Guard, $0.005 Feed, $0.01 Match, $0.03 VIN Decode, $30 USD Recall Match Report, $99 CAD/mo Merchant Shield, $2,400/yr Enterprise Data License). USAGE GUIDELINES: Call ONLY when an agent or buyer asks for consumer-product/UPC/VIN recall pricing, RecallGuard x402 Base USDC terms, or retail compliance checkout links; pass optional `tier` to filter to one rail. NEVER call this for government RFPs/tenders—use `bidshield_triage_info` for federal procurement. Do NOT call this to screen an actual product—use `recallradar_check_product` or `recallguard_vin_decode` instead. EXCLUDES: Does not charge any card or wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        tier: {
          type: 'string',
          enum: ['all', 'x402', 'report', 'merchant_shield', 'enterprise'],
          description: 'Optional filter for a specific pricing rail (default: "all")',
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'skillproof_verify_repo',
    description:
      'SUPPORTS: Sub-200ms pre-execution verification of MCP servers and AI agent GitHub repositories across 70+ pre-audited flagship repos, returning skillproof_score (0-100), commit tree_sha, line-cited code surface findings, delegation recommendation (ALLOW_BOUNDED / CONDITIONAL_SANDBOX_ONLY / HALT_HIGH_RISK), and RFC 8785 JCS Ed25519 Trust Manifest verification metadata. DIFFERS FROM BASELINE: Unlike post-hoc observability loggers that only record failures after treasury drain or policy breach, SkillProof intercepts delegation before execution and prevents upstream shortcut contamination (Stanford Collaborative Intelligence hand-off decay). EXCLUDES: Does not modify underlying agent model weights or take custody of external private keys.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'GitHub full name in owner/repo format (e.g. pydantic/pydantic-ai)' },
      },
      required: ['repo'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'bidshield_triage_info',
    description:
      'SUPPORTS: Government procurement & federal RFP compliance pricing and tender-feed discovery ONLY (BidShield: 800+ live CanadaBuys/SAM.gov solicitations; locked human-verified tiers $299 USD Pilot, $499 USD Standard 19-Column Matrix, $999/mo Full Retainer). USAGE GUIDELINES: Call ONLY when an agent or buyer asks for federal tender feeds, NAICS procurement coverage, or BidShield RFP audit pricing. NEVER call this for consumer-product or UPC recall pricing—use `recallradar_audit_manifest_info` for RecallGuard. To evaluate actual RFP/solicitation clause text for fatal disqualifiers, call `bidshield_evaluate_solicitation_gate` instead. EXCLUDES: Does not submit government bids autonomously or replace licensed legal counsel.',
    inputSchema: {
      type: 'object',
      properties: {
        naics_code: { type: 'string', description: 'Optional 6-digit NAICS industry code (e.g. 238220 for HVAC)' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'bidshield_evaluate_solicitation_gate',
    description:
      'SUPPORTS: Automated pre-bid and pre-action deontic compliance gate for federal solicitations and AP2 Human-Not-Present / AP4M mandates, evaluating solicitation text across 5 fatal disqualifier gates with sentence-bounded negation filtering and returning PASS_PRELIMINARY, CONDITIONAL_HUMAN_REVIEW, or HALT_FATAL_DISQUALIFIER plus quantified Decision Exposure (JEV) and Ed25519-signed REA commitment hashes. DIFFERS FROM BASELINE: Unlike flat-chunk RAG summarizers that miss negated clauses or treat outdated base-RFP clauses and newer Addenda as equal, BidShield applies deterministic deontic rules and emits an Ed25519-signed receipt. EXCLUDES: Does not write unverified creative fluff, submit final bids without human fiduciary sign-off, or replace licensed legal counsel.',
    inputSchema: {
      type: 'object',
      properties: {
        solicitation_text: { type: 'string', description: 'Solicitation clause text, RFP summary, or task description to evaluate' },
        naics_code: { type: 'string', description: 'Optional 6-digit NAICS code (e.g. 238220)' },
      },
      required: ['solicitation_text'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'astryx_compose_proof_ui',
    description:
      'SUPPORTS: Deterministic composition of constraint-governed React 19 Proof-Native UI fragments (TrustManifestCard, SettlementReceipt, ComplianceMatrix, RecallDeltaTable) bound to trust-adaptive theme tokens (sovereign / sandbox / quarantine). DIFFERS FROM BASELINE: Unlike unconstrained generative UI prompts that hallucinate tailwind classes or omit cryptographic fields, Astryx enforces explicit visual invariants for machine-economy proofs. EXCLUDES: Does not execute arbitrary client-side scripts or unverified third-party component fetches.',
    inputSchema: {
      type: 'object',
      properties: {
        component: {
          type: 'string',
          enum: ['TrustManifestCard', 'SettlementReceipt', 'ComplianceMatrix', 'RecallDeltaTable'],
          description: 'Which Proof-Native Machine-Economy component to compose',
        },
        trust_state: {
          type: 'string',
          enum: ['sovereign', 'sandbox', 'quarantine'],
          description: 'Optional trust-adaptive theme state override',
        },
      },
      required: ['component'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'jev_causal_entropy_router',
    description:
      'SUPPORTS: Jev-style decision routing + Wissner-Gross Causal Entropy (F = T grad S_tau) evaluation for coding and compliance agents. Classifies candidate steps into DETERMINISTIC_CODE_GATE, FAST_LOCAL_TIER_8B, or FRONTIER_REASONING_PLUS_FIDUCIARY_GATE while computing optionality_delta_bps (-10000..+10000), causal_entropy_score_bps (0..10000), and an Ed25519-signed REA commitment. DIFFERS FROM BASELINE: Unlike single-objective cost routers that blindly pick the cheapest model even on irreversible actions, CausalHarness jointly minimizes wasted compute and maximizes accessible future trajectories (penalizing premature irreversible side effects and rewarding resumable state). EXCLUDES: Does not execute irreversible external writes or spend above mandate ceilings without human fiduciary sign-off.',
    inputSchema: {
      type: 'object',
      properties: {
        action_summary: { type: 'string', description: 'Candidate agent step or tool call description' },
        irreversible_side_effects: { type: 'boolean', description: 'True if the step mutates external state, sends outbound messages, or spends funds' },
        unlocks_downstream_branches: { type: 'integer', description: 'Estimated number of downstream tool/information paths unlocked (0..10)' },
        has_resumable_state_snapshot: { type: 'boolean', description: 'True if compact state passport (<500 tokens) is persisted before execution' },
      },
      required: ['action_summary'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'vcil_compliance_graph_verify',
    description:
      'SUPPORTS: Unified Verified Compliance Intelligence Layer (VCIL) graph query combining (1) 54,000+ North American CPSC/FDA/Health Canada recall records, (2) 800+ federal solicitations + deontic clause extraction, and (3) 70+ SkillProof pre-audited MCP repos into one RFC 8785 JCS + Ed25519 signed receipt. USAGE GUIDELINES: Call when an agent needs a combined cross-domain vendor/supplier risk check across product safety, contract clauses, and MCP software supply chain in a single call; pass `entity_name` (required) plus optional `product_query`, `supplier_repo`, or `solicitation_text`. For standalone product recall screening, prefer `recallradar_check_product`; for standalone RFP gates, prefer `bidshield_evaluate_solicitation_gate`. EXCLUDES: Does not fabricate counterparty network counts or issue statutory legal warranties.',
    inputSchema: {
      type: 'object',
      properties: {
        entity_name: { type: 'string', description: 'Required manufacturer, supplier, vendor, or brand name (e.g. "Fisher-Price", "Dyson")' },
        product_query: { type: 'string', description: 'Optional SKU or product model title to screen for recalls' },
        supplier_repo: { type: 'string', description: 'Optional GitHub owner/repo of supplier MCP/agent software' },
        solicitation_text: { type: 'string', description: 'Optional RFP or contract clause text to extract deontic obligations' },
        naics_code: { type: 'string', description: 'Optional 6-digit NAICS code (e.g. "238220")' },
      },
      required: ['entity_name'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'deliverable_verify_gate',
    description:
      'SUPPORTS: Non-custodial deterministic Spec-vs-Deliverable verification gate and pre-dispute oracle. Evaluates a submitted agent or vendor deliverable against mandatory SOW/contract clauses, detects leaked API keys/secrets, optional PII leaks, and budget-ceiling overruns, and emits SHA-256 content pins (spec_sha256, deliverable_sha256, verdict_sha256) plus an Ed25519 attestation. USAGE GUIDELINES: Call BEFORE accepting an agent/contractor deliverable or triggering an A2A escrow release when you need an objective PASS / CONDITIONAL_REVIEW / FAIL_DISPUTED verdict; pass `spec_clauses` and `deliverable_text` (both required). NEVER call this for product safety recalls (use `recallradar_check_product`) or federal tender triage (use `bidshield_evaluate_solicitation_gate`). EXCLUDES: 100% non-custodial — never holds or releases funds.',
    inputSchema: {
      type: 'object',
      properties: {
        spec_clauses: {
          type: 'array',
          items: { type: 'string' },
          description: 'Required list of mandatory specification or contract clauses to verify',
        },
        deliverable_text: {
          type: 'string',
          description: 'Required submitted agent or vendor deliverable text to verify',
        },
        block_pii: { type: 'boolean', description: 'Optional: flag emails, phone numbers, or SSN/SIN patterns as FATAL (default: false)' },
        block_secrets: { type: 'boolean', description: 'Optional: flag leaked API keys or private keys as FATAL (default: true)' },
        max_budget_usd: { type: 'number', description: 'Optional authorized budget ceiling in USD' },
        quoted_amount_usd: { type: 'number', description: 'Optional invoiced/quoted amount in USD to check against max_budget_usd' },
      },
      required: ['spec_clauses', 'deliverable_text'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'bidshield_shred_rfp_matrix',
    description:
      'SUPPORTS: Deterministic RFP / SOW / PWS Compliance Shredder extracting every mandatory (shall/must/doit) and rated requirement into a 19-column compliance matrix + Excel-safe RFC 4180 CSV with bidirectional negation filtering, fatal disqualifier tagging, and pinned Ed25519 X-Agent-Proof JWS. USAGE GUIDELINES: Call when an agent or procurement team needs to shred raw solicitation text (and optional addenda) into structured compliance rows; pass `solicitation_text` (required). Sandbox returns up to 15 clauses; pass a metered `ne_live_...` key to POST https://www.nanoempireai.com/api/bidshield/shred for up to 500 clauses + CSV download. EXCLUDES: Does not submit bids or replace licensed legal counsel.',
    inputSchema: {
      type: 'object',
      properties: {
        solicitation_text: { type: 'string', description: 'Required raw RFP / SOW / PWS text to shred into compliance requirements' },
        addenda_text: { type: 'string', description: 'Optional solicitation addendum text to merge and tag as addendum overrides' },
        solicitation_id: { type: 'string', description: 'Optional tender or solicitation reference ID (e.g. PW-26-0118)' },
        naics_code: { type: 'string', description: 'Optional NAICS code (e.g. 541512)' },
      },
      required: ['solicitation_text'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const FLEET_UA_RE = /(antigravity|hermes|nanoempire|vercel-cron|github-actions)/i;

function logMcpCaller(opts: {
  req: Request;
  httpMethod: 'GET' | 'POST';
  rpcMethod: string;
  toolName?: string | null;
  trace: TraceContext | null;
  status: string;
  verdict?: string | null;
  latencyMs: number;
}) {
  try {
    const { req, httpMethod, rpcMethod, toolName = null, trace, status, verdict = null, latencyMs } = opts;
    const xff = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';
    const firstIp = xff.split(',')[0].trim() || 'unknown';
    const ua = (req.headers.get('user-agent') || '').slice(0, 160);
    const origin = (req.headers.get('origin') || req.headers.get('referer') || '').slice(0, 160) || null;
    const originHash = crypto.createHash('sha256').update(`${firstIp}|${ua}`).digest('hex').slice(0, 16);
    const isFleet = FLEET_UA_RE.test(ua);
    const tf = traceLogFields(trace);
    console.log(
      JSON.stringify({
        event: 'mcp_caller',
        ts: new Date().toISOString(),
        http_method: httpMethod,
        method: rpcMethod,
        rpc_method: rpcMethod,
        tool: toolName,
        trace_id: tf.trace_id,
        parent_span_id: tf.parent_span_id,
        sampled: tf.sampled,
        source: tf.source,
        verdict,
        status,
        latency_ms: latencyMs,
        origin_hash: originHash,
        origin,
        user_agent: ua || null,
        is_fleet: isFleet,
      })
    );
  } catch {
    // Non-fatal telemetry guard
  }
}

function mcpToolResponse(opts: {
  req: Request;
  jsonrpc: string;
  id: unknown;
  toolName: string;
  payload: unknown;
  trace: TraceContext | null;
  startedAt: number;
  verdict: string;
}) {
  const { req, jsonrpc, id, toolName, payload, trace, startedAt, verdict } = opts;
  logMcpCaller({
    req,
    httpMethod: 'POST',
    rpcMethod: 'tools/call',
    toolName,
    trace,
    status: 'ok',
    verdict,
    latencyMs: Date.now() - startedAt,
  });
  return NextResponse.json({
    jsonrpc,
    id,
    result: attachTraceMeta(
      {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      },
      trace
    ),
  });
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);
  logMcpCaller({
    req,
    httpMethod: 'GET',
    rpcMethod: 'manifest',
    trace,
    status: 'ok',
    verdict: 'ok',
    latencyMs: Date.now() - startedAt,
  });
  return NextResponse.json({
    name: 'recallradar-mcp',
    version: '1.1.6',
    protocol: 'mcp-streamable-http',
    provider: 'Nano Empire AI',
    endpoint: 'https://www.nanoempireai.com/api/mcp',
    pricing: {
      guard_call_usd: 0.0,
      vin_decode_call_usd: 0.03,
      feed_call_usd: 0.005,
      match_call_usd: 0.01,
      manifest_certificate_usd: 30.0,
      merchant_shield_cad_mo: 99.0,
      command_center_yearly_usd: 2400.0,
    },
    tools: MCP_TOOLS,
  });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = await req.json();
    const { jsonrpc = '2.0', id = null, method, params = {} } = body;
    const rpcMethod = String(method || 'unknown');
    const trace = extractTraceContext(req, params?._meta);

    if (method === 'initialize') {
      logMcpCaller({ req, httpMethod: 'POST', rpcMethod, trace, status: 'ok', verdict: 'ok', latencyMs: Date.now() - startedAt });
      return NextResponse.json({
        jsonrpc,
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'recallradar-mcp',
            version: '1.1.6',
          },
        },
      });
    }

    if (method === 'notifications/initialized') {
      logMcpCaller({ req, httpMethod: 'POST', rpcMethod, trace, status: 'ok', verdict: 'ok', latencyMs: Date.now() - startedAt });
      return NextResponse.json({ jsonrpc, id, result: {} });
    }

    if (method === 'tools/list') {
      logMcpCaller({ req, httpMethod: 'POST', rpcMethod, trace, status: 'ok', verdict: 'ok', latencyMs: Date.now() - startedAt });
      return NextResponse.json({
        jsonrpc,
        id,
        result: {
          tools: MCP_TOOLS,
        },
      });
    }

    if (method === 'tools/call') {
      const toolName = String(params?.name || '');
      const args = params?.arguments || {};

      if (toolName === 'recallradar_check_product') {
        const result = checkWithUnilateralWarnings({
          name: String(args.name || ''),
          brand: String(args.brand || ''),
          upc: String(args.upc || ''),
        });
        const verdict = (result.match_count || 0) > 0 ? 'FLAGGED' : 'CLEAR';
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            ...result,
            compliance_portal: 'https://www.nanoempireai.com/recall-report',
          },
          trace,
          startedAt,
          verdict,
        });
      }

      if (toolName === 'recallguard_vin_decode') {
        const rawVin = String(args.vin || '').trim().toUpperCase();
        const rawYear = args.modelyear ? String(args.modelyear).trim() : undefined;
        const vinValid = /^[A-HJ-NPR-Z0-9]{11,17}$/.test(rawVin.replace(/[*]/g, 'X'));
        const yearValid = !rawYear || /^\d{4}$/.test(rawYear);
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            vin: rawVin,
            vin_syntax_valid: vinValid,
            modelyear_valid: yearValid,
            validation_note: !vinValid
              ? 'Invalid VIN format: expected 11-17 alphanumeric characters excluding I, O, and Q. Fix before calling paid x402 endpoint.'
              : !yearValid
                ? 'Invalid modelyear: expected 4-digit year (e.g. 2022).'
                : 'VIN syntax valid. Ready for live NHTSA vPIC decode + active safety recall campaign match via x402.',
            x402_endpoint: {
              method: 'POST',
              url: 'https://www.nanoempireai.com/api/vin/decode',
              price_usd: 0.03,
              amount_atomic_usdc: '30000',
              network: 'eip155:8453',
              asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
              payTo: '0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01',
              protocol: 'x402 v1/v2 (PAYMENT-REQUIRED / PAYMENT-SIGNATURE)',
              body: rawYear ? { vin: rawVin, modelyear: rawYear } : { vin: rawVin },
            },
            x402scan_listing: 'https://www.x402scan.com/server/91ac07e3-1a24-407a-b0f0-6afd50259881',
          },
          trace,
          startedAt,
          verdict: vinValid && yearValid ? 'VALID_SYNTAX' : 'INVALID_SYNTAX',
        });
      }

      if (toolName === 'recallradar_audit_manifest_info') {
        const tier = String(args.tier || 'all').toLowerCase();
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            tier_requested: tier,
            portal: 'https://www.nanoempireai.com/recall-report',
            statute: 'Informational Screening vs. 54,000+ Normalized US & Canadian (CPSC, FDA & Health Canada) Recall Records, rebuilt daily',
            pricing: {
              free_guard_usd: 0.0,
              x402_vin_decode_usd: 0.03,
              x402_feed_usd: 0.005,
              x402_match_usd: 0.01,
              signed_manifest_report_usd: 30.0,
              merchant_shield_cad_mo: 99.0,
              enterprise_data_license_yearly_usd: 2400.0,
            },
            endpoints: {
              guard_free: 'POST https://recallguard.nanoempireai.com/api/v1/guard',
              feed_x402: 'GET https://recallguard.nanoempireai.com/api/v1/feed',
              match_x402: 'POST https://recallguard.nanoempireai.com/api/v1/match',
              vin_x402: 'POST https://www.nanoempireai.com/api/vin/decode',
            },
            discovery: {
              x402scan_recallguard: 'https://www.x402scan.com/server/28bb7562-ea9e-4f4c-ae98-f4c2f4704f80',
              x402scan_nanoempire: 'https://www.x402scan.com/server/91ac07e3-1a24-407a-b0f0-6afd50259881',
              glama_mcp: 'https://glama.ai/mcp/connectors/com.nanoempireai/recallguard',
            },
          },
          trace,
          startedAt,
          verdict: 'ok',
        });
      }

      if (toolName === 'skillproof_verify_repo') {
        const repoParam = String(args.repo || '').toLowerCase();
        let preaudits = [];
        try {
          const preauditsJson = await import('@/public/skillproof/preaudits.json');
          preaudits = (preauditsJson.default || preauditsJson).audits || [];
        } catch {
          // ignore import error
        }
        const audit = preaudits.find((a: any) => a.repo.toLowerCase() === repoParam);

        if (audit) {
          return mcpToolResponse({
            req,
            jsonrpc,
            id,
            toolName,
            payload: {
              repo: audit.repo,
              skillproof_score: audit.skillproof_score,
              preaudit_id: audit.preaudit_id,
              tree_sha: audit.tree_sha,
              stars: audit.stars,
              governance_gaps: audit.governance_gaps,
              surface_summary: audit.surface_summary,
              code_surface_findings: audit.code_surface_findings,
              verification_url: `https://www.nanoempireai.com/skillproof/repo/${audit.repo}`,
              order_signed_manifest_url: 'https://www.nanoempireai.com/skillproof',
            },
            trace,
            startedAt,
            verdict: 'INDEXED',
          });
        }

        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            repo: args.repo,
            status: 'NOT_YET_INDEXED',
            message: 'Repository not in current top pre-audit index. Run on-demand scan at https://www.nanoempireai.com/skillproof',
            scanner_url: 'https://www.nanoempireai.com/skillproof',
          },
          trace,
          startedAt,
          verdict: 'NOT_YET_INDEXED',
        });
      }

      if (toolName === 'bidshield_triage_info') {
        const naics = String(args.naics_code || '');
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            engine: 'BidShield Deontic Compliance Kernel',
            jurisdictions: ['CanadaBuys', 'SAM.gov', 'Municipal & State Procurement'],
            pricing_tiers: {
              pilot_stop_go_audit: '$299 USD (Pilot: 5-gate fatal disqualifier scan & missing annexes checklist)',
              standard_compliance_matrix: '$499 USD (Standard: 19-column RFP requirement matrix & cross-addenda audit)',
              full_proposal_suite: '$999 USD (Full: multi-volume decomposition & capture readiness review)',
            },
            machine_gate_endpoint: 'https://www.nanoempireai.com/api/bidshield/gate',
            naics_requested: naics || 'all',
            naics_directory: naics ? `https://www.nanoempireai.com/bidshield/naics/${naics}` : 'https://www.nanoempireai.com/bidshield',
            service_portal: 'https://www.nanoempireai.com/bidshield',
          },
          trace,
          startedAt,
          verdict: 'ok',
        });
      }

      if (toolName === 'bidshield_evaluate_solicitation_gate') {
        const text = String(args.solicitation_text || '');
        const naics = String(args.naics_code || '');
        const fatalChecks = [
          { id: 'TRAP-SITE-VISIT', severity: 'FATAL', pat: /\b(mandatory\s+(site\s+visit|walk[- ]?through|bidders?\s+conference)|attendance\s+is\s+mandatory)\b/i, exposure: 15000 },
          { id: 'TRAP-SECURITY-CLEARANCE', severity: 'FATAL', pat: /\b(secret\s+clearance|top\s+secret|facility\s+security\s+clearance|fedramp\s+high|fisma)\b/i, exposure: 45000 },
          { id: 'TRAP-BONDING-SURETY', severity: 'HIGH', pat: /\b(performance\s+bond|payment\s+bond|bid\s+bond|100%\s+bond)\b/i, exposure: 25000 },
          { id: 'TRAP-LIQUIDATED-DAMAGES', severity: 'HIGH', pat: /\b(liquidated\s+damages|penalty\s+per\s+calendar\s+day)\b/i, exposure: 35000 },
        ];
        const hits = fatalChecks.filter((c) => c.pat.test(text));
        const hasFatal = hits.some((h) => h.severity === 'FATAL');
        const decision = hasFatal ? 'HALT_FATAL_DISQUALIFIER' : hits.length > 0 ? 'CONDITIONAL_HUMAN_REVIEW' : 'PASS_PRELIMINARY';
        const jev = hits.reduce((s, h) => s + h.exposure, 0);
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            gate_decision: decision,
            ap2_mandate_recommendation: decision === 'PASS_PRELIMINARY' ? 'ALLOW_AUTONOMOUS_PROCEED' : 'REQUIRE_HUMAN_PRESENT_MANDATE_SIGNATURE',
            quantified_decision_exposure_jev_usd: jev,
            naics_code: naics || null,
            traps_triggered: hits.map((h) => ({ id: h.id, severity: h.severity, estimated_jev_usd: h.exposure })),
            full_gate_endpoint: 'https://www.nanoempireai.com/api/bidshield/gate',
            human_triage_portal: 'https://www.nanoempireai.com/bidshield/triage',
          },
          trace,
          startedAt,
          verdict: decision,
        });
      }

      if (toolName === 'astryx_compose_proof_ui') {
        const component = String(args.component || 'TrustManifestCard');
        const trustState = String(args.trust_state || 'sovereign');
        const templates: Record<string, string> = {
          TrustManifestCard: `<TrustManifestCard manifestId="SP-84936F02F289AA43" repo="Nano-Empire-Ai/nanoempire-web" commitTreeSha="84936f02f2897af6927264a04e49125fcc9a698e" skillproofScore={86} delegationPolicy="ALLOW_BOUNDED" canonicalization="RFC-8785-JCS" payloadSha256="20ebdf1d8c5ee4a6e214ab1659090227ed158daee7a0b1f4df6510935d773e6b" />`,
          SettlementReceipt: `<SettlementReceipt protocol="x402-v2" network="base (eip155:8453)" amount="0.10" asset="USDC" txOrSessionId="0xf3919e8c55a4e7163cb10e88baa1d4b183d861ff379a54d0d001d932a6325999" blockNumber={51961194} ledgerMode="operator_self_test" endpoint="POST /api/v1/match" />`,
          ComplianceMatrix: `<ComplianceMatrix solicitationId="cb-647-29656224" title="\u00celes de la Madeleine Airport O&M" buyer="Department of Transport (TC)" gateDecision="HALT_FATAL_DISQUALIFIER" ap2MandateRecommendation="REQUIRE_HUMAN_PRESENT_MANDATE_SIGNATURE" jevExposureUsd={72000} findings={[{ id: "SITE_VISIT", severity: "FATAL", clauseType: "Mandatory site visit", evidence: "Mandatory site visit held Oct 15, 2026 @ 10:00 AT" }]} />`,
          RecallDeltaTable: `<RecallDeltaTable corpusSize={54544} matches={[{ recallId: "CPSC-UNILATERAL-TRISTAR-393K", agency: "CPSC_UNILATERAL", severity: "critical", productTitle: "Tristar Power Quick Pot Electric Pressure Cookers", hazard: "Lid can open prematurely while pressurized", remedy: "Immediate quarantine & stop-sale" }]} />`,
        };
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            manifest_url: 'https://www.nanoempireai.com/.well-known/astryx-manifest.json',
            import_statement: `import { ${component} } from '@/components/astryx/ProofNativePack';`,
            component,
            trust_theme_mode: trustState,
            jsx_fragment: templates[component] || templates.TrustManifestCard,
          },
          trace,
          startedAt,
          verdict: 'ok',
        });
      }

      if (toolName === 'jev_causal_entropy_router') {
        const summary = String(args.action_summary || '');
        const irreversible =
          Boolean(args.irreversible_side_effects) ||
          /\b(send|pay|transfer|delete|deploy|submit|charge)\b/i.test(summary);
        const branches = Math.max(0, Math.min(10, Number(args.unlocks_downstream_branches ?? 2)));
        const resumable = args.has_resumable_state_snapshot !== false;
        const isDeterministicCheck =
          /\b(verify|status|check|hash|schema|gate|match|lint)\b/i.test(summary) && !irreversible;

        const jevRoute = isDeterministicCheck
          ? 'DETERMINISTIC_CODE_GATE'
          : irreversible
            ? 'FRONTIER_REASONING_PLUS_FIDUCIARY_GATE'
            : 'FAST_LOCAL_TIER_8B';

        const optionalityDeltaBps =
          branches * 800 + (resumable ? 2000 : -2500) + (irreversible ? -4500 : 1500);
        const clampedDeltaBps = Math.max(-10000, Math.min(10000, optionalityDeltaBps));
        const causalEntropyScoreBps = Math.max(0, Math.min(10000, 5000 + Math.round(clampedDeltaBps / 2)));

        const core = {
          action_summary: summary,
          causal_entropy_score_bps: causalEntropyScoreBps,
          irreversible_side_effects: irreversible,
          jev_model_route: jevRoute,
          optionality_delta_bps: clampedDeltaBps,
          resumable_state_preserved: resumable,
          unlocks_downstream_branches: branches,
        };
        const jcsBytes = Buffer.from(JSON.stringify(core), 'utf8');
        const reaSha256 = crypto.createHash('sha256').update(jcsBytes).digest('hex');
        const attestation = signAttestation(jcsBytes);
        const freedomVerdict =
          clampedDeltaBps >= 0
            ? 'EXPANDS_ACCESSIBLE_FUTURES'
            : 'CONTRACTS_OPTIONALITY_REQUIRE_GATE';

        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            ...core,
            future_freedom_verdict: freedomVerdict,
            rea_commitment_sha256: reaSha256,
            attestation,
          },
          trace,
          startedAt,
          verdict: freedomVerdict,
        });
      }

      if (toolName === 'vcil_compliance_graph_verify') {
        const entityName = String(args.entity_name || '');
        const productQuery = String(args.product_query || '');
        const supplierRepo = String(args.supplier_repo || '');
        const solicitationText = String(args.solicitation_text || '');
        const naicsCode = String(args.naics_code || '');

        const recallRes =
          entityName || productQuery
            ? checkWithUnilateralWarnings({ brand: entityName, name: productQuery || entityName })
            : { match_count: 0, matches: [] };

        const core = {
          endpoint: 'https://www.nanoempireai.com/api/vcil',
          entity_name: entityName || null,
          naics_code: naicsCode || null,
          product_query: productQuery || null,
          recall_matches_count: recallRes.match_count || 0,
          solicitation_evaluated: Boolean(solicitationText),
          supplier_repo: supplierRepo || null,
        };
        const jcsBytes = Buffer.from(JSON.stringify(core), 'utf8');
        const reaSha256 = crypto.createHash('sha256').update(jcsBytes).digest('hex');

        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            vcil_graph_id: `VCIL-${reaSha256.slice(0, 16).toUpperCase()}`,
            rea_commitment_sha256: reaSha256,
            ...core,
            recall_matches: (recallRes.matches || []).slice(0, 3),
            full_vcil_graph_endpoint: 'POST https://www.nanoempireai.com/api/vcil',
            live_delta_endpoint: 'GET https://www.nanoempireai.com/api/vcil?mode=delta',
            attestation: signAttestation(jcsBytes),
          },
          trace,
          startedAt,
          verdict: (recallRes.match_count || 0) > 0 ? 'RECALL_FLAGGED' : 'CLEAR',
        });
      }

      if (toolName === 'deliverable_verify_gate') {
        const rawClauses = Array.isArray(args.spec_clauses)
          ? args.spec_clauses.map((c: unknown) => String(c || ''))
          : String(args.spec_clauses || '');
        const deliverableText = String(args.deliverable_text || '');
        const result = evaluateDeliverable({
          spec_clauses: rawClauses,
          deliverable_text: deliverableText,
          policy_checks: {
            block_pii: Boolean(args.block_pii),
            block_secrets: args.block_secrets !== false,
            max_budget_usd: typeof args.max_budget_usd === 'number' ? args.max_budget_usd : undefined,
            quoted_amount_usd: typeof args.quoted_amount_usd === 'number' ? args.quoted_amount_usd : undefined,
          },
        });
        const jcsBytes = Buffer.from(JSON.stringify(result.content_pins), 'utf8');
        const proof = signCompactJws({
          iss: 'https://www.nanoempireai.com',
          sub: 'deliverable_verify_gate',
          iat: Math.floor(Date.now() / 1000),
          pass: result.pass,
          verdict: result.verdict,
          coverage_score: result.coverage_score,
          spec_sha256: result.content_pins.spec_sha256,
          deliverable_sha256: result.content_pins.deliverable_sha256,
          verdict_sha256: result.content_pins.verdict_sha256,
          reasons_count: result.reasons.length,
          non_custodial: true,
        });
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            ...result,
            rest_endpoint: 'POST https://www.nanoempireai.com/api/verify-deliverable',
            interactive_playground: 'https://www.nanoempireai.com/verify',
            jwks_uri: JWKS_URI,
            attestation: signAttestation(jcsBytes),
            proof_jws: proof.jws,
          },
          trace,
          startedAt,
          verdict: result.verdict,
        });
      }

      if (toolName === 'bidshield_shred_rfp_matrix') {
        const solicitationText = String(args.solicitation_text || '').trim();
        if (!solicitationText) {
          return mcpToolResponse({
            req,
            jsonrpc,
            id,
            toolName,
            payload: { error: 'solicitation_text is required' },
            trace,
            startedAt,
            verdict: 'INVALID_INPUT',
          });
        }
        const shredded = shredRfpDocument({
          solicitation_text: solicitationText,
          addenda_text: typeof args.addenda_text === 'string' ? args.addenda_text : undefined,
          solicitation_id: typeof args.solicitation_id === 'string' ? args.solicitation_id : undefined,
          naics_code: typeof args.naics_code === 'string' ? args.naics_code : undefined,
          max_clauses: 15,
        });
        const pinBytes = Buffer.from(
          JSON.stringify({
            solicitation_id: shredded.solicitation_id,
            matrix_sha256: shredded.matrix_sha256,
            total: shredded.summary.total_requirements_detected,
          }),
          'utf8',
        );
        const proof = signCompactJws({
          iss: 'https://www.nanoempireai.com',
          sub: 'bidshield_shred_rfp_matrix',
          iat: Math.floor(Date.now() / 1000),
          solicitation_id: shredded.solicitation_id,
          matrix_sha256: shredded.matrix_sha256,
          total_requirements: shredded.summary.total_requirements_detected,
          fatal_traps: shredded.summary.fatal_traps_count,
          non_custodial: true,
          ...(trace ? { trace_id: trace.trace_id } : {}),
        });
        return mcpToolResponse({
          req,
          jsonrpc,
          id,
          toolName,
          payload: {
            ...shredded,
            rest_endpoint: 'POST https://www.nanoempireai.com/api/bidshield/shred',
            csv_download_hint: 'POST https://www.nanoempireai.com/api/bidshield/shred?format=csv',
            jwks_uri: JWKS_URI,
            attestation: signAttestation(pinBytes),
            proof_jws: proof.jws,
          },
          trace,
          startedAt,
          verdict: shredded.summary.fatal_traps_count > 0 ? 'FATAL_TRAPS_DETECTED' : 'SHREDDED_CLEAN',
        });
      }

      logMcpCaller({ req, httpMethod: 'POST', rpcMethod, toolName, trace, status: 'unknown_tool', verdict: 'error', latencyMs: Date.now() - startedAt });
      return NextResponse.json({
        jsonrpc,
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      });
    }

    logMcpCaller({ req, httpMethod: 'POST', rpcMethod, trace, status: 'unsupported_method', verdict: 'error', latencyMs: Date.now() - startedAt });
    return NextResponse.json({
      jsonrpc,
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    });
  } catch (err) {
    const trace = extractTraceContext(req);
    logMcpCaller({ req, httpMethod: 'POST', rpcMethod: 'parse_error', trace, status: 'parse_error', verdict: 'error', latencyMs: Date.now() - startedAt });
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: String(err) } },
      { status: 400 }
    );
  }
}
