import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { LICENSE_TIERS } from '@/lib/licensing/manager';

const CANONICAL_ORIGIN = 'https://www.nanoempireai.com';

const stripeSecret = process.env.STRIPE_SECRET_KEY;
const stripe = stripeSecret ? new Stripe(stripeSecret) : null;

// Strictly locked self-serve tiers ONLY (no unapproved tiers or arbitrary price_id passthrough)
const ALIAS_TO_TIER: Record<string, string> = {
  price_recallradar_core: 'recallradar-core',
  'recallradar-core': 'recallradar-core',
};

const ONE_TIME_PACKAGES: Record<string, { id: string; name: string; priceUsd: number; description: string }> = {
  'bidshield-299': {
    id: 'bidshield-299',
    name: 'BidShield <24h Rapid Deontic Triage & 19-Column Matrix (Pilot)',
    priceUsd: 299,
    description: '19-Column Excel/CSV Compliance Matrix + Fatal-Gate Brief (<24h Express Turnaround, Zero-Risk Guarantee)',
  },
  'bidshield-499': {
    id: 'bidshield-499',
    name: 'BidShield Standard 19-Column Compliance Matrix + SOW Cross-Check',
    priceUsd: 499,
    description: 'Complete 19-Column Compliance Matrix + Statement of Work & Basis of Payment Clause Mapping (<24h Turnaround)',
  },
  'bidshield-999': {
    id: 'bidshield-999',
    name: 'BidShield Full Proposal Red-Team & Multi-Amendment Suite',
    priceUsd: 999,
    description: 'Full 19-Column Matrix + All Amendments + Executive Red-Team Audit & Remediation Checklist',
  },
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const priceId = searchParams.get('price_id');
  const tierId = searchParams.get('tier_id') || searchParams.get('tier');
  const solicitationId = (searchParams.get('solicitation_id') || '').replace(/[^A-Za-z0-9_-]/g, '');

  const rawKey = tierId || priceId || '';
  const oneTime = ONE_TIME_PACKAGES[rawKey];
  const resolvedTierId = ALIAS_TO_TIER[rawKey] || (rawKey in LICENSE_TIERS ? rawKey : null);
  const tier = resolvedTierId && LICENSE_TIERS[resolvedTierId]?.approved ? LICENSE_TIERS[resolvedTierId] : null;

  if (!tier && !oneTime) {
    return NextResponse.json(
      {
        error: 'Invalid or unapproved tier_id / price_id',
        supported_tiers: [...Object.keys(LICENSE_TIERS), ...Object.keys(ONE_TIME_PACKAGES)],
      },
      { status: 400 }
    );
  }

  if (oneTime) {
    const solLabel = solicitationId ? ` [Solicitation: ${solicitationId}]` : '';
    if (!stripe || !stripeSecret || stripeSecret.includes('mock')) {
      return NextResponse.json(
        { error: 'Stripe checkout is not configured in this environment' },
        { status: 503 }
      );
    }
    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [
          {
            price_data: {
              currency: 'usd',
              unit_amount: oneTime.priceUsd * 100,
              product_data: {
                name: `${oneTime.name}${solLabel}`,
                description: oneTime.description,
                metadata: {
                  package_id: oneTime.id,
                  solicitation_id: solicitationId,
                },
              },
            },
            quantity: 1,
          },
        ],
        success_url: `${CANONICAL_ORIGIN}/bidshield/tender/${solicitationId || 'cb-936-66068078'}?session_id={CHECKOUT_SESSION_ID}&pkg=${oneTime.id}`,
        cancel_url: solicitationId ? `${CANONICAL_ORIGIN}/bidshield/tender/${solicitationId}` : `${CANONICAL_ORIGIN}/bidshield`,
        metadata: {
          package_id: oneTime.id,
          solicitation_id: solicitationId,
        },
        allow_promotion_codes: false,
        billing_address_collection: 'auto',
      });
      return NextResponse.redirect(session.url!, 303);
    } catch (err: any) {
      return NextResponse.json({ error: 'Failed to create one-time checkout session', details: err.message }, { status: 502 });
    }
  }

  if (!stripe || !stripeSecret || stripeSecret.includes('mock')) {
    return NextResponse.json(
      { error: 'Stripe checkout is not configured in this environment' },
      { status: 503 }
    );
  }

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [
        {
          price_data: {
            currency: 'usd',
            unit_amount: tier!.priceUsd * 100,
            recurring: {
              interval: tier!.interval,
            },
            product_data: {
              name: tier!.name,
              description: `Nano Empire AI Data License — ${tier!.name} (${tier!.interval}ly access)`,
              metadata: {
                tier_id: tier!.id,
              },
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${CANONICAL_ORIGIN}/licensing/dashboard?session_id={CHECKOUT_SESSION_ID}&tier_id=${tier!.id}`,
      cancel_url: `${CANONICAL_ORIGIN}/licensing`,
      metadata: {
        tier_id: tier!.id,
      },
      subscription_data: {
        metadata: {
          tier_id: tier!.id,
        },
      },
      allow_promotion_codes: false,
      billing_address_collection: 'auto',
      consent_collection: {
        terms_of_service: 'required',
      },
      custom_text: {
        submit: {
          message: `Subscription auto-renews ${tier!.interval}ly at $${tier!.priceUsd} USD until canceled. Cancel anytime via Stripe Billing Portal or rob@nanoempireai.com.`,
        },
      },
    });

    return NextResponse.redirect(session.url!, 303);
  } catch (error: any) {
    console.error('Checkout session creation failed:', error);
    return NextResponse.json(
      {
        error: 'Failed to create checkout session',
        details: error.message,
        tier: tier!.id,
        price_usd: tier!.priceUsd,
      },
      { status: 502 }
    );
  }
}
