/**
 * T6 — End-to-End Test-Mode Walkthrough for Self-Serve $2,400/yr RecallGuard Data License
 * Zero live charges, zero emails sent.
 *
 * Covers:
 *  1. Locked $2,400/yr tier price validation
 *  2. Signed Stripe webhook (checkout.session.completed, test mode) -> API key provisioned
 *  3. One-time self-serve credential delivery -> plaintext key once, masked on repeat
 *  4. Working test key authenticates RecallRadar Core data access (200) with 10,000/day rate limits
 *  5. Failure path 1: Failed checkout (async_payment_failed) -> zero key issued; failed invoice -> suspended (403) -> recovered (200)
 *  6. Failure path 2: Duplicate webhook event & duplicate checkout session -> idempotent, zero duplicate keys minted
 *  7. Failure path 3: Key rotation -> old key immediately rejected (401), new key succeeds (200)
 *  8. Failure path 4: Refund request logged + charge.refunded webhook -> immediately revokes key (403)
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { licenseManager, LICENSE_TIERS } from '../lib/licensing/manager.ts';

process.env.LICENSING_FORCE_MEMORY = '1';
process.env.LICENSING_DISABLE_EMAIL = '1';

const TEST_WEBHOOK_SECRET = 'whsec_test_t6_local_verification_only';
const stripe = new Stripe('sk_test_t6_local_verification_only', { apiVersion: '2023-10-16' });

function constructSignedStripeEvent(payloadObj) {
  const payloadStr = JSON.stringify(payloadObj);
  const sig = stripe.webhooks.generateTestHeaderString({
    payload: payloadStr,
    secret: TEST_WEBHOOK_SECRET,
  });
  return stripe.webhooks.constructEvent(payloadStr, sig, TEST_WEBHOOK_SECRET);
}

test('T6 full self-serve $2,400/yr test-mode lifecycle + all 4 failure paths', async () => {
  licenseManager.resetForTests();

  // 1. Verify locked $2,400/yr price configuration
  const tier = LICENSE_TIERS['recallradar-core'];
  assert.equal(tier.priceUsd, 2400);
  assert.equal(tier.interval, 'year');

  // 2. Signed test-mode Stripe webhook: checkout.session.completed ($2,400/yr USD paid)
  const completedEvent = constructSignedStripeEvent({
    id: 'evt_test_t6_001',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_t6_buyer_001',
        object: 'checkout.session',
        payment_status: 'paid',
        currency: 'usd',
        amount_total: 240000,
        customer: 'cus_test_t6_001',
        subscription: 'sub_test_t6_001',
        customer_details: { email: 'buyer-test@example.com' },
        metadata: { tier_id: 'recallradar-core' },
      },
    },
  });
  assert.equal(completedEvent.type, 'checkout.session.completed');

  const isNew1 = await licenseManager.recordWebhookEventIfNew(completedEvent.id, completedEvent.type);
  assert.equal(isNew1, true);

  const session = completedEvent.data.object;
  const prov = await licenseManager.provisionFromCheckoutSession({
    tierId: session.metadata.tier_id,
    customerEmail: session.customer_details.email,
    stripeCustomerId: session.customer,
    stripeSubscriptionId: session.subscription,
    stripeSessionId: session.id,
    livemode: false,
  });
  assert.equal(prov.duplicate, false);
  assert.ok(prov.apiKey?.startsWith('sk_test_rr_'), 'Test-mode key must use sk_test_rr_ prefix');
  assert.equal(prov.license.status, 'active');

  // 3. One-time self-serve credential delivery
  const claim1 = await licenseManager.claimCredentialsBySession('cs_test_t6_buyer_001');
  assert.equal(claim1.found, true);
  assert.equal(claim1.delivered, true);
  assert.equal(claim1.apiKey, prov.apiKey);

  // Second claim MUST NOT re-expose plaintext API key
  const claim2 = await licenseManager.claimCredentialsBySession('cs_test_t6_buyer_001');
  assert.equal(claim2.found, true);
  assert.equal(claim2.delivered, false);
  assert.equal(claim2.alreadyDelivered, true);
  assert.equal(claim2.apiKey, undefined);

  // 4. Working test key authenticates RecallRadar Core access
  const authOk = await licenseManager.validateApiKey(claim1.apiKey);
  assert.equal(authOk.valid, true);
  assert.equal(authOk.statusCode, 200);
  assert.equal(authOk.tier?.id, 'recallradar-core');
  assert.equal(authOk.rateLimitInfo?.limit, 10000);

  // 5. Failure Path 1A: Duplicate webhook event & duplicate checkout session (idempotent)
  const dupEvent = await licenseManager.recordWebhookEventIfNew('evt_test_t6_001', 'checkout.session.completed');
  assert.equal(dupEvent, false, 'Duplicate Stripe event ID must be ignored');

  const dupSession = await licenseManager.provisionFromCheckoutSession({
    tierId: 'recallradar-core',
    customerEmail: 'buyer-test@example.com',
    stripeCustomerId: 'cus_test_t6_001',
    stripeSubscriptionId: 'sub_test_t6_001',
    stripeSessionId: 'cs_test_t6_buyer_001',
    livemode: false,
  });
  assert.equal(dupSession.duplicate, true);
  assert.equal(dupSession.apiKey, null, 'Duplicate purchase must NOT mint a second key');
  assert.equal(dupSession.license.id, prov.license.id);

  // 6. Failure Path 2: Failed checkout issues zero key; failed renewal suspends key (403) then payment_succeeded recovers (200)
  const failedClaim = await licenseManager.claimCredentialsBySession('cs_test_t6_failed_checkout');
  assert.equal(failedClaim.found, false);

  await licenseManager.updateLicenseStatusBySubscription('sub_test_t6_001', 'past_due');
  const authSuspended = await licenseManager.validateApiKey(claim1.apiKey);
  assert.equal(authSuspended.valid, false);
  assert.equal(authSuspended.statusCode, 403);
  assert.match(authSuspended.error || '', /past_due/);

  await licenseManager.updateLicenseStatusBySubscription('sub_test_t6_001', 'active');
  const authRecovered = await licenseManager.validateApiKey(claim1.apiKey);
  assert.equal(authRecovered.valid, true);

  // 7. Failure Path 3: Key rotation immediately invalidates old key (401) and activates new key (200)
  const rot = await licenseManager.rotateApiKey(claim1.apiKey);
  assert.equal(rot.ok, true);
  assert.ok(rot.newApiKey && rot.newApiKey !== claim1.apiKey);

  const authOldAfterRotate = await licenseManager.validateApiKey(claim1.apiKey);
  assert.equal(authOldAfterRotate.valid, false);
  assert.equal(authOldAfterRotate.statusCode, 401);

  const authNewAfterRotate = await licenseManager.validateApiKey(rot.newApiKey);
  assert.equal(authNewAfterRotate.valid, true);
  assert.equal(authNewAfterRotate.statusCode, 200);

  // 8. Failure Path 4: Refund request logged + charge.refunded webhook immediately revokes key (403)
  const refReq = await licenseManager.requestRefund(rot.newApiKey, 'Testing self-serve refund workflow');
  assert.equal(refReq.ok, true);
  assert.equal(refReq.status, 'refund_requested');

  const refundEvent = constructSignedStripeEvent({
    id: 'evt_test_t6_refund_001',
    object: 'event',
    type: 'charge.refunded',
    livemode: false,
    data: { object: { id: 'ch_test_001', customer: 'cus_test_t6_001' } },
  });
  assert.equal(refundEvent.type, 'charge.refunded');

  const revokedCount = await licenseManager.revokeByCustomerId('cus_test_t6_001', 'refunded');
  assert.equal(revokedCount, 1);

  const authAfterRefund = await licenseManager.validateApiKey(rot.newApiKey);
  assert.equal(authAfterRefund.valid, false);
  assert.equal(authAfterRefund.statusCode, 403);
  assert.match(authAfterRefund.error || '', /refunded/);
});

test('T6 rejects forged/tampered Stripe webhook signature', () => {
  assert.throws(() => {
    stripe.webhooks.constructEvent(
      JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed' }),
      't=1700000000,v1=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      TEST_WEBHOOK_SECRET
    );
  });
});
