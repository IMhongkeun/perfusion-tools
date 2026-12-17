'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

function loadCannulaConverter(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  function between(start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert(from >= 0 && to > from, `Cannot extract ${start}`);
    return source.slice(from, to);
  }
  const elements = Object.fromEntries([
    'cannula-size-type', 'cannula-fr-mm-value', 'cannula-gauge-value',
    'cannula-output-mm', 'cannula-output-fr', 'cannula-output-gauge', 'cannula-output-note'
  ].map(id => [id, { value: '', textContent: '' }]));
  const context = { el: id => elements[id] || null };
  vm.createContext(context);
  vm.runInContext(`${between('const CANNULA_GAUGE_LOOKUP = [', 'function initUnitConverterLabels')}
    ${between('function getClosestGaugeReferenceByMm', 'function normalizePressureDropKey')}
    this.api = { getClosestGaugeReferenceByMm, updateCannulaConverter, lookup: CANNULA_GAUGE_LOOKUP };`, context);
  function render(type, value) {
    elements['cannula-size-type'].value = type;
    elements[type === 'gauge' ? 'cannula-gauge-value' : 'cannula-fr-mm-value'].value = String(value);
    context.api.updateCannulaConverter();
    return Object.fromEntries(['mm', 'fr', 'gauge', 'note'].map(key => [key, elements[`cannula-output-${key}`].textContent]));
  }
  return { ...context.api, render };
}

for (const sourcePath of ['main.js', 'dist/main.js']) {
  const api = loadCannulaConverter(sourcePath);
  // Independent transcription of Hamilton's standard numeric needle OD rows:
  // https://www.hamiltoncompany.com/knowledge-base/article/needle-gauge-chart
  const expectedGauges = [
    [10, 3.404], [11, 3.048], [12, 2.769], [13, 2.413], [14, 2.109],
    [15, 1.829], [16, 1.651], [17, 1.473], [18, 1.270], [19, 1.067],
    [20, 0.908], [21, 0.819], [22, 0.718], [23, 0.642], [24, 0.566],
    [25, 0.515], [26, 0.464], [27, 0.413], [28, 0.362], [29, 0.337],
    [30, 0.312], [31, 0.261], [32, 0.235], [33, 0.210], [34, 0.159]
  ];
  assert.deepEqual(Array.from(api.lookup, entry => [entry.gauge, entry.diameterMm]), expectedGauges);
  for (const [gauge, diameter] of expectedGauges) {
    assert.equal(api.getClosestGaugeReferenceByMm(diameter).gauge, gauge);
    const result = api.render('gauge', gauge);
    assert.equal(result.mm, `${diameter.toFixed(3)} mm`);
    assert.equal(result.fr, `${(diameter * 3).toFixed(1)} Fr`);
    assert.equal(result.gauge, `${gauge}G (Hamilton needle reference)`);
  }
  for (const invalid of [NaN, Infinity, -Infinity, -1, 0, null, undefined]) {
    assert.equal(api.getClosestGaugeReferenceByMm(invalid), null);
  }
  for (const diameter of [0.158999, 0.1, 3.404001, 4, 8]) {
    assert.equal(api.getClosestGaugeReferenceByMm(diameter), null, `${diameter} mm is outside the available table.`);
  }
  assert.equal(api.getClosestGaugeReferenceByMm(2).gauge, 14, 'Nearest lookup within the range remains approximate.');
  assert.equal(api.getClosestGaugeReferenceByMm(1).gauge, 19, 'New odd-numbered gauges participate in nearest matching.');
  assert.equal(api.getClosestGaugeReferenceByMm(0.477 / 3).gauge, 34, 'Fr division roundoff must not exclude a table endpoint.');
  assert.equal(api.getClosestGaugeReferenceByMm(10.212 / 3).gauge, 10);
  assert.equal(api.getClosestGaugeReferenceByMm(2.769).gauge, 12);

  for (const [fr, mm] of [[12, '4.00'], [24, '8.00']]) {
    const result = api.render('fr', fr);
    assert.equal(result.mm, `${mm} mm`, 'Exact Fr to mm conversion must be preserved.');
    assert.equal(result.fr, `${fr.toFixed(1)} Fr`);
    assert.equal(result.gauge, 'Outside available needle Gauge reference');
    assert(!result.gauge.includes('14G'));
    assert(result.note.includes('No Gauge match'));
  }
  const sixFr = api.render('fr', 6);
  assert.equal(sixFr.mm, '2.00 mm');
  assert.equal(sixFr.gauge, 'Closest ~14G (Hamilton needle OD 2.109 mm)');
  const lowEndpoint = api.render('fr', 0.477);
  assert.equal(lowEndpoint.gauge, 'Closest ~34G (Hamilton needle OD 0.159 mm)');
  assert.equal(api.render('fr', 10.212).gauge, 'Closest ~10G (Hamilton needle OD 3.404 mm)');
  assert.equal(api.render('fr', 8.307).gauge, 'Closest ~12G (Hamilton needle OD 2.769 mm)');

  for (const [diameter, expectedFr] of [[0.159, '0.5'], [2.769, '8.3'], [3.404, '10.2'], [4, '12.0'], [8, '24.0']]) {
    const result = api.render('mm', diameter);
    assert.equal(result.mm, `${diameter.toFixed(2)} mm`);
    assert.equal(result.fr, `${expectedFr} Fr`);
    assert.equal(result.gauge.includes('Outside'), diameter > 3.404);
  }
  // Valid zero remains an exact size conversion without receiving a Gauge match.
  assert.equal(api.render('fr', 0).mm, '0.00 mm');
  assert.equal(api.render('fr', 0).gauge, 'Outside available needle Gauge reference');
  for (const invalid of ['', '-1', 'not-a-number', 'Infinity']) {
    api.render('fr', 24);
    const result = api.render('fr', invalid);
    assert.equal(result.mm, '—');
    assert.equal(result.fr, '—');
    assert.equal(result.gauge, '—', 'Invalid inputs must clear stale out-of-range and Gauge text.');
  }
  api.render('gauge', 14);
  assert.equal(api.render('fr', 24).gauge, 'Outside available needle Gauge reference');
  assert.equal(api.render('mm', 0.90).gauge, 'Closest ~20G (Hamilton needle OD 0.908 mm)');
  assert.equal(api.render('gauge', 16).gauge, '16G (Hamilton needle reference)');
  for (const unsupported of [9, 35, '26s']) {
    const result = api.render('gauge', unsupported);
    assert.equal(result.mm, '—');
    assert.equal(result.gauge, '—');
  }
}

for (const page of ['unit-converter/index.html', 'dist/unit-converter/index.html']) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  const options = html.match(/<select id="cannula-gauge-value"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual(Array.from(options.matchAll(/<option value="(\d+)"/g), match => Number(match[1])),
    Array.from({ length: 25 }, (_, index) => 10 + index), 'Every supported numeric Gauge must be selectable.');
  assert(options.includes('<option value="18" selected>'), 'Default selection remains 18G.');
  assert(html.includes('href="https://www.hamiltoncompany.com/knowledge-base/article/needle-gauge-chart"'));
  assert(html.includes('Manufacturer-specific reference, not an IV catheter OD specification.'));
}

// Patient and laboratory units: the factors, the rounding shown, and the wiring on the page.
function loadPatientConverter(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const from = source.indexOf('const UNIT_POUNDS_PER_KG');
  const to = source.indexOf('function updateUnitConverterPatient');
  assert(from >= 0 && to > from, `Cannot extract the patient converter from ${relativePath}`);
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${source.slice(from, to)}
    this.api = { convertUnitConverterPatientValue, UNIT_POUNDS_PER_KG, UNIT_CM_PER_INCH, UNIT_HB_MMOL_L_PER_G_DL };`, context);
  return context.api;
}

for (const sourcePath of ['main.js', 'dist/main.js']) {
  const { convertUnitConverterPatientValue: convert, UNIT_POUNDS_PER_KG, UNIT_CM_PER_INCH, UNIT_HB_MMOL_L_PER_G_DL } = loadPatientConverter(sourcePath);
  assert.equal(UNIT_POUNDS_PER_KG, 2.2046226218);
  assert.equal(UNIT_CM_PER_INCH, 2.54);
  // Hemoglobin SI factor for the monomer (molar mass 16 114.5 g/mol), as used by clinical labs.
  assert.equal(UNIT_HB_MMOL_L_PER_G_DL, 0.6206);

  assert.equal(convert('weight', 154, 'lb').kg.toFixed(1), '69.9');
  assert.equal(convert('weight', 70, 'kg').lb.toFixed(1), '154.3');
  assert.equal(convert('weight', 70, 'kg').kg, 70, 'The entered unit passes through unchanged');
  assert.equal(convert('height', 67, 'in').cm.toFixed(1), '170.2');
  assert.equal(convert('height', 170, 'cm').in.toFixed(1), '66.9');
  assert.equal(convert('hb', 6.2, 'mmoll').gdl.toFixed(1), '10.0');
  assert.equal(convert('hb', 10, 'gdl').mmoll.toFixed(2), '6.21');
  // Round trips must return the original value.
  for (const [quantity, unit, back] of [['weight', 'lb', 'kg'], ['height', 'in', 'cm'], ['hb', 'mmoll', 'gdl']]) {
    const forward = convert(quantity, 12.5, unit);
    const returned = convert(quantity, forward[back], back);
    assert(Math.abs(returned[unit] - 12.5) < 1e-9, `${quantity} round trip`);
  }
  // Blank, negative and non-numeric entries produce no value rather than a misleading 0.
  for (const bad of [NaN, -1, Number.POSITIVE_INFINITY]) {
    for (const quantity of ['weight', 'height', 'hb']) assert.equal(convert(quantity, bad, 'kg'), null);
  }
  assert.equal(convert('weight', 0, 'kg').kg, 0, 'Zero is a value, not a blank');
}

for (const page of ['unit-converter/index.html', 'dist/unit-converter/index.html']) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  for (const id of ['unit-tab-patient', 'unit-panel-patient', 'unit-patient-weight', 'unit-patient-weight-from',
    'unit-patient-weight-kg', 'unit-patient-weight-lb', 'unit-patient-height', 'unit-patient-height-cm',
    'unit-patient-height-in', 'unit-patient-hb', 'unit-patient-hb-gdl', 'unit-patient-hb-mmoll']) {
    assert(html.includes(`id="${id}"`), `${page} must contain #${id}`);
  }
  assert(html.includes('data-unit-tab="patient"'), 'The patient tab must be switchable like the others.');
}
// The calculators that take kg, cm, g/dL and mmHg point at the new tab.
for (const page of ['cpb-setup/index.html', 'gdp/index.html']) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  assert(html.includes('href="/unit-converter/#patient"'), `${page} must link to the patient unit converter`);
}
assert(fs.readFileSync(path.join(root, 'main.js'), 'utf8').includes("setUnitConverterTab(['flow', 'pressure', 'cannula', 'patient'].includes(requestedTab)"),
  'A #patient link must open that tab on load.');

console.log('Unit converter Gauge boundaries, patient units and rendering tests passed.');
