import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDeliverable } from '../lib/deliverable-gate.ts';

test('1. Compliant deliverable meeting all spec clauses and budget ceiling returns PASS with deterministic pins', () => {
  const res = evaluateDeliverable({
    spec_clauses: [
      'Deliver OpenAPI 3.1 JSON specification',
      'Include automated pytest regression suite',
    ],
    deliverable_text: 'Completed OpenAPI 3.1 JSON specification and automated pytest regression suite (42/42 passing).',
    policy_checks: { block_pii: true, block_secrets: true, max_budget_usd: 500, quoted_amount_usd: 450 },
  });
  assert.equal(res.verdict, 'PASS');
  assert.equal(res.pass, true);
  assert.deepEqual(res.reasons, []);
  assert.ok(typeof res.spoken_summary === 'string' && res.spoken_summary.startsWith('Passed.') && res.spoken_summary.length <= 160);
  assert.equal(res.clauses_satisfied, 2);
  assert.equal(res.policy_violations.length, 0);
  assert.equal(res.content_pins.spec_sha256.length, 64);
  assert.equal(res.content_pins.deliverable_sha256.length, 64);
  assert.equal(res.content_pins.verdict_sha256.length, 64);
});

test('2. Missing mandatory clause triggers FAIL_DISPUTED with exact missing_clauses', () => {
  const res = evaluateDeliverable({
    spec_clauses: [
      'Deliver OpenAPI 3.1 JSON specification',
      'Attach signed Canadian security clearance attestation',
    ],
    deliverable_text: 'Completed OpenAPI 3.1 JSON specification.',
  });
  assert.equal(res.verdict, 'FAIL_DISPUTED');
  assert.equal(res.pass, false);
  assert.ok(!res.spoken_summary.includes('0 policy violations'));
  assert.ok(res.spoken_summary.includes('1 required clause missing'));
  assert.ok(res.reasons.some((r) => r.includes('MISSING_CLAUSE') && r.includes('SPEC-02')));
  assert.equal(res.clauses_missing, 1);
  assert.ok(res.missing_clauses[0].includes('SPEC-02'));
});

test('3. Secret leak triggers FATAL SECRET_LEAK violation and FAIL_DISPUTED', () => {
  const syntheticToken = ['sk', 'live', '51AbCdEfGhIjKlMnOpQrStUvWx'].join('_');
  const res = evaluateDeliverable({
    spec_clauses: ['Provide deployment summary'],
    deliverable_text: `Deployment summary complete. Token: ${syntheticToken}`,
    policy_checks: { block_secrets: true },
  });
  assert.equal(res.verdict, 'FAIL_DISPUTED');
  assert.equal(res.pass, false);
  assert.ok(res.reasons.some((r) => r.includes('SECRET_LEAK')));
  assert.ok(res.policy_violations.some((v) => v.code === 'SECRET_LEAK'));
});

test('4. PII leak when block_pii=true triggers FATAL PII_LEAK', () => {
  const res = evaluateDeliverable({
    spec_clauses: ['Provide anonymized candidate summary'],
    deliverable_text: 'Anonymized candidate summary for john.doe@example.com phone 613-555-0199.',
    policy_checks: { block_pii: true },
  });
  assert.equal(res.verdict, 'FAIL_DISPUTED');
  assert.equal(res.pass, false);
  assert.ok(res.spoken_summary.includes('PII leak'));
  assert.ok(res.reasons.some((r) => r.includes('PII_LEAK')));
  assert.ok(res.policy_violations.some((v) => v.code === 'PII_LEAK'));
});

test('5. Exceeding max_budget_usd triggers FATAL BUDGET_CEILING_EXCEEDED', () => {
  const res = evaluateDeliverable({
    spec_clauses: ['Deliver compliance audit'],
    deliverable_text: 'Delivered compliance audit report.',
    policy_checks: { max_budget_usd: 500, quoted_amount_usd: 650 },
  });
  assert.equal(res.verdict, 'FAIL_DISPUTED');
  assert.equal(res.pass, false);
  assert.ok(res.reasons.some((r) => r.includes('BUDGET_CEILING_EXCEEDED')));
  assert.ok(res.policy_violations.some((v) => v.code === 'BUDGET_CEILING_EXCEEDED'));
});

test('6. Content pinning is deterministic and changes if deliverable text is tampered', () => {
  const base = evaluateDeliverable({
    spec_clauses: ['Deliver CSV export'],
    deliverable_text: 'Delivered CSV export with 100 rows.',
  });
  const tampered = evaluateDeliverable({
    spec_clauses: ['Deliver CSV export'],
    deliverable_text: 'Delivered CSV export with 10 rows.',
  });
  assert.equal(base.content_pins.spec_sha256, tampered.content_pins.spec_sha256);
  assert.notEqual(base.content_pins.deliverable_sha256, tampered.content_pins.deliverable_sha256);
});

test('7. escrow_id binds verdict_sha256 to prevent cross-escrow receipt replay', () => {
  const e1 = evaluateDeliverable({
    spec_clauses: ['Deliver CSV export'],
    deliverable_text: 'Delivered CSV export with 100 rows.',
    escrow_id: 'esc-101',
  });
  const e2 = evaluateDeliverable({
    spec_clauses: ['Deliver CSV export'],
    deliverable_text: 'Delivered CSV export with 100 rows.',
    escrow_id: 'esc-102',
  });
  assert.equal(e1.escrow_id, 'esc-101');
  assert.notEqual(e1.content_pins.verdict_sha256, e2.content_pins.verdict_sha256);
});
