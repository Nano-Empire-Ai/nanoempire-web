import Stripe from 'stripe';
import { Resend } from 'resend';
import { licenseManager, LICENSE_TIERS, type LicenseStatus } from './manager.ts';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  if (session.mode !== 'subscription') {
    return { action: 'invalid_checkout_mode_rejected', duplicate: false };
  }

  const tierId = session.metadata?.tier_id || '';
  const tier = LICENSE_TIERS[tierId];
  if (!tier || !tier.approved) {
    return { action: 'unrecognized_or_unapproved_tier', duplicate: false };
  }

  // Strict currency & exact minimum amount verification (prevents discounted/wrong-currency bypass)
  const currency = String(session.currency || '').toLowerCase();
  const amountTotal = Number(session.amount_total || 0);
  if (currency !== 'usd' || amountTotal < tier.priceUsd * 100) {
    return { action: 'insufficient_amount_or_currency_rejected', duplicate: false };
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

  if (livemode && process.env.RESEND_API_KEY && process.env.LICENSING_DISABLE_EMAIL !== '1') {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const amount = amountTotal / 100;
      await resend.emails.send({
        from: 'Nano Empire AI <sales@nanoempireai.com>',
        to: 'roblambert9@gmail.com',
        subject: `ENTERPRISE LICENSE SALE: ${tierId} — $${amount} USD`,
        html: `<p>License <strong>${escapeHtml(res.license.id)}</strong> provisioned for ${escapeHtml(customerEmail)}. Session: ${escapeHtml(session.id)}</p>`,
      });
    } catch (err: any) {
      console.warn('[licensing-webhook] Resend alert failed:', err?.message);
    }
  }

  return { action: 'license_provisioned', duplicate: false, licenseId: res.license.id };
}

export async function processStripeLicensingEvent(event: Stripe.Event): Promise<{
  received: boolean;
  duplicate?: boolean;
  action: string;
  licenseId?: string;
}> {
  if (await licenseManager.isWebhookEventProcessed(event.id)) {
    return { received: true, duplicate: true, action: 'duplicate_event_ignored' };
  }

  let result: { received: boolean; duplicate?: boolean; action: string; licenseId?: string };

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== 'paid') {
        result = { received: true, action: 'awaiting_async_payment_confirmation' };
        break;
      }
      const res = await handleCheckoutPaid(session, event.livemode);
      result = { received: true, duplicate: res.duplicate, action: res.action, licenseId: res.licenseId };
      break;
    }
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== 'paid') {
        result = { received: true, action: 'async_payment_not_paid_rejected' };
        break;
      }
      const res = await handleCheckoutPaid(session, event.livemode);
      result = { received: true, duplicate: res.duplicate, action: res.action, licenseId: res.licenseId };
      break;
    }
    case 'checkout.session.async_payment_failed': {
      result = { received: true, action: 'checkout_payment_failed_no_key_issued' };
      break;
    }
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription;
      const mapped = mapSubStatus(sub.status);
      const lic = await licenseManager.updateLicenseStatusBySubscription(sub.id, mapped);
      result = { received: true, action: lic ? `subscription_${mapped}` : 'subscription_not_found', licenseId: lic?.id };
      break;
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const lic = await licenseManager.updateLicenseStatusBySubscription(sub.id, 'canceled');
      result = { received: true, action: lic ? 'license_revoked_canceled' : 'subscription_not_found', licenseId: lic?.id };
      break;
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      const rawSub = (invoice as any).subscription ?? invoice.parent?.subscription_details?.subscription;
      const subId = typeof rawSub === 'string' ? rawSub : rawSub?.id;
      if (!subId) {
        result = { received: true, action: 'invoice_missing_subscription' };
        break;
      }
      const lic = await licenseManager.updateLicenseStatusBySubscription(subId, 'past_due');
      result = { received: true, action: lic ? 'license_suspended_past_due' : 'subscription_not_found', licenseId: lic?.id };
      break;
    }
    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice;
      const rawSub = (invoice as any).subscription ?? invoice.parent?.subscription_details?.subscription;
      const subId = typeof rawSub === 'string' ? rawSub : rawSub?.id;
      if (!subId) {
        result = { received: true, action: 'invoice_missing_subscription' };
        break;
      }
      const existing = await licenseManager.findBySubscriptionId(subId);
      if (existing && (existing.status === 'past_due' || existing.status === 'payment_failed')) {
        await licenseManager.updateLicenseStatusBySubscription(subId, 'active');
        result = { received: true, action: 'license_reactivated', licenseId: existing.id };
      } else {
        result = { received: true, action: 'invoice_paid_noop', licenseId: existing?.id };
      }
      break;
    }
    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      if (charge.refunded !== true) {
        result = { received: true, action: 'partial_refund_logged_not_revoked' };
        break;
      }
      const subFromMeta = typeof charge.metadata?.subscription_id === 'string' ? charge.metadata.subscription_id : '';
      if (subFromMeta) {
        const lic = await licenseManager.updateLicenseStatusBySubscription(subFromMeta, 'refunded');
        result = { received: true, action: lic ? 'license_revoked_refunded_sub' : 'subscription_not_found', licenseId: lic?.id };
        break;
      }
      if (Number(charge.amount_refunded || 0) < 240000) {
        result = { received: true, action: 'unrelated_smaller_product_refund_ignored' };
        break;
      }
      const customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id;
      if (!customerId) {
        result = { received: true, action: 'refund_missing_customer' };
        break;
      }
      const count = await licenseManager.revokeByCustomerId(customerId, 'refunded');
      result = { received: true, action: count > 0 ? `license_revoked_refunded:${count}` : 'customer_not_found' };
      break;
    }
    default:
      result = { received: true, action: `ignored:${event.type}` };
  }

  await licenseManager.markWebhookEventProcessed(event.id, event.type);
  return result;
}
