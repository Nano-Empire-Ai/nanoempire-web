import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DUAL_BYLAW_BANNER_COPY,
  evaluateChecker,
  evaluateQ9,
  shouldShowQ9bAboveGrade,
  shouldShowQ9bCoachHouse,
} from '../lib/ottawa-suite-checker.ts';

const HAPPY_BASE = {
  dwelling: 'detached',
  units: 'one',
  servicing: 'municipal',
  ceiling: 'high',
  egress: 'door',
  entrance: 'yes',
  fire: 'planned',
  parking: 'driveway',
  heritage: 'none',
};

const PAGE_SRC = fs.readFileSync(
  path.join(process.cwd(), 'app', 'ottawa-secondary-suite-checker', 'page.tsx'),
  'utf8'
);

test('1. Basement, any size -> PASS-screen with no % question shown and City FAQ cited', () => {
  const answers = { ...HAPPY_BASE, sizeLocation: 'basement' };
  assert.equal(shouldShowQ9bAboveGrade(answers), false);
  assert.equal(shouldShowQ9bCoachHouse(answers), false);
  const q9 = evaluateQ9(answers);
  assert.equal(q9.verdict, 'PASS');
  assert.equal(q9.displayVerdict, 'PASS-screen');
  assert.match(q9.note, /No maximum size for basement secondary units/i);
  assert.match(q9.citation.source, /FAQ/i);
  assert.ok(q9.citation.rule && q9.citation.dateChecked);
});

test('2. Above-grade, 35% (<=40%) -> PASS-screen with 40% rule cited', () => {
  const answers = { ...HAPPY_BASE, sizeLocation: 'above_grade', sizeAboveGradePct: 'lte40' };
  assert.equal(shouldShowQ9bAboveGrade(answers), true);
  const q9 = evaluateQ9(answers);
  assert.equal(q9.verdict, 'PASS');
  assert.equal(q9.displayVerdict, 'PASS-screen');
  assert.match(q9.citation.rule, /40%/);
});

test('3. Above-grade, 45% (>40%) -> FLAG with rule cited + next step', () => {
  const answers = { ...HAPPY_BASE, sizeLocation: 'above_grade', sizeAboveGradePct: 'gt40' };
  const q9 = evaluateQ9(answers);
  assert.equal(q9.verdict, 'FLAG');
  assert.equal(q9.displayVerdict, 'FLAG');
  assert.match(q9.citation.rule, /40%/);
  assert.ok(q9.nextStep && q9.nextStep.length > 10);
});

test('4. Above-grade, don\'t know -> UNKNOWN + measure next step (never renders as PASS)', () => {
  const answers = { ...HAPPY_BASE, sizeLocation: 'above_grade', sizeAboveGradePct: 'unknown' };
  const q9 = evaluateQ9(answers);
  assert.equal(q9.verdict, 'UNKNOWN');
  assert.equal(q9.displayVerdict, 'UNKNOWN');
  assert.notEqual(q9.displayVerdict, 'PASS-screen');
  assert.match(q9.nextStep ?? '', /measure gross floor area of both units/i);
  const ev = evaluateChecker(answers);
  assert.ok(ev.flags.some((f) => f.id === 'size'));
});

test('5. Coach house -> FLAG/UNKNOWN with Area D 0.4 ha / footprint note, never auto-PASS in v2', () => {
  for (const sub of ['have_dims', 'unknown', '']) {
    const answers = { ...HAPPY_BASE, sizeLocation: 'coach_house', ...(sub ? { sizeCoachHouse: sub } : {}) };
    assert.equal(shouldShowQ9bCoachHouse(answers), true);
    const q9 = evaluateQ9(answers);
    assert.ok(q9.verdict === 'FLAG' || q9.verdict === 'UNKNOWN');
    assert.notEqual(q9.verdict, 'PASS');
    assert.match(q9.note, /0\.4 ha/i);
    assert.match(q9.note, /footprint/i);
    assert.ok(q9.nextStep && q9.nextStep.length > 10);
  }
});

test('6. Dual by-law banner verbatim copy rendered before Q1 and repeated on receipt', () => {
  assert.match(DUAL_BYLAW_BANNER_COPY, /Zoning By-law 2026-50 was enacted March 11, 2026/);
  assert.match(DUAL_BYLAW_BANNER_COPY, /a PASS means "passes this screen," not legal approval/);
  const occurrences = (PAGE_SRC.match(/DUAL_BYLAW_BANNER_COPY/g) || []).length;
  // 1 import + 2 renders (top before Q1 + inside receipt)
  assert.ok(occurrences >= 3, `Expected import + 2 renders of DUAL_BYLAW_BANNER_COPY, found ${occurrences}`);
  const topBannerIdx = PAGE_SRC.indexOf('Dual By-law Regime Notice:');
  const q1Idx = PAGE_SRC.indexOf('BASE_QUESTIONS_BEFORE_Q9.map');
  const receiptIdx = PAGE_SRC.indexOf('Receipt {receipt}');
  const secondBannerIdx = PAGE_SRC.indexOf('Dual By-law Regime Notice:', receiptIdx);
  assert.ok(topBannerIdx > 0 && topBannerIdx < q1Idx, 'Banner must appear before Q1');
  assert.ok(secondBannerIdx > receiptIdx, 'Banner must repeat inside Receipt');
});

test('7. Every receipt line cites rule + source + dateChecked (including private-services cross-check)', () => {
  const ev = evaluateChecker({ ...HAPPY_BASE, servicing: 'septic', sizeLocation: 'basement' });
  assert.ok(ev.servicingCrossCheck, 'Private-services cross-check must appear when septic selected');
  assert.match(ev.servicingCrossCheck.note, /one additional unit \/ two units total/i);
  for (const line of ev.lines) {
    assert.ok(line.citation.rule && line.citation.rule.length > 5, `Missing rule on ${line.id}`);
    assert.ok(line.citation.source && line.citation.source.length > 5, `Missing source on ${line.id}`);
    assert.match(line.citation.dateChecked, /^\d{4}-\d{2}-\d{2}$/, `Missing ISO date on ${line.id}`);
  }
});

test('8. Marketing constraint: zero "four units" copy anywhere on page', () => {
  assert.equal(/\bfour\s+units\b|\b4\s+units\b/i.test(PAGE_SRC), false, 'Found forbidden "four units" marketing copy');
});

test('9. Regression: complete 10-question run renders PASS-screen receipt & $299 report still labelled proposed', () => {
  const ev = evaluateChecker({ ...HAPPY_BASE, sizeLocation: 'basement' });
  assert.equal(ev.done, true);
  assert.equal(ev.flags.length, 0);
  assert.match(ev.overall, /PASS-screen/i);
  assert.match(ev.overall, /not legal approval/i);
  assert.match(PAGE_SRC, /Proposed price: \$299 CAD, proposed and not locked/);
});
