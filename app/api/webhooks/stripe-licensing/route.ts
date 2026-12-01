/**
 * Stripe Webhook Handler — Self-Serve License Provisioning, Suspension, Deduplication & Refund Revocation (T6)
 * Handles:
 *  - checkout.session.completed (paid only; idempotent on event.id + session.id)
 *  - checkout.session.async_payment_succeeded
 *  - checkout.session.async_payment_failed (no key issued)
 *  - customer.subscription.updated / deleted
 *  - invoice.payment_failed (suspends license -> HTTP 403)
 *  - invoice.payment_succeeded (reactivates past_due -> active)
 *  - charge.refunded (immediately revokes license -> HTTP 403)
 */

import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { licenseManager, LICENSE_TIERS, type LicenseStatus } from '@/lib/licensing/manager';
import Stripe from 'stripe';
import { Resend } from 'resend';

function getStripe(): Stripe | null {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key, { apiVersion: '2023-10-16' });
}

function getWebhookSecret(): string | null {
  return (process.env.STRIPE_LICENSING_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET || '').trim() || null;
}

const PRICE_TO_TIER: Record<string, string> = {
  price_recallradar_core: 'recallradar-core',
  price_skillproof_index: 'skillproof-index',
  price_bidshield_tenders: 'bidshield-tenders',
  price_enterprise_bundle: 'enterprise-bundle',
  price_recallradar_delta: 'recallradar-delta-addon',
};

export async function processStripeLicensingEvent(event: Stripe.Event): Promise<{
  received: boolean;
  duplicate?: boolean;
  action: string;
  licenseId?: string;
}> {
  // Atomic event-level deduplication (prevents duplicate Stripe retries from double-provisioning)
  const isNew = await licenseManager.recordWebhookEventIfNew(event.id, event.type);
  if (!isNew) {
    return { received: true, duplicate: true, action: 'duplicate_event_ignored' };
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== 'paid') {
        return { received: true, action: 'awaiting_async_payment_confirmation' };
      }
      const res = await handleCheckoutPaid(session, event.livemode);
      return { received: true, duplicate: res.duplicate, action: res.action, licenseId: res.licenseId };
    }
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session;
      const res = await handleCheckoutPaid(session, event.livemode);
      return { received: true, duplicate: res.duplicate, action: res.action, licenseId: res.licenseId };
    }
    case 'checkout.session.async_payment_failed': {
      const session = event.data.object as Stripe.Checkout.Session;
      console.warn('[licensing-webhook] Async checkout payment failed; zero key issued:', session.id);
      return { received: true, action: 'checkout_payment_failed_no_key_issued' };
    }
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription;
      const mapped = mapSubStatus(sub.status);
      const lic = await licenseManager.updateLicenseStatusBySubscription(sub.id, mapped);
      return { received: true, action: lic ? `subscription_${mapped}` : 'subscription_not_found', licenseId: lic?.id };
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const lic = await licenseManager.updateLicenseStatusBySubscription(sub.id, 'canceled');
      return { received: true, action: lic ? 'license_revoked_canceled' : 'subscription_not_found', licenseId: lic?.id };
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
      if (!subId) return { received: true, action: 'invoice_missing_subscription' };
      const lic = await licenseManager.updateLicenseStatusBySubscription(subId, 'past_due');
      return { received: true, action: lic ? 'license_suspended_past_due' : 'subscription_not_found', licenseId: lic?.id };
    }
    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice;
      const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
      if (!subId) return { received: true, action: 'invoice_missing_subscription' };
      const existing = await licenseManager.findBySubscriptionId(subId);
      if (existing && (existing.status === 'past_due' || existing.status === 'payment_failed')) {
        await licenseManager.updateLicenseStatusBySubscription(subId, 'active');
        return { received: true, action: 'license_reactivated', licenseId: existing.id };
      }
      return { received: true, action: 'invoice_paid_noop', licenseId: existing?.id };
    }
    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      const customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id;
      if (!customerId) return { received: true, action: 'refund_missing_customer' };
      const count = await licenseManager.revokeByCustomerId(customerId, 'refunded');
      return { received: true, action: count > 0 ? `license_revoked_refunded:${count}` : 'customer_not_found' };
    }
    default:
      return { received: true, action: `ignored:${event.type}` };
  }
}

function mapSubStatus(subStatus: Stripe.Subscription.Status): LicenseStatus {
  switch (subStatus) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
      return 'past_due';
    default:
      return 'canceled';
  }
}

async function handleCheckoutPaid(
  session: Stripe.Checkout.Session,
  livemode: boolean
): Promise<{ action: string; duplicate: boolean; licenseId?: string }> {
  const customerEmail = session.customer_details?.email || session.customer_email || '';
  const stripeCustomerId = typeof session.customer === 'string' ? session.customer : session.customer?.id || '';
  const stripeSubscriptionId =
    typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || `sub_${session.id}`;

  if (!customerEmail || !stripeCustomerId) {
    return { action: 'missing_customer_or_email', duplicate: false };
  }

  let tierId: string | null = session.metadata?.tier_id || null;
  if (!tierId && session.line_items?.data) {
    for (const item of session.line_items.data) {
      const pid = item.price?.id;
      if (pid && PRICE_TO_TIER[pid]) {
        tierId = PRICE_TO_TIER[pid];
        break;
      }
    }
  }
  if (!tierId && Number(session.amount_total || 0) >= 240000) {
    tierId = 'recallradar-core';
  }
  if (!tierId || !LICENSE_TIERS[tierId]) {
    return { action: 'unrecognized_tier', duplicate: false };
  }

  const res = await licenseManager.provisionFromCheckoutSession({
    tierId,
    customerEmail,
    stripeCustomerId,
    stripeSubscriptionId,
    stripeSessionId: session.id,
    livemode,
  });

  if (res.duplicate) {
    return { action: 'duplicate_session_idempotent', duplicate: true, licenseId: res.license.id };
  }

  // Only send internal sale alert in LIVE mode (NEVER send emails during test-mode runs!)
  if (livemode && process.env.RESEND_API_KEY && process.env.LICENSING_DISABLE_EMAIL !== '1') {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const amount = (session.amount_total || 0) / 100;
      const currency = (session.currency || 'usd').toUpperCase();
      await resend.emails.send({
        from: 'Nano Empire AI <sales@nanoempireai.com>',
        to: 'roblambert9@gmail.com',
        subject: `ENTERPRISE LICENSE SALE: ${tierId} — $${amount} ${currency}`,
        html: `<p>License <strong>${res.license.id}</strong> provisioned for ${customerEmail} (${res.license.apiKeyPreview}). Session: ${session.id}</p>`,
      });
    } catch (err: any) {
      console.warn('[licensing-webhook] Resend alert failed:', err?.message);
    }
  }

  return { action: 'license_provisioned', duplicate: false, licenseId: res.license.id };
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
    const stripe = getStripe() || new Stripe('sk_test_webhook_verify_only', { apiVersion: '2023-10-16' });
    event = stripe.webhooks.constructEvent(body, signature, secret);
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
