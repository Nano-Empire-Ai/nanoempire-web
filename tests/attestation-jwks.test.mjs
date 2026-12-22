import test from 'node:test';
import assert from 'node:assert/strict';
import { signAttestation, signCompactJws, verifyCompactJws } from '../lib/attestation.ts';

test('1. Compact EdDSA JWS signs and verifies offline cleanly with exact claims', () => {
  const signed = signCompactJws({
    iss: 'https://www.nanoempireai.com',
    pass: true,
    verdict: 'PASS',
    verdict_sha256: 'abc123',
  });
  assert.equal(signed.alg, 'EdDSA');
  assert.equal(signed.jws.split('.').length, 3);
  const check = verifyCompactJws(signed.jws, signed.public_key_hex);
  assert.equal(check.valid, true);
  assert.equal(check.header?.alg, 'EdDSA');
  assert.equal(check.header?.typ, 'avp+jwt');
  assert.equal(check.payload?.pass, true);
  assert.equal(check.payload?.verdict, 'PASS');
});

test('2. Tampered EdDSA JWS payload fails offline verification immediately', () => {
  const signed = signCompactJws({ pass: false, verdict: 'FAIL_DISPUTED' });
  const [h, , s] = signed.jws.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ pass: true, verdict: 'PASS' })).toString('base64url');
  const forged = `${h}.${forgedPayload}.${s}`;
  const check = verifyCompactJws(forged, signed.public_key_hex);
  assert.equal(check.valid, false);
});

test('3. signAttestation returns Ed25519 metadata including kid and 64-byte signature', () => {
  const att = signAttestation(Buffer.from('{"verdict":"PASS"}', 'utf8'));
  assert.equal(att.algorithm, 'Ed25519');
  assert.equal(att.public_key_hex.length, 64);
  assert.equal(att.signature_hex.length, 128);
  assert.ok(att.kid.length > 8);
});
