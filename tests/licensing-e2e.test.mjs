/**
 * T6 — End-to-End Test-Mode Walkthrough & Security Verification (Real @libsql/client SQLite + Multi-Instance)
 * Zero live charges, zero emails sent.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { createClient } from '@libsql/client';
import { LicenseManager, LICENSE_TIERS } from '../lib/licensing/manager.ts';
import { processStripeLicensingEvent } from '../lib/licensing/webhook-processor.ts';
import { load as loadRecallCorpus } from '../lib/recall-matcher/data.js';

process.env.LICENSING_DISABLE_EMAIL = '1';

const TEST_WEBHOOK_SECRET = 'whsec_test_t6_local_verification_only';

function makeSignedEvent(payloadObj) {
  const payloadStr = JSON.stringify(payloadObj);
  const sig = Stripe.webhooks.generateTestHeaderString({
    payload: payloadStr,
    secret: TEST_WEBHOOK_SECRET,
  });
  return Stripe.webhooks.constructEvent(payloadStr, sig, TEST_WEBHOOK_SECRET);
}

test('T6 multi-instance Turso SQLite lifecycle: provision, one-time lazy claim, no DB resurrection, rotation, refund revocation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 't6-lic-'));
  const dbPath = path.join(tmpDir, 'licensing_test.db');
  const prevUrl = process.env.DATABASE_URL;
  const prevForceMem = process.env.LICENSING_FORCE_MEMORY;
  delete process.env.LICENSING_FORCE_MEMORY;
  process.env.DATABASE_URL = pathToFileURL(dbPath).href;

  // Two independent LicenseManager instances simulating Vercel Lambda A and Lambda B
  const lambdaA = new LicenseManager(false);
  const lambdaB = new LicenseManager(false);

  const inspectDb = createClient({ url: process.env.DATABASE_URL });
  try {
    // 1. Locked $2,400/yr tier only
    assert.equal(LICENSE_TIERS['recallradar-core'].priceUsd, 2400);
    assert.equal(LICENSE_TIERS['recallradar-core'].approved, true);

    // 2. Provision via paid checkout session
    const prov = await lambdaA.provisionFromCheckoutSession({
      tierId: 'recallradar-core',
      customerEmail: 'buyer-test@example.com',
      stripeCustomerId: 'cus_test_t6_001',
      stripeSubscriptionId: 'sub_test_t6_001',
      stripeSessionId: 'cs_test_t6_buyer_001',
      livemode: false,
    });
    assert.equal(prov.duplicate, false);

    // Verify ZERO plaintext keys in SQLite table!
    const cols = await inspectDb.execute('PRAGMA table_info(data_licenses)');
    const colNames = cols.rows.map((r) => String(r.name));
    assert.ok(!colNames.includes('pending_key_once'), 'pending_key_once column must NOT exist');
    assert.ok(!colNames.includes('api_key'), 'plaintext api_key column must NOT exist');

    // 3. Concurrent / repeat one-time credential claim (lazy mint + atomic UPDATE)
    const [claim1, claim2] = await Promise.all([
      lambdaA.claimCredentialsBySession('cs_test_t6_buyer_001'),
      lambdaB.claimCredentialsBySession('cs_test_t6_buyer_001'),
    ]);
    const winners = [claim1, claim2].filter((c) => c.delivered);
    const losers = [claim1, claim2].filter((c) => !c.delivered);
    assert.equal(winners.length, 1, 'Exactly ONE concurrent claim may receive the plaintext key');
    assert.equal(losers.length, 1);
    assert.equal(losers[0].alreadyDelivered, true);
    assert.equal(losers[0].apiKey, undefined);

    const apiKey = winners[0].apiKey;
    assert.ok(apiKey?.startsWith('sk_test_rr_'));

    // 4. Both instances validate the active key
    const vA1 = await lambdaA.validateApiKey(apiKey);
    assert.equal(vA1.valid, true);
    assert.equal(vA1.statusCode, 200);

    // 5. MULTI-INSTANCE REVOCATION TEST (closes T6-C1):
    //    Lambda B revokes via refund -> Lambda A MUST reject immediately (403) and NEVER resurrect!
    const revokedCount = await lambdaB.revokeByCustomerId('cus_test_t6_001', 'refunded');
    assert.equal(revokedCount, 1);

    const vA_afterRevoke = await lambdaA.validateApiKey(apiKey);
    assert.equal(vA_afterRevoke.valid, false);
    assert.equal(vA_afterRevoke.statusCode, 403);

    // Re-check directly in DB to prove Lambda A did NOT resurrect status='active'
    const rowCheck = await inspectDb.execute({ sql: 'SELECT status FROM data_licenses WHERE id = ?', args: [prov.license.id] });
    assert.equal(String(rowCheck.rows[0].status), 'refunded');

    // 6. MULTI-INSTANCE ROTATION TEST:
    //    Re-activate, rotate on Lambda B -> Lambda A rejects old key (401) and accepts new key (200)
    await lambdaB.updateLicenseStatusBySubscription('sub_test_t6_001', 'active');
    const rot = await lambdaB.rotateApiKey(apiKey);
    assert.equal(rot.ok, true);
    assert.ok(rot.newApiKey && rot.newApiKey !== apiKey);

    const oldCheckA = await lambdaA.validateApiKey(apiKey);
    assert.equal(oldCheckA.valid, false);
    assert.equal(oldCheckA.statusCode, 401);

    const newCheckA = await lambdaA.validateApiKey(rot.newApiKey);
    assert.equal(newCheckA.valid, true);

    // 7. Refund request blocks key rotation (T6-M1)
    const refReq = await lambdaA.requestRefund(rot.newApiKey, 'Testing refund guard');
    assert.equal(refReq.ok, true);
    const rotWhileRefundPending = await lambdaB.rotateApiKey(rot.newApiKey);
    assert.equal(rotWhileRefundPending.ok, false);
    assert.equal(rotWhileRefundPending.statusCode, 403);
  } finally {
    try { inspectDb.close(); } catch {}
    lambdaA.resetForTests();
    lambdaB.resetForTests();
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    if (prevForceMem === undefined) delete process.env.LICENSING_FORCE_MEMORY;
    else process.env.LICENSING_FORCE_MEMORY = prevForceMem;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

test('T6 webhook handler enforces currency/amount/mode and deduplicates safely', async () => {
  process.env.LICENSING_FORCE_MEMORY = '1';
  const { licenseManager } = await import('../lib/licensing/manager.ts');
  licenseManager.resetForTests();

  // 1. Discounted / penny bypass MUST be rejected (T6-C2)
  const cheapEvt = makeSignedEvent({
    id: 'evt_t6_cheap_001',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_cheap_001',
        object: 'checkout.session',
        mode: 'subscription',
        payment_status: 'paid',
        currency: 'usd',
        amount_total: 100, // $1.00 != $2,400.00!
        customer: 'cus_cheap',
        subscription: 'sub_cheap',
        customer_details: { email: 'attacker@example.com' },
        metadata: { tier_id: 'recallradar-core' },
      },
    },
  });
  const cheapRes = await processStripeLicensingEvent(cheapEvt);
  assert.equal(cheapRes.action, 'insufficient_amount_or_currency_rejected');
  assert.equal(await licenseManager.findBySessionId('cs_test_cheap_001'), null);

  // 2. Wrong currency (EUR instead of USD) MUST be rejected
  const eurEvt = makeSignedEvent({
    id: 'evt_t6_eur_001',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_eur_001',
        object: 'checkout.session',
        mode: 'subscription',
        payment_status: 'paid',
        currency: 'eur',
        amount_total: 240000,
        customer: 'cus_eur',
        subscription: 'sub_eur',
        customer_details: { email: 'eur@example.com' },
        metadata: { tier_id: 'recallradar-core' },
      },
    },
  });
  const eurRes = await processStripeLicensingEvent(eurEvt);
  assert.equal(eurRes.action, 'insufficient_amount_or_currency_rejected');

  // 3. Valid $2,400/yr USD paid checkout provisions + duplicate event is idempotent
  const okEvt = makeSignedEvent({
    id: 'evt_t6_valid_001',
    object: 'event',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_valid_001',
        object: 'checkout.session',
        mode: 'subscription',
        payment_status: 'paid',
        currency: 'usd',
        amount_total: 240000,
        customer: 'cus_valid_001',
        subscription: 'sub_valid_001',
        customer_details: { email: 'buyer@example.com' },
        metadata: { tier_id: 'recallradar-core' },
      },
    },
  });
  const res1 = await processStripeLicensingEvent(okEvt);
  assert.equal(res1.action, 'license_provisioned');
  const res2 = await processStripeLicensingEvent(okEvt);
  assert.equal(res2.duplicate, true);
  assert.equal(res2.action, 'duplicate_event_ignored');

  // 4. Stripe v23 invoice.payment_failed (parent.subscription_details.subscription) suspends license -> invoice.payment_succeeded reactivates
  const failInvEvt = makeSignedEvent({
    id: 'evt_t6_inv_fail_v23',
    object: 'event',
    type: 'invoice.payment_failed',
    livemode: false,
    data: {
      object: {
        id: 'in_test_001',
        parent: { subscription_details: { subscription: 'sub_valid_001' } },
      },
    },
  });
  const invFailRes = await processStripeLicensingEvent(failInvEvt);
  assert.equal(invFailRes.action, 'license_suspended_past_due');
  assert.equal((await licenseManager.findBySessionId('cs_test_valid_001'))?.status, 'past_due');

  const okInvEvt = makeSignedEvent({
    id: 'evt_t6_inv_ok_v23',
    object: 'event',
    type: 'invoice.payment_succeeded',
    livemode: false,
    data: {
      object: {
        id: 'in_test_002',
        parent: { subscription_details: { subscription: 'sub_valid_001' } },
      },
    },
  });
  const invOkRes = await processStripeLicensingEvent(okInvEvt);
  assert.equal(invOkRes.action, 'license_reactivated');
  assert.equal((await licenseManager.findBySessionId('cs_test_valid_001'))?.status, 'active');

  // 5. Unrelated smaller refund (<$2,400) does NOT revoke the $2,400 license (T6-M1)
  const smallRefundEvt = makeSignedEvent({
    id: 'evt_t6_small_refund',
    object: 'event',
    type: 'charge.refunded',
    livemode: false,
    data: { object: { id: 'ch_small', refunded: true, amount_refunded: 3000, customer: 'cus_valid_001' } },
  });
  const smallRefRes = await processStripeLicensingEvent(smallRefundEvt);
  assert.equal(smallRefRes.action, 'unrelated_smaller_product_refund_ignored');
  const stillActive = await licenseManager.findBySessionId('cs_test_valid_001');
  assert.equal(stillActive?.status, 'active');

  // 5. Full $2,400 refund revokes license immediately
  const fullRefundEvt = makeSignedEvent({
    id: 'evt_t6_full_refund',
    object: 'event',
    type: 'charge.refunded',
    livemode: false,
    data: { object: { id: 'ch_full', refunded: true, amount_refunded: 240000, customer: 'cus_valid_001' } },
  });
  const fullRefRes = await processStripeLicensingEvent(fullRefundEvt);
  assert.equal(fullRefRes.action, 'license_revoked_refunded:1');
  const revoked = await licenseManager.findBySessionId('cs_test_valid_001');
  assert.equal(revoked?.status, 'refunded');
});

test('T6 licensed corpus loader returns full 54,544 normalized recall corpus', () => {
  const ds = loadRecallCorpus();
  assert.equal(ds.records.length, 54544);
  assert.equal(ds.meta.count, 54544);
});
