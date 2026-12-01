import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import Stripe from 'stripe';
import { processStripeLicensingEvent } from '@/lib/licensing/webhook-processor';

function getWebhookSecret(): string | null {
  return (process.env.STRIPE_LICENSING_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET || '').trim() || null;
}

export async function POST(request: NextRequest) {
  const secret = getWebhookSecret();
  if (!secret) {
    return NextResponse.json(
      { error: 'Stripe licensing webhook secret not configured (set STRIPE_LICENSING_WEBHOOK_SECRET or STRIPE_WEBHOOK_SECRET)' },
      { status: 503 }
    );
  }

  const body = await request.text();
  const headersList = await headers();
  const signature = headersList.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(body, signature, secret);
  } catch (err: any) {
    return NextResponse.json({ error: `Webhook signature verification failed: ${err.message}` }, { status: 400 });
  }

  try {
    const result = await processStripeLicensingEvent(event);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Webhook processing error' }, { status: 500 });
  }
}
