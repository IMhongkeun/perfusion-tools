'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const repoRoot = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(repoRoot, 'analytics.js'), 'utf8');

function createHarness({ href = 'https://perfusiontools.com/', optOut = null, storageThrows = false,
  referrer = '', mask = 'true', unmask = false, readyState = 'complete', clarityThrows = false } = {}) {
  const calls = [];
  const scripts = [];
  const listeners = {};
  const window = {
    location: new URL(href),
    localStorage: { getItem(key) {
      assert.strictEqual(key, 'perfusiontools.analytics.optOut');
      if (storageThrows) throw new Error('Storage unavailable');
      return optOut;
    } },
    gtag(...args) { calls.push(args); }
  };
  const document = {
    title: 'SYNTHETIC_PRIVATE_CASE', referrer, readyState,
    body: { getAttribute: () => mask },
    querySelector: () => unmask ? {} : null,
    addEventListener(name, fn) { listeners[name] = fn; },
    head: { appendChild(script) { scripts.push(script); } },
    createElement() { return { getAttribute(attribute) { return this[attribute] || null; } }; },
    getElementsByTagName(tagName) {
      if (clarityThrows) throw new Error('Clarity blocked');
      return tagName === 'script' ? scripts : [];
    }
  };
  const context = vm.createContext({ window, document, URL, Set, Object, Date });
  const run = () => vm.runInContext(source, context);
  run();
  return { window, document, calls, scripts, listeners, run };
}

const harness = createHarness();
const { window, calls, scripts } = harness;
assert.strictEqual(scripts.filter(script => script.src === 'https://www.clarity.ms/tag/v9kiiq48nz').length, 1);
assert.strictEqual(typeof window.clarity, 'function');
window.clarity('event', 'safe-structural-event');
assert.strictEqual(window.clarity.q.length, 1);
harness.run();
assert.strictEqual(scripts.length, 2, 'Repeated evaluation must initialize each vendor once.');
assert.strictEqual(calls.filter(call => call[0] === 'config').length, 1);
assert.strictEqual(calls.filter(call => call[1] === 'page_view').length, 1);
assert(scripts.every(script => script.referrerPolicy === 'no-referrer'), 'Tag downloads must not send raw referrer URLs.');
const configuration = calls.find(call => call[0] === 'config')[2];
assert.strictEqual(configuration.send_page_view, false);
assert.strictEqual(configuration.user_data, null);
assert.strictEqual(configuration.allow_google_signals, false);
assert.strictEqual(configuration.allow_ad_personalization_signals, false);
assert(calls.some(call => call[0] === 'set' && call[1] === 'user_data' && call[2] === null));
assert(calls.findIndex(call => call[0] === 'consent') < calls.findIndex(call => call[0] === 'config'));
assert(Object.values(calls.find(call => call[0] === 'consent')[2]).every(value => value === 'denied'));
assert(!JSON.stringify(calls).includes('SYNTHETIC_PRIVATE_CASE'));
calls.length = 0;

const analytics = window.perfusionCalculatorAnalytics;
assert.strictEqual(analytics.complete('predicted_hct', 'pre'), false);
assert.strictEqual(analytics.start('predicted_hct', 'pre', false), false);
assert.strictEqual(calls.length, 0, 'Page load and programmatic interaction must not start calculations.');
assert.strictEqual(analytics.start('predicted_hct', 'pre', true), true);
assert.strictEqual(analytics.start('predicted_hct', 'onpump', true), false);
assert.strictEqual(analytics.complete('predicted_hct', 'pre'), true);
assert.strictEqual(analytics.complete('predicted_hct', 'pre'), false);
assert.strictEqual(analytics.complete('predicted_hct', 'onpump'), true);
assert.strictEqual(analytics.complete('predicted_hct', 'SYNTHETIC_PRIVATE_CASE'), false);
assert.strictEqual(analytics.copy('predicted_hct', 'pre', true), true);
assert.strictEqual(analytics.copy('predicted_hct', 'pre', false), false);
assert.strictEqual(analytics.start('not-a-calculator', 'secret-value', true), false);
assert.strictEqual(analytics.start('circuit_pressure', undefined, true), false, 'Reference page has no calculation workflow.');
const eventCalls = calls.filter(call => call[0] === 'event');
assert.deepStrictEqual(eventCalls.map(call => call[1]), ['calculator_start', 'calculation_complete', 'calculation_complete', 'result_copy']);
for (const call of eventCalls) {
  assert.deepStrictEqual(Object.keys(call[2]).sort(), ['calculator_mode', 'calculator_slug']);
  assert.strictEqual(call[2].calculator_slug, 'predicted_hct');
  assert(['pre', 'onpump'].includes(call[2].calculator_mode));
}
harness.run();
assert.strictEqual(window.perfusionCalculatorAnalytics.complete('predicted_hct', 'pre'), false, 'Reevaluation must preserve deduplication.');
assert.strictEqual(analytics.start('bsa', undefined, true, { weight: 70, Hb: 10, notes: 'secret' }), true);
assert.strictEqual(analytics.complete('bsa', 'private-a'), true);
assert.strictEqual(analytics.complete('bsa', 'private-b'), false, 'Unsupported modes cannot bypass completion deduplication.');
assert(!JSON.stringify(calls).includes('secret'));
assert(!JSON.stringify(calls).includes('private-'));
// Every unit converter tab reports its own completion; an unknown tab is still rejected.
assert.strictEqual(analytics.start('unit_converter', 'flow', true), true);
const unitConverterCallsBefore = calls.length;
for (const mode of ['flow', 'pressure', 'cannula', 'patient']) {
  assert.strictEqual(analytics.complete('unit_converter', mode), true, `${mode} tab must report completion`);
  assert.strictEqual(analytics.complete('unit_converter', mode), false, `${mode} tab deduplicates`);
}
assert.strictEqual(analytics.complete('unit_converter', 'SYNTHETIC_PRIVATE_CASE'), false);
const unitConverterCalls = calls.slice(unitConverterCallsBefore);
assert.strictEqual(unitConverterCalls.length, 4);
for (const call of unitConverterCalls) {
  assert.strictEqual(call[1], 'calculation_complete');
  assert.deepStrictEqual(Object.keys(call[2]).sort(), ['calculator_mode', 'calculator_slug']);
  assert.strictEqual(call[2].calculator_slug, 'unit_converter');
}
assert.deepStrictEqual(unitConverterCalls.map(call => call[2].calculator_mode), ['flow', 'pressure', 'cannula', 'patient']);
// O2ER reports each method's completion once, with only the fixed slug and method name.
assert.strictEqual(analytics.start('oxygen_extraction_ratio', 'saturation', true), true);
const o2erCallsBefore = calls.length;
for (const mode of ['saturation', 'content']) {
  assert.strictEqual(analytics.complete('oxygen_extraction_ratio', mode), true, `${mode} method must report completion`);
  assert.strictEqual(analytics.complete('oxygen_extraction_ratio', mode), false, `${mode} method deduplicates`);
}
assert.strictEqual(analytics.complete('oxygen_extraction_ratio', '28.0'), false);
assert.strictEqual(analytics.copy('oxygen_extraction_ratio', undefined, true), true);
const o2erCalls = calls.slice(o2erCallsBefore);
assert.deepStrictEqual(o2erCalls.map(call => call[1]), ['calculation_complete', 'calculation_complete', 'result_copy']);
assert.deepStrictEqual(o2erCalls.map(call => call[2].calculator_mode), ['saturation', 'content', undefined]);
assert(o2erCalls.every(call => call[2].calculator_slug === 'oxygen_extraction_ratio'));
window.gtag = undefined;
assert.doesNotThrow(() => analytics.start('gdp', undefined, true));
assert.strictEqual(analytics.start('gdp', undefined, true), false);
window.gtag = () => { throw new Error('Vendor failed'); };
assert.strictEqual(analytics.start('gdp', undefined, true), false);
assert.strictEqual(window.perfusionPwaAnalytics.track('pwa_launch', 'ios'), false);
assert.strictEqual(window.trackAnalyticsPageView(), false);

for (const href of [
  'http://perfusiontools.com/', 'https://www.perfusiontools.com/',
  'http://localhost/', 'https://localhost/', 'http://127.0.0.1/',
  'https://perfusion-tools.pages.dev/', 'https://branch.perfusion-tools.pages.dev/',
  'https://perfusiontools.com.evil.test/', 'https://evilperfusiontools.com/',
  'https://perfusiontools.com:8443/', 'https://unapproved.test/',
  'https://perfusiontools.com/?q=private', 'https://perfusiontools.com/bsa/?weight=70',
  'https://perfusiontools.com/#private', 'https://perfusiontools.com/private-case/',
  'https://private:secret@perfusiontools.com/'
]) {
  const blocked = createHarness({ href });
  assert.strictEqual(blocked.scripts.length, 0, `${href}: no vendor network initialization`);
  assert.strictEqual(blocked.calls.length, 0, `${href}: no queued calls, even with an existing gtag`);
  assert.strictEqual(blocked.window.clarity, undefined);
  assert.strictEqual(blocked.window.dataLayer, undefined);
  assert.strictEqual(blocked.window.perfusionCalculatorAnalytics.start('bsa', undefined, true), false);
  assert.strictEqual(blocked.window.perfusionCalculatorAnalytics.complete('bsa'), false);
  assert.strictEqual(blocked.window.perfusionCalculatorAnalytics.copy('bsa', undefined, true), false);
  assert.strictEqual(blocked.window.perfusionPwaAnalytics.track('pwa_launch', 'ios'), false);
  assert.strictEqual(blocked.window.perfusionSearchAnalytics.search('zero', true), false);
  assert.strictEqual(blocked.window.perfusionSearchAnalytics.select('gdp', true), false);
  assert.strictEqual(blocked.window.trackAnalyticsPageView(), false);
  blocked.run();
  assert.strictEqual(blocked.scripts.length, 0);
}
for (const options of [{ optOut: '1' }, { storageThrows: true }]) {
  const blocked = createHarness(options);
  assert.strictEqual(blocked.scripts.length, 0);
  assert.strictEqual(blocked.calls.length, 0);
  assert.strictEqual(blocked.window.perfusionPwaAnalytics.track('pwa_installed', 'android'), false);
  assert.strictEqual(blocked.window.perfusionSearchAnalytics.search('one', true), false);
  assert.strictEqual(blocked.window.perfusionSearchAnalytics.select('heparin', true), false);
  assert.strictEqual(blocked.calls.length, 0);
}
assert.strictEqual(createHarness({ optOut: '0' }).scripts.length, 2);
assert.strictEqual(createHarness({ optOut: null }).scripts.length, 2);
const missingStorage = createHarness({ optOut: '1' });
delete missingStorage.window.localStorage;
assert.strictEqual(missingStorage.window.trackAnalyticsPageView(), false);

for (const options of [{ mask: null }, { unmask: true }, { clarityThrows: true },
  { referrer: 'https://external.test/private?q=private' }, { referrer: 'https://perfusiontools.com/timecalc/' }]) {
  const restricted = createHarness(options);
  assert.strictEqual(restricted.scripts.length, 1, 'Unsafe Clarity conditions must still permit safe GA4.');
  assert.strictEqual(restricted.window.clarity, undefined);
  assert(!JSON.stringify(restricted.calls).includes('private?q='));
}
const clinicalRoutes = ['bsa', 'gdp', 'predicted-hct', 'heparin', 'priming-volume', 'z-score', 'cannula-pressure-drop', 'lbm', 'unit-converter', 'timecalc'];
for (const route of clinicalRoutes) {
  const clinical = createHarness({ href: `https://perfusiontools.com/${route}/` });
  assert.strictEqual(clinical.scripts.length, 1, `${route}: recording must fail closed pending independent verification.`);
  assert.strictEqual(clinical.window.clarity, undefined);
}
const pending = createHarness({ readyState: 'loading' });
assert.strictEqual(pending.scripts.length, 1, 'Clarity must wait for a masked body.');
pending.listeners.DOMContentLoaded();
pending.listeners.DOMContentLoaded();
assert.strictEqual(pending.scripts.length, 2);

const page = createHarness({ referrer: 'https://external.test/case/secret?q=private#note' });
const pageView = page.calls.find(call => call[1] === 'page_view')[2];
assert.strictEqual(pageView.page_referrer, 'https://external.test');
assert.strictEqual(pageView.page_location, 'https://perfusiontools.com/');
assert.strictEqual(pageView.page_path, '/');
page.window.location = new URL('https://perfusiontools.com/info/');
page.window.trackAnalyticsPageView();
assert.strictEqual(page.calls.at(-1)[2].page_path, '/info/');
page.window.location = new URL('https://perfusiontools.com/info/?q=private');
const previousCalls = page.calls.length;
assert.strictEqual(page.window.trackAnalyticsPageView(), false);
assert.strictEqual(page.calls.length, previousCalls);

const pwa = createHarness();
pwa.calls.length = 0;
assert.strictEqual(pwa.window.perfusionPwaAnalytics.track('pwa_launch', 'ios', { result: 99 }), true);
assert.strictEqual(pwa.window.perfusionPwaAnalytics.track('private-event', 'ios'), false);
assert.strictEqual(pwa.window.perfusionPwaAnalytics.track('pwa_installed', 'private-platform'), true);
assert.deepStrictEqual(Object.keys(pwa.calls[0][2]), ['pwa_platform']);
assert.deepStrictEqual(Object.keys(pwa.calls[1][2]), []);
const mainSource = fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8');
assert(mainSource.includes('if (!event.isTrusted) return;'));
assert(mainSource.includes('resolveFeedbackResultContext(pagePath)'));
assert(mainSource.includes("new Set(['time-summary-copy', 'transplant-summary-copy'])"));
console.log('Analytics eligibility, privacy, idempotency, deduplication and PWA no-op contracts verified.');

// The guard must run before automatic history observers, without changing the
// route requested by the app. Unsafe URLs disable this document permanently.
const historyHarness = createHarness();
let requestedUrl;
historyHarness.window.history = {
  pushState(_state, _unused, url) { requestedUrl = url; },
  replaceState(_state, _unused, url) { requestedUrl = url; }
};
// Set up a new context so the production initialization installs the wrappers.
const historyContext = vm.createContext({ window: { ...historyHarness.window,
  __perfusionToolsAnalyticsInitialized: false }, document: historyHarness.document, URL, Date });
vm.runInContext(source, historyContext);
historyContext.window.history.pushState({}, '', '/info/');
assert.strictEqual(requestedUrl, '/info/');
assert.notStrictEqual(historyContext.window['ga-disable-G-WZYBQ2VC7E'], true);
historyContext.window.history.replaceState({}, '', '/info/?case=SYNTHETIC_PRIVATE');
assert.strictEqual(requestedUrl, '/info/?case=SYNTHETIC_PRIVATE', 'Privacy must not change app navigation.');
assert.strictEqual(historyContext.window['ga-disable-G-WZYBQ2VC7E'], true);
assert.strictEqual(historyContext.window.perfusionPwaAnalytics.track('pwa_launch', 'ios'), false);
assert.strictEqual(historyContext.window.perfusionCalculatorAnalytics.start('bsa', undefined, true), false);

// Search has a separate narrow contract; calculator event semantics stay unchanged.
const searchHarness = createHarness();
searchHarness.calls.length = 0;
const searchAnalytics = searchHarness.window.perfusionSearchAnalytics;
for (const bucket of ['zero', 'one', 'multiple']) {
  assert.strictEqual(searchAnalytics.search(bucket, true, { search_term: 'SYNTHETIC_PRIVATE' }), true);
}
for (const slug of ['bsa', 'gdp', 'heparin', 'predicted_hct', 'priming_volume', 'z_score',
  'cannula_pressure_drop', 'circuit_pressure', 'quick_reference', 'lbm', 'unit_converter', 'timecalc',
  'oxygen_extraction_ratio']) {
  assert.strictEqual(searchAnalytics.select(slug, true, { notes: 'SYNTHETIC_PRIVATE' }), true);
}
const searchCalls = searchHarness.calls;
assert(searchCalls.slice(0, 3).every(call => call[1] === 'internal_search' &&
  Object.keys(call[2]).join() === 'result_count_bucket'));
assert(searchCalls.slice(3).every(call => call[1] === 'internal_search_result_click' &&
  Object.keys(call[2]).join() === 'tool_slug'));
assert(!JSON.stringify(searchCalls).includes('SYNTHETIC_PRIVATE'));
const beforeRejectedSearches = searchCalls.length;
for (const invalid of ['SYNTHETIC_PRIVATE', 'one?weight=70', '', 1, null, {}, ['one']]) {
  assert.strictEqual(searchAnalytics.search(invalid, true), false);
  assert.strictEqual(searchAnalytics.select(invalid, true), false);
}
assert.strictEqual(searchAnalytics.search('one', false), false);
assert.strictEqual(searchAnalytics.select('gdp', undefined), false);
assert.strictEqual(searchCalls.length, beforeRejectedSearches);
searchHarness.run();
assert.strictEqual(searchHarness.window.perfusionSearchAnalytics, searchAnalytics, 'Script replay must not replace search API.');
searchHarness.window.location = new URL('https://perfusiontools.com/heparin/');
assert.strictEqual(searchAnalytics.search('one', true), false, 'Only home tool discovery is instrumented.');
searchHarness.window.location = new URL('https://perfusiontools.com/?q=SYNTHETIC_PRIVATE');
assert.strictEqual(searchAnalytics.select('gdp', true), false);
assert.strictEqual(searchCalls.length, beforeRejectedSearches);
searchHarness.window.location = new URL('https://perfusiontools.com/');
searchHarness.window.localStorage.getItem = () => '1';
assert.strictEqual(searchAnalytics.search('zero', true), false, 'Recheck opt-out on every search call.');
searchHarness.window.localStorage.getItem = () => { throw new Error('Unavailable'); };
assert.strictEqual(searchAnalytics.select('gdp', true), false);
searchHarness.window.localStorage.getItem = () => null;
searchHarness.window.gtag = () => { throw new Error('Vendor failed'); };
assert.doesNotThrow(() => searchAnalytics.search('one', true));
assert.strictEqual(searchAnalytics.search('one', true), false);
searchHarness.window.gtag = undefined;
assert.strictEqual(searchAnalytics.select('gdp', true), false);
assert.strictEqual(historyContext.window.perfusionSearchAnalytics.search('zero', true), false,
  'The unsafe-URL document latch also protects search events.');
console.log('Restricted home search parameters, traffic gates and failure isolation verified.');

const { loadIssues, issuePath } = require('../scripts/research-content');
const publishedRoutes = loadIssues(repoRoot).map(issuePath);
for (const route of publishedRoutes) {
  const href = 'https://perfusiontools.com' + route;
  const issuePage = createHarness({ href });
  issuePage.run();
  const views = issuePage.calls.filter(call => call[1] === 'page_view');
  assert.strictEqual(views.length, 1, route);
  assert.strictEqual(views[0][2].page_location, href);
  assert.strictEqual(issuePage.window.clarity, undefined);
}
for (const route of ['/research/1900-01-01/', publishedRoutes[0] + '?q=test', publishedRoutes[0] + '#test']) {
  const blocked = createHarness({ href: 'https://perfusiontools.com' + route });
  assert.strictEqual(blocked.scripts.length, 0, route);
  assert.strictEqual(blocked.calls.length, 0, route);
}
