'use strict';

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

function createElement(id, value = '') {
  const classes = new Set();
  const listeners = {};
  return {
    id,
    value: String(value),
    innerHTML: '',
    textContent: '',
    className: '',
    dataset: {},
    style: {},
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name)
    },
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    dispatch(type) { (listeners[type] || []).forEach(callback => callback()); }
  };
}

const requiredGdpIds = [
  'view-do2i', 'h_cm', 'w_kg', 'bsa-method', 'bsa', 'flow', 'hb', 'sao2', 'pao2',
  'gdp-warning', 'cao2-result', 'required-flow', 'current-do2i', 'gdp-status-text',
  'gdp-status-detail'
];

const optionalGdpIds = [
  'bsa-hint', 'cao2', 'gdp-temp-c', 'gdp-temp-slider', 'gdp-temp-display', 'gdp-temp-range-warning',
  'gdp-vo2-fraction', 'corrected-flow-label', 'temp-reference-flow',
  'normothermia-flow', 'normothermia-do2-floor', 'corrected-row-label',
  'corrected-flow-table', 'corrected-do2-floor', 'gdp-adequacy-bar',
  'gdp-selected-target', 'gdp-target-difference', 'gdp-target-band',
  'target-260', 'target-280', 'target-300', 'target-360',
  'target-custom', 'target-custom-pill', 'do2i-reset', 'temp-preset-28', 'temp-preset-37'
];

function loadRuntime(initialElements = {}) {
  const elements = { ...initialElements };
  const document = {
    activeElement: null,
    getElementById: (id) => elements[id] || null,
    querySelectorAll: (selector) => selector === '[data-gdp-temp-preset]'
      ? Object.values(elements).filter(element => element.dataset.gdpTempPreset) : []
  };
  const context = { console, document };
  vm.createContext(context);
  const sharedMath = `${sliceBetween('function clamp(n, min, max)', 'function parseTimeToMinutes')}
${sliceBetween('const BSA =', 'const BSA_UNIT')}
${sliceBetween('function calcCaO2', 'const UNIT_LABELS')}`;
  const domAndGdp = sliceBetween('// -----------------------------\n// DOM Helpers', '// -----------------------------\n// Predicted Hct Interaction');
  vm.runInContext(`${sharedMath}\n${domAndGdp}\nthis.api = {
    updateBSA, updateGDP, computeBSA, computeGdpResults, hasGdpCalculatorDom,
    setManualOverride(value) { bsaManualOverride = value; },
    setLastChangedId(value) { lastChangedId = value; },
    bindGdpInputs() {
      ${sliceBetween('    // GDP event listeners', "    ['target-260', 'target-280', 'target-300', 'target-360'].forEach")}
    },
    bindGdpControls() {
      if (true) {
        ${sliceBetween('    // GDP event listeners', '  if (hasStandaloneBsaCalculator) {')}
    }
  };`, context);
  return { api: context.api, elements };
}

function makeValidGdpElements() {
  const elements = {};
  [...requiredGdpIds, ...optionalGdpIds].forEach((id) => { elements[id] = createElement(id); });
  elements.h_cm.value = '170';
  elements.w_kg.value = '70';
  elements['bsa-method'].value = 'Mosteller';
  elements.hb.value = '10';
  elements.sao2.value = '100';
  elements.pao2.value = '100';
  elements.flow.value = '4.5';
  elements['gdp-temp-c'].value = '37';
  for (const target of [260, 280, 300, 360]) elements[`target-${target}`].dataset.value = String(target);
  for (const temperature of [28, 37]) elements[`temp-preset-${temperature}`].dataset.gdpTempPreset = String(temperature);
  return elements;
}

// Every required BSA reference is validated before any value is read or output is written.
for (const missingId of ['bsa-method', 'h_cm', 'w_kg', 'bsa']) {
  const elements = makeValidGdpElements();
  delete elements[missingId];
  elements.unrelated = createElement('unrelated', 'unchanged');
  const { api } = loadRuntime(elements);
  assert.doesNotThrow(() => api.updateBSA(), `updateBSA should no-op without #${missingId}`);
  assert.strictEqual(elements.unrelated.value, 'unchanged', 'missing BSA DOM must not modify unrelated DOM');
  if (missingId === 'bsa-method') {
    assert.strictEqual(elements.bsa.value, '', 'a missing method must not fall back to an arbitrary formula');
  }
}

{
  const elements = makeValidGdpElements();
  const { api } = loadRuntime(elements);
  api.updateBSA();
  assert.strictEqual(elements.bsa.value, '1.82', 'Mosteller BSA and two-decimal rounding must remain unchanged');
  assert.strictEqual(elements['bsa-hint'].innerHTML, 'calculated');

  elements.bsa.value = '2.34';
  api.setManualOverride(true);
  api.setLastChangedId('bsa');
  api.updateBSA();
  assert.strictEqual(elements.bsa.value, '2.34', 'manual BSA override must remain unchanged');
  assert.strictEqual(elements['bsa-hint'].innerHTML, 'manual');
}

// GDP requires its complete calculation/rendering contract, not only the shared placeholder view.
for (const missingId of requiredGdpIds) {
  const elements = makeValidGdpElements();
  delete elements[missingId];
  const { api } = loadRuntime(elements);
  assert.strictEqual(api.hasGdpCalculatorDom(), false, `GDP guard should reject missing #${missingId}`);
  assert.doesNotThrow(() => api.updateGDP(), `updateGDP should no-op without #${missingId}`);
}

{
  const elements = makeValidGdpElements();
  const { api } = loadRuntime(elements);
  assert.strictEqual(api.hasGdpCalculatorDom(), true);
  assert.doesNotThrow(() => api.updateGDP());
  assert.strictEqual(elements.bsa.value, '1.82', 'GDP should retain shared automatic BSA calculation');
  assert.strictEqual(elements['cao2-result'].innerHTML, '13.71 <span class="text-xs font-medium text-slate-300">mL O₂/dL</span>');
  // An automatic BSA is used at full precision (1.8181 for 170 cm / 70 kg), not at the two decimals
  // the field shows, so this page and the CPB Setup page agree on one patient's numbers.
  assert.strictEqual(elements['required-flow'].innerHTML, '3.71 <span class="text-xs font-medium text-slate-300">L/min</span>');
  assert.strictEqual(elements['current-do2i'].innerHTML, '339 <span class="text-xs font-medium text-slate-300">mL/min/m²</span>');
}

// Exercise the production input/change listeners, including manual-to-auto transitions.
{
  const elements = makeValidGdpElements();
  elements.h_cm.value = '';
  elements.w_kg.value = '';
  const { api } = loadRuntime(elements);
  api.bindGdpInputs();
  elements.h_cm.value = '170'; elements.h_cm.dispatch('input');
  assert.strictEqual(elements.bsa.value, '', 'One dimension alone must not produce a BSA.');
  elements.w_kg.value = '70'; elements.w_kg.dispatch('input');
  assert.strictEqual(elements.bsa.value, '1.82', 'Height and weight automatically fill BSA.');
  for (const [method, expected] of [['DuBois', '1.81'], ['Haycock', '1.83'], ['Boyd', '1.83'], ['Mosteller', '1.82']]) {
    elements['bsa-method'].value = method;
    elements['bsa-method'].dispatch('change');
    assert.strictEqual(elements.bsa.value, expected, `Changing to ${method} must refresh BSA.`);
  }
  elements.bsa.value = '2.10'; elements.bsa.dispatch('input');
  assert.strictEqual(elements['current-do2i'].innerHTML, '294 <span class="text-xs font-medium text-slate-300">mL/min/m²</span>',
    'DO2i uses the latest manual BSA of 2.10, not the 1.82 from height and weight.');
  elements.bsa.value = '1.50'; elements.bsa.dispatch('change');
  assert.strictEqual(elements['current-do2i'].innerHTML, '411 <span class="text-xs font-medium text-slate-300">mL/min/m²</span>',
    'A committed manual BSA change refreshes DO2i immediately.');
  elements.hb.dispatch('input');
  assert.strictEqual(elements.bsa.value, '1.50', 'Other GDP inputs preserve a manually entered BSA.');
  elements.bsa.value = ''; elements.bsa.dispatch('input');
  assert.strictEqual(elements.bsa.value, '', 'An intentionally cleared BSA stays blank even with height and weight.');
  assert.strictEqual(elements['current-do2i'].innerHTML, '—', 'Blank manual BSA must not reuse a previous value or height/weight estimate.');
  assert(elements['gdp-warning'].textContent.includes('BSA'));
  elements.flow.dispatch('change');
  assert.strictEqual(elements.bsa.value, '', 'Other input changes must not silently refill a cleared manual BSA.');
  elements.h_cm.value = '180'; elements.h_cm.dispatch('change');
  assert.strictEqual(elements.bsa.value, '1.87', 'Committed dimension changes also refresh BSA.');
  elements.w_kg.value = ''; elements.w_kg.dispatch('change');
  assert.strictEqual(elements.bsa.value, '', 'Removing a dimension clears the stale automatic estimate.');
  elements.h_cm.value = '';
  elements.bsa.value = '1.90'; elements.bsa.dispatch('input');
  assert.strictEqual(elements.bsa.value, '1.90', 'Manual BSA remains usable without height and weight.');
}

function idsFromHtml(relativePath) {
  const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const elements = {};
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) elements[match[1]] = createElement(match[1]);
  return elements;
}

// Representative shared-script startup capability smoke fixtures.
for (const [name, fixture] of [
  ['Home / informational views', idsFromHtml('index.html')],
  ['BSA-only', idsFromHtml('bsa/index.html')],
  ['unrelated Heparin calculator', idsFromHtml('heparin/index.html')]
]) {
  const { api } = loadRuntime(fixture);
  assert.strictEqual(api.hasGdpCalculatorDom(), false, `${name} must not initialize GDP`);
  assert.doesNotThrow(() => { if (api.hasGdpCalculatorDom()) api.updateGDP(); }, `${name} startup must not throw`);
}

{
  const { api } = loadRuntime(idsFromHtml('gdp/index.html'));
  assert.strictEqual(api.hasGdpCalculatorDom(), true, 'GDP page must follow the GDP initialization path');
  assert.doesNotThrow(() => { if (api.hasGdpCalculatorDom()) api.updateGDP(); });
}

// A BSA the user types is used exactly as typed, even when it equals the rounded automatic value:
// 1.82 entered by hand gives 3.72 L/min where the unrounded 1.8181 behind the same display gives 3.71.
{
  const elements = makeValidGdpElements();
  const { api } = loadRuntime(elements);
  api.bindGdpControls();
  api.updateGDP();
  assert.strictEqual(elements.bsa.value, '1.82');
  assert(elements['required-flow'].innerHTML.startsWith('3.71 '), 'Automatic BSA keeps its full precision');
  elements.bsa.value = '1.82'; elements.bsa.dispatch('input');
  assert.strictEqual(elements['bsa-hint'].innerHTML, 'manual');
  assert(elements['required-flow'].innerHTML.startsWith('3.72 '), 'A typed BSA is used exactly as typed');
  elements.h_cm.value = '171'; elements.h_cm.dispatch('input');
  assert(elements['required-flow'].innerHTML.startsWith('3.72 '), 'A typed BSA survives a height change');
}

// Exercise the ambiguous 28°C scenario through the production controls. Temperature
// must change only the disclosed reference, never the selected-target comparison.
{
  const elements = makeValidGdpElements();
  const { api } = loadRuntime(elements);
  api.bindGdpControls();
  elements.bsa.value = '1.80'; elements.bsa.dispatch('input');
  elements.hb.value = '8'; elements.hb.dispatch('input');
  elements.pao2.value = '200'; elements.pao2.dispatch('input');
  elements.flow.value = String(261 * 1.8 / (11.34 * 10)); elements.flow.dispatch('input');
  const widthAt37 = elements['gdp-adequacy-bar'].style.width;
  assert(elements['current-do2i'].innerHTML.startsWith('261 '));
  assert(elements['gdp-selected-target'].innerHTML.startsWith('280 '));
  assert(elements['gdp-target-difference'].innerHTML.startsWith('-19 '));
  // Below the selected target must be the headline even inside the ±10% display band.
  assert.strictEqual(elements['gdp-status-text'].textContent, 'Below selected target');
  assert(elements['gdp-status-detail'].textContent.startsWith('Within display band'));
  assert(elements['gdp-target-band'].innerHTML.includes('252–308'));

  elements['temp-preset-28'].dispatch('click');
  assert.strictEqual(elements['gdp-temp-c'].value, '28.0');
  assert(elements['current-do2i'].innerHTML.startsWith('261 '));
  assert(elements['gdp-target-difference'].innerHTML.startsWith('-19 '));
  assert.strictEqual(elements['gdp-adequacy-bar'].style.width, widthAt37);
  assert.strictEqual(elements['required-flow'].innerHTML.split(' ')[0], '4.44');
  assert.strictEqual(elements['temp-reference-flow'].innerHTML.split(' ')[0], '2.19');
  assert.strictEqual(elements['corrected-do2-floor'].innerHTML, '138 mL/min/m²');
  assert(!/reference|temperature|28/.test(elements['gdp-status-detail'].textContent));

  // Each preset and a fractional custom target retain the existing numeric model.
  for (const target of [260, 280, 300, 360, 287.5]) {
    if (Number.isInteger(target)) elements[`target-${target}`].dispatch('click');
    else {
      elements['target-custom'].value = String(target);
      elements['target-custom'].dispatch('input');
    }
    for (const temperature of [37, 35, 32, 28, 20]) {
      elements['gdp-temp-c'].value = String(temperature);
      elements['gdp-temp-c'].dispatch('change');
      const referenceFraction = Math.pow(2.2, (temperature - 37) / 10);
      const flowTarget = (Math.round(target * 0.9) + Math.round(target * 1.1)) / 2;
      const expectedFlow = flowTarget * 1.8 / 113.4;
      assert.strictEqual(elements['required-flow'].innerHTML.split(' ')[0], expectedFlow.toFixed(2));
      assert.strictEqual(elements['temp-reference-flow'].innerHTML.split(' ')[0], (expectedFlow * referenceFraction).toFixed(2));
      assert.strictEqual(elements['gdp-selected-target'].innerHTML.split(' ')[0], String(Math.round(target)));
      const difference = 261 - Math.round(target);
      assert.strictEqual(elements['gdp-target-difference'].innerHTML.split(' ')[0], `${difference > 0 ? '+' : ''}${difference}`);
    }
  }

  // Below the 25°C evidence limit the page warns, but the estimate is still calculated.
  for (const [temperature, warns] of [[20, true], [24.5, true], [25, false], [28, false], [37, false]]) {
    elements['gdp-temp-c'].value = String(temperature);
    elements['gdp-temp-c'].dispatch('change');
    assert.strictEqual(/25–37°C/.test(elements['gdp-temp-range-warning'].textContent), warns, `Temperature warning at ${temperature}°C`);
    assert.notStrictEqual(elements['temp-reference-flow'].innerHTML, '—');
  }

  elements['target-280'].dispatch('click');
  for (const [current, comparison, band] of [
    [240, 'Below selected target', 'Below display band'],
    [261, 'Below selected target', 'Within display band'],
    [266, 'Below selected target', 'Within display band'],
    [280, 'At selected target (rounded)', 'Within display band'],
    [295, 'Above selected target', 'Within display band'],
    [320, 'Above selected target', 'Above display band'],
    [279.6, 'At selected target (rounded)', 'Within display band']
  ]) {
    elements.flow.value = String(current * 1.8 / 113.4); elements.flow.dispatch('input');
    assert.strictEqual(elements['gdp-status-text'].textContent, comparison, 'Headline status compares with the selected target.');
    assert(elements['gdp-status-detail'].textContent.startsWith(band), 'Display band position is secondary detail.');
    assert(elements['gdp-adequacy-bar'].style.width !== '0%');
  }

  elements.flow.value = ''; elements.flow.dispatch('input');
  assert.strictEqual(elements['current-do2i'].innerHTML, '—');
  assert.strictEqual(elements['gdp-target-difference'].innerHTML, '—');
  assert(elements['gdp-selected-target'].innerHTML.startsWith('280 '));
  assert(elements['required-flow'].innerHTML.startsWith('4.44 '), 'No current flow still permits target-flow calculation.');
  assert.strictEqual(elements['gdp-adequacy-bar'].style.width, '0%');

  elements.flow.value = '4.5'; elements.flow.dispatch('input');
  elements.hb.value = ''; elements.hb.dispatch('input');
  assert.strictEqual(elements['current-do2i'].innerHTML, '—');
  assert.strictEqual(elements['gdp-target-difference'].innerHTML, '—');
  assert.strictEqual(elements['temp-reference-flow'].innerHTML, '—');
  assert.strictEqual(elements['gdp-status-text'].textContent, 'No data');

  elements['target-custom'].value = ''; elements['target-custom'].dispatch('input');
  assert.strictEqual(elements['gdp-selected-target'].innerHTML, '—');
  elements['do2i-reset'].dispatch('click');
  assert(elements['gdp-selected-target'].innerHTML.startsWith('280 '));
  assert.strictEqual(elements['gdp-target-difference'].innerHTML, '—');
  assert.strictEqual(elements['gdp-temp-c'].value, '37.0');
  assert.strictEqual(elements.sao2.value, '100');
}

// Out-of-range inputs only warn; the calculation is still shown. A typed 0 is named explicitly.
{
  const elements = makeValidGdpElements();
  const warningIds = ['h_cm-range-warning', 'w_kg-range-warning', 'hb-range-warning', 'sao2-range-warning'];
  warningIds.forEach((id) => {
    elements[id] = createElement(id);
    elements[id].classList.add('hidden');
  });
  const { api } = loadRuntime(elements);
  api.updateGDP();
  warningIds.forEach((id) => assert(elements[id].classList.contains('hidden'), `#${id} stays hidden for typical adult inputs.`));

  elements.hb.value = '110';
  api.updateGDP();
  assert(!elements['hb-range-warning'].classList.contains('hidden'), 'Hb 110 (g/L habit) must show a range warning.');
  assert(elements['hb-range-warning'].textContent.includes('g/L'), 'Hb warning should point out the likely g/L entry.');
  assert.notStrictEqual(elements['required-flow'].innerHTML, '—', 'Out-of-range Hb still calculates (warning only).');

  elements.hb.value = '10';
  elements.h_cm.value = '17';
  elements.w_kg.value = '500';
  api.setLastChangedId('w_kg');
  api.updateGDP();
  assert(!elements['h_cm-range-warning'].classList.contains('hidden'), 'Height 17 cm must warn.');
  assert(!elements['w_kg-range-warning'].classList.contains('hidden'), 'Weight 500 kg must warn.');
  assert(elements['hb-range-warning'].classList.contains('hidden'), 'Correcting Hb clears its warning.');
  assert.notStrictEqual(elements['required-flow'].innerHTML, '—', 'Out-of-range height and weight still calculate.');

  elements.h_cm.value = '170';
  elements.w_kg.value = '70';
  elements.sao2.value = '150';
  api.setLastChangedId('sao2');
  api.updateGDP();
  assert(elements['sao2-range-warning'].textContent.includes('calculated as 100%'), 'SaO2 above 100% must not be clamped silently.');

  elements.sao2.value = '100';
  elements.hb.value = '0';
  api.updateGDP();
  assert(elements['gdp-warning'].textContent.includes('Hemoglobin must be greater than 0.'), 'A typed Hb 0 must be named in the message.');
  assert(!elements['gdp-warning'].textContent.trim().endsWith(':'), 'The required-field message must not end with an empty list.');
  assert.strictEqual(elements['required-flow'].innerHTML, '—');
}

const updateBsaSource = sliceBetween('function updateBSA()', 'function calcRequiredFlowLmin');
assert(
  updateBsaSource.indexOf("if (!heightInput || !weightInput || !methodInput || !bsaOutput) return;") < updateBsaSource.indexOf('methodInput.value'),
  'updateBSA must guard required elements before reading the BSA method value'
);
assert(!updateBsaSource.includes("el('bsa-method').value"), 'unsafe direct BSA method access must not regress');
assert(mainJs.includes('const hasGdpCalculator = hasGdpCalculatorDom();'), 'shared startup must use the GDP DOM capability guard');

// Optional current flow is different from an invalid supplied flow. Target-flow
// planning remains usable without a current flow, but negative/non-finite/native
// badInput values must not produce a current DO2i or hide the input warning.
for (const [value, badInput] of [['-1', false], ['0', false], ['1e309', false], ['', true]]) {
  const elements = makeValidGdpElements();
  const { api } = loadRuntime(elements);
  api.updateGDP();
  assert(elements['current-do2i'].innerHTML.startsWith('339 '));
  elements.flow.value = value;
  elements.flow.validity = { badInput };
  api.updateGDP();
  assert.strictEqual(elements['current-do2i'].innerHTML, '—', `Invalid flow ${value} must clear current DO2i`);
  assert.strictEqual(elements['gdp-target-difference'].innerHTML, '—');
  assert.strictEqual(elements['gdp-status-text'].textContent, 'No data');
  assert.strictEqual(elements['gdp-adequacy-bar'].style.width, '0%');
  assert(elements['gdp-warning'].textContent.includes('Current flow'));
  assert(!elements['gdp-warning'].classList.contains('hidden'));
  assert(elements['required-flow'].innerHTML.startsWith('3.71 '), 'Valid target-flow planning is independent of invalid current flow.');
  elements.flow.value = '';
  elements.flow.validity.badInput = false;
  api.updateGDP();
  assert.strictEqual(elements['current-do2i'].innerHTML, '—');
  assert(elements['gdp-warning'].classList.contains('hidden'), 'An intentionally blank optional flow must not warn.');
  elements.flow.value = '4.5';
  api.updateGDP();
  assert(elements['current-do2i'].innerHTML.startsWith('339 '), 'A corrected flow restores the current result.');
}

for (const id of ['bsa', 'hb', 'sao2', 'pao2']) {
  for (const nativeBadInput of [false, true]) {
    const elements = makeValidGdpElements();
    const { api } = loadRuntime(elements);
    api.updateGDP();
    api.setManualOverride(true);
    api.setLastChangedId(id);
    elements[id].value = nativeBadInput ? '' : '1e309';
    elements[id].validity = { badInput: nativeBadInput };
    api.updateGDP();
    for (const resultId of ['current-do2i', 'cao2-result', 'required-flow', 'temp-reference-flow']) {
      assert.strictEqual(elements[resultId].innerHTML, '—', `${id} invalid input must clear ${resultId}`);
    }
    assert(elements['gdp-warning'].textContent.includes('finite'), `${id} should identify an invalid number, not a missing value.`);
  }
}
{
  const elements = makeValidGdpElements();
  elements.hb.value = '1e308';
  const { api } = loadRuntime(elements);
  api.updateGDP();
  assert.strictEqual(elements['current-do2i'].innerHTML, '—', 'Finite input that overflows the derived estimate must not render Infinity.');
  assert(elements['gdp-warning'].textContent.includes('finite'));
}

{
  const elements = makeValidGdpElements();
  elements.hb.value = '1e307';
  const { api } = loadRuntime(elements);
  api.updateGDP();
  assert.strictEqual(elements['current-do2i'].innerHTML, '—');
  assert(elements['gdp-warning'].textContent.includes('finite DO₂i'));
}

console.log('All GDP/BSA initialization regression tests passed.');
