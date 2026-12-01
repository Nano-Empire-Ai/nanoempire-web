import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyEip3009Locally, USDC_BASE, BASE_CHAIN_ID } from '../lib/eip3009.ts';
import {
  isReceiptConsumed,
  consumeReceiptAtomically,
  markReceiptConsumedInMemory,
  ReplayStorageError,
} from '../lib/replay-guard.ts';

const SECP256K1_N = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');
const TEST_ACCT = privateKeyToAccount(generatePrivateKey());
const PAY_TO = '0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01';
const NOW_SEC = 1796130000;

const REQS = {
  scheme: 'exact',
  network: 'base',
  maxAmountRequired: '30000',
  resource: 'https://www.nanoempireai.com/api/vin/decode',
  description: 'test',
  mimeType: 'application/json',
  payTo: PAY_TO,
  maxTimeoutSeconds: 60,
  asset: USDC_BASE,
  extra: { name: 'USD Coin', version: '2' },
};

async function buildSignedPayload(overrides = {}) {
  const auth = {
    from: TEST_ACCT.address,
    to: PAY_TO,
    value: '30000',
    validAfter: String(NOW_SEC - 60),
    validBefore: String(NOW_SEC + 300),
    nonce: '0x' + 'ab'.repeat(32),
    ...overrides,
  };
  const signature = await TEST_ACCT.signTypedData({
    domain: {
      name: 'USD Coin',
      version: '2',
      chainId: BASE_CHAIN_ID,
      verifyingContract: USDC_BASE,
    },
    types: {
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    },
    primaryType: 'TransferWithAuthorization',
    message: {
      ...auth,
      value: BigInt(auth.value),
      validAfter: BigInt(auth.validAfter),
      validBefore: BigInt(auth.validBefore),
    },
  });
  return { x402Version: 1, scheme: 'exact', network: 'base', payload: { authorization: auth, signature } };
}

test('lib/eip3009 accepts valid low-s Base USDC EIP-3009 authorization', async () => {
  const payload = await buildSignedPayload();
  const res = await verifyEip3009Locally(payload, REQS, NOW_SEC);
  assert.equal(res.ok, true);
  assert.equal(res.payer?.toLowerCase(), TEST_ACCT.address.toLowerCase());
});

test('lib/eip3009 rejects EIP-2 malleable high-s signature (M-NEW-1)', async () => {
  const payload = await buildSignedPayload();
  const sig = payload.payload.signature;
  const rHex = sig.slice(2, 66);
  const sVal = BigInt('0x' + sig.slice(66, 130));
  const vVal = parseInt(sig.slice(130, 132), 16);
  const highS = (SECP256K1_N - sVal).toString(16).padStart(64, '0');
  const flippedV = (vVal === 27 ? 28 : 27).toString(16).padStart(2, '0');
  payload.payload.signature = '0x' + rHex + highS + flippedV;

  const res = await verifyEip3009Locally(payload, REQS, NOW_SEC);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'invalid_signature_s_malleable');
});

test('lib/eip3009 rejects non-finite clock values cleanly', async () => {
  const payload = await buildSignedPayload();
  const res = await verifyEip3009Locally(payload, REQS, Number.NaN);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'invalid_clock');
});

test('lib/replay-guard throws ReplayStorageError on DB outage and recovers after ensureTable clears (H-NEW-1)', async () => {
  let failOnce = true;
  const prevUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'libsql://fake-unit-test.invalid';
  globalThis._x402TursoClient = {
    async execute(arg) {
      if (failOnce) {
        failOnce = false;
        throw new Error('simulated transient Turso error');
      }
      if (typeof arg === 'string') return { rows: [], rowsAffected: 0 };
      if (arg.sql.startsWith('SELECT')) return { rows: [], rowsAffected: 0 };
      return { rows: [], rowsAffected: 1 };
    },
  };
  globalThis._x402TursoReady = undefined;

  try {
    // First call must fail-closed with ReplayStorageError (NEVER fail-open before /settle!)
    await assert.rejects(() => isReceiptConsumed('unit:key:h-new-1'), ReplayStorageError);

    // Second call MUST recover because ensureTable cleared globalThis._x402TursoReady on catch
    const seen = await isReceiptConsumed('unit:key:h-new-1');
    assert.equal(seen, false);

    const consumed = await consumeReceiptAtomically('unit:key:h-new-1', '/unit-test');
    assert.equal(consumed, true);

    // Repeat consume is rejected as replay
    const replay = await consumeReceiptAtomically('unit:key:h-new-1', '/unit-test');
    assert.equal(replay, false);

    // Post-settlement in-memory fallback marks key immediately
    markReceiptConsumedInMemory('unit:key:post-settle');
    assert.equal(await isReceiptConsumed('unit:key:post-settle'), true);
  } finally {
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    globalThis._x402TursoClient = undefined;
    globalThis._x402TursoReady = undefined;
  }
});
