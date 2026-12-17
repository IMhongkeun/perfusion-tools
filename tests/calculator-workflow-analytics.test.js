'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const mainJs = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
function sourceBetween(start, end) {
  const startIndex = mainJs.indexOf(start);
  const endIndex = mainJs.indexOf(end, startIndex);
  assert(startIndex >= 0 && endIndex > startIndex, `Unable to extract ${start}`);
  return mainJs.slice(startIndex, endIndex);
}

const pressureSource = sourceBetween('function hasValidPressureDropEstimate', '// Standard comparison classification');
const pressureRuntime = vm.runInNewContext(`${pressureSource}; ({ hasValidPressureDropEstimate, isPressureDropAnalyticsReady })`, { isElementVisible: element => Boolean(element?.visible) });
assert.strictEqual(pressureRuntime.hasValidPressureDropEstimate([{ state: 'invalid' }]), false, 'Filter/reference-only state must not complete.');
assert.strictEqual(pressureRuntime.hasValidPressureDropEstimate([{ state: 'out_of_range' }]), false, 'Out-of-range state must not complete.');
assert.strictEqual(pressureRuntime.hasValidPressureDropEstimate([{ state: 'exact' }]), true, 'Exact pressure estimate must complete.');
assert.strictEqual(pressureRuntime.hasValidPressureDropEstimate([{ state: 'interpolated' }]), true, 'Interpolated pressure estimate must complete.');
const readySingle = { visible: true, dataset: { analyticsReady: 'true' } };
const readyTarget = { visible: true, dataset: { analyticsReady: 'true' } };
assert.strictEqual(pressureRuntime.isPressureDropAnalyticsReady('single', readySingle, { visible: false, dataset: { analyticsReady: 'true' } }), true);
assert.strictEqual(pressureRuntime.isPressureDropAnalyticsReady('target', { visible: false, dataset: { analyticsReady: 'true' } }, readyTarget), true, 'Active target-flow result must complete independently of hidden single results.');
assert.strictEqual(pressureRuntime.isPressureDropAnalyticsReady('target', readySingle, { visible: false, dataset: { analyticsReady: 'true' } }), false, 'Hidden inactive result views must not complete.');

const transplantSource = sourceBetween('function createDefaultTransplantState', 'function transplantClockIcon');
const transplantRuntime = vm.runInNewContext(`${transplantSource}; ({ createDefaultTransplantState, hasCompletedTransplantInterval })`, {});
const transplant = transplantRuntime.createDefaultTransplantState();
transplant.heart.donorAcc = '08:00';
assert.strictEqual(transplantRuntime.hasCompletedTransplantInterval(transplant, 'heart'), false, 'One timestamp is not a completed interval.');
transplant.heart.iceOut = 'incomplete';
assert.strictEqual(transplantRuntime.hasCompletedTransplantInterval(transplant, 'heart'), false, 'An invalid pair is not a completed interval.');
transplant.heart.iceOut = '09:00';
assert.strictEqual(transplantRuntime.hasCompletedTransplantInterval(transplant, 'heart'), true, 'A valid calculated interval completes transplant analytics.');

async function verifyCopyOutcomes() {
  const copySource = sourceBetween('async function copyTextWithFallback', 'async function copyTimeCaseSummary');
  let primaryCalls = 0;
  let fallbackCalls = 0;
  const runtime = vm.runInNewContext(`${copySource}; copyTextWithFallback`, { navigator: { clipboard: { async writeText() { primaryCalls += 1; } } } });
  assert.strictEqual(await runtime('private result', () => { fallbackCalls += 1; return true; }), true);
  assert.strictEqual(primaryCalls, 1);
  assert.strictEqual(fallbackCalls, 0, 'Successful primary copy must not also invoke fallback.');
  const fallbackRuntime = vm.runInNewContext(`${copySource}; copyTextWithFallback`, { navigator: { clipboard: { async writeText() { throw new Error('denied'); } } } });
  assert.strictEqual(await fallbackRuntime('private result', () => true), true, 'Successful fallback must count as copy success.');
  assert.strictEqual(await fallbackRuntime('private result', () => false), false, 'Primary and fallback failure must not count as success.');
  assert.strictEqual(await fallbackRuntime('private result', () => { throw new Error('failed'); }), false, 'A throwing fallback must fail safely.');
}

assert(mainJs.includes("'[data-tubing-inch]'"), 'Tubing preset must be a narrowly allowlisted calculator action.');
assert(!mainJs.includes('analytics.copy(calculatorSlug'), 'Document-level click attempts must not emit result_copy.');
verifyCopyOutcomes().then(() => console.log('Route-specific calculator analytics semantics verified.'));

// Exercise production readiness functions with local values; no result/label is
// passed to the telemetry API. Preserve separate feedback readiness semantics.
const nodes = {};
let segment = { ready: false, volumeMl: NaN };
const runtime = vm.runInNewContext(
  sourceBetween('function isCalculatorAnalyticsVisible', 'function getCalculatorAnalyticsMode') +
  '; ({ isCalculatorAnalyticsVisible, isPrimingAnalyticsReady, isTimeAnalyticsReady, resolveCalculatorAnalyticsResultContext })', {
    el: id => nodes[id],
    getCurrentPrimingTubingSegment: () => segment,
    isElementVisible: node => Boolean(node && !node.hidden),
    isPositiveNumericResult: node => Boolean(node && Number(node.textContent) > 0),
    getOrderedTimeRows: () => [{ id: 'test' }],
    timeLiveTimers: {},
    parseTimeToMinutes: value => /^\d{2}:[0-5]\d$/.test(value) ? 1 : null,
    timeLiveMode: 'record',
    resolveFeedbackResultContext: () => null
  });
nodes['priming-volume'] = {};
nodes['priming-builder-total'] = { textContent: '0' };
assert.strictEqual(runtime.isPrimingAnalyticsReady(), false, 'Empty builder and incomplete segment must not complete.');
segment = { ready: true, volumeMl: 106.9 };
assert.strictEqual(runtime.isPrimingAnalyticsReady(), true, 'Valid segment must complete without an Add item click.');
assert.strictEqual(runtime.resolveCalculatorAnalyticsResultContext('/priming-volume/').isReady(), true);
nodes['priming-volume'].parentElement = { hidden: true };
assert.strictEqual(runtime.isPrimingAnalyticsReady(), false, 'Hidden ancestor must disqualify a stale segment.');
segment = { ready: false, volumeMl: NaN };
nodes['priming-builder-total'].textContent = '260';
assert.strictEqual(runtime.isPrimingAnalyticsReady(), true, 'Assembled oxygenator/tubing total remains valid.');
nodes['priming-builder-total'].hidden = true;
assert.strictEqual(runtime.isPrimingAnalyticsReady(), false);
nodes['time-result-test'] = {};
nodes['time-start-test'] = { value: '08:00' };
nodes['time-end-test'] = { value: '' };
assert.strictEqual(runtime.isTimeAnalyticsReady(), false, 'One timestamp or a numeric summary label is not an interval.');
nodes['time-end-test'].value = '09:00';
assert.strictEqual(runtime.isTimeAnalyticsReady(), true);
nodes['time-result-test'].parentElement = { hidden: true };
assert.strictEqual(runtime.isTimeAnalyticsReady(), false);
assert.strictEqual(runtime.resolveCalculatorAnalyticsResultContext('/circuit-pressure/'), null,
  'Circuit Pressure reference browsing must not acquire invented calculation semantics.');
assert(mainJs.includes('!calculatorRoot?.contains(target)'), 'Other page controls must not start calculator analytics.');
assert(mainJs.includes('[type="search"]') && mainJs.includes('[id^="time-label-"]'), 'Searches and free-text labels are not calculations.');

// Run the real shared DOM instrumentation in the repository's existing VM test
// infrastructure. These model trusted events; they are not a browser recording.
function createWorkflowHarness(route, mode = 'record') {
  const listeners = {};
  const resultNodes = {};
  const calls = [];
  const allRoots = ['view-bsa', 'view-do2i', 'view-heparin', 'view-hct', 'view-priming-volume',
    'view-phn-echo', 'cannula-pressure-drop-page', 'view-lbm', 'view-unit-converter', 'view-timecalc'];
  function node(textContent = '—') {
    return { textContent, value: '', dataset: {}, hidden: false, parentElement: null,
      classList: { contains: () => false }, getAttribute: () => null,
      contains: target => target.inCalculator !== false,
      closest: () => null,
      matches: selector => selector === 'input, select',
      inCalculator: true
    };
  }
  for (const id of allRoots) resultNodes[id] = node();
  const anchors = {
    '[data-feedback-result-anchor="bsa-primary"]': 'bsa-result-display',
    '[data-feedback-result-anchor="gdp-primary"]': 'current-do2i',
    '[data-feedback-result-anchor="lbm-primary"]': 'lbm_result',
    '[data-feedback-result-anchor="z-score-primary"]': 'phn-expected-zero'
  };
  const resultIds = ['bsa-result-display', 'current-do2i', 'hep2-results', 'lbm_result', 'phn-expected-zero',
    'phn-model-bsa-warning', 'priming-volume', 'priming-builder-total', 'hct-primary-results', 'pred_hct',
    'onpump-extra-results', 'pred_hct_result', 'unit-panel-flow', 'unit-panel-pressure', 'unit-panel-cannula',
    'unit-panel-patient', 'unit-flow-mlmin', 'unit-pressure-mmhg-value', 'cannula-output-mm', 'tubing-output-mm',
    'unit-patient-weight-kg', 'unit-patient-height-cm', 'unit-patient-hb-gdl',
    'transplant-summary-preview', 'time-result-test', 'time-start-test', 'time-end-test', 'lbm_h_cm', 'lbm_w_kg'];
  for (const id of resultIds) resultNodes[id] = node();
  resultNodes['phn-model-bsa-warning'].hidden = true;
  resultNodes.hct_mode = { value: mode };
  resultNodes['lbm_h_cm'].value = '170';
  resultNodes['lbm_w_kg'].value = '70';
  let activeMode = mode;
  let primingSegment = { ready: false, volumeMl: NaN };
  const sandbox = {
    Element: Object,
    document: {
      querySelector: selector => resultNodes[anchors[selector] || selector.slice(1)],
      querySelectorAll: () => [{ dataset: { unitTab: activeMode }, classList: { contains: () => true } }],
      addEventListener: (name, fn) => { listeners[name] = fn; }
    },
    window: { location: { pathname: route }, perfusionCalculatorAnalytics: {
      start: (...args) => calls.push(['start', ...args]),
      complete: (...args) => calls.push(['complete', ...args])
    } },
    el: id => resultNodes[id],
    setTimeout: fn => fn(),
    timeLiveMode: mode,
    timeLiveTimers: {},
    getOrderedTimeRows: () => [{ id: 'test' }],
    parseTimeToMinutes: value => /^\d{2}:[0-5]\d$/.test(value) ? 1 : null,
    getCurrentPrimingTubingSegment: () => primingSegment,
    isPressureDropAnalyticsReady: () => false,
    hasCompletedTransplantInterval: () => sandbox.transplantReady,
    transplantState: { activeType: 'heart' }, transplantReady: false
  };
  vm.runInNewContext(sourceBetween('const FEEDBACK_CALCULATOR_ROUTES', '// Mobile layout helpers'), sandbox);
  sandbox.initCalculatorAnalytics();
  const target = node();
  return { sandbox, calls, nodes: resultNodes, target,
    setSegment: segment => { primingSegment = segment; },
    interact: (isTrusted = true, eventTarget = target) => listeners.input({ type: 'input', target: eventTarget, isTrusted }),
    click: (eventTarget, isTrusted = true) => listeners.click({ type: 'click', target: eventTarget, isTrusted }) };
}

for (const [route, resultId] of [
  ['/bsa/', 'bsa-result-display'], ['/gdp/', 'current-do2i'], ['/heparin/', 'hep2-results'],
  ['/predicted-hct/', 'pred_hct'], ['/lbm/', 'lbm_result'], ['/z-score/', 'phn-expected-zero'],
  ['/unit-converter/', 'unit-flow-mlmin']
]) {
  const h = createWorkflowHarness(route, route === '/unit-converter/' ? 'flow' : 'pre');
  assert.strictEqual(h.calls.length, 0, `${route}: initialization does not start`);
  h.nodes[resultId].textContent = '12.3';
  h.interact(false);
  assert.strictEqual(h.calls.length, 0, `${route}: programmatic input does not start or complete`);
  h.nodes[resultId].textContent = '—';
  h.interact();
  assert.strictEqual(h.calls.at(-1)[0], 'start', `${route}: incomplete results must not complete`);
  h.nodes[resultId].textContent = '12.3';
  h.interact();
  assert.strictEqual(h.calls.at(-1)[0], 'complete', `${route}: valid result completes`);
  h.calls.length = 0;
  h.nodes[resultId].parentElement = { hidden: true };
  h.interact();
  assert(!h.calls.some(call => call[0] === 'complete'), `${route}: hidden stale result cannot complete`);
  h.calls.length = 0;
  h.target.inCalculator = false;
  h.interact();
  assert.strictEqual(h.calls.length, 0, `${route}: unrelated input cannot start`);
}
// On the patient & lab tab weight, height and hemoglobin convert independently: any one of them
// is a finished result, so none of them may wait on another field being filled in.
for (const resultId of ['unit-patient-weight-kg', 'unit-patient-height-cm', 'unit-patient-hb-gdl']) {
  const h = createWorkflowHarness('/unit-converter/', 'patient');
  h.interact();
  assert(!h.calls.some(call => call[0] === 'complete'), `${resultId}: an empty panel must not complete`);
  h.nodes[resultId].textContent = '12.3';
  h.interact();
  assert.strictEqual(h.calls.at(-1)[0], 'complete', `${resultId} alone must complete`);
  assert.strictEqual(h.calls.at(-1)[2], 'patient', `${resultId} reports the patient tab`);
}

const primingWorkflow = createWorkflowHarness('/priming-volume/');
primingWorkflow.interact();
assert(!primingWorkflow.calls.some(call => call[0] === 'complete'));
primingWorkflow.setSegment({ ready: true, volumeMl: 106.9 });
primingWorkflow.interact();
assert.strictEqual(primingWorkflow.calls.at(-1)[0], 'complete');
for (const mode of ['record', 'live', 'transplant']) {
  const h = createWorkflowHarness('/timecalc/', mode);
  h.interact();
  assert(!h.calls.some(call => call[0] === 'complete'));
  h.nodes['time-start-test'].value = '08:00';
  h.nodes['time-end-test'].value = '09:00';
  h.sandbox.transplantReady = true;
  h.interact();
  assert.strictEqual(h.calls.at(-1)[0], 'complete', `${mode}: valid interval completes`);
  assert.strictEqual(h.calls.at(-1)[2], mode);
  if (mode === 'live') {
    h.sandbox.timeLiveTimers.test = { running: true };
    h.calls.length = 0;
    h.interact();
    assert(!h.calls.some(call => call[0] === 'complete'), 'A running live timer remains incomplete.');
  }
}
for (const [route, mode, resultId] of [
  ['/predicted-hct/', 'onpump', 'pred_hct_result'],
  ['/unit-converter/', 'pressure', 'unit-pressure-mmhg-value'],
  ['/unit-converter/', 'cannula', 'cannula-output-mm']
]) {
  const h = createWorkflowHarness(route, mode);
  h.nodes[resultId].textContent = mode === 'pressure' ? '0' : '12.3';
  h.interact();
  assert.strictEqual(h.calls.at(-1)[0], 'complete');
  assert.strictEqual(h.calls.at(-1)[2], mode);
}
// Trusted click on #onpump_use_pre_hct must emit On-pump start + complete without requiring a follow-up manual edit.
{
  const h = createWorkflowHarness('/predicted-hct/', 'onpump');
  h.nodes.pred_hct_result.textContent = '28.5%';
  const usePreBtn = {
    id: 'onpump_use_pre_hct',
    inCalculator: true,
    hidden: false,
    parentElement: null,
    classList: { contains: () => false },
    getAttribute: () => null,
    closest: selector => (selector === 'button' ? usePreBtn : null),
    matches: selector => selector.split(',').some(part => part.trim() === '#onpump_use_pre_hct')
  };
  h.click(usePreBtn, false);
  assert.strictEqual(h.calls.length, 0, 'Untrusted click on #onpump_use_pre_hct must not emit events.');
  h.click(usePreBtn, true);
  assert.deepStrictEqual(h.calls, [
    ['start', 'predicted_hct', 'onpump', true],
    ['complete', 'predicted_hct', 'onpump']
  ], 'Trusted click on #onpump_use_pre_hct emits On-pump calculation start and complete.');
}
console.log('Calculator readiness and trusted-interaction wiring verified across routes and modes (VM).');
