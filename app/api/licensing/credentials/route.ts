/**
 * Self-Serve License Credential Delivery Endpoint (T6)
 * POST /api/licensing/credentials  { "session_id": "cs_..." }
 *
 * Uses POST JSON body (never GET query params) so session_id is never leaked into Referer/URL logs
 * and browser prefetches cannot accidentally consume the one-time credential delivery.
 */

import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { licenseManager, LICENSE_TIERS } from '@/lib/licensing/manager';

export const dynamic = 'force-dynamic';

const SESSION_ID_RE = /^cs_(test|live)_[A-Za-z0-9_]{8,}$/;

export async function GET() {
  return NextResponse.json(
    { error: 'Method Not Allowed. Send POST /api/licensing/credentials with JSON { "session_id": "cs_..." }.' },
    { status: 405, headers: { Allow: 'POST' } }
  );
}

export async function POST(request: NextRequest) {
  let body: { session_id?: string } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const sessionId = String(body.session_id || '').trim();
  if (!SESSION_ID_RE.test(sessionId)) {
    return NextResponse.json(
      { error: 'Valid Stripe Checkout session_id required (cs_test_... or cs_live_...)' },
      { status: 400 }
    );
  }

  let claim = await licenseManager.claimCredentialsBySession(sessionId);

  // Fallback: if buyer hit success_url before Stripe delivered the webhook, verify directly with Stripe API
  if (!claim.found && process.env.STRIPE_SECRET_KEY) {
    try {
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2023-10-16' });
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const tierId = session.metadata?.tier_id || '';
      const tier = LICENSE_TIERS[tierId];
      const email = session.customer_details?.email || session.customer_email || '';
      const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id || '';
      const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || `sub_${session.id}`;

      if (
        session.payment_status === 'paid' &&
        session.mode === 'subscription' &&
        String(session.currency || '').toLowerCase() === 'usd' &&
        tier &&
        tier.approved &&
        Number(session.amount_total || 0) >= tier.priceUsd * 100 &&
        email &&
        customerId
      ) {
        await licenseManager.provisionFromCheckoutSession({
          tierId,
          customerEmail: email,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subId,
          stripeSessionId: session.id,
          livemode: Boolean(session.livemode),
        });
        claim = await licenseManager.claimCredentialsBySession(sessionId);
      }
    } catch {
      // Do not leak Stripe internals
    }
  }

  if (!claim.found) {
    return NextResponse.json(
      { error: 'No confirmed paid license found for this checkout session yet.' },
      { status: 404 }
    );
  }

  if (claim.error) {
    return NextResponse.json(
      { error: claim.error, license: claim.license },
      { status: 403 }
    );
  }

  const tier = claim.license ? LICENSE_TIERS[claim.license.tierId] : null;
  return NextResponse.json(
    {
      delivered: claim.delivered,
      already_delivered: claim.alreadyDelivered,
      api_key: claim.delivered ? claim.apiKey : null,
      api_key_note: claim.delivered
        ? 'Store this API key securely now — it is displayed once. Use POST /api/licensing/rotate to issue a replacement.'
        : 'API key was already claimed once. Use POST /api/licensing/rotate with your active key to rotate.',
      license: claim.license,
      tier: tier ? { id: tier.id, name: tier.name, rateLimit: tier.rateLimit, formats: tier.formats } : null,
      quickstart: {
        endpoint: 'https://www.nanoempireai.com/api/licensing/data/recalls?limit=25',
        rotate_endpoint: 'https://www.nanoempireai.com/api/licensing/rotate',
        refund_request_endpoint: 'https://www.nanoempireai.com/api/licensing/refund-request',
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }
  );
}
