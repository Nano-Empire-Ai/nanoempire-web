import { NextRequest, NextResponse } from 'next/server';
import { shredRfpDocument } from '@/lib/rfp-shredder';
import { attachMeteringHeaders, meterRequest } from '@/lib/api-key-metering';
import { extractTraceContext, traceLogFields, type TraceContext } from '@/lib/traceparent';
import { JWKS_URI, signAttestation, signCompactJws } from '@/lib/attestation';

export const dynamic = 'force-dynamic';

const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, X-API-Key, traceparent';

function attachCommonHeaders(
  res: NextResponse,
  trace: TraceContext | null,
  matrixSha?: string,
  agentProofJws?: string,
): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', CORS_ALLOW_HEADERS);
  const expose = new Set(['X-Matrix-SHA256', 'X-Agent-Proof']);
  if (matrixSha) res.headers.set('X-Matrix-SHA256', matrixSha);
  if (agentProofJws) res.headers.set('X-Agent-Proof', agentProofJws);
  if (trace) {
    res.headers.set('X-Trace-Id', trace.trace_id);
    expose.add('X-Trace-Id');
  }
  const existing = res.headers.get('Access-Control-Expose-Headers') || '';
  for (const h of existing.split(',').map((x) => x.trim()).filter(Boolean)) expose.add(h);
  res.headers.set('Access-Control-Expose-Headers', Array.from(expose).join(', '));
  return res;
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
      'Access-Control-Expose-Headers':
        'X-Matrix-SHA256, X-Agent-Proof, X-Trace-Id, X-Metered-Tier, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Upgrade-Url',
    },
  });
}

export async function GET(req: NextRequest) {
  const trace = extractTraceContext(req);
  const res = NextResponse.json({
    service: 'BidShield — Hosted Deterministic RFP Compliance Shredder API',
    endpoint: 'POST https://www.nanoempireai.com/api/bidshield/shred',
    csv_export_hint: 'Pass ?format=csv (or Accept: text/csv) to download an Excel-safe 19-column compliance matrix CSV.',
    authentication: {
      sandbox: 'No key required — 5 shreds/day, up to 15 clauses per RFP preview.',
      paid_api_key: 'Pass Authorization: Bearer ne_live_... or X-API-Key: ne_live_... for up to 500 clauses/RFP, 500–25,000 shreds/day, and full 19-column CSV export.',
    },
    pricing_ladder: {
      pilot_one_time_cad: 299,
      pilot_checkout_url: 'https://buy.stripe.com/00weVec6g7v9eOLbocfAc0v',
      standard_matrix_usd: 499,
      monthly_api_retainer_usd: 999,
      contact: 'rob@nanoempireai.com',
      landing_page: 'https://www.nanoempireai.com/bidshield',
    },
    jwks_uri: JWKS_URI,
    proof_header: 'X-Agent-Proof (RFC 8037 EdDSA compact JWS)',
    non_custodial: true,
    example_body: {
      solicitation_id: 'PW-26-0118',
      naics_code: '541512',
      solicitation_text:
        'Section 3.1 Mandatory Requirements\nM1. The Contractor shall hold a valid Facility Security Clearance (FSC) at the Secret level prior to bid closing.\nM2. The Bidder must submit a 100% performance bond.\nR1. The Bidder should demonstrate 5 years of ISO 27001 experience.\nSection 3.2 Exemptions\nA mandatory site visit is not required for this solicitation.',
    },
  });
  return attachCommonHeaders(res, trace);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);
  const meter = meterRequest(req, 'shred', {
    upgradeUrl: 'https://buy.stripe.com/00weVec6g7v9eOLbocfAc0v',
  });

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
    return attachCommonHeaders(attachMeteringHeaders(errRes, meter), trace);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    const bad = NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    return attachCommonHeaders(attachMeteringHeaders(bad, meter), trace);
  }

  const solicitationText = String(body.solicitation_text || body.text || '').trim();
  if (!solicitationText) {
    const bad = NextResponse.json(
      { error: 'solicitation_text (non-empty string) is required' },
      { status: 400 },
    );
    return attachCommonHeaders(attachMeteringHeaders(bad, meter), trace);
  }
  const maxBytes = meter.is_paid ? 500000 : 100000;
  if (solicitationText.length > maxBytes) {
    const tooBig = NextResponse.json(
      {
        error: `solicitation_text exceeds ${Math.round(maxBytes / 1000)}KB limit for ${meter.tier} tier`,
        upgrade_url: meter.upgrade_url,
      },
      { status: 413 },
    );
    return attachCommonHeaders(attachMeteringHeaders(tooBig, meter), trace);
  }

  const maxClauses = meter.is_paid ? 500 : 15;
  const result = shredRfpDocument({
    solicitation_text: solicitationText,
    addenda_text: typeof body.addenda_text === 'string' ? body.addenda_text : undefined,
    solicitation_id: typeof body.solicitation_id === 'string' ? body.solicitation_id : undefined,
    naics_code: typeof body.naics_code === 'string' ? body.naics_code : undefined,
    max_clauses: maxClauses,
  });

  const pinBytes = Buffer.from(
    JSON.stringify({
      solicitation_id: result.solicitation_id,
      matrix_sha256: result.matrix_sha256,
      total: result.summary.total_requirements_detected,
      fatal_traps: result.summary.fatal_traps_count,
    }),
    'utf8',
  );
  const attestation = signAttestation(pinBytes);
  const proof = signCompactJws({
    iss: 'https://www.nanoempireai.com',
    sub: 'bidshield_rfp_shredder',
    iat: Math.floor(Date.now() / 1000),
    solicitation_id: result.solicitation_id,
    matrix_sha256: result.matrix_sha256,
    total_requirements: result.summary.total_requirements_detected,
    fatal_traps: result.summary.fatal_traps_count,
    metered_tier: meter.tier,
    non_custodial: true,
    ...(trace ? { trace_id: trace.trace_id } : {}),
  });

  try {
    console.log(
      JSON.stringify({
        event: 'bidshield_shred_caller',
        ts: new Date().toISOString(),
        tier: meter.tier,
        requirements: result.summary.total_requirements_detected,
        fatal_traps: result.summary.fatal_traps_count,
        latency_ms: Math.max(0, Date.now() - startedAt),
        ...traceLogFields(trace),
      }),
    );
  } catch {
    /* non-fatal */
  }

  const wantsCsv =
    req.nextUrl.searchParams.get('format') === 'csv' ||
    (req.headers.get('accept') || '').toLowerCase().includes('text/csv');

  if (wantsCsv) {
    const csvRes = new NextResponse(result.csv_content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="bidshield-${result.solicitation_id.replace(/[^A-Za-z0-9_-]/g, '_')}.csv"`,
      },
    });
    return attachCommonHeaders(attachMeteringHeaders(csvRes, meter), trace, result.matrix_sha256, proof.jws);
  }

  const jsonRes = NextResponse.json(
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
  return attachCommonHeaders(attachMeteringHeaders(jsonRes, meter), trace, result.matrix_sha256, proof.jws);
}
