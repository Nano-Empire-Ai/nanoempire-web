import { NextRequest, NextResponse } from 'next/server';
import {
  USDC_BASE,
  resolvePayTo,
  decodeXPaymentHeader,
  verifyEip3009Locally,
  callFacilitatorVerify,
  callFacilitatorSettle,
  type X402Requirements,
  type X402RequirementsV2Accept,
} from '@/lib/eip3009';
import {
  acquireInFlightLock,
  releaseInFlightLock,
  isReceiptConsumed,
  consumeReceiptAtomically,
  markReceiptConsumedInMemory,
  ReplayStorageError,
} from '@/lib/replay-guard';
import { VIN_BAZAAR, VIN_DESCRIPTION, enrichResource, withBazaarDiscovery } from '@/lib/bazaar-discovery';
import { extractTraceContext, traceLogFields, type TraceContext } from '@/lib/traceparent';

const VIN_CORS_ALLOW_HEADERS =
  'Content-Type, X-PAYMENT, PAYMENT-SIGNATURE, Access-Control-Expose-Headers, traceparent';
const VIN_CORS_EXPOSE_HEADERS =
  'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, X-Trace-Id';

function withTraceHeader(res: NextResponse, trace: TraceContext | null): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', VIN_CORS_ALLOW_HEADERS);
  const existingExpose = res.headers.get('Access-Control-Expose-Headers');
  if (existingExpose) {
    if (!existingExpose.toLowerCase().includes('x-trace-id')) {
      res.headers.set('Access-Control-Expose-Headers', `${existingExpose}, X-Trace-Id`);
    }
  } else {
    res.headers.set('Access-Control-Expose-Headers', VIN_CORS_EXPOSE_HEADERS);
  }
  if (trace) {
    res.headers.set('X-Trace-Id', trace.trace_id);
  }
  return res;
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': VIN_CORS_ALLOW_HEADERS,
      'Access-Control-Expose-Headers': VIN_CORS_EXPOSE_HEADERS,
    },
  });
}

function logVinCaller(
  req: NextRequest,
  trace: TraceContext | null,
  status: number,
  verdict: string,
  startedAt: number,
) {
  try {
    const ua = (req.headers.get('user-agent') || '').slice(0, 160);
    console.log(
      JSON.stringify({
        event: 'recallguard_vin_caller',
        ts: new Date().toISOString(),
        method: req.method,
        route: '/api/vin/decode',
        ...traceLogFields(trace),
        verdict,
        status,
        latency_ms: Math.max(0, Date.now() - startedAt),
        user_agent: ua || null,
      }),
    );
  } catch {
    /* non-fatal */
  }
}

// ── Config ──────────────────────────────────────────────────────────
const VPIC_BASE = 'https://vpic.nhtsa.dot.gov/api/vehicles';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const PRICE_USD = 0.03;
const PRICE_CENTS_USD = 3;
const PRICE_ATOMIC_USDC = '30000'; // $0.03 USDC (6 decimals)
const STRIPE_PI_RE = /^pi_[A-Za-z0-9_]+$/;
const MODELYEAR_RE = /^\d{4}$/;

interface CacheEntry {
  decoded: Record<string, string>;
  campaigns: CampaignMatch[];
  cached_at: number;
}
interface CampaignMatch {
  campaign_id: string;
  status: string;
  component: string;
  consequence: string;
  remedy: string;
}

const cache = new Map<string, CacheEntry>();

function buildRequirements(): X402Requirements {
  return {
    scheme: 'exact',
    network: 'base',
    maxAmountRequired: PRICE_ATOMIC_USDC,
    resource: 'https://nanoempireai.com/api/vin/decode',
    description: VIN_DESCRIPTION,
    mimeType: 'application/json',
    payTo: resolvePayTo(),
    maxTimeoutSeconds: 60,
    asset: USDC_BASE,
    extra: { name: 'USD Coin', version: '2' },
  };
}

function buildRequirementsV2Accept(reqs: X402Requirements): X402RequirementsV2Accept {
  return {
    scheme: 'exact',
    network: 'eip155:8453',
    amount: reqs.maxAmountRequired,
    asset: reqs.asset,
    payTo: reqs.payTo,
    maxTimeoutSeconds: reqs.maxTimeoutSeconds,
    extra: reqs.extra,
  };
}

function issue402Challenge(errorMessage = 'Payment Required') {
  const baseReqs = buildRequirements();
  const bazaarExt = withBazaarDiscovery(
    {
      bazaar: {
        listing: {
        id: 'recallguard-vin-decode',
        name: 'RecallGuard VIN Decode & Safety Campaigns',
        description: 'NHTSA vPIC 17-character VIN decode and safety campaign defect match ($0.03 USDC on Base)',
        price_usdc: PRICE_ATOMIC_USDC,
        category: 'automotive',
          tags: ['vin', 'recall', 'safety', 'nhtsa', 'automotive', 'recallguard'],
        },
      },
    },
    VIN_BAZAAR,
  );
  const reqs = { ...baseReqs, extensions: bazaarExt };
  const v2Offer = {
    x402Version: 2,
    error: errorMessage,
    resource: enrichResource(
      { url: baseReqs.resource },
      VIN_DESCRIPTION,
      ['vin', 'recall', 'safety', 'nhtsa', 'automotive'],
    ),
    accepts: [buildRequirementsV2Accept(baseReqs)],
    extensions: bazaarExt,
  };
  const paymentRequiredHeader = Buffer.from(JSON.stringify(v2Offer), 'utf8').toString('base64');
  return NextResponse.json(
    {
      x402Version: 1,
      error: errorMessage,
      price_usd: PRICE_USD,
      currency: 'USDC',
      chain: 'base',
      wallet: reqs.payTo,
      accepts: [reqs],
      human_checkout_url: 'https://www.nanoempireai.com/recall-report',
      enterprise_license_url: 'https://www.nanoempireai.com/licensing',
      mcp_endpoint: 'https://www.nanoempireai.com/api/mcp',
      nonce: crypto.randomUUID().slice(0, 12),
      expires_in: 300,
      paper_mode: false,
    },
    {
      status: 402,
      headers: {
        'X-402-Challenge': 'true',
        'PAYMENT-REQUIRED': paymentRequiredHeader,
        'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE',
      },
    }
  );
}

// ── VIN Validation ──────────────────────────────────────────────────
function isValidVin(vin: string): boolean {
  return /^[A-HJ-NPR-Z0-9]{11,17}$/i.test(vin.replace(/[*]/g, 'X'));
}

// ── vPIC Decode ─────────────────────────────────────────────────────
async function decodeVin(vin: string, modelyear?: string) {
  const safeYear = modelyear && MODELYEAR_RE.test(modelyear) ? `&modelyear=${encodeURIComponent(modelyear)}` : '';
  const url = `${VPIC_BASE}/DecodeVinValues/${encodeURIComponent(vin)}?format=json${safeYear}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    next: { revalidate: 86400 },
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`vPIC returned ${res.status}`);
  }

  const data = await res.json();
  const results = data.Results?.[0] || {};

  const decoded: Record<string, string> = {};
  const keep = [
    'Make', 'Model', 'ModelYear', 'VehicleType', 'BodyClass',
    'DriveType', 'EngineConfiguration', 'FuelTypePrimary',
    'Manufacturer', 'PlantCity', 'PlantCountry', 'Series',
    'Trim', 'Doors', 'GVWR',
  ];
  for (const key of keep) {
    if (results[key]) decoded[key] = results[key];
  }

  return { decoded, error_code: data.Results?.[0]?.ErrorCode || '0' };
}

// ── Campaign Match ──────────────────────────────────────────────────
async function matchCampaigns(make: string, model: string, modelyear: string) {
  const url = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(
    make
  )}&model=${encodeURIComponent(model)}&modelYear=${encodeURIComponent(modelyear)}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((r: any) => ({
      campaign_id: r.NHTSACampaignNumber || r.CampaignNumber,
      status: r.CompletionStatus || 'unknown',
      component: r.Component || '',
      consequence: r.Consequence || '',
      remedy: r.Remedy || '',
    }));
  } catch {
    return [];
  }
}

// ── Route Handler (C4: Validate -> Pre-verify -> Decode -> Settle ONLY on HTTP 200!) ──
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);
  const reply = (res: NextResponse, verdict: string): NextResponse => {
    logVinCaller(req, trace, res.status, verdict, startedAt);
    return withTraceHeader(res, trace);
  };

  // 1. Check payment header presence first (402 if absent; accepts v2 PAYMENT-SIGNATURE or v1 X-PAYMENT)
  const xPaymentHeader = req.headers.get('payment-signature') || req.headers.get('x-payment');
  const legacyReceiptHeader = req.headers.get('X-402-Receipt');
  if (!xPaymentHeader && !legacyReceiptHeader) {
    return reply(
      issue402Challenge('Payment Required: send PAYMENT-SIGNATURE (x402 v2) or X-PAYMENT (x402 v1) EIP-3009 Base USDC'),
      'payment_required',
    );
  }

  // 2. Parse & validate request body BEFORE settling (never charge buyer for 400 bad request!)
  let body: { vin?: string; modelyear?: string };
  try {
    body = await req.json();
  } catch {
    return reply(NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }), 'invalid_json');
  }

  const vin = body.vin?.trim();
  if (!vin || !isValidVin(vin)) {
    return reply(
      NextResponse.json(
        { error: 'Invalid VIN. Expected 11-17 alphanumeric chars (I, O, Q excluded).' },
        { status: 400 }
      ),
      'invalid_vin',
    );
  }
  const modelyear = body.modelyear != null ? String(body.modelyear).trim() : undefined;
  if (modelyear && !MODELYEAR_RE.test(modelyear)) {
    return reply(
      NextResponse.json({ error: 'Invalid modelyear. Expected 4-digit year (e.g. 2022).' }, { status: 400 }),
      'invalid_modelyear',
    );
  }

  const reqs = buildRequirements();
  const normalizedVin = vin.toUpperCase();
  const cacheKey = `${normalizedVin}:${modelyear || ''}`;

  // 3. Pre-verify payment (local EIP-3009 + facilitator /verify OR Stripe PI) BEFORE upstream work,
  //    but do NOT settle EIP-3009 until upstream vPIC decode succeeds!
  let lockKey = '';
  let x402Payload: any = null;
  let x402Version: 1 | 2 = 1;
  let facilitatorReqs: X402Requirements | X402RequirementsV2Accept = reqs;
  let verifiedPayer: string | null = null;
  let paymentKind: 'x402' | 'stripe' | null = null;

  if (xPaymentHeader) {
    x402Payload = decodeXPaymentHeader(xPaymentHeader);
    const localCheck = await verifyEip3009Locally(x402Payload, reqs);
    if (!localCheck.ok || !localCheck.nonceKey) {
      return issue402Challenge(`Local EIP-3009 check failed (${localCheck.code}): ${localCheck.reason}`);
    }
    x402Version = localCheck.x402Version === 2 ? 2 : 1;
    facilitatorReqs = x402Version === 2 ? buildRequirementsV2Accept(reqs) : reqs;
    lockKey = localCheck.nonceKey;
    if (!acquireInFlightLock(lockKey)) {
      return issue402Challenge('Payment nonce already used or currently settling.');
    }
    try {
      if (await isReceiptConsumed(lockKey)) {
        releaseInFlightLock(lockKey);
        return issue402Challenge('Payment replay rejected: EIP-3009 nonce already settled.');
      }
      const v = await callFacilitatorVerify(x402Payload, facilitatorReqs, x402Version);
      if (!v.ok) {
        releaseInFlightLock(lockKey);
        return issue402Challenge(`Payment verification failed: ${v.reason}`);
      }
      verifiedPayer = v.payer || localCheck.payer || null;
      paymentKind = 'x402';
    } catch (err) {
      releaseInFlightLock(lockKey);
      if (err instanceof ReplayStorageError) {
        return NextResponse.json(
          { error: 'Replay protection store temporarily unavailable; payment NOT settled.' },
          { status: 503 }
        );
      }
      return issue402Challenge('Payment verification error.');
    }
  } else if (legacyReceiptHeader) {
    // Only allow verified USD Stripe PaymentIntent bound to vin-decode (raw unauthenticated Base tx_hash removed — C2!)
    try {
      const parsed = JSON.parse(Buffer.from(legacyReceiptHeader, 'base64').toString('utf8'));
      const txId = String(parsed?.tx || '').trim();
      if (parsed?.provider !== 'stripe' || !STRIPE_PI_RE.test(txId) || !process.env.STRIPE_SECRET_KEY) {
        return issue402Challenge('Legacy X-402-Receipt requires a valid Stripe PaymentIntent or upgrade to standard x402 X-PAYMENT header.');
      }
      lockKey = `stripe:pi:${txId}`;
      if (!acquireInFlightLock(lockKey)) {
        return issue402Challenge('Stripe receipt already used or currently processing.');
      }
      if (await isReceiptConsumed(lockKey)) {
        releaseInFlightLock(lockKey);
        return issue402Challenge('Stripe receipt replay rejected.');
      }
      const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(txId)}`, {
        headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        releaseInFlightLock(lockKey);
        return issue402Challenge(`Stripe receipt check failed (HTTP ${res.status}).`);
      }
      const pi = await res.json();
      const validPi =
        pi.status === 'succeeded' &&
        String(pi.currency || '').toLowerCase() === 'usd' &&
        Number(pi.amount || 0) >= PRICE_CENTS_USD &&
        String(pi.metadata?.service || '') === 'vin-decode';
      if (!validPi) {
        releaseInFlightLock(lockKey);
        return issue402Challenge('Stripe PaymentIntent does not match $0.03 USD vin-decode service.');
      }
      paymentKind = 'stripe';
    } catch (err) {
      if (lockKey) releaseInFlightLock(lockKey);
      if (err instanceof ReplayStorageError) {
        return NextResponse.json(
          { error: 'Replay protection store temporarily unavailable; payment NOT processed.' },
          { status: 503 }
        );
      }
      return issue402Challenge('Malformed X-402-Receipt header.');
    }
  }

  // 4. Execute VIN decode + NHTSA campaign match; settle ONLY if decode succeeds!
  try {
    const cached = cache.get(cacheKey);
    let decoded: Record<string, string>;
    let campaigns: CampaignMatch[];
    let isCached = false;

    if (cached && Date.now() - cached.cached_at < CACHE_TTL_MS) {
      decoded = cached.decoded;
      campaigns = cached.campaigns;
      isCached = true;
    } else {
      const res = await decodeVin(normalizedVin, modelyear);
      decoded = res.decoded;
      const make = decoded.Make || '';
      const model = decoded.Model || '';
      const year = modelyear || decoded.ModelYear || '';
      campaigns = make && model && year ? await matchCampaigns(make, model, year) : [];
      cache.set(cacheKey, { decoded, campaigns, cached_at: Date.now() });
    }

    // 5. Settle ONLY now that valid 200 payload is guaranteed (and free cache hits skip on-chain settle!)
    let paymentResponseHeader: string | null = null;
    let chargedUsd = 0;

    if (!isCached) {
      if (paymentKind === 'x402' && x402Payload) {
        const s = await callFacilitatorSettle(x402Payload, facilitatorReqs, x402Version);
        if (!s.ok || !s.transaction) {
          return issue402Challenge(`Payment settlement failed: ${s.reason}`);
        }
        let okConsume = true;
        try {
          okConsume = await consumeReceiptAtomically(lockKey, '/api/vin/decode');
          await consumeReceiptAtomically(`base:tx:${s.transaction.toLowerCase()}`, '/api/vin/decode');
        } catch (err) {
          if (err instanceof ReplayStorageError) {
            // On-chain Base USDC transferWithAuthorization already settled & burned (from, nonce).
            // Record in local memory and deliver the paid response rather than returning 402/502 after charging!
            markReceiptConsumedInMemory(lockKey);
            markReceiptConsumedInMemory(`base:tx:${s.transaction.toLowerCase()}`);
            console.error('[x402/vin-decode] Post-settlement replay store write failed (in-memory recorded):', err);
          } else {
            throw err;
          }
        }
        if (!okConsume) {
          return issue402Challenge('Duplicate settlement replay rejected.');
        }
        chargedUsd = PRICE_USD;
        paymentResponseHeader = Buffer.from(
          JSON.stringify({
            success: true,
            transaction: s.transaction,
            network: s.network || 'base',
            payer: s.payer || verifiedPayer,
          })
        ).toString('base64');
      } else if (paymentKind === 'stripe') {
        try {
          if (!(await consumeReceiptAtomically(lockKey, '/api/vin/decode'))) {
            return issue402Challenge('Stripe receipt replay rejected.');
          }
        } catch (err) {
          if (err instanceof ReplayStorageError) {
            return NextResponse.json(
              { error: 'Replay protection store temporarily unavailable; request not processed.' },
              { status: 503 }
            );
          }
          throw err;
        }
        chargedUsd = PRICE_USD;
      }
    }

    const vehicleLabel = [decoded.ModelYear || modelyear, decoded.Make, decoded.Model].filter(Boolean).join(' ') || 'Vehicle';
    const todayStr = new Date().toISOString().slice(0, 10);
    const spokenSummary =
      campaigns.length > 0
        ? `${vehicleLabel}. ${campaigns.length} recall campaign${campaigns.length === 1 ? '' : 's'} on record with NHTSA. Check open status by VIN.`
        : `${vehicleLabel}. No recall campaigns on record in NHTSA data as of ${todayStr}. Not a safety clearance.`;

    const response = NextResponse.json({
      vin: normalizedVin,
      spoken_summary: spokenSummary,
      decoded,
      recall_campaigns: campaigns,
      campaign_count: campaigns.length,
      cached: isCached,
      price_usd: chargedUsd,
      decoded_at: new Date().toISOString(),
    });
    if (paymentResponseHeader) {
      response.headers.set('X-PAYMENT-RESPONSE', paymentResponseHeader);
      response.headers.set('PAYMENT-RESPONSE', paymentResponseHeader);
      response.headers.set('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, X-Trace-Id');
    }
    return reply(response, isCached ? 'decoded_cached' : 'decoded_settled');
  } catch (err: any) {
    return reply(
      NextResponse.json(
        { error: 'Upstream VIN decode failed (payment NOT settled)', detail: err.message },
        { status: 502 }
      ),
      'upstream_error',
    );
  } finally {
    if (lockKey) releaseInFlightLock(lockKey);
  }
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);
  const res = NextResponse.json({
    endpoint: '/api/vin/decode',
    method: 'POST',
    price_usd: PRICE_USD,
    currency: 'USDC',
    chain: 'base',
    pay_to: resolvePayTo(),
    body_schema: {
      vin: 'string (required, 11-17 alphanumeric chars)',
      modelyear: 'string (optional, 4-digit year)',
    },
    headers: {
      'PAYMENT-SIGNATURE': 'base64-encoded x402 v2 EIP-3009 Base USDC authorization (recommended)',
      'X-PAYMENT': 'base64-encoded x402 v1 EIP-3009 Base USDC authorization',
      'X-402-Receipt': 'base64-encoded Stripe PaymentIntent receipt (metadata.service = vin-decode)',
      traceparent: 'optional W3C traceparent header (parsed trace_id echoed via X-Trace-Id)',
    },
    response_fields: ['vin', 'spoken_summary', 'decoded', 'recall_campaigns', 'campaign_count', 'cached'],
  });
  logVinCaller(req, trace, res.status, 'descriptor', startedAt);
  return withTraceHeader(res, trace);
}
