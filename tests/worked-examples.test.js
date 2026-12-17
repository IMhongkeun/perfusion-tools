'use strict';

// Worked examples on the LBM, Priming Volume and Unit Converter pages must match
// what the calculators in main.js actually compute and display.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const read = relativePath => fs.readFileSync(path.join(root, relativePath), 'utf8');

function functionSource(name) {
  const start = mainSource.indexOf(`function ${name}(`);
  assert(start >= 0, `main.js must define ${name}()`);
  let depth = 0;
  let index = mainSource.indexOf(') {', start) + 2;
  for (; index < mainSource.length; index += 1) {
    if (mainSource[index] === '{') depth += 1;
    else if (mainSource[index] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return mainSource.slice(start, index + 1);
}

const context = {};
vm.createContext(context);
vm.runInContext(`${mainSource.slice(mainSource.indexOf('const BSA = {'), mainSource.indexOf('function computeBSA('))}
${['computeBSA', 'computeLBM', 'calculatePrimingVolumeMl', 'convertLengthToMeters'].map(functionSource).join('\n')}
this.api = { computeBSA, computeLBM, calculatePrimingVolumeMl, convertLengthToMeters };`, context);
const { computeBSA, computeLBM, calculatePrimingVolumeMl, convertLengthToMeters } = context.api;

function workedExampleSection(html, title) {
  const start = html.indexOf(`<h2 class="calculator-lower-title">${title}</h2>`);
  assert(start >= 0, `${title} section must exist`);
  return html.slice(start, html.indexOf('</section>', start));
}

function assertShows(section, text, label) {
  assert(section.includes(text), `${label}: expected "${text}"`);
}

// --- LBM: 170 cm, 100 kg, male, Boer, Mosteller, CI 2.4 ---
{
  for (const file of ['lbm/index.html', 'dist/lbm/index.html']) {
    const section = workedExampleSection(read(file), 'Worked example: actual vs lean BSA flow in obesity');
    const lbm = computeLBM({ sex: 'male', h: 170, w: 100, formula: 'Boer' });
    const hume = computeLBM({ sex: 'male', h: 170, w: 100, formula: 'Hume' });
    const actualBsa = computeBSA(170, 100, 'Mosteller');
    const leanBsa = computeBSA(170, lbm, 'Mosteller');
    const cardiacIndex = 2.4;
    assertShows(section, `LBM = ${lbm.toFixed(2)} kg`, 'Boer LBM');
    assertShows(section, `Displayed LBM = ${lbm.toFixed(1)} kg`, 'Displayed LBM');
    assertShows(section, `BMI ${(100 / (1.7 * 1.7)).toFixed(1)} kg/m²`, 'BMI');
    assertShows(section, `Displayed = ${actualBsa.toFixed(2)} m² (actual) and ${leanBsa.toFixed(2)} m² (lean)`, 'BSA');
    assertShows(section, `= ${(actualBsa * cardiacIndex).toFixed(2)} L/min`, 'Actual flow');
    assertShows(section, `= ${(leanBsa * cardiacIndex).toFixed(2)} L/min`, 'Lean flow');
    assertShows(section, `Difference ≈ ${(actualBsa * cardiacIndex - leanBsa * cardiacIndex).toFixed(2)} L/min`, 'Flow difference');
    assertShows(section, `lean body mass is ${hume.toFixed(1)} kg`, 'Hume LBM');
  }
}

// --- Priming volume: 200 cm of 1/2" + 200 cm of 3/8" + 260 mL oxygenator ---
{
  const html = read('priming-volume/index.html');
  assert.strictEqual(read('dist/priming-volume/index.html'), html, 'Priming source and dist must match.');
  const section = workedExampleSection(html, 'Worked example: tubing and oxygenator prime');
  const lengthM = convertLengthToMeters(200, 'cm');
  const halfInch = calculatePrimingVolumeMl(12.7, lengthM, 1);
  const threeEighths = calculatePrimingVolumeMl(9.525, lengthM, 1);
  assertShows(section, `V = ${halfInch.toFixed(1)} mL`, '1/2" segment');
  assertShows(section, `V = ${threeEighths.toFixed(1)} mL`, '3/8" segment');
  assertShows(section, `Tubing subtotal = ${halfInch.toFixed(1)} + ${threeEighths.toFixed(1)} = ${(halfInch + threeEighths).toFixed(1)} mL`, 'Tubing subtotal');
  assertShows(section, `Total estimated prime volume = ${(halfInch + threeEighths + 260).toFixed(1)} mL`, 'Total');
  assert(html.includes('Medtronic Affinity Fusion — 260 mL'), 'The example uses an existing oxygenator preset.');

  const table = workedExampleSection(html, 'Volume per length by tubing size');
  for (const [label, idMm] of [['1/2"', 12.7], ['3/8"', 9.525], ['1/4"', 6.35], ['3/16"', 4.7625], ['3/32"', 2.38125], ['1/16"', 1.5875]]) {
    const perMetre = calculatePrimingVolumeMl(idMm, 1, 1);
    const perTenCm = calculatePrimingVolumeMl(idMm, 0.1, 1);
    assertShows(table, `>${label}</td><td class="py-1.5 pr-4">${idMm}</td><td class="py-1.5 pr-4">${perMetre.toFixed(2)}</td><td class="py-1.5">${perTenCm.toFixed(2)}</td>`, `${label} row`);
  }
}

// --- Unit converter: same factors and display precision as updateUnitConverter*() ---
{
  const html = read('unit-converter/index.html');
  assert.strictEqual(read('dist/unit-converter/index.html'), html, 'Unit converter source and dist must match.');
  const section = workedExampleSection(html, 'Worked examples');
  assert(mainSource.includes('mmhgOutput.textContent = mmhgValue.toFixed(1);') && mainSource.includes('kpaClinicalOutput.textContent = kpaValue.toFixed(2);'),
    'Display precision described in the Rounding note must match the converter.');
  const mmHgToKpa = value => value * 0.133322;
  const kpaToCmH2O = kpa => kpa * 7.50062 * 1.35951;
  assertShows(section, `= ${(4500 / 70).toFixed(2)} mL/kg/min`, 'Flow index');
  assertShows(section, `= ${mmHgToKpa(300).toFixed(2)} kPa`, '300 mmHg in kPa');
  assertShows(section, `= ${kpaToCmH2O(mmHgToKpa(300)).toFixed(1)} cmH₂O`, '300 mmHg in cmH₂O');
  assertShows(section, `−60 mmHg = −${Math.abs(mmHgToKpa(-60)).toFixed(2)} kPa = −${Math.abs(kpaToCmH2O(mmHgToKpa(-60))).toFixed(1)} cmH₂O`, 'Negative pressure');
  assertShows(section, `= ${(50 * 6.89476).toFixed(2)} kPa`, '50 psi in kPa');
  assertShows(section, `= ${(50 * 6.89476 / 100).toFixed(2)} bar`, '50 psi in bar');
  assertShows(section, `= ${(154 / 2.2046226218).toFixed(1)} kg`, '154 lb in kg');
  assertShows(section, `= ${(67 * 2.54).toFixed(1)} cm`, '67 in in cm');
  assertShows(section, `= ${(6.2 / 0.6206).toFixed(1)} g/dL`, '6.2 mmol/L in g/dL');
  assertShows(section, `= ${(24 / 3).toFixed(2)} mm`, '24 Fr in mm');
  assertShows(section, `= ${(0.375 * 25.4).toFixed(3)} mm`, '3/8" in mm');
  assertShows(section, `= ${(0.375 * 25.4 * 3).toFixed(1)} Fr`, '3/8" Fr-equivalent');
  assertShows(section, `A 28 Fr cannula is ${(28 / 3).toFixed(2)} mm across the outside`, '28 Fr in mm');
}

// --- Cannula Pressure Drop: EOPA Arterial (non-3D) 20 Fr vs 22 Fr at 4.0 L/min ---
{
  const html = read('cannula-pressure-drop/index.html');
  assert.strictEqual(read('dist/cannula-pressure-drop/index.html'), html, 'Cannula source and dist must match.');
  const section = workedExampleSection(html, 'Worked example: EOPA 20 Fr vs 22 Fr at the same flow');
  const dataset = JSON.parse(read('data/cannula-pressure-drop.json'));
  const cannulaContext = {};
  vm.createContext(cannulaContext);
  vm.runInContext(`const PRESSURE_DROP_EXACT_FLOW_TOLERANCE = 1e-6;
${['getValidPressureDropPoints', 'findExactPressureDropPoint', 'interpolatePressureDrop'].map(functionSource).join('\n')}
this.interpolatePressureDrop = interpolatePressureDrop;`, cannulaContext);
  const targetFlow = 4.0;
  const results = {};
  for (const size of ['20 Fr', '22 Fr']) {
    const entry = dataset.items.find(item => item.manufacturer === 'Medtronic' && item.model === 'EOPA Arterial Cannulae' && item.size === size);
    assert(entry, `EOPA Arterial ${size} must exist`);
    const points = entry.points.slice().sort((a, b) => a.flow - b.flow);
    const rightIndex = points.findIndex(point => point.flow > targetFlow);
    const left = points[rightIndex - 1];
    const right = points[rightIndex];
    const result = cannulaContext.interpolatePressureDrop(points, targetFlow);
    assert.strictEqual(result.state, 'interpolated', `${size} at 4.0 L/min is interpolated, not a digitized point`);
    const ratio = (targetFlow - left.flow) / (right.flow - left.flow);
    assertShows(section, `Digitized points: ${left.flow.toFixed(2)} L/min → ${left.pressureDrop.toFixed(1)} mmHg; ${right.flow.toFixed(2)} L/min → ${right.pressureDrop.toFixed(1)} mmHg`, `${size} bracketing points`);
    assertShows(section, `× ${ratio.toFixed(2)} = ${result.value.toFixed(1)} mmHg (interpolated)`, `${size} interpolation`);
    results[size] = result.value;
  }
  assertShows(section, `Difference = ${results['20 Fr'].toFixed(1)} − ${results['22 Fr'].toFixed(1)} = ${(results['20 Fr'] - results['22 Fr']).toFixed(1)} mmHg`, 'Difference');
  assertShows(section, `≈ ${(results['20 Fr'] / results['22 Fr']).toFixed(1)}`, 'Ratio');
  assert(section.includes('href="/circuit-pressure/"'), 'The example links to Circuit Pressure & Drainage.');
}

console.log('All worked-example tests passed.');
