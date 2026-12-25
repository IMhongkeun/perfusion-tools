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

// --- Page: public, indexable, and listed in every page's navigation ---
assert(!/name="robots"/.test(html) && !/robots:/.test(html), 'Public page must not carry a robots restriction');
assert(!/\(prototype\)|setup prototype/i.test(html), 'Prototype labels must be removed');
assert(html.includes('<link rel="canonical" href="https://perfusiontools.com/cpb-setup/" />'));
assert(require('../sitemap-paths').includes('/cpb-setup/'), 'Page must be in the sitemap');
assert(read('sw.js').includes("  '/cpb-setup/',\n"), 'Page must be precached for offline use');
assert(mainJs.includes("{ path: '/cpb-setup/', category: 'flow'"), 'Page must be in the calculator directory');
assert(mainJs.includes("{ path: '/cpb-setup/', label: 'CPB Setup' }"), 'Page must be in the standalone top nav');
assert(mainJs.includes("'cpb-setup': ['nav-cpb-setup', 'side-cpb-setup', 'mob-cpb-setup']"));
const standaloneBlock = mainJs.slice(mainJs.indexOf('const standaloneRoutes = new Set(['), mainJs.indexOf(']);', mainJs.indexOf('const standaloneRoutes = new Set([')));
assert(standaloneBlock.includes("'/cpb-setup/'") && standaloneBlock.includes("'/cpb-setup',"), 'Nav links must load the standalone page');
const navPages = require('child_process').execSync('git ls-files "*.html"', { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).split('\n')
  .filter(file => file && !file.startsWith('dist/') && read(file).includes('id="side-cannula-pressure-drop"'));
assert(navPages.length >= 20, 'Expected the shared navigation on every public page');
for (const file of navPages) {
  const page = read(file);
  assert.strictEqual((page.match(/id="side-cpb-setup"/g) || []).length, 1, `${file} sidebar must link the page once`);
  assert.strictEqual((page.match(/id="mob-cpb-setup"/g) || []).length, 1, `${file} mobile nav must link the page once`);
}
assert(/id="side-cpb-setup" aria-current="page" class="[^"]*text-accent-600/.test(html), 'Own sidebar link is active');
assert(/id="mob-cpb-setup" aria-current="page" class="[^"]*text-accent-600/.test(html), 'Own mobile link is active');
const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
const medicalPage = JSON.parse(ldMatch[1])['@graph'].find(node => node['@type'] === 'MedicalWebPage');
assert.strictEqual(medicalPage.url, 'https://perfusiontools.com/cpb-setup/');
assert(/^\d{4}-\d{2}-\d{2}$/.test(medicalPage.dateModified), 'dateModified drives the sitemap lastmod');
assert(read('scripts/build.js').includes("'cpb-setup'"), 'Build copies the page');
assert.strictEqual(read('dist/cpb-setup/index.html'), html, 'dist copy is in sync');
assert(mainJs.includes("else if (path.includes('cpb-setup')) { key = 'cpb-setup'; }"), 'Router does not fall back to Home');
assert(mainJs.includes("if (hasElement('cpb-setup-page')) initCpbSetupPage();"));

// Every element the page script looks up exists exactly once in the page.
const initSource = extract('initCpbSetupPage');
const cssClassNames = new Set(['cs-chip', 'cs-status', 'cs-status-ok', 'cs-status-low', 'cs-site-dot', 'cs-site-chip', 'cs-mini-chip', 'cs-cann-block',
  'cs-cann-block-head', 'cs-cann-block-title', 'cs-cann-row-tools', 'cs-graft', 'cs-note', 'cs-cann-selected', 'cs-cann-list', 'cs-cann-group',
  'cs-cann-group-name', 'cs-cann-group-meta', 'cs-cann-sizes', 'cs-size-btn', 'cs-size-label', 'cs-size-dp', 'cs-sum-line', 'cs-site-popup', 'cs-hidden',
  'cs-out', 'cs-result', 'cs-result-main', 'cs-result-detail', 'cs-cann-flow-strong']);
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
assert(mainJs.includes("if (id !== 'cs-live-flow' && Number.isFinite(min) && value < min) input.min = String(value);"), 'Slider widens to fit an out-of-range value');
assert(mainJs.includes('const flowRange = getCpbSetupFlowSliderRange(scale, liveFlow);'), 'Flow slider range is recomputed from its scale and the live flow, not carried over');
assert(!mainJs.includes('flowScaleKey'), 'Flow slider range is not cached between renders');
assert(mainJs.includes("liveResult.atTarget !== null"), 'No above/below label without a target');
assert(mainJs.includes("mark.style.display = targetDo2i > 0 ? '' : 'none';"), 'Target mark hidden without a target');
for (const match of html.matchAll(/data-cs-step="([^"]+)"/g)) assert(ids.has(match[1]) || html.includes(`id="${match[1]}"`));

// Review fixes: a cleared live field gives no result (not the plan value); New case resets oxygenation;
// the During-CPB baseline includes RBC product volume in the prime.
assert(initSource.includes("live.flow !== undefined ? live.flow :") && initSource.includes("live.hb !== undefined ? live.hb :"), 'Cleared live inputs are not replaced by the plan');
assert(/resetLive\(\);\n\s*setValue\('cs-sao2', CPB_SETUP_SITE_DEFAULTS\.sao2\);\n\s*setValue\('cs-pao2', CPB_SETUP_SITE_DEFAULTS\.pao2\);/.test(initSource), 'New case resets SaO2 and PaO2');
assert(initSource.includes('? Math.max(primeVolumeMl, primeRbcUnits * (rbc.volume || 0))\n        : primeVolumeMl + primeRbcUnits * (rbc.volume || 0)'), 'On-pump baseline reflects additive or crystalloid-replaced RBC prime volume');
assert(/id="cs-prime-replace-crystalloid" type="checkbox"/.test(html) && !/id="cs-prime-replace-crystalloid"[^>]*\bchecked\b/.test(html), 'CPB Setup crystalloid prime deduction starts unchecked');
assert(/id="cs-whatif-match-rbc-hf" type="checkbox" checked/.test(html), 'CPB Setup during-CPB RBC-matched HF starts checked');
assert(initSource.includes("if (storedCase.fields['cs-whatif-match-rbc-hf'] === undefined) setValue('cs-whatif-match-rbc-hf', false);"), 'Older saved CPB Setup cases without the auto-HF field preserve non-auto-HF behavior');

// Privacy: storage goes only through the helpers below and saveInstitutionDefaults (RBC unit).
assert(!/localStorage|sessionStorage/.test(initSource), 'No direct storage access');
assert.strictEqual((initSource.match(/saveInstitutionDefaults\(/g) || []).length, 1);
assert(initSource.includes('saveInstitutionDefaults({ rbcUnitVolumeMl: rbc.volume, rbcUnitHctPercent: rbc.hct })'));
assert(!/gtag|clarity/.test(initSource), 'No analytics calls with clinical values');
assert(initSource.indexOf('primeVolumeMl < 0 || primeRbcUnits < 0') > 0
  && initSource.indexOf('primeVolumeMl < 0 || primeRbcUnits < 0') < initSource.indexOf('Math.max(primeVolumeMl'),
  'Negative prime entries are rejected before the during-CPB baseline can clamp them');

// Empty optional entries are distinct from malformed numeric fields.
const hctInputContext = {};
vm.createContext(hctInputContext);
vm.runInContext(['readCpbSetupHctNumber', 'computeCpbSetupNetIoChange'].map(extract).join('\n')
  + '\nthis.api = { readCpbSetupHctNumber, computeCpbSetupNetIoChange };', hctInputContext);
const hctInputs = hctInputContext.api;
assert.strictEqual(hctInputs.readCpbSetupHctNumber({ value: '', validity: { badInput: false } }), null);
assert(Number.isNaN(hctInputs.readCpbSetupHctNumber({ value: '', validity: { badInput: true } })));
assert(Number.isNaN(hctInputs.readCpbSetupHctNumber({ value: 'not a number' })));
assert.strictEqual(hctInputs.computeCpbSetupNetIoChange(null, null), 0);
assert.strictEqual(hctInputs.computeCpbSetupNetIoChange(500, 200), 300);
assert.strictEqual(hctInputs.computeCpbSetupNetIoChange(200, 500), -300);
assert(Number.isNaN(hctInputs.computeCpbSetupNetIoChange(NaN, 0)));
assert(Number.isNaN(hctInputs.computeCpbSetupNetIoChange(0, -1)));
assert(initSource.includes("const primeRbcUnits = hctNumberValue('cs-prime-rbc-units') ?? 0;"));
assert(initSource.includes("const currentHct = hctNumberValue('cs-cur-hct');"));
assert(initSource.includes("const netIoChange = computeCpbSetupNetIoChange("));
assert(initSource.includes("].some(Number.isNaN)) {\n      showResult('cs-whatif-result', null,"));
assert(initSource.includes("Invalid numeric entry: changes are not saved until corrected."));
assert(!html.includes('id="cs-net-io"'));
assert(html.includes('Fluid balance since CPB start (optional)'), 'The fluid balance heading matches the Predicted Hct page');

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
const withRbcFixedPrime = computeCpbSetupPlan({ ...base, primeRbcUnits: 1, rbcUnitVolumeMl: 280, rbcUnitHctPercent: 55, replaceCrystalloidInPrime: true });
close(withRbcFixedPrime.hct, (5040 * 0.38 + 280 * 0.55) / (5040 + 1200) * 100, 6, 'Hct with crystalloid deduction keeps total prime fixed at 1200 mL');
assert.strictEqual(withRbcFixedPrime.effectiveCrystalloidPrimeMl, 920);
assert.strictEqual(withRbcFixedPrime.effectivePrimeVolumeMl, 1200);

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
// The status compares the displayed integers, as on the GDP page: 279.82 shows as 280, so it is at target 280.
const edgeBsa = Math.sqrt(170 * 72 / 3600);
const edge = computeCpbSetupLiveDo2({ flowLmin: 4.55, hb: 8, sao2: 100, pao2: 200, bsa: edgeBsa, targetDo2i: 280 });
close(edge.do2i, 279.824, 3, 'DO2i just under the target');
assert.strictEqual(edge.atTarget, true, 'DO2i shown as 280 is not below target 280');
assert.strictEqual(computeCpbSetupLiveDo2({ flowLmin: 4.54, hb: 8, sao2: 100, pao2: 200, bsa: edgeBsa, targetDo2i: 280 }).atTarget, false);
assert.strictEqual(computeCpbSetupLiveDo2({ flowLmin: 0, hb: 10, sao2: 100, pao2: 200, bsa, targetDo2i: 280 }), null);
assert.strictEqual(computeCpbSetupLiveDo2({ flowLmin: 3.6, hb: 10, sao2: null, pao2: 200, bsa, targetDo2i: 280 }), null, 'Blank SaO2 gives no live DO2i');
assert(initSource.includes('rbc[field] = value !== null && value > 0 ? value : null;'), 'Invalid RBC edits are not replaced by the previous value');
assert(initSource.includes("setText('cs-rbc-message', 'Not saved: enter both unit volume and unit Hct.');"), 'Incomplete RBC values cannot be saved');

const neonatePlan = computeCpbSetupPlan({ ...base, patientType: 'neonate', heightCm: 55, weightKg: 5, ebvCoefValue: 90, primeVolumeMl: 200, primeRbcUnits: 1, rbcUnitVolumeMl: 300, rbcUnitHctPercent: 60 });
const afterFluid = context.api.computeOnPumpHctAdjustment({ patientType: 'neonate', weightKg: 5, ebvCoefValue: 90, primeVolume: 200 + 300, currentHct: neonatePlan.hct, addedCrystalloid: 100, rbcUnits: 0, rbcUnitVol: 300, rbcUnitHct: 60 });
assert.strictEqual(afterFluid.predictedHct.toFixed(1), '33.4', 'Adding 100 mL to the RBC-primed circuit dilutes from the full circuit volume');
const excessiveUf = context.api.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, ebvCoefValue: 70, primeVolume: 1200, currentHct: 24, ultrafiltrationRemoved: 5000 });
assert.strictEqual(excessiveUf.predictedHct, null, 'Excessive HF removal during CPB must not produce Hct > 100% or fabricated Hb');
assert(excessiveUf.validationMessage.includes('total RBC volume') && excessiveUf.validationMessage.includes('100%'));
const volumeNeutralRbc = context.api.computeOnPumpHctAdjustment({ patientType: 'adult_m', weightKg: 70, ebvCoefValue: 70, primeVolume: 1200, currentHct: 25, rbcUnits: 1, rbcUnitVol: 300, rbcUnitHct: 60, ultrafiltrationRemoved: 0, matchRbcWithHf: true });
assert.strictEqual(volumeNeutralRbc.finalTotalVolume, 6100, 'RBC-matched HF keeps total circuit volume unchanged');
assert.strictEqual(volumeNeutralRbc.autoHfRemoved, 300);
assert.strictEqual(volumeNeutralRbc.totalHfRemoved, 300);
close(volumeNeutralRbc.predictedHct, (6100 * 0.25 + 300 * 0.60) / 6100 * 100, 6, 'Volume-neutral RBC transfusion Hct');

// --- Case kept on this device: survives leaving the page, cleared by New case, ignored after 24 h idle ---
const caseContext = { JSON, Number, Object, Date, console, window: {} };
vm.createContext(caseContext);
vm.runInContext(['CPB_SETUP_PATIENT_LABELS', 'CPB_SETUP_CASE_STORAGE_KEY', 'CPB_SETUP_CASE_MAX_IDLE_MS', 'CPB_SETUP_CASE_FIELDS', 'getCpbSetupCaseStorage',
  'CPB_SETUP_ARTERIAL_SITES', 'CPB_SETUP_VENOUS_SITES', 'CPB_SETUP_GRAFT_SIZES_MM', 'CPB_SETUP_DEFAULT_SVC_SPLIT',
  'createCpbSetupCannulaState', 'sanitizeCpbSetupCannulaState',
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
for (const [legacy, added, removed] of [['350', '350', '0'], ['-350', '0', '350'], ['0', '0', '0']]) {
  fakeStorage.setItem(caseApi.CPB_SETUP_CASE_STORAGE_KEY, JSON.stringify({ version: 1, savedAt: t0, fields: { 'cs-net-io': legacy } }));
  const migrated = caseApi.readCpbSetupCase(t0, fakeStorage).fields;
  assert.strictEqual(migrated['cs-net-io-added'], added);
  assert.strictEqual(migrated['cs-net-io-removed'], removed);
  assert.strictEqual(migrated['cs-net-io'], undefined);
}
fakeStorage.setItem(caseApi.CPB_SETUP_CASE_STORAGE_KEY, JSON.stringify({ version: 1, savedAt: t0, fields: { 'cs-net-io': '-350', 'cs-net-io-added': '500', 'cs-net-io-removed': '200' } }));
const currentFields = caseApi.readCpbSetupCase(t0, fakeStorage).fields;
assert.strictEqual(currentFields['cs-net-io-added'], '500');
assert.strictEqual(currentFields['cs-net-io-removed'], '200');
caseApi.clearCpbSetupCase(fakeStorage);
assert(!store.has(caseApi.CPB_SETUP_CASE_STORAGE_KEY));
store.set(caseApi.CPB_SETUP_CASE_STORAGE_KEY, '{broken');
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage), null);
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
assert.strictEqual(caseApi.readCpbSetupCase(t0, blocked), null);
assert.strictEqual(caseApi.writeCpbSetupCase({ fields: {} }, t0, blocked), false);
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: {}, live: {}, rbc: { volume: null, hct: 55 } }, t0, fakeStorage));
assert.deepStrictEqual(JSON.parse(JSON.stringify(caseApi.readCpbSetupCase(t0, fakeStorage).rbc)), { volume: null, hct: 55 }, 'An incomplete RBC spec is restored as incomplete');
assert(initSource.includes('rbc: { volume: rbc.volume > 0 ? rbc.volume : null, hct: rbc.hct > 0 ? rbc.hct : null }, cannula, givenManual: !hepGivenFollowsPlan, ufhReviewFrom, ufhReviewEntries }'));
// Initial UFH given follows the step 5 plan until typed; the choice survives a reload; older cases keep their value.
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: { 'cs-hep-given': '18000' }, live: {}, rbc: null, givenManual: true }, t0, fakeStorage));
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage).givenManual, true, 'A typed amount stays typed after reload');
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: { 'cs-hep-given': '21000' }, live: {}, rbc: null }, t0, fakeStorage));
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage).givenManual, false);
fakeStorage.setItem(caseApi.CPB_SETUP_CASE_STORAGE_KEY, JSON.stringify({ version: 1, startedAt: t0, savedAt: t0, fields: { 'cs-hep-given': '20000' } }));
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage).givenManual, null, 'Older cases have no flag');
assert(initSource.includes("String(storedCase.fields?.['cs-hep-given'] ?? '').trim() === '');"), 'An older case with an entered amount keeps it');
assert(initSource.includes("if (givenInput) givenInput.addEventListener('input', () => { hepGivenFollowsPlan = false; });"), 'Typing an amount stops following the plan');
assert(initSource.includes("toggleHidden('cs-hep-use-plan', !plannedBolus || givenIsPlan);") && initSource.includes("const planNote = givenIsPlan && basis !== 'custom' ? ', initial = planned bolus' : '';"), 'The protamine result says when the initial UFH is the plan');
for (const id of caseApi.CPB_SETUP_CASE_FIELDS) assert(html.includes(`id="${id}"`), `${id} is a page field`);
assert(initSource.includes('clearCpbSetupCase();\n      caseState.startedAt = null;'), 'New case clears the kept case');
assert(initSource.includes("setValue('cs-pttype', 'adult_m');\n      applyProtocolDefaults();"), 'New case restores prime, target DO2i and BSA formula defaults');
assert(initSource.includes('saveCase();\n  };'), 'Every recalculation keeps the case up to date');

// --- Step 4: cannulation ---
const cannulaData = JSON.parse(read('data/cannula-pressure-drop.json')).items;
const cannContext = { Math, Number, String, Object, Array, JSON, console };
vm.createContext(cannContext);
vm.runInContext(['isFiniteNumber', 'normalizePressureDropSeries', 'normalizePressureDropEntry', 'getPressureDropSeries',
  'PRESSURE_DROP_EXACT_FLOW_TOLERANCE', 'PRESSURE_DROP_ENDPOINT_MAX_GAP_L_MIN', 'PRESSURE_DROP_ENDPOINT_EPSILON',
  'getValidPressureDropPoints', 'findExactPressureDropPoint', 'getPressureDropVerifiedEndpointFlow', 'interpolatePressureDrop',
  'interpolatePressureDropForEntry', 'CPB_SETUP_ARTERIAL_SITES', 'CPB_SETUP_VENOUS_SITES', 'CPB_SETUP_CANNULA_KIND_LABELS',
  'CPB_SETUP_PEDIATRIC_KINDS', 'CPB_SETUP_UPPER_VENOUS_SITES', 'cpbSetupHasUpperSplit',
  'CPB_SETUP_CANNULA_GROUPS', 'CPB_SETUP_GRAFT_CONNECTORS', 'CPB_SETUP_GRAFT_SIZES_MM', 'CPB_SETUP_DEFAULT_SVC_SPLIT',
  'cpbSetupCannulaGroupFor', 'cpbSetupCannulaSizeLabel', 'cpbSetupCannulaFr', 'cpbSetupCannulaMedium', 'cpbSetupCannulaKey',
  'buildCpbSetupCannulaCatalog', 'cpbSetupCannulaDeltaP', 'cpbSetupVenousShares', 'cpbSetupVenousConfigLabel',
  'createCpbSetupCannulaState', 'sanitizeCpbSetupCannulaState'].map(extract).join('\n')
  + '\nthis.api = { normalizePressureDropEntry, interpolatePressureDropForEntry, getPressureDropSeries, CPB_SETUP_UPPER_VENOUS_SITES, CPB_SETUP_CANNULA_GROUPS, CPB_SETUP_ARTERIAL_SITES, CPB_SETUP_VENOUS_SITES, cpbSetupCannulaSizeLabel, cpbSetupCannulaFr, buildCpbSetupCannulaCatalog, cpbSetupCannulaDeltaP, cpbSetupVenousShares, cpbSetupVenousConfigLabel, sanitizeCpbSetupCannulaState };', cannContext);
const cann = cannContext.api;
const normalized = cannulaData.map(cann.normalizePressureDropEntry);
const catalog = cann.buildCpbSetupCannulaCatalog(normalized);
// Every listed group matches real data; no dual-lumen ECMO, aortic root or cardioplegia cannula is listed.
assert.strictEqual(catalog.length, cann.CPB_SETUP_CANNULA_GROUPS.length, 'Every cannula group matches data entries');
const listed = catalog.flatMap(group => group.options.map(option => option.entry));
assert(listed.length >= 140, `Expected most adult CPB cannulas to be listed (${listed.length})`);
for (const entry of listed) {
  assert(!/Avalon|Aortic Root|Coronary Ostia|Retrograde/i.test(entry.model), `${entry.model} is not a CPB site cannula`);
}
for (const entry of normalized) {
  if (/^(Arterial Femoral|Aortic Arch|Optiflow|EOPA|Select|MC2|DLP Single|DLP Right|DLP Malleable|DLP Pediatric|Bio-Medicus NextGen Pediatric)/.test(entry.model)) {
    // A variant merged into a same-size, same-curve button is listed through its twin.
    assert(listed.includes(entry) || catalog.some(group => group.options.some(option => option.codes.includes(entry.cannulaOrderCode))), `${entry.model} ${entry.size} should be listed`);
  }
}
// Medtronic comes first within every kind.
for (const kind of Object.keys(cannContext.CPB_SETUP_CANNULA_KIND_LABELS || {})) void kind;
const kinds = [...new Set(catalog.map(group => group.kind))];
for (const kind of kinds) {
  const makers = catalog.filter(group => group.kind === kind).map(group => group.manufacturer);
  const firstOther = makers.findIndex(maker => maker !== 'Medtronic');
  if (makers.includes('Medtronic')) assert(firstOther < 0 || makers.lastIndexOf('Medtronic') < firstOther, `Medtronic first for ${kind}`);
}
// Every option key and chip label is unique within its group, and keys are unique overall.
const keys = new Set();
for (const group of catalog) {
  const labels = group.options.map(option => option.label);
  assert.strictEqual(new Set(labels).size, labels.length, `Duplicate size label in ${group.name}: ${labels}`);
  for (const option of group.options) { assert(!keys.has(option.key), `Duplicate key ${option.key}`); keys.add(option.key); }
}
assert.strictEqual(cann.cpbSetupCannulaSizeLabel('22 Fr distal / 22 Fr proximal'), '22/22 Fr');
assert.strictEqual(cann.cpbSetupCannulaSizeLabel('PAS 1515 · 15 Fr / 5.0 mm · 15 cm'), '15 Fr · 15 cm');
assert.strictEqual(cann.cpbSetupCannulaSizeLabel('16 Fr / 5.2 mm'), '16 Fr');
assert.strictEqual(cann.cpbSetupCannulaSizeLabel('28/36 Fr'), '28/36 Fr');
assert.strictEqual(cann.cpbSetupCannulaFr('28/36 Fr'), 28);
assert.strictEqual(cann.cpbSetupCannulaFr('PVL 2155'), null);
// Site lists: SVC never lists femoral cannulas; RA lists two-stage only; femoral veins list femoral venous only.
const siteKinds = Object.fromEntries(cann.CPB_SETUP_VENOUS_SITES.map(site => [site.id, site.kinds]));
assert(!siteKinds.svc.includes('ven-femoral') && JSON.stringify(siteKinds.ra) === '["ven-twostage"]' && JSON.stringify(siteKinds.rfv) === '["ven-femoral","ven-ped-perc"]');
assert(siteKinds.ivc.includes('ven-femoral'));
// Rt IJV drains the SVC: adults the Medtronic NextGen (jugular venous curve) only, children NextGen pediatric arterial or venous;
// femoral veins also take pediatric venous.
assert.deepStrictEqual(JSON.parse(JSON.stringify(siteKinds.rijv)), ['ven-jugular', 'art-ped-femoral', 'ven-ped-perc']);
const jugular = catalog.filter(group => group.kind === 'ven-jugular');
assert(jugular.length === 1 && jugular[0].manufacturer === 'Medtronic' && jugular[0].options.length === 6, 'Rt IJV adult list is the Medtronic NextGen jugular venous 15–25 Fr');
assert(siteKinds.rfv.includes('ven-ped-perc') && siteKinds.lfv.includes('ven-ped-perc'));
const artKinds = Object.fromEntries(cann.CPB_SETUP_ARTERIAL_SITES.map(site => [site.id, site.kinds]));
assert(artKinds.asc.includes('art-ped-aortic') && artKinds.rfa.includes('art-ped-femoral'));
// Pediatric one-piece arterial variants (vented / non-vented, 1/4" / 3/16") share one curve per size: one button each.
const dlpPed = catalog.find(group => group.id === 'mdt-dlp-ped-arterial');
assert.deepStrictEqual(JSON.parse(JSON.stringify(dlpPed.options.map(option => option.label))), ['6 Fr', '8 Fr', '10 Fr', '12 Fr', '14 Fr', '16 Fr']);
assert.deepStrictEqual(JSON.parse(JSON.stringify(dlpPed.options[0].codes)), ['77006', '77106', '77206', '77306']);
assert(initSource.includes("['child', 'infant', 'neonate'].includes(el('cs-pttype')?.value)"), 'Pediatric cannulas listed first for children');
// ΔP is the Cannula Pressure Drop page's reading: same function, no value outside the curve.
const eopa22 = normalized.find(entry => entry.model === 'EOPA Arterial Cannulae' && entry.size === '22 Fr');
const pagePoints = cann.getPressureDropSeries(eopa22)[0].points;
for (const flow of [1.5, 3.7, 4.25]) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cann.cpbSetupCannulaDeltaP(eopa22, flow))), JSON.parse(JSON.stringify(cann.interpolatePressureDropForEntry(eopa22, pagePoints, flow))));
}
const maxFlow = Math.max(...pagePoints.map(point => point.flow));
assert.strictEqual(cann.cpbSetupCannulaDeltaP(eopa22, maxFlow + 1).value, null, 'No extrapolation beyond the curve');
assert.strictEqual(cann.cpbSetupCannulaDeltaP(eopa22, null).state, 'no_flow');
// Venous flow shares.
const shares = (ids, split) => JSON.parse(JSON.stringify(cann.cpbSetupVenousShares(ids, split)));
assert.deepStrictEqual(shares(['ra']), { ra: 1 });
assert.deepStrictEqual(shares(['svc', 'ivc'], 35), { svc: 0.35, ivc: 0.65 });
const femShares = shares(['svc', 'rfv', 'lfv'], 40);
close(femShares.svc, 0.4, 9, 'SVC share'); close(femShares.rfv, 0.3, 9, 'RFV share'); close(femShares.lfv, 0.3, 9, 'LFV share');
assert.deepStrictEqual(shares(['rfv', 'lfv']), { rfv: 0.5, lfv: 0.5 });
assert.deepStrictEqual(shares(['rijv', 'rfv'], 35), { rijv: 0.35, rfv: 0.65 }, 'Rt IJV takes the upper share like the SVC');
// The split panel and the cannula blocks must read the same shares: computing the upper flow as
// flow × split ÷ 100 instead rounded 4.10 L/min at 35% to 1.44 while the cannula itself showed 1.43.
for (const [ids, split, flowLmin] of [[['rijv', 'rfv'], 35, 4.1], [['svc', 'ivc'], 35, 4.1], [['svc', 'rfv', 'lfv'], 40, 5.2], [['svc', 'ivc'], 55, 3.33]]) {
  const flowShares = shares(ids, split);
  const sumOf = (upper) => ids.filter(id => cann.CPB_SETUP_UPPER_VENOUS_SITES.includes(id) === upper).reduce((total, id) => total + flowShares[id], 0);
  const upperText = (flowLmin * sumOf(true)).toFixed(2);
  const lowerText = (flowLmin * sumOf(false)).toFixed(2);
  assert.strictEqual(upperText, (flowLmin * flowShares[ids[0]]).toFixed(2), `Panel and cannula agree on the upper flow at ${split}%`);
  close(Number(upperText) + Number(lowerText), flowLmin, 2, `Split flows add up to ${flowLmin} L/min`);
}
assert.strictEqual(cann.cpbSetupVenousConfigLabel(['rijv', 'rfv']), 'Rt IJV + femoral v.');
assert.strictEqual(cann.cpbSetupVenousConfigLabel(['svc', 'ivc']), 'Bicaval (SVC + IVC)');
assert.strictEqual(cann.cpbSetupVenousConfigLabel(['svc', 'rfv']), 'Bicaval (SVC + femoral v.)');
assert.strictEqual(cann.cpbSetupVenousConfigLabel(['ra']), 'RA two-stage');
assert.strictEqual(cann.cpbSetupVenousConfigLabel([]), 'Not set');
// Stored cannula choices keep only known sites, kinds, access and graft sizes.
const clean = JSON.parse(JSON.stringify(cann.sanitizeCpbSetupCannulaState({
  art: 'raxa', ven: ['svc', 'ivc', 'svc', 'heart'], picks: { raxa: 'conn|3/8"', svc: 'x'.repeat(400) }, filters: { svc: 'ven-femoral', ivc: 'ven-femoral' },
  access: { raxa: 'graft', asc: 'graft' }, graftSize: { raxa: 10, rfa: 12 }, split: 120, patientName: 'X'
})));
assert.deepStrictEqual(clean, { art: 'raxa', ven: ['svc', 'ivc'], picks: { raxa: 'conn|3/8"' }, filters: { ivc: 'ven-femoral' }, access: { raxa: 'graft' }, graftSize: { raxa: 10 }, split: 35 });
assert.deepStrictEqual(JSON.parse(JSON.stringify(cann.sanitizeCpbSetupCannulaState(null))).ven, []);
// The case keeps the cannula choices.
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: {}, live: {}, rbc: null, cannula: { art: 'asc', ven: ['ra'], picks: {}, filters: {}, access: {}, graftSize: {}, split: 35 } }, t0, fakeStorage));
assert.deepStrictEqual(JSON.parse(JSON.stringify(caseApi.readCpbSetupCase(t0, fakeStorage).cannula)).ven, ['ra']);
assert(initSource.includes('Object.assign(cannula, createCpbSetupCannulaState());'), 'New case clears cannula choices');
assert(initSource.includes('renderCannulation(liveFlow);'), 'Cannula ΔP follows the live flow');
// Graft connectors: 1/4" and 3/8" only (1/2" does not fit 8–10 mm grafts), 8 and 10 mm grafts.
assert(mainJs.includes(`const CPB_SETUP_GRAFT_CONNECTORS = [{ label: '1/4"', inch: 0.25 }, { label: '3/8"', inch: 0.375 }];`));
assert(mainJs.includes('const CPB_SETUP_GRAFT_SIZES_MM = [8, 10];'));

// --- Steps 5–6: heparin and protamine reuse the Heparin Management rules ---
const hepContext = { Math, Number, console };
vm.createContext(hepContext);
vm.runInContext(['CPB_SETUP_PROTAMINE_BASES', 'HEPARIN_PROTAMINE_ROUND_MG', 'HEPARIN_PROTAMINE_MG_PER_ML', 'HEPARIN_PROTAMINE_SMALL_DOSE_MG', 'roundProtamineForDrawUp', 'computeCpbSetupProtamine'].map(extract).join('\n') + '\nthis.api = { computeCpbSetupProtamine };', hepContext);
const { computeCpbSetupProtamine } = hepContext.api;
const prot = (args) => JSON.parse(JSON.stringify(computeCpbSetupProtamine(args)));
// 21,600 U given + 5,000 additional + 5,000 prime = 31,600 U total; × 0.8 / 100 = 252.8 mg (≈ 250 mg).
let pr = prot({ basis: 'total', ratio: 0.8, initialGiven: 21600, additional: 5000, prime: 5000, customReference: null });
close(pr.mg, 252.8, 9, 'Total UFH protamine'); assert.strictEqual(pr.rounded, 250, 'Nearest 10 mg'); assert.strictEqual(pr.roundedMl, 25, '250 mg = 25 mL at 10 mg/mL'); assert.strictEqual(pr.reference, 31600);
close(pr.byBasis.initial, 172.8, 9, 'Initial-bolus protamine'); assert.strictEqual(pr.byBasis.custom, null);
pr = prot({ basis: 'custom', ratio: 1.0, initialGiven: null, additional: 0, prime: 0, customReference: 20000 });
close(pr.mg, 200, 9, 'Custom reference protamine'); assert.strictEqual(pr.needsGiven, false);
pr = prot({ basis: 'total', ratio: 0.8, initialGiven: null, additional: 5000, prime: 5000 });
assert.strictEqual(pr.mg, null, 'No total without the initial UFH given'); assert.strictEqual(pr.needsGiven, true);
pr = prot({ basis: 'initial', ratio: null, initialGiven: 20000 });
assert.strictEqual(pr.mg, null); assert.strictEqual(pr.ratioValid, false);
pr = prot({ basis: 'total', ratio: 0.8, initialGiven: 20000, additional: -5000, prime: null });
assert.strictEqual(pr.mg, null, 'A negative additional dose withholds the total-UFH protamine'); assert.strictEqual(pr.negativeExtra, true);
close(pr.byBasis.initial, 160, 9, 'The initial-bolus basis does not use the negative entry');
pr = prot({ basis: 'total', ratio: 0.8, initialGiven: 20000, additional: 5000, prime: -1 });
assert.strictEqual(pr.mg, null, 'A negative prime amount withholds the total-UFH protamine');
pr = prot({ basis: 'initial', ratio: 0.8, initialGiven: 20000, additional: -5000, prime: null });
close(pr.mg, 160, 9, 'An unused negative entry does not block the initial basis'); assert.strictEqual(pr.negativeExtra, false);
pr = prot({ basis: 'total', ratio: 0.8, initialGiven: 20000, additional: null, prime: null });
close(pr.mg, 160, 9, 'Blank extras count as 0');
assert.strictEqual(prot({ basis: 'initial', ratio: 0.8, initialGiven: 20235 }).rounded, 160, '161.9 mg → 160 mg');
assert.strictEqual(prot({ basis: 'initial', ratio: 1, initialGiven: 16500 }).rounded, 170, '165 mg → 170 mg');
assert.strictEqual(prot({ basis: 'initial', ratio: 1, initialGiven: 16400 }).roundedMl, 16, '164 mg → 160 mg = 16 mL');
// Small doses use 1 mg (0.1 mL) steps so a real dose is never shown as 0.
pr = prot({ basis: 'initial', ratio: 0.6, initialGiven: 800 });
assert.strictEqual(pr.rounded, 5, '4.8 mg → 5 mg, not 0'); assert.strictEqual(pr.roundedMl, 0.5);
pr = prot({ basis: 'initial', ratio: 1, initialGiven: 4840 });
assert.strictEqual(pr.rounded, 48); assert.strictEqual(pr.roundedMl, 4.8);
assert.strictEqual(prot({ basis: 'initial', ratio: 1, initialGiven: 5040 }).rounded, 50, '50.4 mg → 50 mg (10 mg steps from 50 mg)');
// A case restored without a stored dose follows the patient type's default (e.g. 400 U/kg for a child).
assert(initSource.includes("const storedDose = storedCase && storedCase.fields ? storedCase.fields['cs-hep-dose'] : undefined;"));
assert(initSource.includes("let hepDoseFollowsDefault = storedDose === undefined\n    || (storedDose.trim() !== '' && Number(storedDose) === defaultHeparinDose("), 'A dose cleared by the user stays blank on restore');
assert(initSource.includes("applyProtocolDefaults({ keepCaseValues: true });") && /if \(keepCaseValues\) return;\s*setValue\('cs-hep-strategy', 'auto'\);\s*setValue\('cs-hep-prime', ''\);/.test(initSource),
  'Reset to site defaults keeps the circuit prime heparin given and the dosing-weight choice');
// Same formula as the Heparin Management page (UFH reference ÷ 100 × ratio).
assert(mainJs.includes('const protamineMg = hasUfhReference && protamineValid ? (ufhReference / 100) * protamineRatio : null;'));
assert(mainJs.includes('const mgFor = (reference) => (reference > 0 && ratioValid ? reference / 100 * ratio : null);'));
// Heparin bolus uses the Heparin Management plan; children are dosed on TBW; the plan is never used as UFH given unless copied.
assert(initSource.includes('computeHeparinPlan({ heightCm, weightKg, sex, doseUnit: dose, weightStrategy: strategy, bsaMethod })'));
assert(initSource.includes("const strategy = pediatric ? 'tbw' : (el('cs-hep-strategy')?.value || 'auto');"));
assert(initSource.includes("initialGiven: numberValue('cs-hep-given')"));
assert(initSource.includes("setValue('cs-hep-given', plannedBolus)"), 'Planned bolus copied only on request');
// Saved institution defaults feed the steps; New case returns to them and clears the UFH given.
for (const key of ['heparinDoseUnitsPerKg', 'protamineRatio', 'protamineBasis', 'circuitPrimeHeparinUnits']) assert(initSource.includes(`saved.${key}`), `${key} default used`);
assert(initSource.includes("['cs-hep-given', 'cs-hep-additional', 'cs-prot-custom-ref'].forEach(id => setValue(id, ''));"));
// Institution defaults box: same bar as the other calculators; pediatric cases never overwrite the adult heparin dose.
assert(initSource.includes('renderInstitutionDefaultsBar(cpbDefaultsConfig);'), 'CPB setup shows the Institution defaults box');
assert(initSource.includes("if (!isPediatricType(patientType)) collectInstitutionDefaultInput(result, 'heparinDoseUnitsPerKg'"), 'Heparin dose is saved from adult cases only');
assert(initSource.includes('if (rbc.volume > 0 && rbc.hct > 0) {'), 'RBC unit values are saved only together and valid');
assert(initSource.includes('onSaved: refreshSavedDefaults,') && /refreshSavedDefaults\(\);\s*setText\('cs-rbc-message', 'Saved as your default on this device.'\);\s*renderInstitutionDefaultsBar\(cpbDefaultsConfig\);/.test(initSource),
  'Saving (box or RBC button) refreshes the saved values used by New case and the offers');
assert(initSource.includes('let saved = readInstitutionDefaults().values;'));
// Sources for the 0.4 factor are named on both pages, and no 0.3 factor is offered anywhere.
for (const [name, page] of [['cpb-setup', html], ['heparin', read('heparin/index.html')]]) {
  for (const cited of ['Myzienski 2010', 'Nguyen 2025', 'Haas 2016', 'Vienne 2018', 'Baker 2005', 'Aykut 2018']) {
    assert(page.includes(cited), `${name} cites ${cited} for the dosing weight`);
  }
  assert(!/ABW \(0\.3\)|0\.3 when BMI|0\.3 if BMI|factor 0\.3|super-obese/.test(page), `${name} offers no 0.3 factor`);
}
assert(read('heparin/index.html').includes('doi.org/10.1592/phco.30.3.324') && read('heparin/index.html').includes('doi.org/10.1051/ject/200537153'),
  'Selected references link the dosing-weight sources');

// Plain-language dosing-weight explainer at the bottom of both pages, with the worked example checked below.
for (const page of [html, read('heparin/index.html')]) {
  assert(page.includes('Dosing weight: TBW, IBW, ABW and Auto') || page.includes('Heparin dosing weight: TBW, IBW, ABW and Auto'));
  assert(page.includes('male, 170 cm, 110 kg (BMI 38), 300 U/kg → TBW 110 kg = 33,000 U; ABW 83.6 kg = 25,083 U (Auto); IBW 66.0 kg = 19,805 U.'));
}
{
  const ctx = { Math, Number, console };
  vm.createContext(ctx);
  vm.runInContext(['clamp', 'isFiniteNumber', 'BSA', 'computeBSA', 'CPB_HEPARIN_ABW_FACTOR', 'computeDevineIbw', 'computeHeparinPlan'].map(extract).join('\n') + '\nthis.api = { computeHeparinPlan };', ctx);
  const example = (weightStrategy) => ctx.api.computeHeparinPlan({ heightCm: 170, weightKg: 110, sex: 'male', doseUnit: 300, weightStrategy, bsaMethod: 'Mosteller' });
  assert.strictEqual(example('tbw').initialBolus, 33000, 'Explainer example: TBW');
  assert.strictEqual(example('abw').initialBolus, 25083, 'Explainer example: ABW');
  assert.strictEqual(example('auto').initialBolus, 25083, 'Explainer example: Auto = ABW (0.4) at BMI 38');
  // One ABW factor at every BMI of 30 or more: the dose must not fall as weight rises past BMI 40.
  const heavy = (weightStrategy, weightKg) => ctx.api.computeHeparinPlan({ heightCm: 170, weightKg, sex: 'male', doseUnit: 300, weightStrategy, bsaMethod: 'Mosteller' });
  const ibw170 = 50 + 0.91 * (170 - 152.4);
  for (const weightKg of [90, 115.59, 115.61, 130, 160]) {
    const expected = Math.round((ibw170 + 0.4 * (weightKg - ibw170)) * 300);
    assert.strictEqual(heavy('auto', weightKg).initialBolus, expected, `Auto uses ABW 0.4 at ${weightKg} kg`);
    assert.strictEqual(heavy('abw', weightKg).initialBolus, expected, `Manual ABW uses 0.4 at ${weightKg} kg`);
  }
  assert(heavy('auto', 130).initialBolus > heavy('auto', 115.59).initialBolus, 'The dose rises with weight across BMI 40');
  assert.strictEqual(heavy('auto', 130).abwSuper, undefined, 'The 0.3 super-obese weight is gone');
  assert.strictEqual(heavy('auto', 130).strategyLabel, 'ABW (0.4 correction)');
  assert.strictEqual(heavy('auto', 130).alertLevel, 'high', 'The stronger cue still fires above BMI 40');
  assert(!mainJs.includes('abwSuper') && !mainJs.includes('super-obese') && !mainJs.includes("'ABW (0.3)'"), 'No 0.3 factor remains in the code');
  // A hidden copy of the old Heparin view stayed in /timecalc/ after the 0.3 factor was removed.
  // Hidden markup is still served, so check every published page and not only the visible calculator.
  const publishedPages = require('child_process').execSync('git ls-files "*.html"', { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const file of publishedPages) {
    const pageHtml = read(file);
    assert(!/ABW \(0\.3\)|0\.3 correction|0\.4 \/ 0\.3 rules/.test(pageHtml), `${file} must not carry the retired ABW 0.3 rule`);
    if (!/^(dist\/)?heparin\/index\.html$/.test(file)) assert(!pageHtml.includes('id="hep2-dosing-weight"'), `${file} must not carry a copy of the Heparin calculator`);
  }
  assert.strictEqual(example('ibw').initialBolus, 19805, 'Explainer example: IBW');
  assert.strictEqual(example('abw').dosingWeight.toFixed(1), '83.6');
}
assert(initSource.includes('const targetTop = rect.height <= room ? top + (room - rect.height) / 2 : top;') && initSource.includes("revealStep(section); }, prefersReducedMotion() ? 0 : CS_SLIDE_MS + 80);"), 'An opened step is scrolled to the middle of the screen');
assert(html.includes('.cs-cann-layout .cs-cann-fig { display: none; }') && html.includes('.cs-cann-layout .cs-cann-fig { display: flex; }'), 'Phones pick cannulation sites with buttons only');
// Each cannula list opens under its own site buttons: arterial list before the venous sites, venous list after them.
const cannulaLayoutOrder = ['cs-art-chips', 'cs-art-block', 'cs-ven-chips', 'cs-ven-split', 'cs-ven-blocks', 'cs-cann-status'].map(id => html.indexOf(`id="${id}"`));
assert(cannulaLayoutOrder.every((position, index) => position > 0 && (index === 0 || position > cannulaLayoutOrder[index - 1])), 'Cannula lists sit under their own site buttons');
for (const id of ['cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed', 'cs-net-io-added', 'cs-net-io-removed']) {
  assert(new RegExp(`id="${id}"[^>]*placeholder="0"`).test(html) && !new RegExp(`id="${id}"[^>]*value="0"`).test(html), `${id} starts blank (shown as 0)`);
}
assert(html.includes('.cs-step-head[aria-expanded="true"] .cs-step-summary { display: none; }'), 'Open steps do not repeat their result in the header');
assert(html.includes('@media (max-width: 768px) { .cs-field select { min-height: 44px; } }'), 'Selects match the 44 px inputs on phones');
// Outputs stand out: result lines put the bold value first; prompts stay plain notes.
assert(initSource.includes("showResult('cs-hct-result', ['Predicted on-CPB Hct ', { value: `${plan.hct.toFixed(1)}%` }]"), 'Predicted Hct is the bold result');
for (const id of ['cs-patient-result', 'cs-flow-result', 'cs-whatif-result', 'cs-hep-result', 'cs-prot-result']) {
  assert(initSource.includes(`showResult('${id}', [`), `${id} shows its value as a result`);
}
assert(html.includes('.cs-result-main .cs-out {') && html.includes('<span>RBC unit <span id="cs-rbc-unit-text"></span></span>'), 'Result styles; RBC unit (an input) is not bold');
// Steps slide open and closed, keep the tapped header in place, and respect reduced motion.
assert(initSource.includes("window.matchMedia('(prefers-reduced-motion: reduce)').matches"));
assert(initSource.includes("button.addEventListener('click', () => openStep(button.getAttribute('data-cs-toggle'), false, button));"));
assert(initSource.includes("window.scrollBy({ top: shift, left: 0, behavior: 'instant' })"), 'Header is held in place without smooth-scroll lag');
assert(initSource.includes("slidePanel(el('cs-whatif'), willOpen);") && initSource.includes('slidePanel(panel, willOpen);'));
// Copy/print keep the warnings and the UFH amount behind the protamine dose.
assert(initSource.includes("...(warnings.length ? ['CHECK BEFORE USE:', ...warnings.map(warning => `  ! ${warning}`)] : []),"), 'Copied summary lists the visible warnings');
for (const id of ['cs-prot-negative-warn', 'cs-prot-ratio-warn', 'cs-prot-high-warn', 'cs-hep-high', 'cs-weight-warning', 'cs-sao2-warning', 'cs-prime-rbc-warning']) {
  assert(mainJs.includes(`'${id}'`) && /const CPB_SETUP_SUMMARY_WARNING_IDS = \[[^\]]*/.exec(mainJs)[0].includes(`'${id}'`), `${id} is carried into the summary`);
}
assert(html.includes('aria-describedby="cs-sao2-warning"'), 'SaO2 input references #cs-sao2-warning');
assert(initSource.includes("showInputWarning('cs-sao2-warning', sao2 > 100 ? 'SaO₂ above 100% is calculated as 100%.' : '');"), 'SaO2 above 100% warns instead of silently clamping');
assert(initSource.includes("toggleHidden('cs-sum-protamine-check', !negative.length);") && initSource.includes("if (visibleSummaryWarnings().length) miniParts.unshift('Check warnings');"), 'Summary panel and folded line flag warnings');
assert(initSource.includes("${negative.length ? 'Check entries · ' : ''}${basisInfo.label} ${fmtUnits(prot.reference)} U${planNote ? ' (initial = plan)' : ''} · ratio ${ratio}"), 'Protamine summary names the UFH used and flags negative entries');
assert(html.includes('>Based on planned UFH · actual dose not confirmed</div>')
  && initSource.includes("toggleHidden('cs-sum-protamine-plan', !(prot.mg !== null && givenIsPlan && basis !== 'custom'));"),
  'Summary tile says when protamine is based on the planned, not the entered, UFH');
assert(html.includes('Save or reset them in Institution defaults below.'));
assert(initSource.includes("setValue('cs-hep-prime', '');") && initSource.includes('primeHeparinSuggestionText(saved.circuitPrimeHeparinUnits)'),
  'A saved prime heparin is offered (Include in this case), never filled in, as on the Heparin page');
for (const id of ['cs-hep-dose', 'cs-hep-strategy', 'cs-hep-given', 'cs-hep-additional', 'cs-hep-prime', 'cs-prot-basis', 'cs-prot-ratio', 'cs-prot-custom-ref']) {
  assert(caseApi.CPB_SETUP_CASE_FIELDS.includes(id), `${id} kept with the case`);
}
assert(!html.includes('Coming next'), 'All six steps are in place');
// Copy summary / Print use the step summaries only (no analytics, no identifiers) and print just that text.
assert(initSource.includes("navigator.clipboard.writeText(value)") && initSource.includes("setText('cs-print', summaryText());"));
assert(initSource.includes("window.addEventListener('beforeprint', preparePrint)"), 'Browser printing (Ctrl/Cmd+P) also prints the current summary');
// Pediatric heparin starts at 400 U/kg and follows the patient type until the user picks a dose.
assert(mainJs.includes('const CPB_SETUP_PEDIATRIC_HEPARIN_DOSE = 400;'));
assert(initSource.includes('if (hepDoseFollowsDefault && numberValue(\'cs-hep-dose\') !== defaultHeparinDose(patientType)) setValue(\'cs-hep-dose\', defaultHeparinDose(patientType));'));
assert(initSource.includes("doseInput.addEventListener('input', () => { hepDoseFollowsDefault = false; });"), 'A typed dose is kept');
// Mobile summary starts folded; desktop always shows it.
assert(html.includes('<aside id="cs-summary" data-folded="true"') && html.includes('@media (max-width: 1023px) { #cs-summary[data-folded="true"] #cs-summary-body { display: none; } }'));
// Mobile summary stays in view under the header while the steps scroll; the long defaults note sits below the steps.
assert(/@media \(max-width: 1023px\) \{ #cs-summary \{ position: sticky; top: calc\(var\(--header-height\) \+ 8px\);[^}]*overflow-y: auto;/.test(html), 'Mobile summary is sticky and scrolls inside itself');
assert(html.indexOf('Saved institution defaults (prime') > html.indexOf('id="cs-steps"') && html.indexOf('Saved institution defaults (prime') < html.indexOf('id="cs-institution-defaults"'), 'Defaults note sits just above Institution defaults');
assert(initSource.includes("top = Math.max(top, stickyTop + summaryRect.height + 8);"), 'Opening a step keeps it below the sticky mobile summary');
// "?" beside Dosing weight explains TBW, IBW, ABW and Auto with the same rules as the Heparin Management page.
assert(html.includes('id="cs-hep-weight-help-toggle"') && html.includes('aria-controls="cs-hep-weight-help"') && html.includes('IBW + 0.4 × (TBW − IBW), at every BMI of 30 or more'), 'Dosing weight help is present');
assert(initSource.includes("toggleHidden('cs-hep-weight-help', !open);"), 'Dosing weight help toggles');
// Pediatric patient types show their age range.
assert(html.includes('<option value="child">Child (1–12 years)</option>') && html.includes('<option value="infant">Infant (1–12 months)</option>') && html.includes('<option value="neonate">Neonate (0–28 days)</option>'), 'Patient types show age ranges');
// Step 4: the live flow is bold, can be changed there with a slider that shares step 3's live flow, and ΔP is bracketed.
assert(html.includes('<input id="cs-cann-live-flow" type="range" min="0.1" max="8" step="0.05" />') && initSource.includes("'cs-cann-live-flow': 'flow'"), 'Step 4 flow slider edits the shared live flow');
assert(initSource.includes("make('strong', 'cs-cann-flow-strong'"), 'Live flow in step 4 is bold');
assert(initSource.includes("${found.option.label} (${dp})`"), 'ΔP shown in brackets after the cannula');
// Left axillary artery is not offered as an arterial site.
assert(!mainJs.includes("id: 'laxa'"), 'Left axillary artery removed from arterial sites');
assert(html.includes('Want to compare several cannulas side by side? Compare up to four pressure–flow curves on the <a href="/cannula-pressure-drop/" class="cs-link">Cannula Pressure Drop</a> page.'), 'Step 4 links to the cannula comparison page');
// The folded Cannulation line also names the chosen venous cannula(s).
assert(initSource.includes("const venLine = venDetail ? `${config} · ${venDetail}` : config;") && initSource.includes("`${artLine} | ${venLine}`"), 'Step 4 summary includes venous cannula picks');
assert(html.includes('body > *:not(#cs-print) { display: none !important; }') && initSource.includes('document.body.appendChild(printNode)'), 'Print shows only the summary text');
// Review fixes: a custom-reference-only case is kept; negative UFH entries are flagged and withhold the dose.
assert(initSource.includes("'cs-hep-given', 'cs-hep-additional', 'cs-prot-custom-ref'].some("), 'Protamine-only entries keep the case');
assert(initSource.includes("['cs-hep-additional', 'Additional UFH', 'enter 0 if none']") && initSource.includes("['cs-hep-prime', 'Circuit prime heparin', 'enter 0 if none']"), 'Negative UFH entries are flagged');

// Patient type changes: start flow, slider scale, prime, live values and UFH review.
const switchContext = {};
vm.createContext(switchContext);
vm.runInContext(`${['isCpbSetupPediatricType', 'getCpbSetupPatientGroup', 'computeCpbSetupStartFlow', 'getCpbSetupFlowScale', 'getCpbSetupFlowSliderRange', 'describeCpbSetupUfhGiven'].map(extract).join('\n')}
this.api = { getCpbSetupPatientGroup, computeCpbSetupStartFlow, getCpbSetupFlowScale, getCpbSetupFlowSliderRange, describeCpbSetupUfhGiven };`, switchContext);
const switchApi = switchContext.api;
assert.strictEqual(switchApi.computeCpbSetupStartFlow(4.0716, 'adult_m'), 4.1, 'Adult start flow rounds up to 0.1');
assert.strictEqual(switchApi.computeCpbSetupStartFlow(0.5098, 'neonate'), 0.51, 'Neonatal start flow rounds up to 0.01');
assert.strictEqual(switchApi.computeCpbSetupStartFlow(0.55, 'infant'), 0.55, 'An exact step is not rounded up again');
assert.strictEqual(switchApi.computeCpbSetupStartFlow(null, 'child'), null);
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowScale(4, 'adult_f') }, { min: 2, max: 6, step: 0.05 });
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowScale(3.77, 'adult_m') }, { min: 1.5, max: 6, step: 0.05 }, 'Adult flow scale spans about half to 1.5 times the planned flow');
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowScale(null, 'adult_m') }, { min: 0.1, max: 8, step: 0.05 }, 'Adult flow scale without a plan keeps the full range');
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowScale(0.51, 'neonate') }, { min: 0.1, max: 2, step: 0.01 });
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowSliderRange({ min: 1.5, max: 6, step: 0.05 }, 4) }, { min: 1.5, max: 6, step: 0.05 }, 'A live flow inside the scale leaves the range alone');
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowSliderRange({ min: 1.5, max: 6, step: 0.05 }, 8.2) }, { min: 1.5, max: 8.2, step: 0.05 }, 'A live flow above the scale widens the range only to that flow');
assert.deepStrictEqual({ ...switchApi.getCpbSetupFlowSliderRange({ min: 1.5, max: 6, step: 0.05 }, null) }, { min: 1.5, max: 6, step: 0.05 });
assert.strictEqual(switchApi.getCpbSetupPatientGroup('adult_m'), switchApi.getCpbSetupPatientGroup('adult_f'));
assert.notStrictEqual(switchApi.getCpbSetupPatientGroup('infant'), switchApi.getCpbSetupPatientGroup('child'));
assert.strictEqual(switchApi.describeCpbSetupUfhGiven({ initialGiven: 20000, additional: 5000, prime: 3000, initialIsPlan: false }),
  'initial 20,000 U · additional 5,000 U · circuit prime 3,000 U');
assert.strictEqual(switchApi.describeCpbSetupUfhGiven({ initialGiven: 21600, additional: null, prime: -1, initialIsPlan: true }),
  'initial 21,600 U (planned, not entered) · additional 0 U · circuit prime invalid entry');
assert(caseApi.writeCpbSetupCase({ startedAt: t0, fields: {}, live: {}, rbc: null, ufhReviewFrom: 'adult_m', ufhReviewEntries: '20000|||' }, t0, fakeStorage));
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage).ufhReviewEntries, '20000|||');
assert.strictEqual(caseApi.readCpbSetupCase(t0, fakeStorage).ufhReviewFrom, 'adult_m', 'An unanswered UFH review survives a reload');
assert(initSource.includes("if (!isPediatricType(patientType)) collectInstitutionDefaultInput(result, 'primeVolumeMl'"), 'Prime default is saved from adult cases only');
assert(/CPB_SETUP_SUMMARY_WARNING_IDS = \['cs-ufh-review-text'/.test(mainJs), 'UFH review is repeated in the copied and printed summary');
['cs-ufh-review', 'cs-ufh-review-text', 'cs-ufh-review-keep', 'cs-ufh-review-clear'].forEach(id => assert(html.includes(`id="${id}"`), `Missing ${id}`));

// The summary separates predicted from entered Hct, and the live check says where each value came from.
for (const id of ['cs-sum-cur-hct', 'cs-prime-rbc-warning', 'cs-live-flow-source', 'cs-live-hb-source', 'cs-live-pao2-source']) {
  assert(html.includes(`id="${id}"`) && initSource.includes(`'${id}'`), `${id} is on the page and updated`);
}
assert(initSource.includes("`During CPB: ${text('cs-sum-cur-hct')}`"), 'Copied summary includes the entered current Hct');
assert(initSource.includes('const followedHb = hasCurrentHct ? currentHct / CPB_SETUP_HCT_TO_HB_DIVISOR : predictedHb;')
  && initSource.includes("hasCurrentHct ? 'From current Hct' : 'From predicted Hct'"), 'Live Hb follows an entered current Hct and says so');
assert(initSource.includes("validateHctPercent(currentHct, 'Current Hct')") && initSource.includes('const predictedHb = currentHctError ? null : plan.hb;')
  && /CPB_SETUP_SUMMARY_WARNING_IDS = \[[^\]]*'cs-cur-hct-warning'/.test(mainJs), 'An impossible current Hct gives no live Hb and is flagged');
assert(initSource.includes('if (backToEntryGroup && currentEntries === ufhReviewEntries) {'), 'The UFH review closes on return only if the amounts are unchanged');
assert(initSource.includes("setText('cs-copy-status', '');"), 'New case clears the previous copy confirmation');
assert(initSource.includes('const upperFlowShare = sumShares(') && !initSource.includes('flowLmin * cannula.split / 100'),
  'The split panel reads the shared venous shares, not its own percentage arithmetic');
assert(initSource.includes("const duringCpbEntryIds = ['cs-cur-hct', 'cs-net-io-added', 'cs-net-io-removed', 'cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed'];")
  && initSource.includes("resetLive();\n    duringCpbEntryIds.forEach(id => setValue(id, ''));"), 'A patient group change clears the previous current Hct and fluid entries');
// RBC above a fixed total prime is reported with the excess.
const overPrime = computeCpbSetupPlan({ ...base, primeRbcUnits: 5, rbcUnitVolumeMl: 300, rbcUnitHctPercent: 60, replaceCrystalloidInPrime: true });
assert.strictEqual(overPrime.rbcExceedsPrime, true);
assert.strictEqual(overPrime.transfusedRbcVolumeMl - 1200, 300);
assert.strictEqual(overPrime.effectivePrimeVolumeMl, 1500);

// Exercise the actual patient switch, review controls, dose renderer and shared Copy/Print text.
{
  const nodes = {};
  const el = id => nodes[id] ??= {
    value: '', textContent: '', hidden: false,
    addEventListener(event, fn) { this[event] = fn; },
    replaceChildren() { this.textContent = ''; }
  };
  const setValue = (id, value) => { el(id).value = String(value); };
  const setText = (id, value) => { el(id).textContent = value; };
  const noop = () => {};
  setValue('cs-pttype', 'adult_m');
  setValue('cs-pre-hct', 36);
  setValue('cs-hep-given', 20000);
  setValue('cs-hep-additional', 3000);
  setValue('cs-prot-ratio', 0.8);
  const context = {
    ...switchApi, computeCpbSetupProtamine, el, setValue, setText,
    numberValue: id => Number(el(id).value) || null,
    toggleHidden: (id, hidden) => { el(id).hidden = hidden; },
    showResult: (id, parts, note) => setText(id, parts ? JSON.stringify(parts) : note),
    setParts: (id, parts) => setText(id, JSON.stringify(parts)),
    resetLive: noop, pressChips: noop, fmtUnits: String, clockTime: noop, visibleSummaryWarnings: () => [],
    storedCase: null, saved: {}, hepGivenFollowsPlan: false, hepDoseFollowsDefault: false,
    plannedBolus: null, doseChips: [], strategyChips: [], basisChips: [], ratioChips: [], usePlan: null
  };
  const handlers = initSource.slice(initSource.indexOf('let lastPatientType'), initSource.indexOf("if (typeof loadCannulaPressureDropData", initSource.indexOf('let lastPatientType')));
  const summary = initSource.slice(initSource.indexOf('const summaryText ='), initSource.indexOf("const copyButton = el('cs-copy-summary')"));
  vm.runInNewContext(`
    ${['isCpbSetupPediatricType', 'CPB_SETUP_PATIENT_LABELS', 'CPB_SETUP_PROTAMINE_BASES'].map(extract).join('\n')}
    const isPediatricType = isCpbSetupPediatricType;
    ${handlers}
    ${summary}
    function render() {
      const patientType = el('cs-pttype').value;
      handlePatientTypeChange(patientType);
      renderUfhReview(patientType);
      renderHeparinProtamine({ patientType });
    }
    this.summary = summaryText;
  `, context);
  setValue('cs-pttype', 'adult_f');
  context.render();
  assert.strictEqual(el('cs-pre-hct').value, '36');
  assert.strictEqual(el('cs-sum-protamine').textContent, '184.0');
  setText('cs-prot-compare', '184.0 mg');
  setValue('cs-pttype', 'child');
  context.render();
  assert.strictEqual(el('cs-pre-hct').value, '');
  assert.strictEqual(el('cs-hep-given').value, '20000');
  assert.strictEqual(el('cs-sum-protamine').textContent, '–');
  assert.strictEqual(el('cs-prot-compare').textContent, '');
  assert(!el('cs-prot-result').textContent.includes('184'));
  assert.match(context.summary(), /UFH given: Pending review/);
  assert(!/184|20,?000|23,?000/.test(context.summary()));
  el('cs-ufh-review-keep').click();
  assert.strictEqual(el('cs-sum-protamine').textContent, '184.0');
  setValue('cs-pttype', 'infant');
  context.render();
  el('cs-ufh-review-clear').click();
  assert.strictEqual(el('cs-hep-given').value, '');
  assert.strictEqual(el('cs-hep-additional').value, '');
  assert.strictEqual(el('cs-sum-protamine').textContent, '–');
}
console.log('CPB setup tests passed.');

const summaryLines = vm.runInNewContext(extract('cpbSetupSummaryLines') + '\ncpbSetupSummaryLines');
const summaryPlan = { plannedFlow: 3.62, hct: 32.94 };
for (const [flow, do2i] of [[3.7, 287], [4.5, 349]]) {
  const lines = summaryLines(summaryPlan, flow, { do2i }, '24,000');
  assert.strictEqual(lines[0], `Live ${flow.toFixed(2)} L/min · DO₂i ${do2i}`);
  assert.strictEqual(lines[1], 'Plan 3.62 L/min');
  assert(lines.includes('Predicted Hct 32.9%') && lines.includes('Planned UFH 24,000 U'));
}
assert.strictEqual(summaryLines({}, null, null, '–').length, 0);
assert(!summaryLines(summaryPlan, null, null, '–').join('').includes('Live'));
assert(/\.cs-summary-mini \{[^}]*white-space: pre-line/.test(html));
