import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractModelTokens,
  isAccessoryRecord,
  queryNamesAccessory,
  shouldVetoNameMatch,
  isHazardMismatched,
} from '../lib/recall-guard-veto.ts';

test('1. extractModelTokens captures alphanumeric models and excludes units/specs/years', () => {
  const models = extractModelTokens('FirstPower 21.6V 4000mAh 86Wh 2.5A 2024 2pk V6 SV04 WH-1000XM5 KSM150PS 12oz 60g');
  assert.deepEqual([...models].sort(), ['KSM150PS', 'SV04', 'V6', 'WH-1000XM5']);
});

test('2. Model-token veto rejects Dyson V15 against Dyson V6 battery recall', () => {
  const res = shouldVetoNameMatch(
    'Dyson V15 vacuum',
    'FirstPower 4000mAh V6 Battery Replacement for Dyson V6 Series Vacuums'
  );
  assert.equal(res.veto, true);
  assert.ok(res.reason.startsWith('MODEL_TOKEN_VETO:'));
});

test('3. Matching model + accessory query (Dyson V6 battery replacement) is NOT vetoed', () => {
  const res = shouldVetoNameMatch(
    'Dyson V6 battery replacement',
    'FirstPower 4000mAh V6 Battery Replacement for Dyson V6 Series Vacuums'
  );
  assert.equal(res.veto, false);
  assert.equal(res.reason, null);
});

test('4. Accessory/compatibility demotion vetoes aftermarket accessory for non-accessory host query even without disjoint models', () => {
  assert.equal(isAccessoryRecord('Aftermarket replacement battery for KitchenAid mixer'), true);
  assert.equal(queryNamesAccessory('KitchenAid stand mixer'), false);
  const res = shouldVetoNameMatch(
    'KitchenAid stand mixer',
    'Aftermarket replacement battery for KitchenAid stand mixer'
  );
  assert.equal(res.veto, true);
  assert.equal(res.reason, 'ACCESSORY_HOST_VETO');
});

test('5. Host product recalled for internal battery fire is NOT demoted (isAccessoryRecord runs on title only, never hazard)', () => {
  const title = 'Arizer Solo III Portable Vaporizers Recalled Due to Fire and Burn Hazards';
  assert.equal(isAccessoryRecord(title), false);
  const res = shouldVetoNameMatch('Arizer Solo III', title);
  assert.equal(res.veto, false);
});

test('6. Core true positives (Snuga Swing & Rock n Play) are NOT vetoed', () => {
  assert.equal(
    shouldVetoNameMatch('Fisher-Price Snuga Swing', 'Fisher-Price Recalls More than 2 Million Snuga Infant Swings Due to Suffocation Hazard').veto,
    false
  );
  assert.equal(
    shouldVetoNameMatch("Fisher-Price Rock 'n Play", "Fisher-Price Reannounces Recall of 4.7 Million Rock 'n Play Sleepers").veto,
    false
  );
});

test('7. P1 isHazardMismatched suppresses Arizer Solo III pajama text without falsely quarantining FDA food or real sleepwear recalls', () => {
  // Upstream error: sleepwear hazard on lithium-battery vaporizer
  assert.equal(isHazardMismatched({
    title: 'Arizer Solo III Portable Vaporizers Recalled Due to Fire and Burn Hazards',
    hazard: "The pajama sets violate the mandatory safety standards for children's sleepwear, posing a risk of serious injury or death to children from burns.",
    injuries: 'The firm has received four reports of the battery exploding or igniting.',
    product_description: 'This recall involves the Arizer Solo III, a portable electronic vaporizer powered by an internal lithium-ion battery.',
  }), true);

  // Valid FDA food recall: chocolate -> Salmonella must NEVER be suppressed
  assert.equal(isHazardMismatched({
    title: 'Dark Chocolate Bars Recalled',
    hazard: 'Potential to be contaminated with Salmonella',
    product_description: 'Dark chocolate bars',
  }), false);

  // Valid children's sleepwear recall must NEVER be suppressed
  assert.equal(isHazardMismatched({
    title: "Children's Cotton Pajama Sets Recalled Due to Burn Hazard",
    hazard: "The pajama sets violate the mandatory safety standards for children's sleepwear.",
    product_description: "Two-piece children's sleepwear pajama sets",
  }), false);
});
