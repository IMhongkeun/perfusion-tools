'use strict';

// Plausible-range warnings flag likely typos or unit mistakes without blocking a calculation.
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

function loadHelpers() {
  const context = { document: { getElementById: () => null } };
  vm.createContext(context);
  const unitConstants = sliceBetween('const CM_PER_INCH', 'let bsaInputUnit');
  const domHelpers = sliceBetween('// -----------------------------\n// DOM Helpers', 'function hasGdpCalculatorDom');
  vm.runInContext(`${unitConstants}\n${domHelpers}\nthis.api = { getPlausibleRangeWarning, PLAUSIBLE_INPUT_RANGES };`, context);
  return context.api;
}

const { getPlausibleRangeWarning, PLAUSIBLE_INPUT_RANGES } = loadHelpers();

// Range values are documented in the PR; changing them should be a deliberate edit to this test.
assert.deepStrictEqual(JSON.parse(JSON.stringify(PLAUSIBLE_INPUT_RANGES)), {
  heightCm: { min: 45, max: 220, unit: 'cm' },
  weightKg: { min: 2, max: 250, unit: 'kg' },
  hemoglobinGdl: { min: 4, max: 20, unit: 'g/dL' },
  hematocritPercent: { min: 12, max: 60, unit: '%' }
});

// Boundaries are inclusive; blank, zero and negative values are left to required-field validation.
for (const [rangeKey, range] of Object.entries(PLAUSIBLE_INPUT_RANGES)) {
  assert.strictEqual(getPlausibleRangeWarning(rangeKey, range.min), '', `${rangeKey} minimum is allowed`);
  assert.strictEqual(getPlausibleRangeWarning(rangeKey, range.max), '', `${rangeKey} maximum is allowed`);
  assert(getPlausibleRangeWarning(rangeKey, range.max + 0.1).includes('expected range'), `${rangeKey} above maximum warns`);
  for (const ignored of [0, -1, NaN, undefined, Infinity]) {
    assert.strictEqual(getPlausibleRangeWarning(rangeKey, ignored), '', `${rangeKey} ignores ${ignored}`);
  }
}

// Report cases: 17 cm (missing digit), 500 kg, Hb 110 (g/L habit), Hct 95%.
assert(getPlausibleRangeWarning('heightCm', 17).includes('45–220 cm'));
assert(getPlausibleRangeWarning('weightKg', 500).includes('2–250 kg'));
assert(getPlausibleRangeWarning('hemoglobinGdl', 110).includes('g/L'));
assert(getPlausibleRangeWarning('hematocritPercent', 95).includes('12–60%'));
assert(getPlausibleRangeWarning('hematocritPercent', 0.33).includes('percentage'));
assert(getPlausibleRangeWarning('heightCm', 1.7).includes('meters'));
assert(getPlausibleRangeWarning('weightKg', 500).includes('The result is still shown.'), 'Warnings must say the result is still shown.');

// Imperial BSA entries are checked in metric but the range is displayed in the units being typed.
assert(getPlausibleRangeWarning('heightCm', 170 * 2.54, { useImperialUnits: true }).includes('about 18–87 in'));
assert(getPlausibleRangeWarning('weightKg', 600 * 0.45359237, { useImperialUnits: true }).includes('about 4–551 lb'));
assert(!getPlausibleRangeWarning('heightCm', 1.7, { useImperialUnits: true }).includes('meters'));

// Every warning target exists in the page and is announced through aria-describedby.
const pageWarnings = {
  'bsa/index.html': ['bsa_height-range-warning', 'bsa_weight-range-warning'],
  'gdp/index.html': ['h_cm-range-warning', 'w_kg-range-warning', 'hb-range-warning', 'sao2-range-warning'],
  'predicted-hct/index.html': ['wt_hct-range-warning', 'pre_hct-range-warning', 'onpump_weight-range-warning', 'current_hct-range-warning'],
  'heparin/index.html': ['hep2-initial-ufh-given-negative-warning', 'hep2-additional-ufh-negative-warning', 'hep2-prime-heparin-negative-warning', 'hep2-custom-ufh-negative-warning']
};
for (const [page, warningIds] of Object.entries(pageWarnings)) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  for (const warningId of warningIds) {
    assert.strictEqual(html.split(`id="${warningId}"`).length - 1, 1, `${page} must contain exactly one #${warningId}`);
    assert(html.includes(`aria-describedby="${warningId}"`), `${page} input must reference #${warningId}`);
    assert(mainJs.includes(`'${warningId}'`), `main.js must update #${warningId}`);
  }
}

// Heparin keeps ignoring negative entries, but now says so next to each field.
const heparinSource = sliceBetween('const readOptionalNumber = (id) => {', 'const protamineBasis');
assert(heparinSource.includes('return Number.isFinite(value) && value >= 0 ? value : null;'), 'Negative heparin entries remain excluded from totals.');
assert(heparinSource.includes("isNegativeInput('hep2-prime-heparin')"));

// Heparin: the initial dose given follows the planned bolus until the user types a dose (user request);
// the protamine result says when the plan is used, and a typed dose is never overwritten by the plan.
function loadHeparinRuntime() {
  const elements = new Map();
  function createElement(id) {
    const classes = new Set();
    const listeners = {};
    return {
      id, value: '', textContent: '', innerHTML: '', disabled: false, dataset: {}, style: {},
      classList: {
        add: (...names) => names.forEach((name) => classes.add(name)),
        remove: (...names) => names.forEach((name) => classes.delete(name)),
        toggle: (name, force) => { const on = force === undefined ? !classes.has(name) : !!force; if (on) classes.add(name); else classes.delete(name); return on; },
        contains: (name) => classes.has(name)
      },
      setAttribute() {}, addEventListener: (type, handler) => { listeners[type] = handler; },
      dispatch: (type) => listeners[type] && listeners[type]({ target: null }),
      querySelectorAll: () => []
    };
  }
  const document = {
    getElementById: (id) => { if (!elements.has(id)) elements.set(id, createElement(id)); return elements.get(id); },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {}
  };
  const context = { document, console };
  vm.createContext(context);
  const bsa = sliceBetween('const BSA =', 'const BSA_UNIT');
  const domHelpers = sliceBetween('// -----------------------------\n// DOM Helpers', 'function hasGdpCalculatorDom');
  const heparin = sliceBetween('// -----------------------------\n// Heparin management (new UI)', '// -----------------------------\n// LBM Calculation');
  vm.runInContext(`${bsa}\n${domHelpers}\n${heparin}\nthis.api = { updateHeparinUI, initHeparinManagement };`, context);
  const get = (id) => document.getElementById(id);
  get('hep2-protamine-basis').value = 'total';
  get('hep2-protamine-ratio-mode').value = '0.8';
  get('hep2-sex').value = 'male';
  get('hep2-weight-strategy').value = 'tbw';
  return { api: context.api, get };
}
{
  const { api, get } = loadHeparinRuntime();
  api.initHeparinManagement();
  assert.strictEqual(get('hep2-use-planned-bolus').disabled, true, 'No plan yet: the button is disabled.');
  assert.strictEqual(get('hep2-initial-ufh-given').value, '', 'No plan yet: nothing is filled in.');

  get('hep2-height').value = '170';
  get('hep2-weight').value = '72';
  api.updateHeparinUI();
  assert.strictEqual(get('hep2-initial-bolus').textContent, (21600).toLocaleString(), 'Planned bolus is unchanged (72 kg x 300 U/kg).');
  assert.strictEqual(get('hep2-initial-ufh-given').value, '21600', 'The given-dose field follows the plan.');
  assert.strictEqual(get('hep2-protamine-mg').textContent, '172.8 mg', 'Protamine math is unchanged: 21,600 / 100 x 0.8.');
  assert.strictEqual(get('hep2-protamine-rounded').textContent, '170 mg = 17 mL', 'Practical dose: nearest 10 mg at 10 mg/mL.');
  assert(get('hep2-ufh-reference-used').textContent.includes('initial = planned bolus'), 'The result says the plan is used.');
  assert(get('hep2-use-planned-bolus').classList.contains('hidden'), 'While following the plan, the button is hidden.');
  assert.strictEqual(get('hep2-initial-ufh-given-note').textContent, 'From the planned bolus above. Change it if the dose given differs.');

  get('hep2-weight').value = '80';
  api.updateHeparinUI();
  assert.strictEqual(get('hep2-initial-ufh-given').value, '24000', 'The field follows a changed plan until edited.');
  get('hep2-weight').value = '72';
  api.updateHeparinUI();

  get('hep2-initial-ufh-given').value = '20000';
  get('hep2-initial-ufh-given').dispatch('input');
  assert(!get('hep2-use-planned-bolus').classList.contains('hidden'), 'After a typed dose the button can bring the plan back.');
  assert(!get('hep2-ufh-reference-used').textContent.includes('planned bolus'), 'A typed dose is not labelled as the plan.');
  get('hep2-additional-ufh').value = '5000';
  get('hep2-prime-heparin').value = '4000';
  api.updateHeparinUI();
  assert.strictEqual(get('hep2-protamine-mg').textContent, '232.0 mg', 'Total basis uses the entered given dose: 29,000 / 100 x 0.8.');
  assert.strictEqual(get('hep2-protamine-rounded').textContent, '230 mg = 23 mL');
  get('hep2-weight').value = '80';
  api.updateHeparinUI();
  assert.strictEqual(get('hep2-initial-ufh-given').value, '20000', 'A changed plan never overwrites the entered given dose.');
  get('hep2-use-planned-bolus').dispatch('click');
  assert.strictEqual(get('hep2-initial-ufh-given').value, '24000', 'Use planned bolus follows the plan again.');
  get('hep2-initial-ufh-given').value = '';
  get('hep2-initial-ufh-given').dispatch('input');

  get('hep2-protamine-basis').value = 'custom';
  get('hep2-custom-ufh').value = '25000';
  api.updateHeparinUI();
  assert.strictEqual(get('hep2-protamine-mg').textContent, '200.0 mg', 'The custom basis does not need the initial dose.');
}

console.log('Input range warning tests passed.');
