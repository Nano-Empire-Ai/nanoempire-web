import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripHazardClause,
  isAccessoryRecord,
  shouldVetoNameMatch,
} from '../lib/recall-guard-veto.ts';

test('1. stripHazardClause removes trailing Due to / Because of hazard text while preserving product identity', () => {
  const title =
    'Arbor Scientific Recalls Digital Calipers Due to Risk of Serious Injury or Death from Battery Ingestion; Violate Mandatory Standard for Consumer Products with Button Cell Batteries';
  const stripped = stripHazardClause(title).trim();
  assert.equal(stripped, 'Arbor Scientific Recalls Digital Calipers');
  assert.equal(
    stripHazardClause('Widget X Recalled Because of Lithium Battery Fire Risk for Consumers').trim(),
    'Widget X Recalled'
  );
});

test('2. CPSC 27138 style title (Arbor Scientific Digital Calipers with button-cell hazard clause) is NOT vetoed', () => {
  const title =
    'Arbor Scientific Recalls Digital Calipers Due to Risk of Serious Injury or Death from Battery Ingestion; Violate Mandatory Standard for Consumer Products with Button Cell Batteries';
  assert.equal(isAccessoryRecord(title), false);
  const res = shouldVetoNameMatch('Arbor Scientific Digital Calipers', title, stripHazardClause(title));
  assert.equal(res.veto, false);
  assert.equal(res.reason, null);
});

test('3. CPSC 27149 style title (OuMuaMua with button-cell hazard clause) is NOT vetoed', () => {
  const title =
    'OuMuaMua Recalls Remote Control Toys Due to Risk of Serious Injury or Death from Battery Ingestion; Violate Mandatory Standard for Consumer Products with Button Cell Batteries';
  assert.equal(isAccessoryRecord(title), false);
  const res = shouldVetoNameMatch('OuMuaMua', title, stripHazardClause(title));
  assert.equal(res.veto, false);
  assert.equal(res.reason, null);
});

test('4. CPSC 27090 style title (lighted portfolio) is NOT vetoed, while true aftermarket battery replacement IS vetoed', () => {
  const cpsc27090 =
    'Hultafors Group North America Recalls Lighted Portfolios, Angle Locators, Calipers and Calculators Due to Risk of Serious Injury or Death from Battery Ingestion; Violate Mandatory Standard for Consumer Products with Button Cell Batteries';
  assert.equal(isAccessoryRecord(cpsc27090), false);
  assert.equal(
    shouldVetoNameMatch('Custom Leather Craft lighted portfolio', cpsc27090, stripHazardClause(cpsc27090)).veto,
    false
  );

  // Guardrail: true aftermarket accessory recall must still be vetoed for a host-product query
  const aftermarket = 'FirstPower 4000mAh Battery Replacement for Dyson V6 Series Vacuums';
  assert.equal(isAccessoryRecord(aftermarket), true);
  assert.equal(shouldVetoNameMatch('Dyson vacuum', aftermarket).veto, true);
});
