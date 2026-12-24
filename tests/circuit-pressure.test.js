const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('circuit-pressure/index.html');
const main = read('main.js');

// Public page: indexable, listed, and reachable from every page's navigation.
assert(!/name="robots"/.test(html) && !/robots:/.test(html), 'Public page must not carry a robots restriction');
assert(!/Prototype/i.test(html), 'Prototype labels must be removed');
assert(html.includes('<link rel="canonical" href="https://perfusiontools.com/circuit-pressure/" />'));
assert(require('../sitemap-paths').includes('/circuit-pressure/'), 'Page must be in the sitemap');
assert(read('sw.js').includes("  '/circuit-pressure/',\n"), 'Page must be precached for offline use');
assert(main.includes("{ path: '/circuit-pressure/', category: 'circuit'"), 'Page must be in the calculator directory');
assert(main.includes("{ path: '/circuit-pressure/', label: 'Circuit Pressure' }"), 'Page must be in the standalone top nav');
assert(main.includes("'circuit-pressure': ['nav-circuit-pressure', 'side-circuit-pressure', 'mob-circuit-pressure']"));
// data-route links outside standaloneRoutes are intercepted for in-page routing and would never load the page.
const standaloneBlock = main.slice(main.indexOf('const standaloneRoutes = new Set(['), main.indexOf(']);', main.indexOf('const standaloneRoutes = new Set([')));
assert(standaloneBlock.includes("'/circuit-pressure/'") && standaloneBlock.includes("'/circuit-pressure',"), 'Nav links must load the standalone page');
const navPages = require('child_process').execSync('git ls-files "*.html"', { cwd: root, encoding: 'utf8' }).split('\n')
  .filter(file => file && !file.startsWith('dist/') && read(file).includes('id="side-cannula-pressure-drop"'));
assert(navPages.length >= 20, 'Expected the shared navigation on every public page');
for (const file of navPages) {
  const page = read(file);
  assert.strictEqual((page.match(/id="side-circuit-pressure"/g) || []).length, 1, `${file} sidebar must link the page once`);
  assert.strictEqual((page.match(/id="mob-circuit-pressure"/g) || []).length, 1, `${file} mobile nav must link the page once`);
  assert(page.indexOf('id="side-circuit-pressure"') > page.indexOf('id="side-cannula-pressure-drop"'), `${file} lists it after Cannula Pressure Drop`);
}
// Quick Reference lists the circuit page as a topic; Cannula Pressure Drop links back to measured circuit pressure.
const quickReferenceIndex = read('quick-reference/index.html');
const indexNav = quickReferenceIndex.slice(quickReferenceIndex.indexOf('<nav id="quick-reference-index"'), quickReferenceIndex.indexOf('</nav>', quickReferenceIndex.indexOf('<nav id="quick-reference-index"')));
assert(indexNav.includes('href="/circuit-pressure/"'), 'Quick Reference topic index links the circuit page');
assert(read('cannula-pressure-drop/index.html').includes('<p id="pressure-drop-circuit-link" class="text-sm"><a href="/circuit-pressure/"'), 'Cannula Pressure Drop links to the circuit page');
assert(/id="side-circuit-pressure" aria-current="page" class="[^"]*text-accent-600/.test(html), 'Own sidebar link is active');
assert(/id="mob-circuit-pressure" aria-current="page" class="[^"]*text-accent-600/.test(html), 'Own mobile link is active');
const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
const medicalPage = JSON.parse(ldMatch[1])['@graph'].find(node => node['@type'] === 'MedicalWebPage');
assert.strictEqual(medicalPage.url, 'https://perfusiontools.com/circuit-pressure/');
assert(/^\d{4}-\d{2}-\d{2}$/.test(medicalPage.dateModified), 'dateModified drives the sitemap lastmod');

// Every scenario button has exactly one matching card for the same circuit.
const buttons = [...html.matchAll(/data-cp-scenario="([^"]+)" data-cp-circuit="([^"]+)"/g)].map(m => [m[1], m[2]]);
const cards = [...html.matchAll(/data-cp-card="([^"]+)" data-cp-circuit="([^"]+)"/g)].map(m => [m[1], m[2]]);
assert.deepStrictEqual(buttons, cards, 'Scenario buttons and cards must match one-to-one');
assert.deepStrictEqual(buttons.map(b => b[1]), ['cpb', 'cpb', 'cpb', 'ecmo', 'ecmo']);

// Card source links resolve to listed references; every reference is cited somewhere.
const refIds = [...html.matchAll(/<li id="(cp-ref-\d+)">/g)].map(m => m[1]);
assert.deepStrictEqual(refIds, ['cp-ref-1', 'cp-ref-2', 'cp-ref-3', 'cp-ref-4', 'cp-ref-5']);
const cited = new Set([...html.matchAll(/href="#(cp-ref-\d+)"/g)].map(m => m[1]));
refIds.forEach(id => assert(cited.has(id), `${id} is never cited`));
cited.forEach(id => assert(refIds.includes(id), `${id} is cited but not listed`));
assert(html.includes('<span class="cp-evidence">Expert perspective</span>[4]'), 'Ref 4 must be tagged as expert perspective');
const ref5 = html.match(/<li id="cp-ref-5">[\s\S]*?<\/li>/)[0];
assert(ref5.includes('In: Kaplan JA, ed. <em>Essentials of Cardiac Anesthesia.</em> Elsevier; 2008:513–545. Chapter 22.'), 'Ref 5 must identify the verified book, editor, year and chapter pages');
assert(ref5.includes('https://www.sciencedirect.com/book/9781416037866'), 'Ref 5 must link the verified publisher edition');
assert(ref5.includes('https://www.mcgill.ca/anesthesia/files/anesthesia/wk_6a_kaplan_22_cpb1.pdf'), 'Ref 5 must retain its chapter PDF');
assert(!ref5.includes('edition not verified'), 'Verified edition must not retain the placeholder');


// Content rules from the draft: no thresholds or normal ranges on screen.
const visible = html.slice(html.indexOf('<section id="circuit-pressure-page"'), html.indexOf('</main>'));
assert(!/not yet clinically reviewed/i.test(visible));
const text = visible.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');
assert(!/normal range/i.test(text), 'No normal-range wording');
assert(!/mmHg/i.test(text), 'No pressure thresholds');
assert(text.includes('Suspected aortic dissection needs immediate team assessment.'), 'Dissection warning sits in the arterial card');
assert(text.includes('MiECC is not covered.'), 'Scope note present');

// Toggle behavior.
function makeElement(attrs, hidden) {
  const classes = new Set(hidden ? ['hidden'] : []);
  const listeners = {};
  return {
    attrs: { ...attrs },
    getAttribute(name) { return this.attrs[name] ?? null; },
    setAttribute(name, value) { this.attrs[name] = value; },
    classList: {
      toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    addEventListener(type, fn) { listeners[type] = fn; },
    click() { listeners.click(); }
  };
}
const toggles = ['cpb', 'ecmo'].map(c => makeElement({ 'data-cp-circuit-toggle': c }));
const panels = ['cpb', 'ecmo'].map(c => makeElement({ 'data-cp-circuit': c }, true));
const scenarioEls = buttons.map(([id, c]) => makeElement({ 'data-cp-scenario': id, 'data-cp-circuit': c }));
const cardEls = cards.map(([id, c]) => makeElement({ 'data-cp-card': id, 'data-cp-circuit': c }, true));
const page = {
  querySelectorAll(selector) {
    return { '[data-cp-circuit-toggle]': toggles, '[data-cp-panel]': panels, '[data-cp-scenario]': scenarioEls, '[data-cp-card]': cardEls }[selector];
  }
};
const start = main.indexOf('function getCircuitPressureReferenceTarget()');
const initStart = main.indexOf('function initCircuitPressurePage()');
assert(start !== -1 && start < initStart, 'Reference helpers must precede initCircuitPressurePage');
const end = main.indexOf('\n}\n', initStart) + 3;
const pageSource = main.slice(start, end);

// Reference target inside the collapsed <details>.
const details = { open: false };
let scrolledTo = null;
const cannulaReference = {
  closest: (selector) => (selector === 'details' ? details : null),
  scrollIntoView: () => { scrolledTo = 'cp-cannula-reference'; }
};
const referenceTarget = {
  closest: (selector) => (selector === 'details' ? details : null),
  scrollIntoView: () => { scrolledTo = 'cp-ref-3'; }
};
const windowListeners = {};
const fakeWindow = {
  location: { hash: '' },
  addEventListener: (type, fn) => { windowListeners[type] = fn; }
};
const context = {
  el: (id) => (id === 'circuit-pressure-page' ? page : null),
  window: fakeWindow,
  document: { getElementById: (id) => (id === 'cp-ref-3' ? referenceTarget : id === 'cp-cannula-reference' ? cannulaReference : null) },
  requestAnimationFrame: (fn) => fn()
};
vm.runInNewContext(pageSource + '\ninitCircuitPressurePage();', context);

const shownCards = () => cardEls.filter(c => !c.classList.contains('hidden')).map(c => c.getAttribute('data-cp-card'));
assert.deepStrictEqual(shownCards(), ['cpb-arterial-pressure'], 'CPB first card shown by default');
assert(panels[1].classList.contains('hidden'), 'ECMO diagram hidden by default');
scenarioEls[1].click();
assert.deepStrictEqual(shownCards(), ['cpb-venous-return']);
toggles[1].click();
assert.deepStrictEqual(shownCards(), ['ecmo-drainage'], 'ECMO toggle shows ECMO card');
assert(panels[0].classList.contains('hidden') && !panels[1].classList.contains('hidden'));
assert(scenarioEls.filter(b => !b.classList.contains('hidden')).every(b => b.getAttribute('data-cp-circuit') === 'ecmo'));
assert.strictEqual(toggles[1].getAttribute('aria-pressed'), 'true');

// Source links open the folded section and keep the cited reference in view.
assert.strictEqual(details.open, false, 'Sources stay folded without a reference hash');
fakeWindow.location.hash = '#cp-ref-3';
windowListeners.hashchange();
assert.strictEqual(details.open, true, 'Following a source link opens the folded section');
assert.strictEqual(scrolledTo, 'cp-ref-3', 'Cited reference is scrolled into view');
details.open = false;
fakeWindow.location.hash = '#cp-cannula-reference';
windowListeners.hashchange();
assert.strictEqual(details.open, true, 'The comparison link opens the manufacturer-vs-circuit explanation.');
assert.strictEqual(scrolledTo, 'cp-cannula-reference');
assert.strictEqual((html.match(/id="cp-cannula-reference"/g) || []).length, 1, 'The comparison destination is unique.');
fakeWindow.location.hash = '#cp-ref-x';
assert.strictEqual(vm.runInNewContext('getCircuitPressureReferenceTarget()', context), null, 'Malformed reference fragments are not handled');
const resetStart = main.indexOf('function resetScrollToTop()');
const resetBody = main.slice(resetStart, main.indexOf('\n}\n', resetStart));
assert(resetBody.includes('if (getCircuitPressureReferenceTarget()) return;'), 'Shared scroll reset must keep #cp-ref-* fragments');

// Built output stays in sync.
const distFile = path.join(root, 'dist/circuit-pressure/index.html');
if (fs.existsSync(path.join(root, 'dist'))) {
  assert(fs.existsSync(distFile), 'dist/circuit-pressure/index.html missing; run npm run build');
  assert.strictEqual(fs.readFileSync(distFile, 'utf8'), html, 'dist copy out of sync');
}

console.log('circuit-pressure tests passed');
