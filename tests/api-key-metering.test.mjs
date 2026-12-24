import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mintApiKey,
  verifyApiKey,
  meterRequest,
  resetMeteringBucketsForTest,
} from '../lib/api-key-metering.ts';

const TEST_SECRET = 'unit-test-secret-do-not-use-in-prod';

function fakeReq(headers = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    headers: {
      get: (name) => map.get(name.toLowerCase()) ?? null,
    },
  };
}

test('1. Minted ne_live_ API key verifies cleanly with exact claims', () => {
  const now = 1800000000;
  const key = mintApiKey(
    {
      kid: 'key_test1',
      sub: 'acme-corp',
      tier: 'pilot_299',
      scopes: ['verify', 'shred', 'mcp', 'a2a'],
      exp: now + 86400 * 30,
      iat: now,
    },
    TEST_SECRET,
  );
  assert.ok(key.startsWith('ne_live_'));
  const res = verifyApiKey(key, TEST_SECRET, now + 10);
  assert.equal(res.valid, true);
  if (res.valid) {
    assert.equal(res.claims.sub, 'acme-corp');
    assert.equal(res.claims.tier, 'pilot_299');
    assert.equal(res.claims.limit_per_day, 5000);
  }
});

test('2. Tampered signature or expired key fails closed', () => {
  const now = 1800000000;
  const key = mintApiKey(
    {
      kid: 'key_test2',
      sub: 'acme',
      tier: 'pilot_299',
      scopes: ['verify'],
      exp: now + 60,
      iat: now,
    },
    TEST_SECRET,
  );
  const tampered = key.slice(0, -2) + 'ZZ';
  assert.equal(verifyApiKey(tampered, TEST_SECRET, now + 10).valid, false);
  const expired = verifyApiKey(key, TEST_SECRET, now + 120);
  assert.equal(expired.valid, false);
});

test('3. meterRequest enforces sandbox quota (429) and honors paid key scope & quota', () => {
  resetMeteringBucketsForTest();
  const nowDate = new Date('2026-12-24T12:00:00Z');
  for (let i = 0; i < 5; i++) {
    const r = meterRequest(fakeReq({ 'x-forwarded-for': '203.0.113.10' }), 'shred', {
      overrideSecret: TEST_SECRET,
      now: nowDate,
    });
    assert.equal(r.ok, true);
    assert.equal(r.tier, 'sandbox');
    assert.equal(r.remaining, 4 - i);
  }
  const blocked = meterRequest(fakeReq({ 'x-forwarded-for': '203.0.113.10' }), 'shred', {
    overrideSecret: TEST_SECRET,
    now: nowDate,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 429);

  // Paid key with shred scope passes cleanly
  const paidKey = mintApiKey(
    {
      kid: 'key_paid1',
      sub: 'prime-contractor',
      tier: 'retainer_999',
      scopes: ['shred'],
      limit_per_day: 2,
      exp: Math.floor(nowDate.getTime() / 1000) + 86400,
    },
    TEST_SECRET,
  );
  const okPaid = meterRequest(fakeReq({ authorization: `Bearer ${paidKey}` }), 'shred', {
    overrideSecret: TEST_SECRET,
    now: nowDate,
  });
  assert.equal(okPaid.ok, true);
  assert.equal(okPaid.is_paid, true);
  assert.equal(okPaid.tier, 'retainer_999');

  // Wrong scope returns 403
  const wrongScope = meterRequest(fakeReq({ 'x-api-key': paidKey }), 'verify', {
    overrideSecret: TEST_SECRET,
    now: nowDate,
  });
  assert.equal(wrongScope.ok, false);
  assert.equal(wrongScope.status, 403);
});
