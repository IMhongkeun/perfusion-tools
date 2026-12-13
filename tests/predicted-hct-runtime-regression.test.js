const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.join(__dirname, '..');
const mainJsPath = path.join(repoRoot, 'main.js');
const mainJs = fs.readFileSync(mainJsPath, 'utf8');

function sliceBetween(start, end) {
  const startIndex = mainJs.indexOf(start);
  const endIndex = mainJs.indexOf(end, startIndex);
  assert(startIndex >= 0, `Missing start marker: ${start}`);
  assert(endIndex > startIndex, `Missing end marker: ${end}`);
  return mainJs.slice(startIndex, endIndex);
}

function createClassList() {
  const values = new Set();
  return {
    add: (...classes) => classes.forEach((name) => values.add(name)),
    remove: (...classes) => classes.forEach((name) => values.delete(name)),
    toggle: (name, force) => {
      const shouldAdd = force === undefined ? !values.has(name) : !!force;
      if (shouldAdd) values.add(name);
      else values.delete(name);
      return shouldAdd;
    },
    contains: (name) => values.has(name),
    toString: () => Array.from(values).join(' ')
  };
}

function createElement(id, value = '') {
  return {
    id,
    value: String(value),
    innerHTML: '',
    textContent: '',
    dataset: {},
    style: {},
    classList: createClassList(),
    setAttribute(name, value) { this[name] = String(value); },
    addEventListener() {},
    focus() {}
  };
}

const elementIds = [
  'hct_mode', 'hct-pre-mode', 'hct-onpump-mode', 'hct-left-label', 'hct-right-label', 'onpump-extra-results', 'hct-primary-results', 'hct-mode-help',
  'hct-pre-result-status', 'hct-onpump-result-status',
  'pttype', 'ebv_coef', 'wt_hct', 'pre_hct', 'prime', 'rbc_units', 'rbc_unit_vol', 'rbc_hct', 'rbc_replace_prime', 'hct-pre-prime-split',
  'current_hct', 'onpump_use_pre_hct', 'onpump_added_since_cpb', 'onpump_removed_since_cpb', 'onpump_balance-warning', 'onpump_fluids', 'onpump_rbc_units', 'onpump_rbc_unit_vol', 'onpump_rbc_hct', 'onpump_removed', 'onpump_match_rbc_hf', 'onpump_hf_total_note', 'onpump_reservoir_level',
  'hsvr-svg', 'hsvr-fluid-group', 'hsvr-slosh', 'hsvr-current-marker', 'hsvr-blood-stop-top', 'hsvr-blood-stop-mid', 'hsvr-blood-stop-bottom', 'hsvr-meniscus', 'hsvr-readout-main', 'hsvr-readout-sub',
  'reservoir_status_badge', 'reservoir_alert_message', 'reservoir_waterfall', 'reservoir_current_dot', 'reservoir_predicted_dot', 'reservoir_current_val', 'reservoir_row_fluid', 'reservoir_fluid_val', 'reservoir_row_rbc', 'reservoir_rbc_label', 'reservoir_rbc_val', 'reservoir_row_uf', 'reservoir_uf_val', 'reservoir_predicted_val', 'reservoir_delta_val', 'reservoir_spike_note',
  'ebv', 'total_vol', 'pred_hct', 'current_rbc_vol', 'added_rbc_vol', 'onpump_ebv', 'onpump_estimated_volume', 'onpump_ebv_auto', 'onpump_base_cpb_volume', 'onpump_estimated_auto', 'onpump_current_rbc_summary',
  'onpump_result_message', 'onpump_result_values', 'current_hct_result', 'pred_hct_result', 'hct_change', 'current_volume_result', 'final_volume_result',
  'wt_hct-range-warning', 'pre_hct-range-warning', 'current_hct-range-warning',
  'hsvr-caption', 'hsvr-upper-ticks', 'hsvr-tick-funnel', 'hsvr-tick-low',
  'target_hct', 'target-hct-message', 'target-hct-cards', 'target-dilution-card', 'target_rbc_only', 'target_rbc_only_secondary', 'target_rbc_neutral', 'target_rbc_neutral_secondary', 'target_hfuf_only', 'target_hfuf_only_secondary'
];

function loadRuntime() {
  const elements = Object.fromEntries(elementIds.map((id) => [id, createElement(id)]));
  elements.pttype.value = 'adult_m';
  elements.hct_mode.value = 'pre';
  elements.ebv_coef.value = '70';
  elements.prime.value = '1200';
  elements.rbc_units.value = '0';
  elements.rbc_unit_vol.value = '300';
  elements.rbc_hct.value = '60';
  elements.rbc_replace_prime.checked = false;
  elements.onpump_added_since_cpb.value = '500';
  elements.onpump_fluids.value = '0';
  elements.onpump_rbc_units.value = '0';
  elements.onpump_rbc_unit_vol.value = '300';
  elements.onpump_rbc_hct.value = '60';
  elements.onpump_removed.value = '0';
  elements.onpump_match_rbc_hf.checked = false;
  elements.target_hct.value = '35';

  const context = {
    console,
    document: { getElementById: (id) => elements[id] || null },
    Event: function Event() {},
    elements
  };
  vm.createContext(context);
  const hctCore = sliceBetween('const PATIENT_TYPE_COEFS = {', '// -----------------------------\n// Heparin management');
  const domHelpers = sliceBetween('// -----------------------------\n// DOM Helpers', '// -----------------------------\n// GDP Interaction');
  const hctInteraction = sliceBetween('// -----------------------------\n// Predicted Hct Interaction', '// -----------------------------\n// LBM Interaction');
  // Include the later Z-score validator in the same global VM context. The previous
  // isolated Hct slice missed the browser override caused by its duplicate name.
  const zScoreValidator = sliceBetween('function validateZScorePositiveNumber', 'function cmToMm');
  vm.runInContext(`${hctCore}\n${domHelpers}\n${hctInteraction}\n${zScoreValidator}\nthis.__exports = { calculatePreCpbHct, computePredictedHct, computeOnPumpHctAdjustment, computeTargetHctScenarios, syncPreBaselineToOnPump, reservoirVolumeToY, getReservoirProfile, restoreOnPumpSyncIfCleared, hctToBloodPalette, computeReservoirLevelPreview, updateHct, setHctMode, applyDefaultEbvCoef, elements };`, context);
  return context.__exports;
}

function runGlobalValidatorCollisionTests() {
  const topLevelFunctions = [...mainJs.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((match) => match[1]);
  const duplicateFunctions = topLevelFunctions.filter((name, index) => topLevelFunctions.indexOf(name) !== index);
  assert(!topLevelFunctions.includes('validatePositiveNumber'), 'generic validatePositiveNumber should not remain in the global scope');
  assert(topLevelFunctions.includes('validateHctPositiveNumber'), 'Predicted Hct should use a calculator-specific positive-number validator');
  assert(topLevelFunctions.includes('validateZScorePositiveNumber'), 'Z-score should use a distinct calculator-specific positive-number validator');
  assert(!duplicateFunctions.includes('validatePositiveNumber'), 'validatePositiveNumber must not have duplicate top-level declarations');
}

function nearlyEqual(actual, expected, tolerance = 1e-9) {
  assert(Number.isFinite(actual), `Expected finite value, got ${actual}`);
  assert(Math.abs(actual - expected) <= tolerance, `Expected ${expected}, got ${actual}`);
}

function referencePreCpb({ weightKg, ebvCoef, preHct, primeMl, rbcProductMl = 0, rbcProductHct = 60 }) {
  const patientBloodVolumeMl = weightKg * ebvCoef;
  const patientRedCellVolumeMl = patientBloodVolumeMl * (preHct / 100);
  const productRedCellVolumeMl = rbcProductMl * (rbcProductHct / 100);
  const finalRedCellVolumeMl = patientRedCellVolumeMl + productRedCellVolumeMl;
  const finalTotalVolumeMl = patientBloodVolumeMl + primeMl + rbcProductMl;
  return { patientBloodVolumeMl, patientRedCellVolumeMl, productRedCellVolumeMl, finalRedCellVolumeMl, finalTotalVolumeMl, predictedHct: finalRedCellVolumeMl / finalTotalVolumeMl * 100 };
}

function referenceOnPump({ baseCpbVolumeMl, netIoMl = 0, currentHct, crystalloidMl = 0, rbcProductMl = 0, rbcProductHct = 60, ufMl = 0 }) {
  const currentTotalVolumeMl = baseCpbVolumeMl + netIoMl;
  const currentRedCellVolumeMl = currentTotalVolumeMl * (currentHct / 100);
  const productRedCellVolumeMl = rbcProductMl * (rbcProductHct / 100);
  const finalRedCellVolumeMl = currentRedCellVolumeMl + productRedCellVolumeMl;
  const finalTotalVolumeMl = currentTotalVolumeMl + crystalloidMl + rbcProductMl - ufMl;
  return { currentTotalVolumeMl, currentRedCellVolumeMl, productRedCellVolumeMl, finalRedCellVolumeMl, finalTotalVolumeMl, predictedHct: finalRedCellVolumeMl / finalTotalVolumeMl * 100 };
}

function referenceTarget({ V, R, currentHct, targetHct, productHct = 60, unitMl = 300 }) {
  const T = targetHct / 100;
  const P = productHct / 100;
  const crystalloidToAdd = targetHct < currentHct ? R / T - V : null;
  const requiredRemovalMl = targetHct > currentHct ? V - R / T : null;
  const requiredRbcMl = targetHct > currentHct && productHct > targetHct ? (T * V - R) / (P - T) : null;
  return { crystalloidToAdd, requiredRemovalMl, requiredRbcMl, requiredUnits: requiredRbcMl == null ? null : requiredRbcMl / unitMl };
}

function assertNoInvalidTokens(exports) {
  for (const [id, element] of Object.entries(exports.elements)) {
    const text = `${element.innerHTML} ${element.textContent}`;
    assert(!text.includes('NaN'), `${id} displayed NaN`);
    assert(!text.includes('Infinity'), `${id} displayed Infinity`);
  }
}

function assertNoTargetOutputTokens(exports, forbiddenTokens = []) {
  ['target-hct-message', 'target-dilution-card', 'target-hct-cards', 'target_rbc_only', 'target_rbc_only_secondary', 'target_rbc_neutral', 'target_rbc_neutral_secondary', 'target_hfuf_only', 'target_hfuf_only_secondary'].forEach((id) => {
    const element = exports.elements[id];
    const text = `${element.innerHTML} ${element.textContent}`;
    assert(!text.includes('NaN'), `${id} displayed NaN`);
    assert(!text.includes('Infinity'), `${id} displayed Infinity`);
    forbiddenTokens.forEach((token) => assert(!text.includes(token), `${id} retained ${token}`));
  });
}

function assertTargetScenariosCleared(exports, messagePart, forbiddenTokens = []) {
  assert(exports.elements['target-hct-message'].textContent.includes(messagePart), exports.elements['target-hct-message'].textContent);
  assert(exports.elements['target-hct-cards'].classList.contains('hidden'), 'Target scenario cards should be hidden');
  assert(exports.elements['target-dilution-card'].classList.contains('hidden'), 'Target dilution card should be hidden');
  ['target_rbc_only', 'target_rbc_only_secondary', 'target_rbc_neutral', 'target_rbc_neutral_secondary', 'target_hfuf_only', 'target_hfuf_only_secondary'].forEach((id) => {
    assert.strictEqual(exports.elements[id].innerHTML, '', `${id} innerHTML should be cleared`);
    assert.strictEqual(exports.elements[id].textContent, '', `${id} textContent should be cleared`);
  });
  assertNoTargetOutputTokens(exports, forbiddenTokens);
}

function assertInvalidTargetResult(result, messagePart) {
  assert.strictEqual(result.invalidTargetHct, true);
  assert(result.message.includes(messagePart), result.message);
  ['dilution', 'rbcOnly', 'rbcNeutral', 'hfUfOnly', 'noAdjustment'].forEach((key) => assert.strictEqual(result[key], null, `${key} should be null`));
  const serialized = JSON.stringify(result);
  assert(!serialized.includes('NaN'), 'Invalid target result should not contain NaN');
  assert(!serialized.includes('Infinity'), 'Invalid target result should not contain Infinity');
}

function setValues(exports, values) {
  for (const [id, value] of Object.entries(values)) exports.elements[id].value = String(value);
}

function runNumericOracleTests(exports) {
  const case1 = referencePreCpb({ weightKg: 70, ebvCoef: 70, preHct: 40, primeMl: 1200 });
  const actual1 = exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 300, rbcUnitHct: 60 });
  nearlyEqual(actual1.ebvMl, case1.patientBloodVolumeMl);
  nearlyEqual(actual1.patientRbcMl, case1.patientRedCellVolumeMl);
  nearlyEqual(actual1.totalVolumeMl, 6100);
  nearlyEqual(actual1.resultHctPercent, 32.131147540983605);

  [
    { rbcVolumePerUnitMl: 0, rbcUnitHct: 0 },
    { rbcVolumePerUnitMl: NaN, rbcUnitHct: NaN },
    { rbcVolumePerUnitMl: -1, rbcUnitHct: 101 }
  ].forEach((productFields) => {
    const noRbc = exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, ...productFields });
    nearlyEqual(noRbc.transfusedRbcVolumeMl, 0);
    nearlyEqual(noRbc.transfusedRbcCellVolumeMl, 0);
    nearlyEqual(noRbc.finalRbcVolumeMl, case1.patientRedCellVolumeMl);
    nearlyEqual(noRbc.totalVolumeMl, case1.finalTotalVolumeMl);
    nearlyEqual(noRbc.resultHctPercent, case1.predictedHct);
    const serialized = JSON.stringify(noRbc);
    assert(!serialized.includes('NaN'), 'No-RBC result should not contain NaN');
    assert(!serialized.includes('Infinity'), 'No-RBC result should not contain Infinity');
  });

  const case2 = referencePreCpb({ weightKg: 70, ebvCoef: 70, preHct: 40, primeMl: 1200, rbcProductMl: 300, rbcProductHct: 60 });
  const actual2 = exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 1, rbcVolumePerUnitMl: 300, rbcUnitHct: 60 });
  nearlyEqual(actual2.transfusedRbcCellVolumeMl, case2.productRedCellVolumeMl);
  nearlyEqual(actual2.finalRbcVolumeMl, 2140);
  nearlyEqual(actual2.totalVolumeMl, 6400);
  nearlyEqual(actual2.resultHctPercent, 33.4375);

  const onPumpFixtures = [
    { name: 'crystalloid', args: { baseCpbVolumeMl: 6000, netIoMl: 500, currentHct: 30, crystalloidMl: 500 }, expectedHct: 27.857142857142858, finalTotal: 7000 },
    { name: 'rbc', args: { baseCpbVolumeMl: 6000, netIoMl: 500, currentHct: 30, rbcProductMl: 300, rbcProductHct: 60 }, expectedHct: 31.323529411764707, finalTotal: 6800 },
    { name: 'uf', args: { baseCpbVolumeMl: 6000, netIoMl: 500, currentHct: 30, ufMl: 500 }, expectedHct: 32.5, finalTotal: 6000 },
    { name: 'combined', args: { baseCpbVolumeMl: 6000, netIoMl: 500, currentHct: 30, crystalloidMl: 200, rbcProductMl: 300, rbcProductHct: 60, ufMl: 500 }, expectedHct: 32.76923076923077, finalTotal: 6500 }
  ];
  for (const fixture of onPumpFixtures) {
    const expected = referenceOnPump(fixture.args);
    const actual = exports.computeOnPumpHctAdjustment({ weightKg: 70, ebvCoefValue: 70, primeVolume: 1100, netIoChange: fixture.args.netIoMl, currentHct: fixture.args.currentHct, addedCrystalloid: fixture.args.crystalloidMl || 0, rbcUnits: (fixture.args.rbcProductMl || 0) / 300, rbcUnitVol: 300, rbcUnitHct: fixture.args.rbcProductHct || 60, ultrafiltrationRemoved: fixture.args.ufMl || 0 });
    nearlyEqual(actual.baseCpbVolume, 6000);
    nearlyEqual(actual.currentTotalVolume, expected.currentTotalVolumeMl);
    nearlyEqual(actual.currentRbcVolume, expected.currentRedCellVolumeMl);
    nearlyEqual(actual.addedRbcVolume, expected.productRedCellVolumeMl);
    nearlyEqual(actual.finalTotalVolume, fixture.finalTotal);
    nearlyEqual(actual.predictedHct, fixture.expectedHct);
  }

  const targetExpected = referenceTarget({ V: 6500, R: 1950, currentHct: 30, targetHct: 35, productHct: 60 });
  const targetActual = exports.computeTargetHctScenarios({ currentTotalVolume: 6500, currentRbcVolume: 1950, currentHct: 30, targetHct: 35, rbcVolPerUnit: 300, rbcProductHctPercent: 60 });
  nearlyEqual(targetActual.hfUfOnly.requiredRemovalMl, targetExpected.requiredRemovalMl);
  nearlyEqual(targetActual.rbcOnly.requiredRbcMl, targetExpected.requiredRbcMl);
  nearlyEqual(targetActual.rbcOnly.requiredUnits, targetExpected.requiredUnits);

  const noRbcTarget = exports.computeTargetHctScenarios({ currentTotalVolume: 6500, currentRbcVolume: 1950, currentHct: 30, targetHct: 25, rbcVolPerUnit: 300, rbcProductHctPercent: 60 });
  nearlyEqual(noRbcTarget.dilution.crystalloidToAdd, 1300);
  assert.strictEqual(noRbcTarget.rbcOnly, null);

  const targetAt100 = exports.computeTargetHctScenarios({ currentTotalVolume: 6500, currentRbcVolume: 1950, currentHct: 30, targetHct: 100, rbcVolPerUnit: 300, rbcProductHctPercent: 60 });
  assert.strictEqual(targetAt100.invalidTargetHct, undefined);
  assert(targetAt100.hfUfOnly, 'Target Hct 100 should remain a valid boundary target');
  nearlyEqual(targetAt100.hfUfOnly.requiredRemovalMl, 4550);
  nearlyEqual(targetAt100.hfUfOnly.expectedHct, 100);

  [
    { targetHct: 100.0001, message: 'no more than 100%' },
    { targetHct: 101, message: 'no more than 100%' },
    { targetHct: 0, message: 'Enter a target Hct' },
    { targetHct: -1, message: 'no more than 100%' },
    { targetHct: NaN, message: 'finite number' },
    { targetHct: Infinity, message: 'finite number' },
    { targetHct: -Infinity, message: 'finite number' },
    { targetHct: '35', message: 'finite number' },
    { targetHct: undefined, message: 'finite number' }
  ].forEach(({ targetHct, message }) => {
    assertInvalidTargetResult(exports.computeTargetHctScenarios({ currentTotalVolume: 6500, currentRbcVolume: 1950, currentHct: 30, targetHct, rbcVolPerUnit: 300, rbcProductHctPercent: 60 }), message);
  });

  const customProduct = exports.computeTargetHctScenarios({ currentTotalVolume: 5050, currentRbcVolume: 1262.5, currentHct: 25, targetHct: 27, rbcVolPerUnit: 250, rbcProductHctPercent: 50 });
  const customExpected = referenceTarget({ V: 5050, R: 1262.5, currentHct: 25, targetHct: 27, productHct: 50, unitMl: 250 });
  nearlyEqual(customProduct.rbcOnly.requiredRbcMl, customExpected.requiredRbcMl);
  nearlyEqual(customProduct.rbcOnly.requiredUnits, customExpected.requiredUnits);

}

function assertInvalidPre(exports, args, messagePart) {
  const result = exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 300, rbcUnitHct: 60, ...args });
  assert.strictEqual(result.resultHctPercent, null);
  assert(result.validationMessage.includes(messagePart), result.validationMessage);
}

function assertInvalidOnPump(exports, args, messagePart) {
  const result = exports.computeOnPumpHctAdjustment({ weightKg: 70, ebvCoefValue: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 0, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0, ...args });
  assert.strictEqual(result.predictedHct, null);
  assert(result.validationMessage.includes(messagePart), result.validationMessage);
}

function assertInvalidCoefficientResult(result) {
  assert.strictEqual(result.predictedHct, null);
  assert.strictEqual(result.ebv, null);
  assert.strictEqual(result.baseCpbVolume, null);
  assert.strictEqual(result.currentTotalVolume, null);
  assert.strictEqual(result.finalTotalVolume, null);
  assert(result.validationMessage.includes('EBV coefficient'), result.validationMessage);
  const serialized = JSON.stringify(result);
  assert(!serialized.includes('NaN'), 'Invalid coefficient result should not contain NaN');
  assert(!serialized.includes('Infinity'), 'Invalid coefficient result should not contain Infinity');
}

function runPreCpbEbvCoefficientContractTests(exports) {
  const patientTypes = [
    { patientType: 'adult_m', expectedCoef: 70 },
    { patientType: 'adult_f', expectedCoef: 65 },
    { patientType: 'child', expectedCoef: 75 },
    { patientType: 'infant', expectedCoef: 80 },
    { patientType: 'neonate', expectedCoef: 90 }
  ];
  patientTypes.forEach(({ patientType, expectedCoef }) => {
    const result = exports.calculatePreCpbHct({ patientType, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 0, rbcUnitHct: 0 });
    nearlyEqual(result.ebvMl, 70 * expectedCoef);
    nearlyEqual(result.patientRbcMl, 70 * expectedCoef * 0.4);
    nearlyEqual(result.transfusedRbcVolumeMl, 0);
    nearlyEqual(result.transfusedRbcCellVolumeMl, 0);
  });

  const explicit70 = exports.calculatePreCpbHct({ patientType: 'adult_f', ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 0, rbcUnitHct: 0 });
  nearlyEqual(explicit70.ebvMl, 4900);
  const explicit60 = exports.calculatePreCpbHct({ patientType: 'adult_m', ebvCoef: 60, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 0, rbcUnitHct: 0 });
  nearlyEqual(explicit60.ebvMl, 4200);
  assert(Math.abs(explicit60.resultHctPercent - explicit70.resultHctPercent) > 0.01, 'Custom Pre-CPB coefficient should not fall back to 70');
  [0, -1, NaN, Infinity, -Infinity, '70', null].forEach((ebvCoef) => {
    const result = exports.calculatePreCpbHct({ patientType: 'adult_m', ebvCoef, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 0, rbcUnitHct: 0 });
    assert.strictEqual(result.resultHctPercent, null);
    assert(result.validationMessage.includes('EBV coefficient'), result.validationMessage);
  });
}

function runOnPumpEbvCoefficientContractTests(exports) {
  const canonical = exports.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, ebvCoefValue: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(canonical.ebv, 4900);
  nearlyEqual(canonical.baseCpbVolume, 6000);
  nearlyEqual(canonical.currentTotalVolume, 6500);
  nearlyEqual(canonical.finalTotalVolume, 7000);
  nearlyEqual(canonical.predictedHct, 27.857142857142858);

  const customCoef = exports.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, ebvCoefValue: 60, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(customCoef.ebv, 4200);
  nearlyEqual(customCoef.baseCpbVolume, 5300);
  nearlyEqual(customCoef.currentTotalVolume, 5800);
  nearlyEqual(customCoef.finalTotalVolume, 6300);
  assert(Math.abs(customCoef.predictedHct - canonical.predictedHct) > 0.01, 'Custom coefficient should not silently fall back to 70');

  [0, -1, NaN, Infinity, -Infinity, '70', 'abc', null].forEach((ebvCoefValue) => assertInvalidCoefficientResult(exports.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, ebvCoefValue, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 })));

  const omittedAdultM = exports.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedAdultM.ebv, 4900);
  nearlyEqual(omittedAdultM.predictedHct, canonical.predictedHct);
  const omittedAdultF = exports.computeOnPumpHctAdjustment({ patientType: 'adult_f', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedAdultF.ebv, 4550);
  const omittedChild = exports.computeOnPumpHctAdjustment({ patientType: 'child', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedChild.ebv, 5250);
  const omittedInfant = exports.computeOnPumpHctAdjustment({ patientType: 'infant', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedInfant.ebv, 5600);
  const omittedNeonate = exports.computeOnPumpHctAdjustment({ patientType: 'neonate', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedNeonate.ebv, 6300);
  const omittedUnknown = exports.computeOnPumpHctAdjustment({ patientType: 'unknown', weightKg: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, addedCrystalloid: 500, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0 });
  nearlyEqual(omittedUnknown.ebv, 4900);
}


function runFreshInitializationTests(exports) {
  setValues(exports, {
    hct_mode: 'pre',
    pttype: 'adult_m',
    ebv_coef: '',
    wt_hct: 70,
    pre_hct: 40,
    prime: 1200,
    rbc_units: 0,
    rbc_unit_vol: '',
    rbc_hct: '',
    target_hct: ''
  });

  // Production initialization calls setHctMode(), which calls updateHct(). A blank
  // optional EBV coefficient must already use the selected patient type fallback.
  exports.setHctMode(exports.elements.hct_mode.value || 'pre');
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.total_vol.innerHTML, '6100');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  assert(!exports.elements['hct-mode-help'].textContent.includes('EBV coefficient'), 'Fresh initialization should not leave an EBV coefficient validation error');
  assertNoInvalidTokens(exports);

  // Regression for the old ordering: if a default is applied after setHctMode(), the
  // already-rendered result must not be a stale validation error.
  exports.applyDefaultEbvCoef(exports.elements.pttype.value);
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  assertNoInvalidTokens(exports);

  setValues(exports, { ebv_coef: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '—');
  assert(exports.elements['hct-mode-help'].textContent.includes('EBV coefficient'));
  assertNoInvalidTokens(exports);

  setValues(exports, { ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');

  setValues(exports, { pttype: 'child', ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '5250');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.6%');

  setValues(exports, { ebv_coef: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4200');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '31.1%');

  setValues(exports, { pttype: 'adult_f' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4200');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '31.1%');

  setValues(exports, {
    hct_mode: 'onpump',
    pttype: 'adult_m',
    wt_hct: 70,
    ebv_coef: '',
    prime: 1100,
    onpump_added_since_cpb: 500,
    current_hct: 30,
    onpump_fluids: 500,
    onpump_rbc_units: 0,
    onpump_rbc_unit_vol: 300,
    onpump_rbc_hct: 60,
    onpump_removed: 0,
    target_hct: 35
  });
  exports.setHctMode('onpump');
  assert.strictEqual(exports.elements.onpump_ebv.innerHTML, '4900 mL');
  assert.strictEqual(exports.elements.current_volume_result.innerHTML, '6,500 mL');
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '27.9%');
  assert(!exports.elements.onpump_result_message.textContent.includes('EBV coefficient'), 'On-pump fresh initialization should not leave an EBV coefficient validation error');
  assertNoInvalidTokens(exports);
}

function runBrowserCollisionAcceptanceTests(exports) {
  setValues(exports, {
    hct_mode: 'pre', pttype: 'adult_m', ebv_coef: 70, wt_hct: 70,
    pre_hct: 40, prime: 1200, rbc_units: 0, rbc_unit_vol: 300, rbc_hct: 60
  });
  exports.setHctMode('pre');
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.total_vol.innerHTML, '6100');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  assert.strictEqual(exports.elements['hct-mode-help'].textContent, '', 'No validation message once the Pre-CPB inputs are valid.');
  assert.notStrictEqual(exports.elements['hct-mode-help'].textContent, '70');

  setValues(exports, {
    hct_mode: 'onpump', pttype: 'adult_m', ebv_coef: 70,
    wt_hct: 70, prime: 1200, onpump_added_since_cpb: 0,
    current_hct: 25, onpump_fluids: 0, onpump_rbc_units: 0,
    onpump_rbc_unit_vol: 300, onpump_rbc_hct: 60, onpump_removed: 0,
    target_hct: ''
  });
  exports.setHctMode('onpump');
  assert.strictEqual(exports.elements.onpump_ebv.innerHTML, '4900 mL');
  assert.strictEqual(exports.elements.onpump_base_cpb_volume.innerHTML, '6100 mL');
  assert.strictEqual(exports.elements.onpump_estimated_volume.innerHTML, '6100 mL');
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '25.0%');
  assert(!exports.elements.onpump_result_message.textContent.includes('70'));
  assert(!exports.elements['hct-mode-help'].textContent.includes('70'));
}

function runBoundaryTests(exports) {
  for (const bad of [NaN, Infinity, -Infinity, '70', undefined]) assertInvalidPre(exports, { weightKg: bad }, 'Weight');
  assertInvalidPre(exports, { weightKg: -1 }, 'Weight');
  assertInvalidPre(exports, { weightKg: 0 }, 'Weight');
  assertInvalidPre(exports, { preCpbHct: -1 }, 'Pre-CPB Hct');
  assertInvalidPre(exports, { preCpbHct: 0 }, 'Pre-CPB Hct');
  nearlyEqual(exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 100, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 0, rbcVolumePerUnitMl: 300, rbcUnitHct: 60 }).resultHctPercent, 80.32786885245902);
  assertInvalidPre(exports, { preCpbHct: 101 }, 'Pre-CPB Hct');
  assertInvalidPre(exports, { rbcUnits: 1, rbcUnitHct: -1 }, 'RBC product Hct');
  assertInvalidPre(exports, { rbcUnits: 1, rbcUnitHct: 0 }, 'RBC product Hct');
  assertInvalidPre(exports, { rbcUnits: 1, rbcUnitHct: 101 }, 'RBC product Hct');
  assertInvalidPre(exports, { primeVolumeMl: -1 }, 'Prime volume');
  assertInvalidPre(exports, { rbcUnits: -1 }, 'RBC units');
  assertInvalidPre(exports, { rbcUnits: '1' }, 'RBC units');
  assertInvalidPre(exports, { rbcUnits: 1, rbcVolumePerUnitMl: 0 }, 'RBC unit volume');
  assertInvalidPre(exports, { rbcUnits: 1, rbcVolumePerUnitMl: -1 }, 'RBC unit volume');
  assertInvalidPre(exports, { rbcUnits: 1, rbcVolumePerUnitMl: NaN }, 'RBC unit volume');
  assertInvalidPre(exports, { rbcUnits: 1, rbcVolumePerUnitMl: Infinity }, 'RBC unit volume');
  assertInvalidPre(exports, { rbcUnits: 1, rbcUnitHct: NaN }, 'RBC product Hct');
  assertInvalidPre(exports, { rbcUnits: 1, rbcUnitHct: Infinity }, 'RBC product Hct');
  nearlyEqual(exports.calculatePreCpbHct({ ebvCoef: 70, weightKg: 70, preCpbHct: 40, primeVolumeMl: 1200, additionalCrystalloidMl: 0, ultrafiltrationRemovedMl: 0, rbcUnits: 1, rbcVolumePerUnitMl: 300, rbcUnitHct: 100 }).transfusedRbcCellVolumeMl, 300);

  for (const bad of [NaN, Infinity, -Infinity, '70', undefined]) assertInvalidOnPump(exports, { weightKg: bad }, 'Weight');
  assertInvalidOnPump(exports, { currentHct: -1 }, 'Current Hct');
  assertInvalidOnPump(exports, { currentHct: 0 }, 'Current Hct');
  assertInvalidOnPump(exports, { currentHct: 101 }, 'Current Hct');
  assertInvalidOnPump(exports, { rbcUnitHct: -1 }, 'RBC product Hct');
  assertInvalidOnPump(exports, { rbcUnitHct: 0 }, 'RBC product Hct');
  assertInvalidOnPump(exports, { rbcUnitHct: 101 }, 'RBC product Hct');
  assertInvalidOnPump(exports, { primeVolume: -1 }, 'Initial prime volume');
  assertInvalidOnPump(exports, { rbcUnits: -1 }, 'RBC units');
  assert(exports.computeOnPumpHctAdjustment({ weightKg: 70, ebvCoefValue: 70, primeVolume: 1100, netIoChange: 500, currentHct: 30, rbcUnitHct: 100 }).predictedHct !== null);
  assertInvalidOnPump(exports, { ultrafiltrationRemoved: 6500 }, 'Final volume must be greater than 0');
  assertInvalidOnPump(exports, { ultrafiltrationRemoved: 6501 }, 'Final volume must be greater than 0');
  assertInvalidOnPump(exports, { addedCrystalloid: Infinity }, 'Crystalloid/colloid addition');

  // Physical volume bound: RBC-free UF/HF removal cannot shrink final volume below total RBC volume (Hct > 100%).
  const reportedOverflow = exports.computeOnPumpHctAdjustment({
    patientType: 'adult_m',
    weightKg: 70,
    ebvCoefValue: 70,
    primeVolume: 1200,
    netIoChange: 0,
    currentHct: 24,
    ultrafiltrationRemoved: 5000
  });
  assert.strictEqual(reportedOverflow.predictedHct, null, 'Excessive HF removal must not output Hct > 100%');
  assert.strictEqual(reportedOverflow.hctChange, null);
  assert.strictEqual(reportedOverflow.invalidFinalVolume, true);
  assert(reportedOverflow.validationMessage.includes('total RBC volume') && reportedOverflow.validationMessage.includes('100%'));

  // Exact 100% boundary (final volume === total RBC volume) remains allowed; 1 mL more removal is blocked.
  const exactFullCells = exports.computeOnPumpHctAdjustment({
    patientType: 'adult_m',
    weightKg: 70,
    ebvCoefValue: 70,
    primeVolume: 1200,
    netIoChange: 0,
    currentHct: 24,
    ultrafiltrationRemoved: 4636
  });
  nearlyEqual(exactFullCells.predictedHct, 100);
  const oneMlPastFullCells = exports.computeOnPumpHctAdjustment({
    patientType: 'adult_m',
    weightKg: 70,
    ebvCoefValue: 70,
    primeVolume: 1200,
    netIoChange: 0,
    currentHct: 24,
    ultrafiltrationRemoved: 4637
  });
  assert.strictEqual(oneMlPastFullCells.predictedHct, null);
  assert.strictEqual(oneMlPastFullCells.invalidFinalVolume, true);

  // Pre-CPB helper must also block UF/HF removal that leaves final volume below total RBC volume.
  const preOverflow = exports.calculatePreCpbHct({
    patientType: 'adult_m',
    ebvCoef: 70,
    weightKg: 70,
    preCpbHct: 40,
    primeVolumeMl: 1200,
    ultrafiltrationRemovedMl: 4500
  });
  assert.strictEqual(preOverflow.resultHctPercent, null);
  assert.strictEqual(preOverflow.invalidFinalVolume, true);
  assert(preOverflow.validationMessage.includes('total RBC volume') && preOverflow.validationMessage.includes('100%'));
}

function runStateTransitionTests(exports) {
  setValues(exports, { hct_mode: 'pre', pttype: 'adult_m', wt_hct: 70, pre_hct: 40, prime: 1200, rbc_units: 0, rbc_unit_vol: '', rbc_hct: '', ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  assert.strictEqual(exports.elements.total_vol.innerHTML, '6100');
  setValues(exports, { ebv_coef: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '—');
  assert(exports.elements['hct-mode-help'].textContent.includes('EBV coefficient'));
  assertNoInvalidTokens(exports);
  setValues(exports, { ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4900');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  setValues(exports, { ebv_coef: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4200');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '31.1%');
  setValues(exports, { pttype: 'child', ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '5250');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.6%');
  setValues(exports, { pttype: 'adult_f', ebv_coef: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.ebv.innerHTML, '4200');
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '31.1%');
  setValues(exports, { pttype: 'adult_m', ebv_coef: '', rbc_units: 1, rbc_unit_vol: 300, rbc_hct: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '33.4%');
  assert.strictEqual(exports.elements.total_vol.innerHTML, '6400');
  setValues(exports, { rbc_hct: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '—');
  assert(exports.elements['hct-mode-help'].textContent.includes('RBC product Hct'));
  assertNoInvalidTokens(exports);
  setValues(exports, { rbc_units: 0, rbc_unit_vol: '', rbc_hct: '', ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');
  assert.strictEqual(exports.elements.total_vol.innerHTML, '6100');
  setValues(exports, { wt_hct: -1 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '—');
  assert.notStrictEqual(exports.elements.pred_hct.innerHTML, '0%');
  assert(exports.elements['hct-mode-help'].textContent.includes('Weight'));
  assertNoInvalidTokens(exports);
  setValues(exports, { wt_hct: 70 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');

  setValues(exports, { pre_hct: 101 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '—');
  assert(exports.elements['hct-mode-help'].textContent.includes('Pre-CPB Hct'));
  setValues(exports, { pre_hct: 40 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct.innerHTML, '32.1%');

  setValues(exports, { hct_mode: 'onpump', wt_hct: 70, ebv_coef: 70, prime: 1100, onpump_added_since_cpb: 500, current_hct: 30, onpump_fluids: 0, onpump_rbc_units: 0, onpump_rbc_unit_vol: 300, onpump_rbc_hct: 60, onpump_removed: 0, target_hct: 35 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');
  assert(!exports.elements['target-hct-cards'].classList.contains('hidden'), 'Target scenario cards should be visible for target 35');
  assert(exports.elements.target_rbc_only.innerHTML.replace(/<[^>]*>/g, '').includes('Add RBC 1,300 mL'));
  assert(exports.elements.target_rbc_only.innerHTML.includes('<span class="result-unit">1,300 mL</span>'),
    'Target volume and unit must remain a single mobile layout token.');
  assert(exports.elements.target_hfuf_only.innerHTML.replace(/<[^>]*>/g, '').includes('Remove HF/UF 929 mL'));
  setValues(exports, { ebv_coef: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '—');
  assert.strictEqual(exports.elements.current_volume_result.innerHTML, '—');
  assert.strictEqual(exports.elements.final_volume_result.innerHTML, '—');
  assert(exports.elements.onpump_result_message.textContent.includes('EBV coefficient'));
  assertTargetScenariosCleared(exports, 'EBV coefficient', ['1,300', '929', 'Add RBC', 'Remove HF/UF']);
  assertNoInvalidTokens(exports);
  setValues(exports, { ebv_coef: 70 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');
  assert(exports.elements.target_rbc_only.innerHTML.replace(/<[^>]*>/g, '').includes('Add RBC 1,300 mL'));
  setValues(exports, { ebv_coef: -1 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '—');
  assertTargetScenariosCleared(exports, 'EBV coefficient', ['1,300', '929', 'Add RBC', 'Remove HF/UF']);
  setValues(exports, { ebv_coef: 70 });
  exports.updateHct();
  setValues(exports, { ebv_coef: '' });
  exports.updateHct();
  assert.strictEqual(exports.elements.onpump_ebv.innerHTML, '4900 mL');
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');
  setValues(exports, { ebv_coef: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.onpump_ebv.innerHTML, '4200 mL');
  assert.strictEqual(exports.elements.onpump_base_cpb_volume.innerHTML, '5300 mL');
  assert.notStrictEqual(exports.elements.current_volume_result.innerHTML, '6,500 mL');
  setValues(exports, { ebv_coef: 70 });
  exports.updateHct();
  setValues(exports, { target_hct: 101 });
  exports.updateHct();
  assertTargetScenariosCleared(exports, 'no more than 100%', ['1,300', '929', 'Add RBC', 'Remove HF/UF']);
  setValues(exports, { target_hct: 35 });
  exports.updateHct();
  assert(!exports.elements['target-hct-cards'].classList.contains('hidden'), 'Target scenario cards should restore for target 35');
  assert(exports.elements.target_rbc_only.innerHTML.replace(/<[^>]*>/g, '').includes('Add RBC 1,300 mL'));
  setValues(exports, { onpump_removed: 6500 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '—');
  assert.strictEqual(exports.elements.final_volume_result.innerHTML, '—');
  assert(exports.elements.onpump_result_message.textContent.includes('Final volume'));
  assertTargetScenariosCleared(exports, 'final volume', ['1,300', '929', 'Add RBC', 'Remove HF/UF']);
  assertNoInvalidTokens(exports);
  setValues(exports, { onpump_removed: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');
  assert(!exports.elements['target-hct-cards'].classList.contains('hidden'), 'Target scenario cards should restore after final volume becomes valid');
  assert(exports.elements.target_rbc_only.innerHTML.replace(/<[^>]*>/g, '').includes('Add RBC 1,300 mL'));

  setValues(exports, { current_hct: 101 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '—');
  assert(exports.elements.onpump_result_message.textContent.includes('Current Hct'));
  setValues(exports, { current_hct: 30 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');

  setValues(exports, { onpump_rbc_hct: 0 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '—');
  assert(exports.elements.onpump_result_message.textContent.includes('RBC product Hct'));
  setValues(exports, { onpump_rbc_hct: 60 });
  exports.updateHct();
  assert.strictEqual(exports.elements.pred_hct_result.innerHTML, '30.0%');
}

function runMalformedDomInputTests() {
  const preFields = ['wt_hct', 'pre_hct', 'prime', 'rbc_units', 'ebv_coef', 'rbc_unit_vol', 'rbc_hct'];
  for (const id of preFields) {
    const runtime = loadRuntime();
    setValues(runtime, { hct_mode: 'pre', wt_hct: 70, pre_hct: 40, prime: 1200, rbc_units: 1 });
    runtime.updateHct();
    const input = runtime.elements[id];
    const previousValue = input.value;
    input.value = '';
    input.validity = { badInput: true };
    runtime.updateHct();
    assert.strictEqual(runtime.elements.pred_hct.innerHTML, '—', `${id}: native badInput must not become zero/default`);
    assert.strictEqual(runtime.elements['hct-pre-result-status'].textContent, 'Check inputs');
    assertNoInvalidTokens(runtime);
    input.value = previousValue;
    input.validity.badInput = false;
    runtime.updateHct();
    assert.strictEqual(runtime.elements['hct-pre-result-status'].textContent, 'Estimated result');
  }
  for (const id of ['wt_hct', 'ebv_coef', 'prime', 'current_hct',
    'onpump_fluids', 'onpump_rbc_units', 'onpump_rbc_unit_vol', 'onpump_rbc_hct', 'onpump_removed']) {
    const runtime = loadRuntime();
    setValues(runtime, { hct_mode: 'onpump', wt_hct: 70, prime: 1100, current_hct: 25, target_hct: 30 });
    runtime.updateHct();
    const input = runtime.elements[id];
    const previousValue = input.value;
    input.value = '';
    input.validity = { badInput: true };
    runtime.updateHct();
    assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '—', `${id}: native badInput must not become zero/default`);
    assert.strictEqual(runtime.elements['hct-onpump-result-status'].textContent, 'Check inputs');
    assert(runtime.elements['target-hct-cards'].classList.contains('hidden'));
    assertNoInvalidTokens(runtime);
    input.value = previousValue;
    input.validity.badInput = false;
    runtime.updateHct();
    assert.strictEqual(runtime.elements['hct-onpump-result-status'].textContent, 'Estimated result');
  }
  const runtime = loadRuntime();
  setValues(runtime, { hct_mode: 'onpump', wt_hct: 70, prime: 1100, current_hct: 25, target_hct: 30 });
  for (const id of ['onpump_added_since_cpb', 'onpump_removed_since_cpb']) {
    for (const [value, badInput] of [['-500', false], ['not-a-number', false], ['', true]]) {
      runtime.elements[id].value = value;
      runtime.elements[id].validity = { badInput };
      runtime.updateHct();
      assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '—', 'Negative or unreadable amounts must not be calculated as 0.');
      assert.strictEqual(runtime.elements['hct-onpump-result-status'].textContent, 'Check inputs');
      assert(runtime.elements['onpump_balance-warning'].textContent.includes('0 mL or more'));
      assert(runtime.elements['target-hct-cards'].classList.contains('hidden'));
    }
    runtime.elements[id].value = '';
    runtime.elements[id].validity = { badInput: false };
  }
  runtime.elements.onpump_removed_since_cpb.value = '500';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '5,500 mL');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '25.0%');
  assert.strictEqual(runtime.elements['onpump_balance-warning'].textContent, '');
  runtime.elements.onpump_added_since_cpb.value = '1500';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '7,000 mL', 'Added minus Removed is applied to the base volume.');
  runtime.elements.onpump_added_since_cpb.value = '';
  runtime.elements.onpump_removed_since_cpb.value = '';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '6,000 mL', 'Blank optional balance fields count as 0.');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '25.0%');
}

// Unreadable RBC prime entries must stop the On-pump result, not silently drop the RBC volume.
function runInvalidRbcPrimeBaselineTests() {
  const runtime = loadRuntime();
  setValues(runtime, { hct_mode: 'onpump', pttype: 'neonate', wt_hct: 3, ebv_coef: 85, prime: 200,
    rbc_units: 1, rbc_unit_vol: 300, current_hct: 30, onpump_added_since_cpb: '', onpump_fluids: 100,
    onpump_rbc_units: 0 });
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '755 mL');
  const valid = runtime.elements.pred_hct_result.innerHTML;
  assert.notStrictEqual(valid, '—');
  for (const [id, value, badInput] of [['rbc_units', '', true], ['rbc_units', '-1', false], ['rbc_unit_vol', '', false], ['rbc_unit_vol', '', true]]) {
    const input = runtime.elements[id];
    const previous = input.value;
    input.value = value;
    input.validity = { badInput };
    runtime.updateHct();
    assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '—', `${id}=${value || 'blank'} badInput=${badInput}`);
    assert.strictEqual(runtime.elements['hct-onpump-result-status'].textContent, 'Check inputs');
    assert.strictEqual(runtime.elements.onpump_result_message.textContent, 'Check RBC units and volume per unit in the shared setup.');
    input.value = previous;
    input.validity = { badInput: false };
  }
  runtime.elements.rbc_units.value = '';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '455 mL', 'No RBC prime leaves the crystalloid prime only.');
}

function runRbcAndRemovalWorkflowTests() {
  const runtime = loadRuntime();
  // Explicit test-product inputs are not changes to the shipped 300 mL / 60% defaults.
  setValues(runtime, { hct_mode: 'onpump', wt_hct: 70, ebv_coef: 70,
    prime: 1200, onpump_added_since_cpb: 0, current_hct: 25, onpump_fluids: 0,
    onpump_rbc_units: 1, onpump_rbc_unit_vol: 250, onpump_rbc_hct: 66,
    onpump_removed: 0, target_hct: 27 });
  runtime.updateHct();
  const expectedCells = 6100 * 0.25 + 250 * 0.66;
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '6,100 mL');
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '6,350 mL');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, `${(expectedCells / 6350 * 100).toFixed(1)}%`);
  const initialTargets = ['target_rbc_only', 'target_rbc_neutral', 'target_hfuf_only']
    .map(id => runtime.elements[id].innerHTML);
  runtime.elements.onpump_removed.value = '250';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '6,100 mL');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, `${(expectedCells / 6100 * 100).toFixed(1)}%`);
  assert.deepStrictEqual(['target_rbc_only', 'target_rbc_neutral', 'target_hfuf_only']
    .map(id => runtime.elements[id].innerHTML), initialTargets,
    'Target helper scenarios are alternatives from the current state, not additive to planned changes.');
  runtime.elements.onpump_removed_since_cpb.value = '500';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.current_volume_result.innerHTML, '5,600 mL');
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '5,600 mL');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, `${((5600 * 0.25 + 165) / 5600 * 100).toFixed(1)}%`);
  runtime.elements.onpump_removed.value = '5850';
  runtime.updateHct();
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, '—');
  assert(runtime.elements.onpump_result_message.textContent.includes('Final volume'));
  assert(runtime.elements['target-hct-cards'].classList.contains('hidden'));
  runtime.elements.onpump_removed.value = '250';
  runtime.updateHct();
  const beforeModeSwitch = runtime.elements.pred_hct_result.innerHTML;
  runtime.setHctMode('pre');
  runtime.setHctMode('onpump');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, beforeModeSwitch);
  assert.strictEqual(runtime.elements.onpump_removed_since_cpb.value, '500');
  assert.strictEqual(runtime.elements.onpump_removed.value, '250');
  runtime.elements.target_hct.value = '';
  runtime.elements.target_hct.validity = { badInput: true };
  runtime.updateHct();
  assert(runtime.elements['target-hct-cards'].classList.contains('hidden'));
  assert(runtime.elements['target-hct-message'].textContent.includes('finite'));
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, beforeModeSwitch,
    'An invalid alternative target must not invalidate an otherwise valid planned adjustment.');
  assertNoInvalidTokens(runtime);
}

function runRangeWarningTests() {
  const runtime = loadRuntime();
  const elements = runtime.elements;
  setValues(runtime, { wt_hct: 70, pre_hct: 40, prime: 1200 });
  runtime.setHctMode('pre');
  assert.strictEqual(elements['wt_hct-range-warning'].textContent, '', 'Typical adult weight must not warn.');
  assert.strictEqual(elements['pre_hct-range-warning'].textContent, '', 'Typical Hct must not warn.');

  setValues(runtime, { wt_hct: 500, pre_hct: 95 });
  runtime.updateHct();
  assert(elements['wt_hct-range-warning'].textContent.includes('expected range'), 'Weight 500 kg must warn.');
  assert(elements['pre_hct-range-warning'].textContent.includes('expected range'), 'Pre-CPB Hct 95% must warn.');
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result', 'Range warnings must not block the calculation.');
  assert.notStrictEqual(elements.pred_hct.innerHTML, '—');

  setValues(runtime, { wt_hct: 3, pre_hct: 0.33 });
  runtime.updateHct();
  assert.strictEqual(elements['wt_hct-range-warning'].textContent, '', 'Neonatal weight (3 kg) is within the expected range.');
  assert(elements['pre_hct-range-warning'].textContent.includes('percentage'), 'Hct entered as a fraction should get a percent hint.');

  setValues(runtime, { wt_hct: 70, current_hct: 75, prime: 1200, onpump_added_since_cpb: 0 });
  runtime.setHctMode('onpump');
  assert(elements['current_hct-range-warning'].textContent.includes('expected range'), 'On-pump Hct 75% must warn.');
  assert.strictEqual(elements['wt_hct-range-warning'].textContent, '');
}

function runParityTests() {
  assert.strictEqual(fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8'), fs.readFileSync(path.join(repoRoot, 'dist', 'main.js'), 'utf8'), 'main.js and dist/main.js must match');
  assert.strictEqual(fs.readFileSync(path.join(repoRoot, 'predicted-hct', 'index.html'), 'utf8'), fs.readFileSync(path.join(repoRoot, 'dist', 'predicted-hct', 'index.html'), 'utf8'), 'predicted-hct source and dist HTML must match');
}

function runResultStateDisplayTests() {
  const runtime = loadRuntime();
  const elements = runtime.elements;
  setValues(runtime, { wt_hct: '', pre_hct: '', prime: '', ebv_coef: '', current_hct: '' });
  runtime.setHctMode('pre');
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Input required');
  // A blank prime is a missing input, not 0 mL (AI usability review finding).
  assert(elements['hct-mode-help'].textContent.includes('Enter required fields: Weight, Pre-CPB Hct, Prime volume.'));
  for (const id of ['ebv', 'total_vol', 'pred_hct']) assert.strictEqual(elements[id].innerHTML, '—');

  setValues(runtime, { wt_hct: 70, pre_hct: 40, prime: '' });
  runtime.updateHct();
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Input required', 'Blank prime must not be calculated as 0 mL.');
  assert(elements['hct-mode-help'].textContent.includes('Enter required fields: Prime volume.'));
  assert.strictEqual(elements.pred_hct.innerHTML, '—', 'Blank prime must not show the undiluted pre-CPB Hct as a result.');

  setValues(runtime, { wt_hct: 70, pre_hct: 40, prime: 1200 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result');
  assert.strictEqual(elements.pred_hct.innerHTML, '32.1%');
  for (const id of ['wt_hct', 'pre_hct', 'prime']) {
    const value = elements[id].value;
    elements[id].value = '';
    runtime.updateHct();
    assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Input required');
    assert.strictEqual(elements.pred_hct.innerHTML, '—', 'Clearing required inputs removes stale results immediately.');
    elements[id].value = value;
    runtime.updateHct();
    assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result');
    assert.strictEqual(elements.pred_hct.innerHTML, '32.1%');
  }
  for (const invalid of [{ wt_hct: 0 }, { wt_hct: -1 }, { wt_hct: 70, pre_hct: 101 }, { pre_hct: 40, ebv_coef: 0 }]) {
    setValues(runtime, invalid);
    runtime.updateHct();
    assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Check inputs');
    assert.strictEqual(elements.pred_hct.innerHTML, '—');
  }
  setValues(runtime, { ebv_coef: '', rbc_units: 1, rbc_unit_vol: '' });
  runtime.updateHct();
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Input required');
  assert(elements['hct-mode-help'].textContent.includes('RBC unit volume'));
  assert.strictEqual(elements.pred_hct.innerHTML, '—');
  setValues(runtime, { rbc_units: 0, rbc_hct: '', prime: 0 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result', 'Unused Pre-CPB RBC fields remain optional.');
  assert.strictEqual(elements.pred_hct.innerHTML, '40.0%', 'Explicit zero prime remains valid.');
  setValues(runtime, { pre_hct: 0.001 });
  runtime.updateHct();
  assert.strictEqual(elements.pred_hct.innerHTML, '0.0%', 'A legitimate rounded zero is distinct from missing input.');
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result');

  runtime.setHctMode('onpump');
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Input required');
  assert(elements.onpump_result_message.textContent.includes('Enter required fields: Current Hct.'), elements.onpump_result_message.textContent);
  assert(elements.onpump_result_values.classList.contains('hidden'));
  // Unified single-screen layout keeps both Pre-CPB and On-pump sections visible simultaneously.
  assert(!elements['hct-primary-results'].classList.contains('hidden'));
  assert(!elements['hct-pre-mode'].classList.contains('hidden'));
  assert(!elements['hct-onpump-mode'].classList.contains('hidden'));
  assert(!elements['onpump-extra-results'].classList.contains('hidden'));
  for (const id of ['onpump_ebv_auto', 'onpump_base_cpb_volume', 'onpump_estimated_auto', 'onpump_current_rbc_summary', 'pred_hct_result']) {
    assert.strictEqual(elements[id].innerHTML, '—');
  }
  setValues(runtime, { wt_hct: 70, current_hct: 25, prime: 1200, onpump_added_since_cpb: 0, target_hct: 25 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Estimated result');
  assert.strictEqual(elements.pred_hct_result.innerHTML, '25.0%');
  assert.strictEqual(elements.hct_change.innerHTML, '(+0.0 pt)', 'Valid zero-change results must remain visible.');
  assert(!elements.onpump_result_values.classList.contains('hidden'));
  assert(elements['target-dilution-card'].innerHTML.includes('No adjustment needed'));

  for (const id of ['wt_hct', 'current_hct', 'onpump_rbc_unit_vol', 'onpump_rbc_hct']) {
    const value = elements[id].value;
    elements[id].value = '';
    runtime.updateHct();
    assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Input required');
    assert.strictEqual(elements.pred_hct_result.innerHTML, '—');
    assert.strictEqual(elements.hct_change.innerHTML, '');
    assert(elements.onpump_result_values.classList.contains('hidden'));
    assert(elements['target-dilution-card'].classList.contains('hidden'));
    assert.strictEqual(elements['target-dilution-card'].innerHTML, '');
    elements[id].value = value;
    runtime.updateHct();
    assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Estimated result');
    assert.strictEqual(elements.pred_hct_result.innerHTML, '25.0%');
  }
  setValues(runtime, { onpump_removed: 6100 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Check inputs');
  assert(elements.onpump_result_message.textContent.includes('Final volume must be greater than 0'));
  assert.strictEqual(elements.pred_hct_result.innerHTML, '—');
  setValues(runtime, { wt_hct: 70, ebv_coef: 70, prime: 1200, onpump_added_since_cpb: 0, current_hct: 24, onpump_removed: 5000 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Check inputs');
  assert(elements.onpump_result_message.textContent.includes('total RBC volume'));
  assert.strictEqual(elements.pred_hct_result.innerHTML, '—');
  assert.strictEqual(elements.final_volume_result.innerHTML, '—');
  assert(elements['target-hct-message'].textContent.includes('total RBC volume'));
  assert(elements['target-hct-cards'].classList.contains('hidden'));
  setValues(runtime, { onpump_removed: 0, current_hct: 25 });
  runtime.updateHct();
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Estimated result');
  runtime.setHctMode('pre');
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Estimated result');
  assert(!elements['hct-primary-results'].classList.contains('hidden'));
  setValues(runtime, { pre_hct: '' });
  runtime.updateHct();
  runtime.setHctMode('onpump');
  assert.strictEqual(elements['hct-onpump-result-status'].textContent, 'Estimated result');
  runtime.setHctMode('pre');
  assert.strictEqual(elements['hct-pre-result-status'].textContent, 'Input required');
  assert.strictEqual(elements.pred_hct.innerHTML, '—');
  assertNoInvalidTokens(runtime);

  const html = fs.readFileSync(path.join(repoRoot, 'predicted-hct/index.html'), 'utf8');
  for (const id of ['ebv', 'total_vol', 'pred_hct', 'onpump_ebv_auto', 'onpump_base_cpb_volume', 'onpump_estimated_auto', 'onpump_current_rbc_summary', 'current_hct_result', 'pred_hct_result', 'current_volume_result', 'final_volume_result']) {
    const content = html.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`))?.[1];
    assert.strictEqual(content, '—', `${id} must not flash a fabricated zero before JavaScript initializes.`);
  }
  for (const [id, value, descriptionId] of [
    ['rbc_unit_vol', 300, 'hct-pre-rbc-assumptions'], ['rbc_hct', 60, 'hct-pre-rbc-assumptions'],
    ['onpump_rbc_unit_vol', 300, 'hct-onpump-rbc-assumptions'], ['onpump_rbc_hct', 60, 'hct-onpump-rbc-assumptions']
  ]) {
    const tag = html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0];
    assert(tag.includes(`value="${value}"`), 'RBC product defaults must remain unchanged.');
    assert(tag.includes(`aria-describedby="${descriptionId}"`), 'Product assumptions should be associated with their inputs.');
    assert(html.match(new RegExp(`id="${descriptionId}"[^>]*>([^<]+)`))[1].includes('actual RBC product'));
  }
  const replaceTag = html.match(/<input[^>]*id="rbc_replace_prime"[^>]*>/)?.[0] || '';
  assert(replaceTag.includes('type="checkbox"') && !/\bchecked\b/.test(replaceTag), 'Pre-CPB crystalloid deduction starts unchecked (additive default).');
  const matchHfTag = html.match(/<input[^>]*id="onpump_match_rbc_hf"[^>]*>/)?.[0] || '';
  assert(matchHfTag.includes('type="checkbox"') && /\bchecked\b/.test(matchHfTag), 'On-pump RBC-matched HF starts checked by default.');
}

function runPrimeDeductionAndAutoHfTests() {
  const runtime = loadRuntime();
  // Pre-CPB: additive by default, crystalloid deduction when checked.
  setValues(runtime, { hct_mode: 'pre', pttype: 'adult_m', wt_hct: 70, ebv_coef: 70, pre_hct: 38, prime: 1200, rbc_units: 1, rbc_unit_vol: 300, rbc_hct: 60 });
  runtime.elements.rbc_replace_prime.checked = false;
  runtime.updateHct();
  assert.strictEqual(runtime.elements.total_vol.innerHTML, '6400');
  assert.strictEqual(runtime.elements.pred_hct.innerHTML, '31.9%');
  assert(runtime.elements['hct-pre-prime-split'].classList.contains('hidden'));

  runtime.elements.rbc_replace_prime.checked = true;
  runtime.updateHct();
  assert.strictEqual(runtime.elements.total_vol.innerHTML, '6100', 'Deducting RBC volume keeps total prime fixed at 1200 mL.');
  assert.strictEqual(runtime.elements.pred_hct.innerHTML, '33.5%');
  assert(!runtime.elements['hct-pre-prime-split'].classList.contains('hidden'));
  assert(runtime.elements['hct-pre-prime-split'].textContent.includes('900 mL crystalloid + 300 mL RBC = 1,200 mL'));

  // Edge case: RBC volume exceeds entered prime volume (pediatric low-prime circuit).
  setValues(runtime, { prime: 200, rbc_units: 1, rbc_unit_vol: 300, rbc_hct: 60 });
  runtime.updateHct();
  assert.strictEqual(runtime.elements.total_vol.innerHTML, '5200', 'Crystalloid floors at 0 mL; total prime becomes RBC volume (300 mL).');
  assert(runtime.elements['hct-pre-prime-split'].textContent.includes('exceeds entered prime'));

  // On-pump: RBC-matched auto-HF removes equal volume to stay volume-neutral.
  setValues(runtime, {
    hct_mode: 'onpump', wt_hct: 70, ebv_coef: 70, prime: 1200,
    onpump_added_since_cpb: 0, current_hct: 25, onpump_fluids: 0,
    onpump_rbc_units: 1, onpump_rbc_unit_vol: 250, onpump_rbc_hct: 66, onpump_removed: 0
  });
  runtime.elements.onpump_match_rbc_hf.checked = true;
  runtime.updateHct();
  const expectedCells = 6100 * 0.25 + 250 * 0.66;
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '6,100 mL', 'Volume-neutral RBC-matched HF preserves total volume.');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, `${(expectedCells / 6100 * 100).toFixed(1)}%`);
  assert(!runtime.elements.onpump_hf_total_note.classList.contains('hidden'));
  assert(runtime.elements.onpump_hf_total_note.textContent.includes('250 mL'));

  // Additional manual HF stacks on top of RBC-matched auto-HF.
  setValues(runtime, { onpump_removed: 200 });
  runtime.updateHct();
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '5,900 mL');
  assert.strictEqual(runtime.elements.pred_hct_result.innerHTML, `${(expectedCells / 5900 * 100).toFixed(1)}%`);
  assert(runtime.elements.onpump_hf_total_note.textContent.includes('450 mL') && runtime.elements.onpump_hf_total_note.textContent.includes('200 mL additional'));

  // Unchecking RBC-matched HF switches back to volume-adding RBC transfusion.
  runtime.elements.onpump_match_rbc_hf.checked = false;
  setValues(runtime, { onpump_removed: 0 });
  runtime.updateHct();
  assert.strictEqual(runtime.elements.final_volume_result.innerHTML, '6,350 mL');
  assert(runtime.elements.onpump_hf_total_note.classList.contains('hidden'));

  // Unified screen: On-pump reads patient and prime straight from the shared setup and exposes Use Pre-CPB Hct.
  const shared = loadRuntime();
  setValues(shared, { pttype: 'adult_f', wt_hct: 62, ebv_coef: 65, pre_hct: 36, prime: 1100, current_hct: 25 });
  shared.updateHct();
  assert.strictEqual(shared.elements.onpump_base_cpb_volume.innerHTML, '5130 mL');
  assert(!shared.elements.onpump_use_pre_hct.classList.contains('hidden'));
  assert(shared.elements.onpump_use_pre_hct.textContent.includes(shared.elements.pred_hct.innerHTML));
  setValues(shared, { wt_hct: 65 });
  shared.updateHct();
  assert.strictEqual(shared.elements.onpump_base_cpb_volume.innerHTML, '5325 mL', 'A weight change reaches On-pump immediately.');

  // Effective prime: additive prime includes RBC product volume; crystalloid replacement uses max(prime, rbcVol).
  const neo = loadRuntime();
  setValues(neo, { pttype: 'neonate', wt_hct: 3, ebv_coef: 90, pre_hct: 40, prime: 200, rbc_units: 1, rbc_unit_vol: 300, rbc_hct: 60, current_hct: 30 });
  neo.updateHct();
  assert.strictEqual(neo.elements.onpump_base_cpb_volume.innerHTML, '770 mL', 'Additive RBC prime: 270 + 200 + 300.');
  neo.elements.rbc_replace_prime.checked = true;
  neo.updateHct();
  assert.strictEqual(neo.elements.onpump_base_cpb_volume.innerHTML, '570 mL', 'Crystalloid replacement: 270 + max(200, 300).');

  // On-pump RBC product edits survive prime changes but not a new patient (weight or type change).
  ['wt_hct', 'pttype'].forEach((identityField) => {
    const nextPatient = loadRuntime();
    setValues(nextPatient, { rbc_hct: 60, onpump_rbc_hct: 70 });
    nextPatient.elements.onpump_rbc_hct.dataset.manualOverride = 'true';
    nextPatient.syncPreBaselineToOnPump('prime');
    assert.strictEqual(String(nextPatient.elements.onpump_rbc_hct.value), '70');
    nextPatient.syncPreBaselineToOnPump(identityField);
    assert.strictEqual(String(nextPatient.elements.onpump_rbc_hct.value), '60', `${identityField} change restores the Pre-CPB RBC Hct.`);
  });

  // Clearing a directly edited field resumes sync; a non-empty edit stays.
  const cleared = loadRuntime();
  setValues(cleared, { rbc_unit_vol: 280, onpump_rbc_unit_vol: 250 });
  cleared.elements.onpump_rbc_unit_vol.id = 'onpump_rbc_unit_vol';
  cleared.elements.onpump_rbc_unit_vol.dataset.manualOverride = 'true';
  assert.strictEqual(cleared.restoreOnPumpSyncIfCleared(cleared.elements.onpump_rbc_unit_vol), false);
  cleared.elements.onpump_rbc_unit_vol.value = '';
  assert.strictEqual(cleared.restoreOnPumpSyncIfCleared(cleared.elements.onpump_rbc_unit_vol), true);
  assert.strictEqual(String(cleared.elements.onpump_rbc_unit_vol.value), '280');

  // The reservoir sloshes when the drawn level or color changes, and not on unrelated recalculation.
  const slosh = loadRuntime();
  setValues(slosh, { wt_hct: 70, current_hct: 25, onpump_reservoir_level: 1000 });
  slosh.updateHct();
  assert(slosh.elements['hsvr-slosh'].classList.contains('is-sloshing'));
  slosh.elements['hsvr-slosh'].classList.remove('is-sloshing');
  slosh.updateHct();
  assert(!slosh.elements['hsvr-slosh'].classList.contains('is-sloshing'), 'No change, no slosh.');
  setValues(slosh, { onpump_fluids: 500 });
  slosh.updateHct();
  assert(slosh.elements['hsvr-slosh'].classList.contains('is-sloshing'));

  // Reservoir drawing follows weight: small scale up to 15 kg, adult scale above it or when blank.
  assert.strictEqual(runtime.getReservoirProfile(15).maxScaleMl, 1000);
  assert.strictEqual(runtime.getReservoirProfile(15.1).maxScaleMl, 4500);
  assert.strictEqual(runtime.getReservoirProfile(undefined).maxScaleMl, 4500);
  assert.strictEqual(runtime.reservoirVolumeToY(50, 1000), 258);
  assert.strictEqual(runtime.reservoirVolumeToY(125, 1000), 232);
  assert.strictEqual(runtime.reservoirVolumeToY(1000, 1000), 50);
  const small = loadRuntime();
  setValues(small, { wt_hct: 3, onpump_reservoir_level: 100 });
  small.updateHct();
  assert.strictEqual(small.elements['hsvr-svg']['data-state'], 'normal', '100 mL is not a low level on the small reservoir.');
  assert(small.elements['hsvr-upper-ticks'].innerHTML.includes('>1000</text>'));
  assert(!small.elements['hsvr-upper-ticks'].innerHTML.includes('>4500</text>'));
  assert(small.elements['hsvr-caption'].innerHTML.includes('1,000 mL'));
  setValues(small, { wt_hct: 70 });
  small.updateHct();
  assert.strictEqual(small.elements['hsvr-svg']['data-state'], 'low', '100 mL is a low level on the adult reservoir.');
  assert(small.elements['hsvr-upper-ticks'].innerHTML.includes('>4500</text>'));

  // Reservoir level preview: calibrated SVG scale, Hct blood palette, normal/low/depleted/over-capacity states.
  assert.strictEqual(runtime.reservoirVolumeToY(0), 282);
  assert.strictEqual(runtime.reservoirVolumeToY(200), 258);
  assert.strictEqual(runtime.reservoirVolumeToY(500), 232);
  assert.strictEqual(runtime.reservoirVolumeToY(1000), 209.25);
  assert.strictEqual(runtime.reservoirVolumeToY(4500), 50);
  const lowHctColor = runtime.hctToBloodPalette(15);
  const highHctColor = runtime.hctToBloodPalette(42);
  assert.notStrictEqual(lowHctColor.mid, highHctColor.mid, 'Blood shade darkens with higher Hct');

  const rv = loadRuntime();
  setValues(rv, {
    wt_hct: 70, ebv_coef: 70, prime: 1200, onpump_added_since_cpb: 0,
    current_hct: 25, onpump_fluids: 0, onpump_rbc_units: 1, onpump_rbc_unit_vol: 300, onpump_rbc_hct: 60, onpump_removed: 200, onpump_reservoir_level: ''
  });
  rv.elements.onpump_match_rbc_hf.checked = true;
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'empty', 'Blank reservoir level stays empty without affecting Hct.');
  assert(rv.elements.reservoir_waterfall.classList.contains('hidden'));

  // Normal level with volume-neutral RBC + 200 mL additional HF: 1000 -> 800 mL, temporary +300 mL spike note.
  setValues(rv, { onpump_reservoir_level: 1000 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'normal');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '800 mL');
  assert(!rv.elements.reservoir_spike_note.classList.contains('hidden'));
  assert(rv.elements.reservoir_spike_note.textContent.includes('300 mL'));

  // Unchecking RBC-matched HF adds +300 mL RBC - 200 mL UF = +100 mL (1000 -> 1100 mL).
  rv.elements.onpump_match_rbc_hf.checked = false;
  rv.updateHct();
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '1,100 mL');
  assert(rv.elements.reservoir_spike_note.classList.contains('hidden'));

  // Low-level caution zone (<= 200 mL), depleted (<= 0 mL), and over-capacity (> 4500 mL).
  rv.elements.onpump_match_rbc_hf.checked = true;
  setValues(rv, { onpump_rbc_units: 0, onpump_fluids: 0, onpump_removed: 100, onpump_reservoir_level: 250 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'low');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '150 mL');

  setValues(rv, { onpump_removed: 400, onpump_reservoir_level: 250 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'depleted');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '0 mL');

  setValues(rv, { onpump_removed: 0, onpump_fluids: 500, onpump_reservoir_level: 4300 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'over_capacity');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '4,800 mL');

  // Unrelated blank Hct input must NOT drop valid RBC volume to 0 in the reservoir preview.
  rv.elements.onpump_match_rbc_hf.checked = false;
  setValues(rv, {
    current_hct: '', onpump_fluids: 0, onpump_removed: 0,
    onpump_rbc_units: 1, onpump_rbc_unit_vol: 300, onpump_reservoir_level: 4300
  });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'over_capacity', 'Blank current Hct still reflects +300 mL RBC -> 4,600 mL over_capacity.');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '4,600 mL');
  setValues(rv, { current_hct: 24 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'over_capacity');
  assert.strictEqual(rv.elements.reservoir_predicted_val.innerHTML, '4,600 mL');

  // Invalid volume inputs (e.g., missing/non-positive RBC unit vol while RBC units > 0, or negative fluids) show invalid state instead of normal.
  setValues(rv, { onpump_rbc_units: 1, onpump_rbc_unit_vol: 0, onpump_reservoir_level: 1000 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'invalid');
  assert(rv.elements.reservoir_waterfall.classList.contains('hidden'));
  setValues(rv, { onpump_rbc_units: 0, onpump_rbc_unit_vol: 300, onpump_fluids: -100, onpump_reservoir_level: 1000 });
  rv.updateHct();
  assert.strictEqual(rv.elements['hsvr-svg']['data-state'], 'invalid');
}

function run() {
  runGlobalValidatorCollisionTests();
  const exports = loadRuntime();
  runNumericOracleTests(exports);
  runPreCpbEbvCoefficientContractTests(exports);
  runOnPumpEbvCoefficientContractTests(exports);
  runFreshInitializationTests(exports);
  runBrowserCollisionAcceptanceTests(exports);
  runBoundaryTests(exports);
  runStateTransitionTests(exports);
  runResultStateDisplayTests();
  runRangeWarningTests();
  runMalformedDomInputTests();
  runRbcAndRemovalWorkflowTests();
  runInvalidRbcPrimeBaselineTests();
  runPrimeDeductionAndAutoHfTests();
  runParityTests();
  console.log('All predicted Hct runtime regression tests passed.');
}

run();
