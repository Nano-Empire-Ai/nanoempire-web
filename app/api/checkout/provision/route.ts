import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mintApiKey, type MeteredTier } from '@/lib/api-key-metering';

export const dynamic = 'force-dynamic';

const SESSION_ID_RE = /^cs_(live|test)_[A-Za-z0-9_]{8,120}$/;

function resolveTierFromAmount(amountCents: number): {
  tier: Exclude<MeteredTier, 'sandbox'>;
  durationDays: number;
} {
  if (amountCents >= 200000) return { tier: 'enterprise_2400', durationDays: 365 };
  if (amountCents >= 90000) return { tier: 'retainer_999', durationDays: 35 };
  if (amountCents >= 45000) return { tier: 'pro_499', durationDays: 35 };
  return { tier: 'pilot_299', durationDays: 35 };
}

export async function POST(req: NextRequest) {
  let body: { session_id?: string };
  try {
    body = (await req.json()) as { session_id?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const sessionId = String(body.session_id || '').trim();
  if (!SESSION_ID_RE.test(sessionId)) {
    return NextResponse.json(
      { error: 'Valid Stripe Checkout session_id (cs_...) is required' },
      { status: 400 },
    );
  }

  const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeSecret) {
    return NextResponse.json(
      {
        error:
          'Automated key provisioning is awaiting STRIPE_SECRET_KEY in Production. Email your Stripe receipt to rob@nanoempireai.com for immediate manual key provisioning.',
        contact: 'rob@nanoempireai.com',
      },
      { status: 503 },
    );
  }

  let session: {
    id?: string;
    payment_status?: string;
    status?: string;
    amount_total?: number;
    currency?: string;
    customer_details?: { email?: string | null; name?: string | null };
  };

  try {
    const stripeRes = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'User-Agent': 'NanoEmpire-SelfServe-Provisioner/1.0',
        },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!stripeRes.ok) {
      return NextResponse.json(
        { error: `Unable to verify Stripe Checkout session (HTTP ${stripeRes.status})` },
        { status: stripeRes.status === 404 ? 404 : 502 },
      );
    }
    session = await stripeRes.json();
  } catch {
    return NextResponse.json({ error: 'Stripe verification request timed out' }, { status: 504 });
  }

  if (session.payment_status !== 'paid') {
    return NextResponse.json(
      {
        error: `Checkout session is not paid (payment_status=${session.payment_status || 'unknown'}).`,
      },
      { status: 402 },
    );
  }

  const amountCents = Number(session.amount_total || 0);
  const { tier, durationDays } = resolveTierFromAmount(amountCents);
  const rawEmail = session.customer_details?.email || 'customer';
  const sub = rawEmail
    .toLowerCase()
    .replace(/[^a-z0-9@._-]/g, '')
    .slice(0, 64);
  const kid = `cs_${createHash('sha256').update(sessionId).digest('hex').slice(0, 12)}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + durationDays * 86400;

  const apiKey = mintApiKey({
    kid,
    sub,
    tier,
    scopes: ['verify', 'shred', 'mcp', 'a2a'],
    iat: nowSec,
    exp,
  });

  try {
    console.log(
      JSON.stringify({
        event: 'self_serve_key_provisioned',
        ts: new Date().toISOString(),
        kid,
        tier,
        amount_cents: amountCents,
        currency: session.currency || 'usd',
      }),
    );
  } catch {
    /* non-fatal */
  }

  return NextResponse.json(
    {
      ok: true,
      kid,
      tier,
      scopes: ['verify', 'shred', 'mcp', 'a2a'],
      expires_utc: new Date(exp * 1000).toISOString(),
      api_key: apiKey,
      endpoints: {
        deliverable_verify: 'https://www.nanoempireai.com/api/verify-deliverable',
        rfp_shredder: 'https://www.nanoempireai.com/api/bidshield/shred',
        a2a_jsonrpc: 'https://www.nanoempireai.com/api/a2a',
        mcp_streamable_http: 'https://www.nanoempireai.com/api/mcp',
      },
    },
    { status: 200 },
  );
}
