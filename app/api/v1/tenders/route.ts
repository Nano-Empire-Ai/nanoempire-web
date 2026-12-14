import { NextRequest, NextResponse } from 'next/server';
import {
  USDC_BASE, resolvePayTo, decodeXPaymentHeader, verifyEip3009Locally,
  callFacilitatorVerify, callFacilitatorSettle,
  type X402Requirements, type X402RequirementsV2Accept,
} from '@/lib/eip3009';
import {
  acquireInFlightLock, releaseInFlightLock, isReceiptConsumed,
  consumeReceiptAtomically, markReceiptConsumedInMemory, ReplayStorageError,
} from '@/lib/replay-guard';
import { TENDERS_BAZAAR, TENDERS_DESCRIPTION, enrichResource, withBazaarDiscovery } from '@/lib/bazaar-discovery';

export const dynamic = 'force-dynamic';

// BidShield Tender Feed toll: $0.05/call (locked feed price), x402 on Base.
// Data: the harvester's public tenders.json (800+ live tenders, rebuilt daily).
// Free ?preview=1 returns counts only. Paid call returns filtered tenders.
const PRICE_USD = 0.05;
const PRICE_ATOMIC_USDC = '50000';
const DATA_URL = 'https://www.nanoempireai.com/bidshield/tenders.json';

function buildRequirements(): X402Requirements {
  return {
    scheme: 'exact', network: 'base', maxAmountRequired: PRICE_ATOMIC_USDC,
    resource: 'https://www.nanoempireai.com/api/v1/tenders',
    description: TENDERS_DESCRIPTION, mimeType: 'application/json',
    payTo: resolvePayTo(), maxTimeoutSeconds: 60, asset: USDC_BASE,
    extra: { name: 'USD Coin', version: '2' },
  };
}
function v2Accept(r: X402Requirements): X402RequirementsV2Accept {
  return { scheme: 'exact', network: 'eip155:8453', amount: r.maxAmountRequired,
    asset: r.asset, payTo: r.payTo, maxTimeoutSeconds: r.maxTimeoutSeconds, extra: r.extra };
}
function issue402(errorMessage = 'Payment Required') {
  const base = buildRequirements();
  const ext = withBazaarDiscovery({ bazaar: { listing: {
    id: 'bidshield-tender-feed', name: 'BidShield Tender Feed',
    description: 'Filtered live federal tenders (800+) with closing times, values, mandatory gates ($0.05 USDC on Base)',
    price_usdc: PRICE_ATOMIC_USDC, category: 'procurement',
    tags: ['tenders', 'procurement', 'rfp', 'bidshield', 'govcon'],
  } } }, TENDERS_BAZAAR);
  const reqs = { ...base, extensions: ext };
  const v2 = { x402Version: 2, error: errorMessage,
    resource: enrichResource({ url: base.resource }, TENDERS_DESCRIPTION,
      ['tenders', 'procurement', 'rfp', 'govcon', 'bidshield']),
    accepts: [v2Accept(base)], extensions: ext };
  return NextResponse.json(
    { x402Version: 1, error: errorMessage, price_usd: PRICE_USD, currency: 'USDC',
      chain: 'base', wallet: reqs.payTo, accepts: [reqs],
      nonce: crypto.randomUUID().slice(0, 12), expires_in: 300, paper_mode: false,
      free_preview: 'GET /api/v1/tenders?preview=1' },
    { status: 402, headers: { 'X-402-Challenge': 'true',
      'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(v2), 'utf8').toString('base64'),
      'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE' } });
}

type Tender = Record<string, any>;
let cache: { at: number; data: any } | null = null;
async function loadTenders() {
  if (cache && Date.now() - cache.at < 15 * 60 * 1000) return cache.data;
  const res = await fetch(DATA_URL, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`tenders.json HTTP ${res.status}`);
  const data = await res.json();
  cache = { at: Date.now(), data };
  return data;
}
function closingMs(t: Tender): number {
  const v = t.closes_at_iso || t.closes_at;
  const ms = v ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : Infinity;
}
function trim(t: Tender) {
  return {
    solicitation_id: t.solicitation_id, title: t.title, buyer: t.buyer,
    jurisdiction: t.jurisdiction, naics_code: t.naics_code,
    contract_midpoint_usd: t.contract_midpoint_usd ?? null,
    closes_at: t.closes_at_iso || t.closes_at, status: t.status,
    mandatory_gates: t.mandatory_gates ?? [], missing_annex_count: t.missing_annex_count ?? null,
    notice_url: t.notice_url, published_date: t.published_date,
  };
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  let data: any;
  try { data = await loadTenders(); }
  catch (e: any) { return NextResponse.json({ error: 'Tender data unavailable; payment NOT settled', detail: e.message }, { status: 502 }); }
  const tenders: Tender[] = Array.isArray(data.tenders) ? data.tenders : [];
  const now = Date.now();
  const closing72 = tenders.filter((t) => { const c = closingMs(t); return c > now && c - now <= 72 * 3600e3; }).length;

  if (q.get('preview') === '1') {
    return NextResponse.json({
      endpoint: '/api/v1/tenders', price_usd: PRICE_USD, currency: 'USDC', chain: 'base',
      pay_to: resolvePayTo(), total_tenders: tenders.length, closing_within_72h: closing72,
      dataset_last_updated: data.last_updated ?? null,
      filters: { keyword: 'string', closing_within_hours: 'number', min_value_usd: 'number',
        jurisdiction: 'string', limit: '1-100 (default 25)' },
      note: 'Paid call returns filtered tenders with gates and notice URLs. Unpaid calls return HTTP 402.',
    });
  }

  const xPayment = req.headers.get('payment-signature') || req.headers.get('x-payment');
  if (!xPayment) return issue402('Payment Required: send PAYMENT-SIGNATURE (x402 v2) or X-PAYMENT (x402 v1) EIP-3009 Base USDC');

  // Filter first (never settle for an empty/broken payload).
  const keyword = (q.get('keyword') || '').toLowerCase();
  const withinH = Number(q.get('closing_within_hours') || 0);
  const minValue = Number(q.get('min_value_usd') || 0);
  const jurisdiction = (q.get('jurisdiction') || '').toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(q.get('limit') || 25) || 25));
  let rows = tenders.filter((t) => closingMs(t) > now);
  if (keyword) rows = rows.filter((t) => JSON.stringify([t.title, t.buyer, t.category, t.description_excerpt]).toLowerCase().includes(keyword));
  if (withinH > 0) rows = rows.filter((t) => closingMs(t) - now <= withinH * 3600e3);
  if (minValue > 0) rows = rows.filter((t) => Number(t.contract_midpoint_usd || 0) >= minValue);
  if (jurisdiction) rows = rows.filter((t) => String(t.jurisdiction || '').toLowerCase().includes(jurisdiction));
  rows.sort((a, b) => closingMs(a) - closingMs(b));
  const page = rows.slice(0, limit).map(trim);

  const reqs = buildRequirements();
  const payload = decodeXPaymentHeader(xPayment);
  const local = await verifyEip3009Locally(payload, reqs);
  if (!local.ok || !local.nonceKey) return issue402(`Local EIP-3009 check failed (${local.code}): ${local.reason}`);
  const version: 1 | 2 = local.x402Version === 2 ? 2 : 1;
  const facilitatorReqs = version === 2 ? v2Accept(reqs) : reqs;
  const lockKey = local.nonceKey;
  if (!acquireInFlightLock(lockKey)) return issue402('Payment nonce already used or currently settling.');
  try {
    if (await isReceiptConsumed(lockKey)) return issue402('Payment replay rejected: EIP-3009 nonce already settled.');
    const v = await callFacilitatorVerify(payload, facilitatorReqs, version);
    if (!v.ok) return issue402(`Payment verification failed: ${v.reason}`);
    const s = await callFacilitatorSettle(payload, facilitatorReqs, version);
    if (!s.ok || !s.transaction) return issue402(`Payment settlement failed: ${s.reason}`);
    try {
      const ok = await consumeReceiptAtomically(lockKey, '/api/v1/tenders');
      await consumeReceiptAtomically(`base:tx:${s.transaction.toLowerCase()}`, '/api/v1/tenders');
      if (!ok) return issue402('Duplicate settlement replay rejected.');
    } catch (err) {
      if (err instanceof ReplayStorageError) {
        markReceiptConsumedInMemory(lockKey);
        markReceiptConsumedInMemory(`base:tx:${s.transaction.toLowerCase()}`);
      } else throw err;
    }
    const res = NextResponse.json({
      data: page, total_matching: rows.length, returned: page.length,
      total_tenders: tenders.length, closing_within_72h: closing72,
      dataset_last_updated: data.last_updated ?? null,
      disclaimer: data.disclaimer ?? null, price_usd: PRICE_USD,
    });
    const pr = Buffer.from(JSON.stringify({ success: true, transaction: s.transaction,
      network: s.network || 'base', payer: s.payer || v.payer || local.payer }), 'utf8').toString('base64');
    res.headers.set('PAYMENT-RESPONSE', pr);
    res.headers.set('X-PAYMENT-RESPONSE', pr);
    res.headers.set('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE');
    return res;
  } catch (err) {
    if (err instanceof ReplayStorageError)
      return NextResponse.json({ error: 'Replay protection store unavailable; payment NOT settled.' }, { status: 503 });
    throw err;
  } finally { releaseInFlightLock(lockKey); }
}
