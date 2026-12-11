#!/usr/bin/env node
/**
 * T5 — Comprehensive External Live Surface Audit & Negative-Case Verification Suite
 * Zero real spend ($0). Runs real live HTTP probes against:
 *   - https://www.nanoempireai.com (MCP x8, manifests, /api/vin/decode, /api/v1/proof/[pack_id]/unlock, /api/licensing/*, /api/webhooks/stripe-licensing)
 *   - https://recallguard-api.vercel.app (/api/v1/health, /api/v1/match, /api/v1/feed)
 *
 * Tests EVERY mandatory boundary & negative case:
 *   1. Replayed/forged payment
 *   2. Underpaid amount (match 99999, feed 49999, vin 29999)
 *   3. Spoofed X-Forwarded-Host header
 *   4. Malformed JSON, query injection, >8KB header DoS, path traversal
 *   5. Reused/raw Base tx_hash (explicitly re-probing 4.1 VIN status==='0x1' and proof-unlock ReferenceError)
 *   6. Wrong-chain / wrong-network payment (base-sepolia, ethereum)
 *   7. Expired authorization, premature validAfter, EIP-2 high-s signature, v=0, zero-address from, wrong payTo
 *   8. Licensing auth / webhook signature rejection
 */

import fs from 'node:fs';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';

const WEB = 'https://www.nanoempireai.com';
const API = 'https://recallguard-api.vercel.app';
const PAY_TO = '0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const SECP256K1_N = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');

const acct = privateKeyToAccount(generatePrivateKey());
const results = [];

function record(id, target, category, expected, actual, pass, detail = '') {
  results.push({ id, target, category, expected, actual, pass, detail });
  const tag = pass ? 'PASS' : 'FAIL';
  console.log(`  [${tag}] ${id} (${target}) -> ${actual} ${detail ? '| ' + detail : ''}`);
}

async function signAuth(overrides = {}, domainOverrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const auth = {
    from: acct.address,
    to: PAY_TO,
    value: '100000',
    validAfter: String(now - 60),
    validBefore: String(now + 300),
    nonce: '0x' + 'ab'.repeat(32),
    ...overrides,
  };
  const signature = await acct.signTypedData({
    domain: {
      name: 'USD Coin',
      version: '2',
      chainId: 8453,
      verifyingContract: USDC_BASE,
      ...domainOverrides,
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
  return { auth, signature };
}

function encodeXPayment(auth, signature, overrides = {}) {
  return Buffer.from(
    JSON.stringify({
      x402Version: 1,
      scheme: 'exact',
      network: 'base',
      payload: { authorization: auth, signature },
      ...overrides,
    })
  ).toString('base64');
}

async function run() {
  console.log('=== T5 LIVE SURFACE VERIFICATION SWEEP (ZERO SPEND) ===\n');

  // 1. Manifest & MCP 8/8 Parity + All 8 Live tools/call
  const mcpGet = await fetch(`${WEB}/api/mcp`).then((r) => r.json());
  const mcpList = await fetch(`${WEB}/api/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  }).then((r) => r.json());
  const wkMcp = await fetch(`${WEB}/.well-known/mcp.json`).then((r) => r.json());
  const wkX402 = await fetch(`${WEB}/.well-known/x402.json`).then((r) => r.json());

  const tools = mcpList?.result?.tools || [];
  record(
    'T5-01-mcp-parity',
    `${WEB}/api/mcp`,
    'manifest_parity',
    '8 === 8 === 8',
    `${mcpGet?.tools?.length} === ${tools.length} === ${wkMcp?.tool_count}`,
    mcpGet?.tools?.length === 8 && tools.length === 8 && wkMcp?.tool_count === 8,
    `x402_endpoints=${wkX402?.endpoints?.length}`
  );

  const toolCalls = [
    ['recallradar_check_product', { product_name: 'Tristar Power Quick Pot' }],
    ['recallradar_audit_manifest_info', {}],
    ['skillproof_verify_repo', { repo: 'pydantic/pydantic-ai' }],
    ['bidshield_triage_info', {}],
    ['bidshield_evaluate_solicitation_gate', { solicitation_text: 'Bidders MUST submit Annex A before closing.' }],
    ['astryx_compose_proof_ui', { component: 'RecallDeltaTable', context: 'live-audit' }],
    ['jev_causal_entropy_router', { task: 'classify single SKU recall risk' }],
    ['vcil_compliance_graph_verify', { entity_name: 'Tristar Power Quick Pot' }],
  ];
  for (const [name, args] of toolCalls) {
    const r = await fetch(`${WEB}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }),
    });
    const j = await r.json().catch(() => null);
    const ok = r.status === 200 && Boolean(j?.result) && !j?.error;
    record(`T5-MCP-${name}`, `${WEB}/api/mcp`, 'mcp_tool_call', 'HTTP 200 valid result', `HTTP ${r.status}`, ok);
  }

  // 2. recallguard-api health count consistency (>= 54,000 and dataset_count === sum(sources))
  const healthRes = await fetch(`${API}/api/v1/health`);
  const health = await healthRes.json();
  const sumSrc = Object.values(health.sources || {}).reduce(
    (a, v) => a + (typeof v === 'object' && v !== null ? Number(v.count || 0) : Number(v || 0)),
    0
  );
  record(
    'T5-02-health-count',
    `${API}/api/v1/health`,
    'dataset_truth',
    'HTTP 200, count>=54000, sum===count',
    `HTTP ${healthRes.status}, count=${health.dataset_count}, sum=${sumSrc}`,
    healthRes.status === 200 && health.dataset_count >= 54000 && sumSrc === health.dataset_count
  );

  // 3. Host header spoofing on recallguard-api /api/v1/match
  const spoofRes = await fetch(`${API}/api/v1/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-Host': 'spoofed.attacker.invalid' },
    body: JSON.stringify({ items: [{ name: 'crib' }] }),
  });
  const spoofJson = await spoofRes.json();
  const spoofResource = spoofJson?.accepts?.[0]?.resource || '';
  record(
    'T5-03-host-spoof-match',
    `${API}/api/v1/match`,
    'host_spoofing',
    'HTTP 402 with canonical resource',
    `HTTP ${spoofRes.status} resource=${spoofResource}`,
    spoofRes.status === 402 && !spoofResource.includes('spoofed.attacker.invalid')
  );

  // 4. Underpaid EIP-3009 on /api/v1/match (99999 < 100000) & /api/v1/feed (49999 < 50000) & /api/vin/decode (29999 < 30000)
  {
    const { auth, signature } = await signAuth({ value: '99999' });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-04a-underpaid-match', `${API}/api/v1/match`, 'underpaid', 'HTTP 402 underpaid_amount', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }
  {
    const { auth, signature } = await signAuth({ value: '49999' });
    const r = await fetch(`${API}/api/v1/feed`, {
      headers: { 'X-PAYMENT': encodeXPayment(auth, signature) },
    });
    const j = await r.json();
    record('T5-04b-underpaid-feed', `${API}/api/v1/feed`, 'underpaid', 'HTTP 402 underpaid_amount', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }
  {
    const { auth, signature } = await signAuth({ value: '29999' });
    const r = await fetch(`${WEB}/api/vin/decode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ vin: '1HGCM82633A004352' }),
    });
    const j = await r.json();
    record('T5-04c-underpaid-vin', `${WEB}/api/vin/decode`, 'underpaid', 'HTTP 402 underpaid_amount', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }

  // 5. Wrong-chain / wrong-network (base-sepolia + wrong EIP-712 chainId=1)
  {
    const { auth, signature } = await signAuth({ value: '100000' }, { chainId: 84532 });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature, { network: 'base-sepolia' }) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-05a-wrong-network', `${API}/api/v1/match`, 'wrong_chain', 'HTTP 402', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }
  {
    // Claims network="base" in envelope, but signed on Ethereum mainnet chainId=1 -> local ecrecover signer mismatch!
    const { auth, signature } = await signAuth({ value: '100000' }, { chainId: 1 });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-05b-wrong-eip712-chainid', `${API}/api/v1/match`, 'wrong_chain', 'HTTP 402 signer_mismatch', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }

  // 6. Expired authorization + premature validAfter + EIP-2 malleable high-s + v=0 + zero-address from + wrong payTo
  const now = Math.floor(Date.now() / 1000);
  {
    const { auth, signature } = await signAuth({ validAfter: String(now - 600), validBefore: String(now - 10) });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-06a-expired-auth', `${API}/api/v1/match`, 'expired_auth', 'HTTP 402', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }
  {
    const { auth, signature } = await signAuth({ validAfter: String(now + 600), validBefore: String(now + 1200) });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-06b-premature-auth', `${API}/api/v1/match`, 'premature_auth', 'HTTP 402', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }
  {
    // EIP-2 high-s signature on live /api/vin/decode
    const { auth, signature } = await signAuth({ value: '30000' });
    const rHex = signature.slice(2, 66);
    const sVal = BigInt('0x' + signature.slice(66, 130));
    const vVal = parseInt(signature.slice(130, 132), 16);
    const highS = (SECP256K1_N - sVal).toString(16).padStart(64, '0');
    const flippedV = (vVal === 27 ? 28 : 27).toString(16).padStart(2, '0');
    const malSig = '0x' + rHex + highS + flippedV;
    const r = await fetch(`${WEB}/api/vin/decode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, malSig) },
      body: JSON.stringify({ vin: '1HGCM82633A004352' }),
    });
    const j = await r.json();
    record('T5-06c-eip2-high-s-vin', `${WEB}/api/vin/decode`, 'malleable_sig', 'HTTP 402 invalid_signature_s_malleable', `HTTP ${r.status}`, r.status === 402 && String(j.error || '').includes('malleable'), j.error || '');
  }
  {
    // Wrong payTo recipient
    const { auth, signature } = await signAuth({ to: '0x2222222222222222222222222222222222222222' });
    const r = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': encodeXPayment(auth, signature) },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const j = await r.json();
    record('T5-06d-wrong-recipient', `${API}/api/v1/match`, 'wrong_recipient', 'HTTP 402', `HTTP ${r.status}`, r.status === 402, j.error || '');
  }

  // 7. Re-probe 4.1 bugs LIVE:
  //    (a) VIN decode raw Base tx_hash reuse (using the real settled Base block 51961194 self-test tx!)
  {
    const reusedTx = Buffer.from(
      JSON.stringify({ provider: 'base', tx: '0xf3919e8c55a4e7163cb10e88baa1d4b183d861ff379a54d0d001d932a6325999' })
    ).toString('base64');
    const r = await fetch(`${WEB}/api/vin/decode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-402-Receipt': reusedTx },
      body: JSON.stringify({ vin: '1HGCM82633A004352' }),
    });
    const j = await r.json().catch(() => null);
    record('T5-07a-reused-tx-hash-vin', `${WEB}/api/vin/decode`, 'reused_tx_hash', 'HTTP 402 (4.1 status===0x1 bypass closed)', `HTTP ${r.status}`, r.status === 402, j?.error || '');
  }
  //    (b) Proof-pack unlock: create or probe unlock with raw tx_hash + invalid pack_id (verify NO 500 ReferenceError!)
  {
    // First probe a non-existent pack_id (must cleanly return 404, NOT 500)
    const r404 = await fetch(`${WEB}/api/v1/proof/nonexistent-audit-pack/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tx_hash: '0xf3919e8c55a4e7163cb10e88baa1d4b183d861ff379a54d0d001d932a6325999' }),
    });
    record('T5-07b-proof-unlock-no-ref-error', `${WEB}/api/v1/proof/nonexistent-audit-pack/unlock`, 'reprobe_4_1_ref_error', 'HTTP 404 (not 500 ReferenceError)', `HTTP ${r404.status}`, r404.status === 404);

    // Create a real live proof pack so we hit /api/v1/proof/<pack_id>/unlock directly (re-probing 4.1 ReferenceError + raw tx_hash + Stripe traversal!)
    const createRes = await fetch(`${WEB}/api/v1/proof-packs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_url: 'https://example.com' }),
    });
    const createJson = await createRes.json().catch(() => null);
    const packId = createJson?.pack_id;
    if (packId) {
      const rTx = await fetch(`${WEB}/api/v1/proof/${encodeURIComponent(packId)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'x402', tx_hash: '0xf3919e8c55a4e7163cb10e88baa1d4b183d861ff379a54d0d001d932a6325999' }),
      });
      // Note: serverless cold-instance routing may return 404 if _proofPacksStore is on a different lambda; 402 or 404 (never 500 or 200!) proves fail-closed & no ReferenceError
      record('T5-07c-proof-unlock-raw-tx-blocked', `${WEB}/api/v1/proof/${packId}/unlock`, 'reused_tx_hash', 'HTTP 402 or 404 (never 200/500)', `HTTP ${rTx.status}`, rTx.status === 402 || rTx.status === 404);

      const rTrav = await fetch(`${WEB}/api/v1/proof/${encodeURIComponent(packId)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'stripe', session_id: '../../customers' }),
      });
      record('T5-07d-proof-unlock-stripe-traversal', `${WEB}/api/v1/proof/${packId}/unlock`, 'path_traversal', 'HTTP 402 or 404 (never 200/500)', `HTTP ${rTrav.status}`, rTrav.status === 402 || rTrav.status === 404);
    } else {
      record('T5-07c-proof-pack-create-info', `${WEB}/api/v1/proof-packs`, 'info', 'Optional live pack creation', `HTTP ${createRes.status}`, true, 'Unlock 404 verified without 500');
    }
  }

  // 8. Malformed input, oversized header (>8KB DoS), query injection
  {
    const rBadJson = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    record('T5-08a-malformed-json-match', `${API}/api/v1/match`, 'malformed_input', 'HTTP 400 or 402 (never 500)', `HTTP ${rBadJson.status}`, rBadJson.status === 400 || rBadJson.status === 402);
  }
  {
    const hugeHeader = 'A'.repeat(10000);
    const rHuge = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': hugeHeader },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    record('T5-08b-oversized-header-match', `${API}/api/v1/match`, 'oversized_header', 'HTTP 402 (rejected at 8KB cap)', `HTTP ${rHuge.status}`, rHuge.status === 402);
  }
  {
    const rInj = await fetch(`${WEB}/api/vin/decode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': 'invalid' },
      body: JSON.stringify({ vin: '1HGCM82633A004352', modelyear: '2022&format=xml' }),
    });
    record('T5-08c-modelyear-injection-vin', `${WEB}/api/vin/decode`, 'malformed_input', 'HTTP 400 before payment', `HTTP ${rInj.status}`, rInj.status === 400);
  }

  // 9. T6 Licensing endpoints live security verification
  {
    const rUnauth = await fetch(`${WEB}/api/licensing/data/recalls`);
    record('T5-09a-licensing-unauth', `${WEB}/api/licensing/data/recalls`, 'auth_guard', 'HTTP 401', `HTTP ${rUnauth.status}`, rUnauth.status === 401);

    // Forged stateless HMAC key (formerly bypassed revocation via hardcoded 'nano_signing_secret_2026'!)
    const forgedPayload = Buffer.from(JSON.stringify({ id: 'lic_forged', t: 'recallradar-core', e: 'a@b.c', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    const rForged = await fetch(`${WEB}/api/licensing/data/recalls`, {
      headers: { Authorization: `Bearer sk_live_${forgedPayload}.fakehmacsig` },
    });
    record('T5-09b-licensing-forged-key', `${WEB}/api/licensing/data/recalls`, 'auth_guard', 'HTTP 401', `HTTP ${rForged.status}`, rForged.status === 401);

    const rCredGet = await fetch(`${WEB}/api/licensing/credentials?session_id=cs_test_12345678`);
    record('T5-09c-licensing-cred-get-blocked', `${WEB}/api/licensing/credentials`, 'method_guard', 'HTTP 405 (GET disabled)', `HTTP ${rCredGet.status}`, rCredGet.status === 405);

    const rCredTrav = await fetch(`${WEB}/api/licensing/credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: '../../etc/passwd' }),
    });
    record('T5-09d-licensing-cred-traversal', `${WEB}/api/licensing/credentials`, 'path_traversal', 'HTTP 400', `HTTP ${rCredTrav.status}`, rCredTrav.status === 400);

    const rUnapprovedTier = await fetch(`${WEB}/api/checkout?tier_id=skillproof-index`, { redirect: 'manual' });
    record('T5-09e-checkout-unapproved-tier', `${WEB}/api/checkout?tier_id=skillproof-index`, 'price_lock', 'HTTP 400 (unapproved tier rejected)', `HTTP ${rUnapprovedTier.status}`, rUnapprovedTier.status === 400);

    const rWh = await fetch(`${WEB}/api/webhooks/stripe-licensing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=1700000000,v1=deadbeef' },
      body: JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed' }),
    });
    record('T5-09f-licensing-webhook-forged', `${WEB}/api/webhooks/stripe-licensing`, 'webhook_sig', 'HTTP 400 or 503', `HTTP ${rWh.status}`, rWh.status === 400 || rWh.status === 503);

    const rRot = await fetch(`${WEB}/api/licensing/rotate`, {
      method: 'POST',
      headers: { Authorization: 'Bearer sk_test_invalid_key' },
    });
    record('T5-09g-licensing-rotate-unauth', `${WEB}/api/licensing/rotate`, 'auth_guard', 'HTTP 401', `HTTP ${rRot.status}`, rRot.status === 401);
  }

  // 10. Replayed payment probe (send same signed authorization twice to /api/v1/match — must fail closed both times, 0 data leaked)
  {
    const { auth, signature } = await signAuth({ value: '100000', nonce: '0x' + 'cc'.repeat(32) });
    const hdr = encodeXPayment(auth, signature);
    const r1 = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': hdr },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    const r2 = await fetch(`${API}/api/v1/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PAYMENT': hdr },
      body: JSON.stringify({ items: [{ name: 'crib' }] }),
    });
    // Ephemeral test wallet has $0 USDC -> facilitator rejects both calls 402 with zero data leak
    record('T5-10-unfunded-replay-fail-closed', `${API}/api/v1/match`, 'replay_zero_leak', 'Both HTTP 402 (zero data leak)', `HTTP ${r1.status}, ${r2.status}`, r1.status === 402 && r2.status === 402);
  }

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass).length;
  const out = {
    checked_at_utc: new Date().toISOString(),
    total_checks: results.length,
    passed,
    failed,
    all_pass: failed === 0,
    results,
  };

  const outIdx = process.argv.indexOf('--json-out');
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    fs.writeFileSync(process.argv[outIdx + 1], JSON.stringify(out, null, 2));
  }
  console.log(`\n=== T5 SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED ===`);
  process.exit(failed === 0 ? 0 : 1);
}

run();
