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
  // These are existing lookup values, not new manufacturer sizing data.
  for (const [gauge, diameter] of [[14, 2.10], [16, 1.65], [18, 1.27], [20, 0.90], [22, 0.70], [24, 0.55]]) {
    assert.equal(api.getClosestGaugeReferenceByMm(diameter).gauge, gauge);
    const result = api.render('gauge', gauge);
    assert.equal(result.mm, `${diameter.toFixed(2)} mm`);
    assert.equal(result.fr, `${(diameter * 3).toFixed(1)} Fr`);
    assert.equal(result.gauge, `~${gauge}G (approximate reference)`);
  }
  for (const invalid of [NaN, Infinity, -Infinity, -1, 0, null, undefined]) {
    assert.equal(api.getClosestGaugeReferenceByMm(invalid), null);
  }
  for (const diameter of [0.549999, 0.1, 2.100001, 4, 8]) {
    assert.equal(api.getClosestGaugeReferenceByMm(diameter), null, `${diameter} mm is outside the available table.`);
  }
  assert.equal(api.getClosestGaugeReferenceByMm(2).gauge, 14, 'Nearest lookup within the range remains approximate.');
  assert.equal(api.getClosestGaugeReferenceByMm(1).gauge, 20);
  assert.equal(api.getClosestGaugeReferenceByMm(1.65 / 3).gauge, 24, 'Fr division roundoff must not exclude a table endpoint.');
  assert.equal(api.getClosestGaugeReferenceByMm(6.3 / 3).gauge, 14);

  for (const [fr, mm] of [[12, '4.00'], [24, '8.00']]) {
    const result = api.render('fr', fr);
    assert.equal(result.mm, `${mm} mm`, 'Exact Fr to mm conversion must be preserved.');
    assert.equal(result.fr, `${fr.toFixed(1)} Fr`);
    assert.equal(result.gauge, 'Outside available Gauge reference');
    assert(!result.gauge.includes('14G'));
    assert(result.note.includes('No Gauge match'));
  }
  const sixFr = api.render('fr', 6);
  assert.equal(sixFr.mm, '2.00 mm');
  assert.equal(sixFr.gauge, 'Closest ~14G (approximate, OD 2.10 mm)');
  const lowEndpoint = api.render('fr', 1.65);
  assert.equal(lowEndpoint.gauge, 'Closest ~24G (approximate, OD 0.55 mm)');
  assert.equal(api.render('fr', 6.3).gauge, 'Closest ~14G (approximate, OD 2.10 mm)');

  for (const [diameter, expectedFr] of [[0.55, '1.7'], [2.10, '6.3'], [4, '12.0'], [8, '24.0']]) {
    const result = api.render('mm', diameter);
    assert.equal(result.mm, `${diameter.toFixed(2)} mm`);
    assert.equal(result.fr, `${expectedFr} Fr`);
    assert.equal(result.gauge.includes('Outside'), diameter > 2.10);
  }
  // Valid zero remains an exact size conversion without receiving a Gauge match.
  assert.equal(api.render('fr', 0).mm, '0.00 mm');
  assert.equal(api.render('fr', 0).gauge, 'Outside available Gauge reference');
  for (const invalid of ['', '-1', 'not-a-number', 'Infinity']) {
    api.render('fr', 24);
    const result = api.render('fr', invalid);
    assert.equal(result.mm, '—');
    assert.equal(result.fr, '—');
    assert.equal(result.gauge, '—', 'Invalid inputs must clear stale out-of-range and Gauge text.');
  }
  api.render('gauge', 14);
  assert.equal(api.render('fr', 24).gauge, 'Outside available Gauge reference');
  assert.equal(api.render('mm', 0.90).gauge, 'Closest ~20G (approximate, OD 0.90 mm)');
  assert.equal(api.render('gauge', 16).gauge, '~16G (approximate reference)');
}

console.log('Unit converter Gauge boundaries and rendering tests passed.');
