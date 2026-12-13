'use strict';

// Institution defaults: protocol values a hospital can save in this browser (never patient values).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function sliceBetween(start, end) {
  const startIndex = mainJs.indexOf(start);
  const endIndex = mainJs.indexOf(end, startIndex);
  assert(startIndex >= 0 && endIndex > startIndex, `Unable to extract ${start}`);
  return mainJs.slice(startIndex, endIndex);
}

function createStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    raw: (key) => data.get(key)
  };
}

function createElement(id, extra = {}) {
  return { id, value: '', defaultValue: '', textContent: '', dataset: {}, ...extra };
}

function loadModule({ storage = null, elements = {} } = {}) {
  const context = {
    window: storage ? { localStorage: storage } : {},
    document: { getElementById: (id) => elements[id] || null },
    console
  };
  vm.createContext(context);
  const domHelpers = sliceBetween('// -----------------------------\n// DOM Helpers', 'function hasGdpCalculatorDom');
  const hctHelpers = sliceBetween('// Shows a saved coefficient in the patient-type options', 'function getHctInstitutionDefaultsConfig');
  vm.runInContext(`${domHelpers}\n${hctHelpers}\nthis.api = { INSTITUTION_DEFAULTS_STORAGE_KEY, INSTITUTION_DEFAULT_FIELDS, EBV_COEF_DEFAULT_KEYS,
    sanitizeInstitutionDefaultValue, readInstitutionDefaults, saveInstitutionDefaults, clearInstitutionDefaults, getInstitutionDefault,
    formatInstitutionDefault, formatInstitutionDefaultsSavedDate, updateEbvPatientTypeLabels, syncEbvCoefWithInstitutionDefault,
    applyHctInstitutionDefaults, applyHctSiteDefaults, readHctInstitutionDefaultInputs };`, context);
  return context.api;
}

// Only protocol keys exist; no patient value (height, weight, Hb, Hct, BSA) can be stored.
{
  const { INSTITUTION_DEFAULT_FIELDS } = loadModule();
  assert.deepStrictEqual(Object.keys(INSTITUTION_DEFAULT_FIELDS), [
    'primeVolumeMl', 'rbcUnitVolumeMl', 'rbcUnitHctPercent',
    'ebvCoefAdultMale', 'ebvCoefAdultFemale', 'ebvCoefChild', 'ebvCoefInfant', 'ebvCoefNeonate',
    'targetDo2i', 'gdpBsaMethod', 'heparinDoseUnitsPerKg', 'protamineRatio', 'circuitPrimeHeparinUnits', 'protamineBasis'
  ]);
  for (const key of Object.keys(INSTITUTION_DEFAULT_FIELDS)) {
    assert(!/height|weight|^hb|hemoglobin|preHct|currentHct|bsaValue/i.test(key), `${key} must not be a patient value`);
  }
}

// Save, read back, merge, clear.
{
  const storage = createStorage();
  const api = loadModule({ storage });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.readInstitutionDefaults())), { values: {}, savedAt: null });

  const saved = api.saveInstitutionDefaults({ primeVolumeMl: '1100', rbcUnitVolumeMl: 280, rbcUnitHctPercent: 55 });
  assert.strictEqual(saved.ok, true);
  const stored = JSON.parse(storage.raw(api.INSTITUTION_DEFAULTS_STORAGE_KEY));
  assert.strictEqual(stored.version, 1);
  assert.deepStrictEqual(stored.values, { primeVolumeMl: 1100, rbcUnitVolumeMl: 280, rbcUnitHctPercent: 55 });
  assert(/^\d{4}-\d{2}-\d{2}T/.test(stored.savedAt));

  assert.strictEqual(api.saveInstitutionDefaults({ heparinDoseUnitsPerKg: 350 }).ok, true);
  assert.strictEqual(api.getInstitutionDefault('primeVolumeMl'), 1100, 'A later save merges with earlier keys.');
  assert.strictEqual(api.getInstitutionDefault('heparinDoseUnitsPerKg'), 350);

  // Unknown keys (including patient values) are ignored, never written.
  assert.strictEqual(api.saveInstitutionDefaults({ weightKg: 72, heightCm: 170, preHct: 33 }).ok, true);
  assert(!/weightKg|heightCm|preHct/.test(storage.raw(api.INSTITUTION_DEFAULTS_STORAGE_KEY)), 'Patient values are never stored.');

  // Out-of-range values: nothing is written, the offending keys are reported.
  const before = storage.raw(api.INSTITUTION_DEFAULTS_STORAGE_KEY);
  const rejected = api.saveInstitutionDefaults({ primeVolumeMl: 5000, rbcUnitHctPercent: 50 });
  assert.strictEqual(rejected.ok, false);
  assert.deepStrictEqual(Array.from(rejected.invalidKeys), ['primeVolumeMl']);
  assert.strictEqual(storage.raw(api.INSTITUTION_DEFAULTS_STORAGE_KEY), before, 'A rejected save changes nothing.');

  assert.strictEqual(api.clearInstitutionDefaults(['primeVolumeMl', 'rbcUnitVolumeMl', 'rbcUnitHctPercent']), true);
  assert.deepStrictEqual(Object.keys(api.readInstitutionDefaults().values), ['heparinDoseUnitsPerKg']);
  api.clearInstitutionDefaults(['heparinDoseUnitsPerKg']);
  assert.strictEqual(storage.raw(api.INSTITUTION_DEFAULTS_STORAGE_KEY), undefined, 'Clearing the last key removes the entry.');
}

// Value rules: ranges and fixed options; tampered or old-version entries are ignored.
{
  const storage = createStorage();
  const api = loadModule({ storage });
  const ok = (key, value, expected) => assert.strictEqual(api.sanitizeInstitutionDefaultValue(key, value), expected, `${key}=${value}`);
  ok('rbcUnitVolumeMl', 100, 100); ok('rbcUnitVolumeMl', 500, 500); ok('rbcUnitVolumeMl', 99, undefined); ok('rbcUnitVolumeMl', '', undefined);
  ok('primeVolumeMl', 0, 0); ok('protamineRatio', '0.85', 0.85); ok('protamineRatio', 3, undefined);
  ok('heparinDoseUnitsPerKg', '400', 400); ok('heparinDoseUnitsPerKg', 320, undefined);
  ok('gdpBsaMethod', 'DuBois', 'DuBois'); ok('gdpBsaMethod', 'Gehan', undefined);
  ok('targetDo2i', 'abc', undefined);
  ok('circuitPrimeHeparinUnits', '5000', 5000); ok('circuitPrimeHeparinUnits', 0, 0); ok('circuitPrimeHeparinUnits', 25000, undefined);
  ok('protamineBasis', 'initial', 'initial'); ok('protamineBasis', 'custom', 'custom'); ok('protamineBasis', 'measured', undefined);

  storage.setItem(api.INSTITUTION_DEFAULTS_STORAGE_KEY, JSON.stringify({ version: 1, savedAt: 'x', values: { rbcUnitVolumeMl: 9999, targetDo2i: 320, weightKg: 70 } }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.readInstitutionDefaults().values)), { targetDo2i: 320 }, 'Invalid and unknown stored values are dropped on read.');
  storage.setItem(api.INSTITUTION_DEFAULTS_STORAGE_KEY, JSON.stringify({ version: 2, values: { targetDo2i: 320 } }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.readInstitutionDefaults().values)), {}, 'Unknown schema versions are ignored.');
  storage.setItem(api.INSTITUTION_DEFAULTS_STORAGE_KEY, '{broken');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.readInstitutionDefaults().values)), {});
  assert.strictEqual(api.formatInstitutionDefault('protamineRatio', 1), 'Protamine ratio 1.0 mg / 100 U');
  assert.strictEqual(api.formatInstitutionDefault('rbcUnitHctPercent', 55), 'RBC product Hct 55%');
  assert.strictEqual(api.formatInstitutionDefault('protamineBasis', 'initial'), 'Protamine calculation basis: Initial systemic UFH bolus');
  assert.strictEqual(api.formatInstitutionDefaultsSavedDate('nonsense'), '');
}

// Blocked storage: reads fall back to site defaults and saves report the problem instead of throwing.
{
  const throwingStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const api = loadModule({ storage: throwingStorage });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.readInstitutionDefaults().values)), {});
  const result = api.saveInstitutionDefaults({ targetDo2i: 300 });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.storageUnavailable, true);
  assert.strictEqual(api.clearInstitutionDefaults(['targetDo2i']), false, 'A failed clear reports failure.');
  const noStorage = loadModule();
  assert.strictEqual(noStorage.saveInstitutionDefaults({ targetDo2i: 300 }).storageUnavailable, true);
}

// Predicted Hct: saved values fill the inputs, the EBV coefficient follows the patient type,
// a typed coefficient is never overwritten, and reset returns to the markup defaults.
{
  const storage = createStorage();
  const option = (value, text) => ({ value, textContent: text, dataset: {} });
  const select = (id, value) => createElement(id, { value, options: [option('adult_m', 'Adult — Male (70 mL/kg)'), option('adult_f', 'Adult — Female (65 mL/kg)')] });
  const elements = {
    hct_mode: createElement('hct_mode', { value: 'pre' }),
    prime: createElement('prime', { value: '1200', defaultValue: '1200' }),
    onpump_prime: createElement('onpump_prime'),
    rbc_unit_vol: createElement('rbc_unit_vol', { value: '300', defaultValue: '300' }),
    onpump_rbc_unit_vol: createElement('onpump_rbc_unit_vol', { value: '300', defaultValue: '300' }),
    rbc_hct: createElement('rbc_hct', { value: '60', defaultValue: '60' }),
    onpump_rbc_hct: createElement('onpump_rbc_hct', { value: '60', defaultValue: '60' }),
    ebv_coef: createElement('ebv_coef'),
    onpump_ebv_coef: createElement('onpump_ebv_coef'),
    pttype: select('pttype', 'adult_m'),
    onpump_pttype: select('onpump_pttype', 'adult_m'),
    wt_hct: createElement('wt_hct', { value: '72' }),
    pre_hct: createElement('pre_hct', { value: '33' })
  };
  const api = loadModule({ storage, elements });

  elements.prime.value = '1100'; elements.rbc_unit_vol.value = '280'; elements.rbc_hct.value = '55'; elements.ebv_coef.value = '68';
  const collected = api.readHctInstitutionDefaultInputs();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(collected.values)), { primeVolumeMl: 1100, rbcUnitVolumeMl: 280, rbcUnitHctPercent: 55, ebvCoefAdultMale: 68 },
    'Only protocol inputs are collected; weight and pre-CPB Hct are not.');
  assert.strictEqual(api.saveInstitutionDefaults(collected.values).ok, true);

  elements.prime.value = '1200'; elements.rbc_unit_vol.value = '300'; elements.rbc_hct.value = '60'; elements.ebv_coef.value = '';
  api.applyHctInstitutionDefaults();
  assert.deepStrictEqual([elements.prime.value, elements.onpump_prime.value, elements.rbc_unit_vol.value, elements.onpump_rbc_hct.value, elements.ebv_coef.value],
    ['1100', '1100', '280', '55', '68']);
  assert.strictEqual(elements.pttype.options[0].textContent, 'Adult — Male (68 mL/kg, your default)');
  assert.strictEqual(elements.pttype.options[1].textContent, 'Adult — Female (65 mL/kg)');

  elements.pttype.value = 'adult_f';
  api.syncEbvCoefWithInstitutionDefault('pttype', 'ebv_coef');
  assert.strictEqual(elements.ebv_coef.value, '', 'An auto-filled coefficient is cleared for a type with no saved value.');
  elements.pttype.value = 'adult_m';
  api.syncEbvCoefWithInstitutionDefault('pttype', 'ebv_coef');
  assert.strictEqual(elements.ebv_coef.value, '68');

  elements.ebv_coef.value = '72';
  delete elements.ebv_coef.dataset.institutionDefault; // what typing into the field does
  elements.pttype.value = 'adult_f';
  api.syncEbvCoefWithInstitutionDefault('pttype', 'ebv_coef');
  assert.strictEqual(elements.ebv_coef.value, '72', 'A typed coefficient is never overwritten.');

  elements.onpump_ebv_coef.value = '68'; elements.onpump_ebv_coef.dataset.institutionDefault = 'true';
  api.applyHctSiteDefaults();
  assert.deepStrictEqual([elements.prime.value, elements.onpump_prime.value, elements.rbc_unit_vol.value, elements.rbc_hct.value], ['1200', '', '300', '60']);
  assert.strictEqual(elements.onpump_ebv_coef.value, '', 'Auto-filled coefficients are cleared on reset.');
  assert.strictEqual(elements.ebv_coef.value, '72', 'Typed coefficients are kept on reset.');

  elements.prime.value = '5000';
  const invalid = api.readHctInstitutionDefaultInputs();
  assert.deepStrictEqual(Array.from(invalid.invalidLabels), ['Prime volume must be 0–3000 mL']);

  // On-pump mode with synced RBC-inclusive prime (not manually overridden) must save raw Pre-CPB prime, not the inflated synced value.
  elements.hct_mode.value = 'onpump';
  elements.prime.value = '1200';
  elements.onpump_prime.value = '1500';
  delete elements.onpump_prime.dataset.manualOverride;
  elements.onpump_rbc_unit_vol.value = '300';
  elements.onpump_rbc_hct.value = '60';
  const syncedOnPumpSave = api.readHctInstitutionDefaultInputs();
  assert.strictEqual(syncedOnPumpSave.values.primeVolumeMl, 1200, 'Synced RBC-inclusive On-pump prime is not persisted as the shared prime default.');
  // Explicit manual override in On-pump mode is still honored when saving defaults.
  elements.onpump_prime.dataset.manualOverride = 'true';
  elements.onpump_prime.value = '1350';
  const overriddenOnPumpSave = api.readHctInstitutionDefaultInputs();
  assert.strictEqual(overriddenOnPumpSave.values.primeVolumeMl, 1350, 'Explicitly overridden On-pump prime is read when saving defaults.');
  delete elements.onpump_prime.dataset.manualOverride;

  // Applying saved defaults re-syncs effective On-pump prime when syncPreBaselineToOnPump is wired.
  let resyncedKey = null;
  const syncContext = {
    window: { localStorage: storage },
    document: { getElementById: (id) => elements[id] || null },
    syncPreBaselineToOnPump: (key) => { resyncedKey = key; elements.onpump_prime.value = '1500'; },
    console
  };
  vm.createContext(syncContext);
  vm.runInContext(`${sliceBetween('// -----------------------------\n// DOM Helpers', 'function hasGdpCalculatorDom')}\n${sliceBetween('// Shows a saved coefficient in the patient-type options', 'function getHctInstitutionDefaultsConfig')}\nthis.api = { saveInstitutionDefaults, applyHctInstitutionDefaults };`, syncContext);
  assert.strictEqual(syncContext.api.saveInstitutionDefaults({ primeVolumeMl: 1200 }).ok, true);
  syncContext.api.applyHctInstitutionDefaults();
  assert.strictEqual(resyncedKey, 'prime');
  assert.strictEqual(elements.prime.value, '1200');
  assert.strictEqual(elements.onpump_prime.value, '1500', 'Effective On-pump prime is re-synced after applying saved defaults.');
}

// Heparin: blank custom protamine ratio refuses the save; programmatic ratio changes refresh the mobile summary.
{
  const storage = createStorage();
  const refreshed = [];
  const ratioOptions = ['0.6', '0.8', '1.0', 'custom'].map(value => ({ value, defaultSelected: value === '0.8' }));
  const elements = {
    'hep2-protamine-ratio-mode': createElement('hep2-protamine-ratio-mode', { value: 'custom', options: ratioOptions }),
    'hep2-protamine-ratio-custom': createElement('hep2-protamine-ratio-custom', { value: '' }),
    'hep2-protamine-ratio-custom-wrap': createElement('hep2-protamine-ratio-custom-wrap', { classList: { toggle() {} } }),
    'hep2-protamine-basis': createElement('hep2-protamine-basis', {
      value: 'initial',
      options: ['total', 'initial', 'custom'].map(value => ({ value, defaultSelected: false }))
    }),
    'hep2-custom-ufh': createElement('hep2-custom-ufh', { value: '25000' }),
    'hep2-prime-heparin': createElement('hep2-prime-heparin', { value: '5000' }),
    'hep2-prime-heparin-include': createElement('hep2-prime-heparin-include', { textContent: '' }),
    'hep2-prime-heparin-default-note': createElement('hep2-prime-heparin-default-note', {
      classes: new Set(['hidden']),
      classList: { add(name) { this.owner.classes.add(name); }, remove(name) { this.owner.classes.delete(name); } }
    })
  };
  const primeNote = elements['hep2-prime-heparin-default-note'];
  primeNote.classList.owner = primeNote;
  const context = {
    window: { localStorage: storage },
    document: { getElementById: (id) => elements[id] || null },
    refreshMobileSelectionSummary: (select) => refreshed.push(select.id),
    console
  };
  vm.createContext(context);
  const domHelpers = sliceBetween('// -----------------------------\n// DOM Helpers', 'function hasGdpCalculatorDom');
  const heparinDefaults = sliceBetween('const HEPARIN_SITE_DEFAULT_DOSE_UNITS_PER_KG', 'function initHeparinManagement');
  vm.runInContext(`let hepDoseUnit = 300;\n${domHelpers}\n${heparinDefaults}\nthis.api = { saveInstitutionDefaults, readInstitutionDefaults, getHeparinInstitutionDefaultsConfig, setProtamineRatioSelection,
    applyHeparinInstitutionDefaults, applyHeparinSiteDefaults, updatePrimeHeparinDefaultNote, clearInstitutionDefaults };`, context);
  const api = context.api;

  const blank = api.getHeparinInstitutionDefaultsConfig().readCurrentValues();
  assert.deepStrictEqual(Array.from(blank.invalidLabels), ['Protamine ratio must be 0.1–2 mg / 100 U'], 'A blank custom ratio is reported, not skipped.');

  elements['hep2-protamine-ratio-custom'].value = '0.75';
  const heparinValues = api.getHeparinInstitutionDefaultsConfig().readCurrentValues().values;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(heparinValues)), { heparinDoseUnitsPerKg: 300, protamineRatio: 0.75, protamineBasis: 'initial', circuitPrimeHeparinUnits: 5000 },
    'The protamine basis is collected; the custom UFH reference amount (a per-case value) is not.');

  api.setProtamineRatioSelection(1);
  assert.strictEqual(elements['hep2-protamine-ratio-mode'].value, '1.0');
  assert.deepStrictEqual(refreshed, ['hep2-protamine-ratio-mode'], 'The ratio summary is refreshed after a programmatic change.');

  assert.strictEqual(api.saveInstitutionDefaults(heparinValues).ok, true);
  assert(!/25000/.test(storage.raw('perfusiontools.institutionDefaults')), 'The custom UFH reference amount is never stored.');
  elements['hep2-protamine-basis'].value = 'total';
  api.applyHeparinInstitutionDefaults();
  assert.strictEqual(elements['hep2-protamine-basis'].value, 'initial', 'The saved basis is applied.');
  api.applyHeparinSiteDefaults();
  assert.strictEqual(elements['hep2-protamine-basis'].value, 'total', 'Site reset returns to the first (markup default) basis.');
  assert(refreshed.includes('hep2-protamine-basis'), 'The basis summary is refreshed after a programmatic change.');

  // Circuit prime heparin is offered, never filled in: the field holds only what reached this patient.
  assert.strictEqual(elements['hep2-prime-heparin'].value, '', 'Site reset empties circuit prime heparin.');
  api.applyHeparinInstitutionDefaults();
  assert.strictEqual(elements['hep2-prime-heparin'].value, '', 'A saved circuit prime heparin is not filled in.');
  assert.strictEqual(primeNote.classes.has('hidden'), false, 'The saved value is offered while the field is blank.');
  assert.strictEqual(elements['hep2-prime-heparin-include'].textContent, 'Saved prime 5,000 U \u00b7 Include in this case');
  elements['hep2-prime-heparin'].value = '4000'; // what "Include" or typing does
  api.updatePrimeHeparinDefaultNote();
  assert.strictEqual(primeNote.classes.has('hidden'), true, 'No offer once this case has a value.');
  elements['hep2-protamine-basis'].value = 'initial';
  elements['hep2-prime-heparin'].value = '';
  const blankPrime = api.getHeparinInstitutionDefaultsConfig().readCurrentValues();
  assert.strictEqual((blankPrime.removeKeys || []).length, 0, 'A blank field (the usual state) does not remove the saved value.');
  assert.strictEqual(api.saveInstitutionDefaults(blankPrime.values, undefined, blankPrime.removeKeys).ok, true);
  assert.strictEqual(api.readInstitutionDefaults().values.circuitPrimeHeparinUnits, 5000, 'The saved value is kept.');
  assert.strictEqual(api.clearInstitutionDefaults(['circuitPrimeHeparinUnits']), true, '"Remove saved" clears only that key.');
  const afterBlank = api.readInstitutionDefaults().values;
  assert.strictEqual(afterBlank.circuitPrimeHeparinUnits, undefined);
  assert.strictEqual(afterBlank.protamineBasis, 'initial', 'Other saved keys are kept.');
}

// Wiring: each calculator page has one defaults container, and the pages apply saved values on load.
for (const [page, id] of [['predicted-hct', 'hct-institution-defaults'], ['gdp', 'gdp-institution-defaults'], ['heparin', 'hep2-institution-defaults']]) {
  const html = fs.readFileSync(path.join(root, page, 'index.html'), 'utf8');
  assert.strictEqual(html.split(`id="${id}"`).length - 1, 1, `${page} has one #${id}`);
  assert.strictEqual(fs.readFileSync(path.join(root, 'dist', page, 'index.html'), 'utf8'), html, `${page} dist is in sync`);
}
assert(mainJs.includes('applyHctInstitutionDefaults();\n    renderInstitutionDefaultsBar(getHctInstitutionDefaultsConfig());'));
assert(mainJs.includes('applyGdpInstitutionDefaults();\n    renderInstitutionDefaultsBar(getGdpInstitutionDefaultsConfig());'));
assert(mainJs.includes('applyHeparinInstitutionDefaults();\n  setHepDoseButtons(hepDoseUnit);'));
assert(/config\.onSaved\(\);\s*config\.onChange\(\);/.test(sliceBetween('function renderInstitutionDefaultsBar', 'const resetButton')),
  'Results are recalculated after saved defaults are re-applied to the inputs.');
assert(/if \(!clearInstitutionDefaults\(config\.keys\)\)[\s\S]*?return;/.test(sliceBetween('const resetButton', 'function collectInstitutionDefaultInput')),
  'A failed reset is reported instead of claiming site defaults were restored.');
assert(/collectInstitutionDefaultInput\(result, 'targetDo2i', targetDO2i\)/.test(sliceBetween('function getGdpInstitutionDefaultsConfig', 'function resetGDP')) &&
  !/if \(targetDO2i > 0\) collectInstitutionDefaultInput/.test(mainJs), 'A non-positive GDP target is validated, not skipped.');
assert(sliceBetween('function resetGDP() {', 'bsaManualOverride = false;').includes('applyGdpTargetDefault();'), 'GDP reset returns to the saved target.');
assert(!/gtag\([^)]*institution|clarity\([^)]*institution/i.test(mainJs), 'Saved defaults are not sent to analytics.');

console.log('Institution defaults tests passed.');
