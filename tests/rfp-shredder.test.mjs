import test from 'node:test';
import assert from 'node:assert/strict';
import { shredRfpDocument } from '../lib/rfp-shredder.ts';

test('1. Deterministically shreds mandatory, rated, fatal traps, and negated exemptions into 19-col CSV', () => {
  const rfp = [
    'Section 3.1 Mandatory Security & Bonding',
    'M1. The Contractor shall hold a valid Facility Security Clearance (FSC) at the Secret level prior to bid closing.',
    'M2. The Bidder must provide a 100% performance bond upon contract award.',
    'R1. The Bidder should demonstrate 5 years of ISO 27001 delivery experience.',
    'Section 3.2 Waivers',
    'A mandatory site visit is not required for this solicitation.',
  ].join('\n');

  const res = shredRfpDocument({
    solicitation_id: 'PW-26-TEST',
    naics_code: '541512',
    solicitation_text: rfp,
  });

  assert.equal(res.summary.total_requirements_detected, 4);
  assert.equal(res.summary.mandatory_count, 2);
  assert.equal(res.summary.rated_count, 1);
  assert.equal(res.summary.negated_count, 1);
  assert.equal(res.summary.fatal_traps_count, 1);
  assert.equal(res.csv_columns.length, 19);
  assert.ok(res.spoken_summary.includes('fatal disqualifier'));

  const negatedRow = res.rows.find((r) => r.obligation_level === 'EXEMPT_OR_NEGATED');
  assert.ok(negatedRow);
  assert.equal(negatedRow.risk_flag, 'STANDARD');
  assert.equal(negatedRow.estimated_exposure_usd, 0);
});

test('2. Neutralizes Excel CSV formula injection and enforces sandbox clause truncation', () => {
  const lines = ['Section 1.0 Clauses'];
  for (let i = 1; i <= 20; i++) {
    lines.push(`=CMD|'/C calc'!A0 The Contractor shall deliver milestone report #${i} within 10 business days.`);
  }
  const res = shredRfpDocument({
    solicitation_id: 'TRUNC-TEST',
    solicitation_text: lines.join('\n'),
    max_clauses: 15,
  });
  assert.equal(res.summary.total_requirements_detected, 20);
  assert.equal(res.summary.returned_rows, 15);
  assert.equal(res.summary.truncated_for_sandbox, true);
  // Formula injection must be neutralized with leading single quote inside CSV
  assert.ok(!res.csv_content.includes(',=CMD'));
  assert.ok(res.csv_content.includes("'=CMD"));
});
