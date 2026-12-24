import { NextRequest, NextResponse } from 'next/server';
import { evaluateDeliverable, type DeliverableGateInput } from '@/lib/deliverable-gate';
import { attachMeteringHeaders, meterRequest } from '@/lib/api-key-metering';
import { extractTraceContext, traceLogFields, type TraceContext } from '@/lib/traceparent';
import { JWKS_URI, signAttestation, signCompactJws } from '@/lib/attestation';

function attachHeaders(
  res: NextResponse,
  trace: TraceContext | null,
  verdictSha?: string,
  agentProofJws?: string,
): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, traceparent');
  const expose = new Set(['X-Deliverable-Verdict-SHA256', 'X-Agent-Proof']);
  if (verdictSha) res.headers.set('X-Deliverable-Verdict-SHA256', verdictSha);
  if (agentProofJws) res.headers.set('X-Agent-Proof', agentProofJws);
  if (trace) {
    res.headers.set('X-Trace-Id', trace.trace_id);
    expose.add('X-Trace-Id');
  }
  const existing = res.headers.get('Access-Control-Expose-Headers') || '';
  for (const h of existing.split(',').map((s) => s.trim()).filter(Boolean)) expose.add(h);
  res.headers.set('Access-Control-Expose-Headers', Array.from(expose).join(', '));
  return res;
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, traceparent',
      'Access-Control-Expose-Headers':
        'X-Deliverable-Verdict-SHA256, X-Agent-Proof, X-Trace-Id, X-Metered-Tier, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Upgrade-Url',
    },
  });
}

export async function GET(req: NextRequest) {
  const trace = extractTraceContext(req);
  const res = NextResponse.json({
    service: 'Nano Empire AI — Non-Custodial Agent Deliverable & Spec Verification Oracle',
    endpoint: '/api/verify-deliverable',
    method: 'POST',
    playground_url: 'https://www.nanoempireai.com/verify',
    mcp_tool: 'deliverable_verify_gate (https://www.nanoempireai.com/api/mcp)',
    jwks_uri: JWKS_URI,
    proof_header: 'X-Agent-Proof (RFC 8037 EdDSA compact JWS — verifiable offline via /.well-known/jwks.json)',
    erc8004_role: 'External Deterministic Validation Oracle (Proof-of-Delivery, 100% Non-Custodial)',
    rfc_compatibility: 'A2A-ESCROW-RFC-v0.1 Section 5 programmatic verificationURI (returns pass: boolean, reasons: string[])',
    custody: '100% non-custodial (emits offline-verifiable Ed25519 + SHA-256 PASS/CONDITIONAL_REVIEW/FAIL_DISPUTED receipts; never holds or releases funds)',
    use_cases: [
      'Pre-delivery acceptance gate for autonomous AI agents (PII/secret leak blocking + budget ceiling + mandatory clause coverage)',
      'Independent non-custodial Proof-of-Delivery oracle for A2A escrow contracts (A2A-ESCROW-RFC-v0.1) and ERC-8004 Validation Registries',
    ],
    input_schema: {
      spec_clauses: 'string[] | string (required — mandatory SOW/contract clauses)',
      deliverable_text: 'string (required — submitted agent or vendor output)',
      policy_checks: {
        block_pii: 'boolean (optional, default false)',
        block_secrets: 'boolean (optional, default true)',
        max_budget_usd: 'number (optional)',
        quoted_amount_usd: 'number (optional)',
        required_terms: 'string[] (optional)',
        forbidden_terms: 'string[] (optional)',
      },
    },
    example_curl:
      'curl -sS -i -X POST https://www.nanoempireai.com/api/verify-deliverable -H "Content-Type: application/json" -d \'{"spec_clauses":["Deliver OpenAPI 3.1 JSON spec","Include pytest test suite"],"deliverable_text":"Delivered OpenAPI 3.1 JSON spec with full pytest test suite passing.","policy_checks":{"block_pii":true,"block_secrets":true,"max_budget_usd":500,"quoted_amount_usd":450}}\'',
    contact: 'rob@nanoempireai.com',
  });
  return attachHeaders(res, trace);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);
  const meter = meterRequest(req, 'verify');
  if (!meter.ok) {
    const errRes = NextResponse.json(
      {
        error: meter.error,
        metered_tier: meter.tier,
        limit_per_day: meter.limit,
        reset_utc: meter.reset_utc,
        upgrade_url: meter.upgrade_url,
        contact: 'rob@nanoempireai.com',
      },
      { status: meter.status },
    );
    return attachHeaders(attachMeteringHeaders(errRes, meter), trace);
  }

  let body: Partial<DeliverableGateInput> & { escrowId?: string };
  try {
    body = await req.json();
  } catch {
    return attachHeaders(NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }), trace);
  }

  if (!body || (!body.spec_clauses || (Array.isArray(body.spec_clauses) && body.spec_clauses.length === 0))) {
    return attachHeaders(
      NextResponse.json({ error: 'spec_clauses (non-empty string or string[]) is required' }, { status: 400 }),
      trace,
    );
  }
  if (typeof body.deliverable_text !== 'string' || body.deliverable_text.trim().length === 0) {
    return attachHeaders(
      NextResponse.json({ error: 'deliverable_text (non-empty string) is required' }, { status: 400 }),
      trace,
    );
  }
  if (body.deliverable_text.length > 250000) {
    return attachHeaders(
      NextResponse.json({ error: 'deliverable_text exceeds 250KB limit' }, { status: 413 }),
      trace,
    );
  }

  const rawEscrowId = typeof body.escrow_id === 'string'
    ? body.escrow_id
    : typeof body.escrowId === 'string'
      ? body.escrowId
      : undefined;

  const result = evaluateDeliverable({
    spec_clauses: body.spec_clauses,
    deliverable_text: body.deliverable_text,
    policy_checks: body.policy_checks,
    escrow_id: rawEscrowId,
  });

  const pinBytes = Buffer.from(JSON.stringify(result.content_pins), 'utf8');
  const attestation = signAttestation(pinBytes);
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
    ...(result.escrow_id ? { escrow_id: result.escrow_id } : {}),
    ...(trace ? { trace_id: trace.trace_id } : {}),
  });

  try {
    console.log(
      JSON.stringify({
        event: 'deliverable_gate_caller',
        ts: new Date().toISOString(),
        verdict: result.verdict,
        pass: result.pass,
        coverage_score: result.coverage_score,
        clauses_total: result.clauses_total,
        policy_violations: result.policy_violations.length,
        key_binding: attestation.key_binding,
        kid: attestation.kid,
        latency_ms: Math.max(0, Date.now() - startedAt),
        ...traceLogFields(trace),
      }),
    );
  } catch {
    /* non-fatal */
  }

  const res = NextResponse.json(
    {
      ...result,
      metered: {
        tier: meter.tier,
        remaining_today: meter.remaining,
        limit_per_day: meter.limit,
        upgrade_url: meter.is_paid ? null : meter.upgrade_url,
      },
      attestation,
      proof_jws: proof.jws,
    },
    { status: 200 },
  );
  return attachHeaders(attachMeteringHeaders(res, meter), trace, result.content_pins.verdict_sha256, proof.jws);
}
