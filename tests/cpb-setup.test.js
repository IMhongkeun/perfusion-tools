'use strict';

// CPB Setup prototype (steps 1–3): page wiring and the plan calculations, which must reuse
// the site's existing formulas rather than new ones.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const mainJs = read('main.js');
const html = read('cpb-setup/index.html');

// Returns the source of a top-level `function name(` or `const name =` block, by brace matching.
function extract(name) {
  const starts = [`function ${name}(`, `const ${name} =`];
  const start = starts.map((marker) => mainJs.indexOf(`\n${marker}`)).filter((index) => index >= 0)[0];
  assert(start !== undefined, `Missing ${name} in main.js`);
  // A one-line constant without a block ends at its semicolon.
  const semicolon = mainJs.indexOf(';\n', start);
  const firstBrace = mainJs.indexOf('{', start);
  const firstBracket = mainJs.indexOf('[', start);
  if (mainJs.startsWith('\nconst', start) && (firstBrace < 0 || semicolon < firstBrace) && (firstBracket < 0 || semicolon < firstBracket)) {
    return mainJs.slice(start, semicolon + 1);
  }
  if (mainJs.startsWith('\nconst', start) && firstBracket >= 0 && firstBracket < firstBrace) {
    return mainJs.slice(start, mainJs.indexOf('];', firstBracket) + 2);
  }
  // Skip a function's parameter list (it may hold default objects or destructuring) before finding the body.
  let open = mainJs.indexOf('{', start);
  if (mainJs.startsWith('\nfunction', start)) {
    let parens = 0;
    let i = mainJs.indexOf('(', start);
    for (; i < mainJs.length; i += 1) {
      if (mainJs[i] === '(') parens += 1;
      if (mainJs[i] === ')') parens -= 1;
      if (parens === 0) break;
    }
    open = mainJs.indexOf('{', i);
  }
  let depth = 0;
  for (let i = open; i < mainJs.length; i += 1) {
    if (mainJs[i] === '{') depth += 1;
    if (mainJs[i] === '}') depth -= 1;
    if (depth === 0) {
      const end = mainJs[i + 1] === ';' ? i + 2 : i + 1;
      return mainJs.slice(start, end);
    }
  }
  throw new Error(`Unbalanced braces for ${name}`);
}

// --- Page: a noindex prototype that is not linked from navigation or the sitemap yet ---
assert(html.includes('<meta name="robots" content="noindex, nofollow" />'), 'Prototype must be noindex');
assert(html.includes('<link rel="canonical" href="https://perfusiontools.com/cpb-setup/" />'));
assert(!require('../sitemap-paths').includes('/cpb-setup/'), 'Prototype stays out of the sitemap');
assert(!/id="(side|mob|nav)-cpb-setup"/.test(html) && !mainJs.includes("'/cpb-setup/', label"), 'Prototype is not in the navigation');
assert(!html.includes('aria-current'), 'No other page is marked current on the prototype');
assert(read('scripts/build.js').includes("'cpb-setup'"), 'Build copies the page');
assert.strictEqual(read('dist/cpb-setup/index.html'), html, 'dist copy is in sync');
assert(mainJs.includes("else if (path.includes('cpb-setup')) { key = 'cpb-setup'; }"), 'Router does not fall back to Home');
assert(mainJs.includes("if (hasElement('cpb-setup-page')) initCpbSetupPage();"));

// Every element the page script looks up exists exactly once in the page.
const initSource = extract('initCpbSetupPage');
const cssClassNames = new Set(['cs-chip', 'cs-status', 'cs-status-ok', 'cs-status-low']);
const ids = new Set([...initSource.matchAll(/'(cs-[a-z0-9-]+)'/g)].map((match) => match[1]).filter((name) => !cssClassNames.has(name)));
assert(ids.size > 30, 'Expected the page script to reference its elements');
for (const id of ids) {
  assert.strictEqual(html.split(`id="${id}"`).length - 1, 1, `#${id} must exist once in cpb-setup/index.html`);
}
for (const step of ['patient', 'hct', 'flow']) {
  assert(html.includes(`data-cs-toggle="${step}"`) && html.includes(`id="cs-body-${step}"`), `Step ${step} has a header and a body`);
}
// Live check uses sliders that recalculate while dragged, each with its value readout.
for (const id of ['cs-live-flow', 'cs-live-hb', 'cs-live-pao2']) {
  assert(new RegExp(`id="${id}" type="range"`).test(html), `${id} is a slider`);
  assert(html.includes(`id="${id}-value"`), `${id} shows its value`);
}
assert(!html.includes('data-cs-step='), 'No +/− stepper buttons remain');
assert(/id="cs-live-flow" type="range" min="0\.1"/.test(html), 'Flow slider reaches neonatal flows');
assert(mainJs.includes('if (Number.isFinite(min) && value < min) input.min = String(value);'), 'Slider widens to fit an out-of-range value');
assert(mainJs.includes("liveResult.atTarget !== null"), 'No above/below label without a target');
assert(mainJs.includes("mark.style.display = targetDo2i > 0 ? '' : 'none';"), 'Target mark hidden without a target');
for (const match of html.matchAll(/data-cs-step="([^"]+)"/g)) assert(ids.has(match[1]) || html.includes(`id="${match[1]}"`));

// Review fixes: a cleared live field gives no result (not the plan value); New case resets oxygenation;
// the During-CPB baseline includes RBC product volume in the prime.
assert(initSource.includes("live.flow !== undefined ? live.flow :") && initSource.includes("live.hb !== undefined ? live.hb :"), 'Cleared live inputs are not replaced by the plan');
assert(/resetLive\(\);\n\s*setValue\('cs-sao2', CPB_SETUP_SITE_DEFAULTS\.sao2\);\n\s*setValue\('cs-pao2', CPB_SETUP_SITE_DEFAULTS\.pao2\);/.test(initSource), 'New case resets SaO2 and PaO2');
assert(initSource.includes('primeVolume: primeVolumeMl + primeRbcUnits * (rbc.volume || 0)'), 'On-pump baseline includes RBC prime volume');

// Privacy: storage goes only through the helpers below and saveInstitutionDefaults (RBC unit).
assert(!/localStorage|sessionStorage/.test(initSource), 'No direct storage access');
assert.strictEqual((initSource.match(/saveInstitutionDefaults\(/g) || []).length, 1);
assert(initSource.includes('saveInstitutionDefaults({ rbcUnitVolumeMl: rbc.volume, rbcUnitHctPercent: rbc.hct })'));
assert(!/gtag|clarity/.test(initSource), 'No analytics calls with clinical values');

// --- Calculations reuse the site's formulas ---
const context = { Math, Number, console };
vm.createContext(context);
vm.runInContext([
  'clamp', 'isFiniteNumber', 'BSA', 'computeBSA', 'calcCaO2', 'calcDO2i', 'calcRequiredFlowLmin', 'PATIENT_TYPE_COEFS', 'ebvCoef',
  'createHctErrorResult', 'firstValidationMessage', 'validateHctPositiveNumber', 'validateHctNonNegativeNumber',
  'validateHctFiniteNumber', 'validateHctPercent', 'calculatePreCpbHct', 'computeOnPumpHctAdjustment',
  'CPB_SETUP_HCT_TO_HB_DIVISOR', 'computeCpbSetupPlan', 'computeCpbSetupLiveDo2'
].map((name) => (name === 'CPB_SETUP_HCT_TO_HB_DIVISOR' ? 'const CPB_SETUP_HCT_TO_HB_DIVISOR = 3;' : extract(name))).join('\n')
  + '\nthis.api = { computeCpbSetupPlan, computeCpbSetupLiveDo2, computeOnPumpHctAdjustment };', context);
assert(mainJs.includes('const CPB_SETUP_HCT_TO_HB_DIVISOR = 3;'), 'Hb ≈ Hct ÷ 3');
const { computeCpbSetupPlan, computeCpbSetupLiveDo2 } = context.api;
const close = (actual, expected, digits, label) => assert(Math.abs(actual - expected) < Math.pow(10, -digits), `${label}: ${actual} vs ${expected}`);

const base = {
  patientType: 'adult_m', heightCm: 170, weightKg: 72, bsaMethod: 'Mosteller', preCpbHct: 38, primeVolumeMl: 1200,
  ebvCoefValue: 70, primeRbcUnits: 0, rbcUnitVolumeMl: 300, rbcUnitHctPercent: 60, targetDo2i: 280, sao2: 100, pao2: 250
};
const plan = computeCpbSetupPlan(base);
const bsa = Math.sqrt(170 * 72 / 3600); // Mosteller
const hct = 38 * 5040 / (5040 + 1200); // EBV 72 kg × 70 mL/kg = 5040 mL
const hb = hct / 3;
const cao2 = 1.34 * hb * 1 + 0.0031 * 250;
close(plan.bsa, bsa, 6, 'BSA');
close(plan.bmi, 72 / (1.7 * 1.7), 6, 'BMI');
close(plan.ebvMl, 5040, 6, 'EBV');
close(plan.hct, hct, 6, 'Predicted Hct');
close(plan.hb, hb, 6, 'Hb');
close(plan.plannedFlow, 280 * bsa / (cao2 * 10), 6, 'Planned flow');
assert.strictEqual(plan.hct.toFixed(1), '30.7');
assert.strictEqual(plan.plannedFlow.toFixed(2), '3.56');

// The BSA formula and RBC in the prime follow the inputs.
close(computeCpbSetupPlan({ ...base, bsaMethod: 'DuBois' }).bsa, 0.007184 * Math.pow(170, 0.725) * Math.pow(72, 0.425), 6, 'DuBois');
const withRbc = computeCpbSetupPlan({ ...base, primeRbcUnits: 1, rbcUnitVolumeMl: 280, rbcUnitHctPercent: 55 });
close(withRbc.hct, (5040 * 0.38 + 280 * 0.55) / (5040 + 1200 + 280) * 100, 6, 'Hct with one RBC unit in the prime');

// Missing inputs give no numbers rather than zeros.
const empty = computeCpbSetupPlan({ ...base, heightCm: null, preCpbHct: null });
assert.strictEqual(empty.bsa, null);
assert.strictEqual(empty.hct, null);
assert.strictEqual(empty.plannedFlow, null);
assert.strictEqual(computeCpbSetupPlan({ ...base, targetDo2i: null }).plannedFlow, null);
// Blank oxygenation is missing, not zero.
assert.strictEqual(computeCpbSetupPlan({ ...base, sao2: null }).plannedFlow, null, 'Blank SaO2 gives no planned flow');
assert.strictEqual(computeCpbSetupPlan({ ...base, pao2: null }).plannedFlow, null, 'Blank PaO2 gives no planned flow');
// Incomplete RBC product with RBC in the prime gives a validation message, not a stale value.
const badRbc = computeCpbSetupPlan({ ...base, primeRbcUnits: 1, rbcUnitVolumeMl: null });
assert.strictEqual(badRbc.hct, null);
const noPrime = computeCpbSetupPlan({ ...base, primeVolumeMl: null });
assert.strictEqual(noPrime.hct, null, 'A blank prime is missing, not 0 mL');
assert.strictEqual(noPrime.plannedFlow, null);
assert(/prime volume/i.test(noPrime.hctMessage));
close(computeCpbSetupPlan({ ...base, primeVolumeMl: 0 }).hct, 38, 6, 'An entered 0 mL prime is allowed');
assert(/RBC unit volume/.test(badRbc.hctMessage));

// Live check: DO2i from flow, Hb and PaO2 with the GDP formula; flow needed for the target at that Hb.
const live = computeCpbSetupLiveDo2({ flowLmin: 3.6, hb: 10.2, sao2: 100, pao2: 200, bsa, targetDo2i: 280 });
const liveCao2 = 1.34 * 10.2 + 0.0031 * 200;
close(live.do2i, (3.6 / bsa) * liveCao2 * 10, 6, 'Live DO2i');
close(live.flowForTarget, 280 * bsa / (liveCao2 * 10), 6, 'Flow for target');
assert.strictEqual(live.atTarget, live.do2i >= 280);
assert.strictEqual(computeCpbSetupLiveDo2({ flowLmin: 0, hb: 10, sao2: 100, pao2: 200, bsa, targetDo2i: 280 }), null);
assert.strictEqual(computeCpbSetupLiveDo2({ flowLmin: 3.6, hb: 10, sao2: null, pao2: 200, bsa, targetDo2i: 280 }), null, 'Blank SaO2 gives no live DO2i');
assert(initSource.includes('rbc[field] = value !== null && value > 0 ? value : null;'), 'Invalid RBC edits are not replaced by the previous value');
assert(initSource.includes("setText('cs-rbc-message', 'Not saved: enter both unit volume and unit Hct.');"), 'Incomplete RBC values cannot be saved');

const neonatePlan = computeCpbSetupPlan({ ...base, patientType: 'neonate', heightCm: 55, weightKg: 5, ebvCoefValue: 90, primeVolumeMl: 200, primeRbcUnits: 1, rbcUnitVolumeMl: 300, rbcUnitHctPercent: 60 });
const afterFluid = context.api.computeOnPumpHctAdjustment({ patientType: 'neonate', weightKg: 5, ebvCoefValue: 90, primeVolume: 200 + 300, currentHct: neonatePlan.hct, addedCrystalloid: 100, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60 });
assert.strictEqual(afterFluid.predictedHct.toFixed(1), '33.4', 'Adding 100 mL to the RBC-primed circuit dilutes from the full circuit volume');

// --- Case kept on this device: survives leaving the page, cleared by New case, ignored after 24 h idle ---
const caseContext = { JSON, Number, Object, Date, console, window: {} };
vm.createContext(caseContext);
vm.runInContext(['CPB_SETUP_CASE_STORAGE_KEY', 'CPB_SETUP_CASE_MAX_IDLE_MS', 'CPB_SETUP_CASE_FIELDS', 'getCpbSetupCaseStorage',
  'readCpbSetupCase', 'writeCpbSetupCase', 'clearCpbSetupCase'].map(extract).join('\n')
  + '\nthis.api = { CPB_SETUP_CASE_STORAGE_KEY, CPB_SETUP_CASE_FIELDS, readCpbSetupCase, writeCpbSetupCase, clearCpbSetupCase };', caseContext);
const caseApi = caseContext.api;
const store = new Map();
const fakeStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const hour = 60 * 60 * 1000;
const t0 = Date.UTC(2026, 11, 12, 0, 0, 0);
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: { 'cs-height': '170', 'cs-weight': '72', 'cs-pre-hct': '38' }, live: { flow: 3.6, hb: null }, rbc: { volume: 280, hct: 55 } }, t0, fakeStorage));
const restored = caseApi.readCpbSetupCase(t0 + 5 * hour, fakeStorage);
assert.deepStrictEqual(JSON.parse(JSON.stringify(restored.fields)), { 'cs-height': '170', 'cs-weight': '72', 'cs-pre-hct': '38' });
assert.deepStrictEqual(JSON.parse(JSON.stringify(restored.live)), { flow: 3.6, hb: null }, 'A cleared live field stays cleared after restore');
assert.deepStrictEqual(JSON.parse(JSON.stringify(restored.rbc)), { volume: 280, hct: 55 });
assert.strictEqual(restored.startedAt, t0);
assert.strictEqual(caseApi.readCpbSetupCase(t0 + 25 * hour, fakeStorage), null, 'A case idle for more than 24 h is dropped');
assert(!store.has(caseApi.CPB_SETUP_CASE_STORAGE_KEY), 'The expired case is removed');
store.set(caseApi.CPB_SETUP_CASE_STORAGE_KEY, JSON.stringify({ version: 1, savedAt: t0, fields: { 'cs-height': '170', patientName: 'X', 'cs-weight': 72 } }));
assert.deepStrictEqual(JSON.parse(JSON.stringify(caseApi.readCpbSetupCase(t0, fakeStorage).fields)), { 'cs-height': '170' }, 'Only known page fields (as text) are restored');
caseApi.clearCpbSetupCase(fakeStorage);
assert(!store.has(caseApi.CPB_SETUP_CASE_STORAGE_KEY));
store.set(caseApi.CPB_SETUP_CASE_STORAGE_KEY, '{broken');
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage), null);
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
assert.strictEqual(caseApi.readCpbSetupCase(t0, blocked), null);
assert.strictEqual(caseApi.writeCpbSetupCase({ fields: {} }, t0, blocked), false);
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: {}, live: {}, rbc: { volume: null, hct: 55 } }, t0, fakeStorage));
assert.deepStrictEqual(JSON.parse(JSON.stringify(caseApi.readCpbSetupCase(t0, fakeStorage).rbc)), { volume: null, hct: 55 }, 'An incomplete RBC spec is restored as incomplete');
assert(initSource.includes('rbc: { volume: rbc.volume > 0 ? rbc.volume : null, hct: rbc.hct > 0 ? rbc.hct : null } }'));
for (const id of caseApi.CPB_SETUP_CASE_FIELDS) assert(html.includes(`id="${id}"`), `${id} is a page field`);
assert(initSource.includes('clearCpbSetupCase();\n      caseState.startedAt = null;'), 'New case clears the kept case');
assert(initSource.includes("setValue('cs-pttype', 'adult_m');\n      applyProtocolDefaults();"), 'New case restores prime, target DO2i and BSA formula defaults');
assert(initSource.includes('saveCase();\n  };'), 'Every recalculation keeps the case up to date');

console.log('CPB setup tests passed.');
