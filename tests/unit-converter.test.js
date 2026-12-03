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

console.log('Unit converter Gauge boundaries and rendering tests passed.');
