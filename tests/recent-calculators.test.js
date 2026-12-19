'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const block = source.slice(source.indexOf("const RECENT_CALCULATORS_STORAGE_KEY"), source.indexOf("\nconst TOP_NAV_ITEMS"));

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  let setCount = 0;
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => { setCount += 1; values.set(key, value); },
    removeItem: key => values.delete(key),
    values,
    getSetCount: () => setCount
  };
}

class FakeElement {
  constructor(tagName, document) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = document;
    this.children = [];
    this.dataset = {};
    this.attributes = new Map();
    this.className = '';
    this.innerHTML = '';
    this.textContent = '';
    this.isConnected = true;
    this.listeners = new Map();
    this.classList = {
      add: name => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), name])].join(' '); },
      toggle: (name, force) => {
        const classes = new Set(this.className.split(/\s+/).filter(Boolean));
        const enabled = force === undefined ? !classes.has(name) : force;
        if (enabled) classes.add(name); else classes.delete(name);
        this.className = [...classes].join(' ');
      },
      contains: name => this.className.split(/\s+/).includes(name)
    };
  }
  get firstElementChild() { return this.children[0] || null; }
  get childElementCount() { return this.children.length; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) || null; }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children) { this.replaceChildrenCount = (this.replaceChildrenCount || 0) + 1; this.children = []; this.append(...children); }
  addEventListener(type, handler) { this.listeners.set(type, handler); }
  focus(options) { this.ownerDocument.activeElement = this; this.focusOptions = options; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
  closest(selector) { return selector.includes('.hidden') && this.classList.contains('hidden') ? this : null; }
}

function makeContext(storage, { browserLanguage = 'en', pathname = '/', includeHome = true } = {}) {
  const elements = new Map();
  const document = {
    documentElement: { lang: 'en' },
    body: {},
    activeElement: null,
    getElementById: id => elements.get(id) || null,
    createElement: tagName => new FakeElement(tagName, document)
  };
  const addElement = (id, tagName, className = '') => {
    const element = new FakeElement(tagName, document);
    element.id = id;
    element.className = className;
    elements.set(id, element);
    return element;
  };
  if (includeHome) {
    addElement('featured-calculator-list', 'ul');
    addElement('calculator-category-list', 'div');
    addElement('all-calculators-heading', 'h2');
    addElement('recent-calculators', 'section', 'hidden');
    addElement('recent-calculator-list', 'ul');
    addElement('recent-calculators-heading', 'h2');
    addElement('clear-recent-calculators', 'button');
  }
  const windowListeners = new Map();
  const window = {
    localStorage: storage,
    location: { pathname },
    addEventListener(type, handler) {
      const handlers = windowListeners.get(type) || [];
      handlers.push(handler);
      windowListeners.set(type, handlers);
    },
    dispatchEvent(event) { (windowListeners.get(event.type) || []).forEach(handler => handler(event)); }
  };
  const context = { document, navigator: { language: browserLanguage }, window, console };
  vm.createContext(context);
  vm.runInContext(`${block}\nthis.api = { CALCULATOR_REGISTRY, FEATURED_CALCULATOR_ROUTES, HOME_COPY, readRecentCalculatorRoutes, saveVisitedCalculator, clearRecentCalculatorRoutes, getCalculatorByRoute, createCalculatorRow, createCalculatorListItem, renderCalculatorDirectory, renderFeaturedCalculators, renderRecentCalculators, initCalculatorDiscovery, initCalculatorDiscoveryPageshow, handleCalculatorDiscoveryPageshow };`, context);
  return { context, api: context.api, elements, window, windowListeners, document };
}

const key = 'perfusiontools_recent_calculators';
{
  const storage = makeStorage();
  const { api } = makeContext(storage);
  assert.deepStrictEqual(Array.from(api.saveVisitedCalculator('/gdp/', storage)), ['/gdp/']);
  api.saveVisitedCalculator('/bsa/', storage);
  api.saveVisitedCalculator('/heparin/', storage);
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/heparin/', '/bsa/', '/gdp/']);
  api.saveVisitedCalculator('/bsa/', storage);
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/bsa/', '/heparin/', '/gdp/'], 'duplicates move first');
  api.saveVisitedCalculator('/timecalc/', storage);
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/timecalc/', '/bsa/', '/heparin/'], 'only latest three remain');
  const before = storage.values.get(key);
  assert.deepStrictEqual(Array.from(api.saveVisitedCalculator('/privacy/', storage)), []);
  assert.deepStrictEqual(Array.from(api.saveVisitedCalculator('/unknown/', storage)), []);
  assert.strictEqual(storage.values.get(key), before, 'non-calculator routes do not alter storage');
  assert(!storage.values.get(key).includes('input') && !storage.values.get(key).includes('result'), 'only route strings are stored');
}

{
  const storage = makeStorage({ [key]: '{bad json' });
  const { api } = makeContext(storage);
  assert.deepStrictEqual(Array.from(api.readRecentCalculatorRoutes(storage)), [], 'corrupt JSON fails safely');
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('denied'); } };
  assert.doesNotThrow(() => api.readRecentCalculatorRoutes(throwing));
  assert.doesNotThrow(() => api.saveVisitedCalculator('/gdp/', throwing));
  assert.doesNotThrow(() => api.clearRecentCalculatorRoutes(throwing));
}

{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const { api } = makeContext(makeStorage());
  assert(/id="recent-calculators" class="hidden(?:\s|\")/.test(html), 'first-time Recent section starts hidden');
  assert(html.includes('id="calculator-category-list"'), 'full categorized directory mount exists');
  assert(html.includes('id="featured-calculator-list"'), 'featured tools mount exists');
  assert(html.includes('id="pt-tool-search"'), 'home provides the intentional calculator search field');
  assert(/<input[^>]*id="pt-tool-search"[^>]*data-clarity-mask="true"/.test(html), 'home tool search input is masked in Clarity');
  assert.strictEqual(new Set(api.CALCULATOR_REGISTRY.map(item => item.path)).size, api.CALCULATOR_REGISTRY.length, 'registry routes are unique');
  assert(api.FEATURED_CALCULATOR_ROUTES.every(route => api.getCalculatorByRoute(route)), 'all featured routes resolve through the full registry');
  assert(api.CALCULATOR_REGISTRY.every(item => /^\/[a-z0-9-]+\/$/.test(item.path)), 'registry routes are canonical');
  assert.strictEqual(api.HOME_COPY.recent, 'Recently used');
  assert.strictEqual(api.HOME_COPY.clear, 'Clear recent');
  assert.strictEqual(api.HOME_COPY.all, 'All calculators');
  assert(api.CALCULATOR_REGISTRY.every(item => typeof item.title === 'string' && typeof item.description === 'string'), 'registry uses direct English fields');
  for (const item of api.CALCULATOR_REGISTRY) assert(html.includes(`href="${item.path}"`) || source.includes(`path: '${item.path}'`), `${item.path} is available`);
  const privacyHtml = fs.readFileSync(path.join(root, 'privacy', 'index.html'), 'utf8');
  assert(/recently used feature stores only up to three calculator routes/i.test(privacyHtml));
  assert(/does not store patient inputs, calculation results, patient identifiers/i.test(privacyHtml));
  assert(/Clear recent/.test(privacyHtml), 'English clear instructions exist');
  assert(!/[가-힣]/.test(html) && !/[가-힣]/.test(JSON.stringify(api.HOME_COPY)), 'visible Home copy remains English');
  assert(api.CALCULATOR_REGISTRY.every(item => !/[가-힣]/.test(item.title + item.description)),
    'Korean search aliases must not translate visible calculator titles or descriptions');
  assert(!block.includes('navigator.language') && !block.includes('document.documentElement.lang'), 'home discovery does not detect browser or document language');

  const desktopDirectoryStyles = html.match(/@media \(min-width: 768px\) \{([\s\S]*?)\n    \}/)?.[1] || '';
  assert(/\.calculator-category-grid\s*>\s*li\s*\{\s*display:\s*grid;\s*\}/.test(desktopDirectoryStyles), 'desktop directory list items stretch their full grid row height');
  const cardDeclarations = html.match(/\.calculator-directory-row\s*\{([^}]*)\}/)?.[1] || '';
  assert(!/(?:^|;)\s*height\s*:/.test(cardDeclarations), 'calculator cards do not use a fixed content height');

  const koreanBrowserApi = makeContext(makeStorage(), { browserLanguage: 'ko-KR' }).api;
  const row = koreanBrowserApi.createCalculatorRow(koreanBrowserApi.getCalculatorByRoute('/gdp/'));
  assert(row.innerHTML.includes('DO₂i / GDP Calculator'), 'Korean browser locale still renders the English calculator title');
  assert(row.innerHTML.includes('Indexed oxygen delivery'), 'Korean browser locale still renders the English calculator description');
  assert.strictEqual(koreanBrowserApi.HOME_COPY.recent, 'Recently used', 'Korean browser locale does not change recent heading copy');
}

{
  const { api } = makeContext(makeStorage());
  const item = api.createCalculatorListItem(api.getCalculatorByRoute('/gdp/'));
  assert.strictEqual(item.tagName, 'LI', 'calculator link is wrapped in a native list item');
  assert.strictEqual(item.children[0].tagName, 'A', 'calculator row remains a native anchor');
  assert.strictEqual(item.children[0].href, '/gdp/', 'calculator anchor retains its canonical href');
  assert.strictEqual(item.children[0].getAttribute('role'), null, 'native anchor role is not overridden');

  api.renderCalculatorDirectory();
  api.renderFeaturedCalculators();
  const featuredList = item.ownerDocument.getElementById('featured-calculator-list');
  assert.deepStrictEqual(featuredList.children.map(entry => entry.firstElementChild.href), Array.from(api.FEATURED_CALCULATOR_ROUTES), 'featured cards link to the existing routes in editorial order');
  api.renderFeaturedCalculators();
  assert.strictEqual(featuredList.childElementCount, 4, 'rerender does not duplicate featured links');
  const fullContainer = api.createCalculatorRow(api.CALCULATOR_REGISTRY[0]).ownerDocument.getElementById('calculator-category-list');
  assert(fullContainer.children.length > 0, 'full directory remains rendered');
  fullContainer.children.forEach(section => {
    const list = section.children[1];
    assert.strictEqual(list.tagName, 'UL', 'each full-directory category uses a semantic list');
    assert(list.children.every(listItem => listItem.tagName === 'LI' && listItem.children[0].tagName === 'A'), 'full-directory list uses ul > li > a');
  });
}

{
  const storage = makeStorage();
  const harness = makeContext(storage);
  harness.api.initCalculatorDiscovery();
  assert(harness.elements.get('recent-calculators').classList.contains('hidden'), 'home initially has no recent section');
  assert.strictEqual((harness.windowListeners.get('pageshow') || []).length, 1, 'home installs one pageshow listener');
  harness.api.initCalculatorDiscovery();
  assert.strictEqual((harness.windowListeners.get('pageshow') || []).length, 1, 'reinitialization does not duplicate pageshow listeners');

  harness.api.saveVisitedCalculator('/heparin/', storage);
  const homeSetCountBeforePageshow = storage.getSetCount();
  harness.window.dispatchEvent({ type: 'pageshow', persisted: true });
  assert.strictEqual(storage.getSetCount(), homeSetCountBeforePageshow, 'home pageshow rerenders without saving Home');
  const recentList = harness.elements.get('recent-calculator-list');
  assert(!harness.elements.get('recent-calculators').classList.contains('hidden'), 'pageshow reveals updated recent history');
  assert.strictEqual(recentList.tagName, 'UL', 'recent routes use a semantic list');
  assert.strictEqual(recentList.children[0].tagName, 'LI');
  assert.strictEqual(recentList.children[0].children[0].tagName, 'A');
  assert.strictEqual(recentList.children[0].children[0].href, '/heparin/');
  assert.strictEqual(recentList.children[0].children[0].getAttribute('role'), null, 'recent anchor retains its native role');
}

{
  const storage = makeStorage();
  const harness = makeContext(storage, { pathname: '/gdp/', includeHome: false });
  harness.api.saveVisitedCalculator('/gdp/', storage);
  harness.api.saveVisitedCalculator('/heparin/', storage);
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/heparin/', '/gdp/'], 'B is newest before restoring A');
  harness.api.initCalculatorDiscoveryPageshow();
  harness.api.initCalculatorDiscoveryPageshow();
  assert.strictEqual((harness.windowListeners.get('pageshow') || []).length, 1, 'calculator initialization installs one pageshow listener');
  const setCountBeforePageshow = storage.getSetCount();
  harness.window.dispatchEvent({ type: 'pageshow', persisted: true });
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/gdp/', '/heparin/'], 'restored calculator A moves ahead of B');
  assert.strictEqual(JSON.parse(storage.values.get(key)).filter(route => route === '/gdp/').length, 1, 'restored route is not duplicated');
  assert.strictEqual(storage.getSetCount(), setCountBeforePageshow + 1, 'one pageshow is processed once');
  assert.strictEqual(harness.elements.size, 0, 'calculator pageshow does not create or render a home directory');
}

{
  const storage = makeStorage();
  const harness = makeContext(storage, { pathname: '/bsa/', includeHome: false });
  ['/gdp/', '/bsa/', '/heparin/'].forEach(route => harness.api.saveVisitedCalculator(route, storage));
  harness.api.initCalculatorDiscoveryPageshow();
  harness.window.dispatchEvent({ type: 'pageshow', persisted: false });
  const recent = JSON.parse(storage.values.get(key));
  assert.deepStrictEqual(recent, ['/bsa/', '/heparin/', '/gdp/'], 'restored older route moves first even when persisted is false');
  assert.strictEqual(recent.length, 3, 'calculator restoration retains the three-route limit');
  assert.strictEqual(new Set(recent).size, 3, 'calculator restoration retains unique routes');
}

for (const pathname of ['/', '/privacy/', '/terms/', '/contact/', '/info/', '/unknown/']) {
  const storage = makeStorage({ [key]: JSON.stringify(['/gdp/']) });
  const harness = makeContext(storage, { pathname, includeHome: pathname === '/' });
  harness.api.initCalculatorDiscoveryPageshow();
  harness.window.dispatchEvent({ type: 'pageshow', persisted: true });
  assert.deepStrictEqual(JSON.parse(storage.values.get(key)), ['/gdp/'], `${pathname} is not recorded as a calculator`);
}

{
  const storage = makeStorage({ [key]: JSON.stringify(['/gdp/']) });
  const harness = makeContext(storage, { pathname: '/heparin/', includeHome: true });
  const recentList = harness.elements.get('recent-calculator-list');
  harness.api.initCalculatorDiscoveryPageshow();
  harness.window.dispatchEvent({ type: 'pageshow', persisted: true });
  assert.strictEqual(recentList.replaceChildrenCount || 0, 0, 'calculator pageshow does not render the home recent list');
}

{
  const throwingStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); }
  };
  const harness = makeContext(throwingStorage, { pathname: '/gdp/', includeHome: false });
  harness.api.initCalculatorDiscoveryPageshow();
  assert.doesNotThrow(() => harness.window.dispatchEvent({ type: 'pageshow', persisted: true }), 'pageshow remains non-blocking when storage throws');
}

{
  const storage = makeStorage();
  const harness = makeContext(storage);
  harness.api.renderCalculatorDirectory();
  harness.api.saveVisitedCalculator('/gdp/', storage);
  harness.api.renderRecentCalculators();
  const fullContainer = harness.elements.get('calculator-category-list');
  const fullCount = fullContainer.children.reduce((count, section) => count + section.children[1].children.length, 0);
  const clearButton = harness.elements.get('clear-recent-calculators');
  harness.document.activeElement = clearButton;

  harness.api.clearRecentCalculatorRoutes(storage);
  assert(!storage.values.has(key), 'Clear recent removes the storage key');
  assert(harness.elements.get('recent-calculators').classList.contains('hidden'), 'Clear recent hides the section');
  assert.strictEqual(harness.elements.get('recent-calculator-list').children.length, 0, 'Clear recent empties recent list items');
  assert.strictEqual(harness.document.activeElement, harness.elements.get('all-calculators-heading'), 'focus moves to All calculators');
  assert.notStrictEqual(harness.document.activeElement, clearButton, 'focus does not remain in hidden recent controls');
  assert.notStrictEqual(harness.document.activeElement, harness.document.body, 'focus does not fall back to the body');
  assert.strictEqual(harness.document.activeElement.focusOptions.preventScroll, true, 'focus transfer prevents scrolling');
  assert.strictEqual(fullContainer.children.reduce((count, section) => count + section.children[1].children.length, 0), fullCount, 'full directory remains intact');
}

// Run the real home search script against the same registry used for discovery.
// Search-only metadata must not alter navigation, favorites, recent history or UI copy.
{
  const storage = makeStorage({ [key]: JSON.stringify(['/bsa/']), perfusiontools_favorite_calculators_v1: JSON.stringify(['/gdp/']) });
  const harness = makeContext(storage);
  const input = new FakeElement('input', harness.document);
  const results = new FakeElement('div', harness.document);
  harness.elements.set('pt-tool-search', input);
  harness.elements.set('pt-tool-search-results', results);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const searchScript = html.match(/<script>\s*renderInitialHomeDiscovery\(\);([\s\S]*?)<\/script>/)[1];
  // Search must never bypass the restricted shared analytics API or send text directly.
  harness.context.fetch = () => { throw new Error('Search must not send network requests'); };
  harness.window.gtag = harness.window.clarity = () => { throw new Error('Search must not send direct telemetry'); };
  harness.window.clearTimeout = () => {};
  harness.window.setTimeout = () => { throw new Error('Programmatic search must not schedule analytics'); };
  vm.runInContext(searchScript, harness.context);
  const valuesBefore = Array.from(storage.values.entries());
  const writesBefore = storage.getSetCount();
  function search(value) {
    input.value = value;
    input.listeners.get('input')({ isTrusted: false });
    return results.children[0]?.children.map(item => item.firstElementChild.href) || [];
  }
  for (const [queries, route] of [
    [['O2ER', 'O₂ER', 'oxygen extraction ratio', 'SvO2', 'VO2i', '산소추출률'], '/oxygen-extraction-ratio/'],
    [['DO2i', 'DO₂i', '  dO2I  ', 'ＤＯ２ｉ', 'DO₂', '산소전달', '산소 전달', '목표지향적 관류'], '/gdp/'],
    [['Hct', 'hematocrit', 'hemodilution', 'haemodilution', 'haematocrit', '혈액희석', '혈액  희석', '헤마토크릿', 'Hct hemodilution'], '/predicted-hct/'],
    [['VAVD', 'venous drainage', '정맥 배액', '정맥배액', '회로 압력', 'VAVD 정맥 배액'], '/circuit-pressure/'],
    [['Avalon', 'cannula', 'cannulae', 'ΔP', 'delta P', '캐뉼라', '캐눌라', '압력강하', '압력 강하'], '/cannula-pressure-drop/'],
    [['BSA', 'body surface area'], '/bsa/'],
    [['LBM', 'lean body mass'], '/lbm/'],
    [['protamine', '/heparin/', 'activated clotting', 'UFH', '헤파린', '프로타민', '항응고'], '/heparin/'],
    [['time calculator', 'aortic cross clamp'], '/timecalc/'],
    [['unit converter', '/unit-converter/'], '/unit-converter/']
  ]) {
    for (const query of queries) {
      assert.deepStrictEqual(search(query), [route], `${query} must resolve to ${route}`);
      assert.strictEqual(results.hidden, false);
      const link = results.children[0].firstElementChild.firstElementChild;
      assert.strictEqual(link.tagName, 'A', 'Search results remain native keyboard-focusable links.');
      const calculator = harness.api.getCalculatorByRoute(route);
      assert.strictEqual(link.children[0].textContent, calculator.title);
      assert.strictEqual(link.children[1].textContent, calculator.description);
    }
  }
  assert.deepStrictEqual(search('혈액희석'.normalize('NFD')), ['/predicted-hct/'], 'Decomposed Korean input should match composed aliases.');
  assert.deepStrictEqual(search('DO2i\t\noxygen   delivery'), ['/gdp/'], 'Whitespace and mixed search terms should normalize consistently.');
  assert.strictEqual(search('/').length, 11, 'The existing result cap is preserved.');
  // "act" also appears inside "manufacturer" (cannula description); Heparin must still be the first result.
  assert.strictEqual(search('ACT')[0], '/heparin/', 'ACT search must lead with the Heparin calculator.');
  assert.strictEqual(search('act')[0], '/heparin/');
  for (const query of ['not-a-real-tool', '<img src=x onerror=alert(1)>', 'VAVD hemodilution']) {
    assert.deepStrictEqual(search(query), []);
    assert.strictEqual(results.children.length, 1, 'A no-match query clears stale links.');
    assert.strictEqual(results.children[0].textContent, 'No matching calculators. Try a shorter term.');
  }
  for (const query of ['', '  \t\n ', '\u3000']) {
    assert.deepStrictEqual(search(query), []);
    assert.strictEqual(results.hidden, true);
    assert.strictEqual(results.children.length, 0);
  }
  search('Avalon');
  input.focus();
  input.listeners.get('keydown')({ key: 'Escape' });
  assert.strictEqual(input.value, '');
  assert.strictEqual(results.hidden, true);
  assert.strictEqual(results.children.length, 0);
  assert.strictEqual(harness.document.activeElement, null);
  assert.strictEqual(storage.getSetCount(), writesBefore, 'Search must not persist query text.');
  assert.deepStrictEqual(Array.from(storage.values.entries()), valuesBefore, 'Search preserves favorites and recent routes.');
}

{
  // The Home directory is also written into index.html as static HTML (scripts/render-home-directory.js)
  // so it is readable without JavaScript; it must match the registry and the runtime row markup.
  const { renderHomeDirectoryHtml, loadHomeDirectoryData, renderCalculatorRow } = require('../scripts/render-home-directory');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.strictEqual(renderHomeDirectoryHtml(html, source), html, 'Static Home directory must match main.js; run npm run build.');
  assert.strictEqual(fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'), html, 'Source and dist Home must stay synchronized.');

  const data = loadHomeDirectoryData(source);
  const featured = html.slice(html.indexOf('<!-- STATIC_FEATURED_CALCULATORS_START -->'), html.indexOf('<!-- STATIC_FEATURED_CALCULATORS_END -->'));
  const directory = html.slice(html.indexOf('<!-- STATIC_CALCULATOR_DIRECTORY_START -->'), html.indexOf('<!-- STATIC_CALCULATOR_DIRECTORY_END -->'));
  assert.strictEqual((featured.match(/<li>/g) || []).length, data.FEATURED_CALCULATOR_ROUTES.length, 'Every featured calculator is rendered statically.');
  assert.strictEqual((directory.match(/<li>/g) || []).length, data.CALCULATOR_REGISTRY.length, 'Every registry calculator is rendered statically.');
  for (const calculator of data.CALCULATOR_REGISTRY) {
    assert(directory.includes(`href="${calculator.path}"`), `${calculator.path} is listed in the static directory.`);
  }

  // Runtime rows come from createCalculatorRow(); the static row's inner markup must be the same template.
  const templateMatch = source.match(/link\.innerHTML = `([^`]+)`;/);
  assert(templateMatch, 'createCalculatorRow() template should be readable.');
  const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  for (const calculator of data.CALCULATOR_REGISTRY) {
    const runtimeInner = templateMatch[1].replace(/\$\{calculator\.(\w+)\}/g, (_, field) => escapeHtml(calculator[field]));
    const staticRow = renderCalculatorRow(calculator);
    assert.strictEqual(staticRow.slice(staticRow.indexOf('>') + 1, -'</a>'.length), runtimeInner, `${calculator.path} static row matches the runtime row.`);
  }
  assert(source.includes("link.className = 'calculator-directory-row';") && source.includes("link.dataset.route = '';"), 'Runtime row attributes match the static row.');
}

console.log('All recent calculator and home search tests passed.');

// Exercise the real home UI together with the real shared analytics sender.
function createSearchAnalyticsHarness({ href = 'https://perfusiontools.com/', optOut = null, storageThrows = false } = {}) {
  const storage = makeStorage();
  const h = makeContext(storage);
  const input = new FakeElement('input', h.document);
  const results = new FakeElement('div', h.document);
  input.value = '';
  h.elements.set('pt-tool-search', input);
  h.elements.set('pt-tool-search-results', results);
  const timers = new Map(), calls = [], scripts = [];
  let timerId = 0;
  h.window.setTimeout = (callback, delay) => { assert.strictEqual(delay, 800); timers.set(++timerId, callback); return timerId; };
  h.window.clearTimeout = id => timers.delete(id);
  h.window.location = new URL(href);
  h.window.localStorage = {
    getItem() { if (storageThrows) throw new Error('Unavailable'); return optOut; },
    setItem: storage.setItem
  };
  h.window.gtag = (...args) => calls.push(args);
  Object.assign(h.document, {
    readyState: 'complete', referrer: '', hidden: false,
    body: { getAttribute: () => 'true' },
    head: { appendChild: script => scripts.push(script) },
    querySelector: () => null, getElementsByTagName: () => scripts
  });
  h.context.URL = URL;
  h.context.fetch = () => { throw new Error('Search must not request remote data'); };
  vm.runInContext(fs.readFileSync(path.join(root, 'analytics.js'), 'utf8'), h.context);
  calls.length = 0;
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const searchScript = html.match(/<script>\s*renderInitialHomeDiscovery\(\);([\s\S]*?)<\/script>/)[1];
  vm.runInContext(searchScript, h.context);
  return { ...h, input, results, calls, scripts, timers, storage,
    dispatch(type, event = {}) { input.listeners.get(type)({ isTrusted: true, ...event }); },
    search(value, event = {}) { input.value = value; this.dispatch('input', event); },
    links() { return results.children[0]?.tagName === 'UL' ? results.children[0].children.map(li => li.firstElementChild) : []; },
    flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach(callback => callback()); },
    rerun() { vm.runInContext(searchScript, h.context); }
  };
}
{
  const h = createSearchAnalyticsHarness();
  assert.strictEqual(h.calls.length, 0, 'Initial load must not count as a search.');
  h.search('gdp', { isTrusted: false }); h.flush();
  h.dispatch('keydown', { key: 'Enter' });
  h.links()[0].listeners.get('click')({ isTrusted: true });
  assert.strictEqual(h.calls.length, 0, 'Programmatic search/results cannot seed analytics.');
  for (const text of ['h', 'he', 'hep', 'hepa', 'heparin']) h.search(text);
  assert.strictEqual(h.calls.length, 0, 'Typing does not emit per-key events.');
  assert.strictEqual(h.timers.size, 1, 'Only the latest settled search is pending.');
  h.rerun(); h.flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.calls)), [['event', 'internal_search', { result_count_bucket: 'one' }]]);
  h.dispatch('keydown', { key: 'Enter' }); h.search(' HEPARIN '); h.flush();
  assert.strictEqual(h.calls.length, 1, 'Enter, normalized repeats and script replay do not duplicate a settled query.');
  const link = h.links()[0];
  link.listeners.get('click')({ isTrusted: false });
  assert.strictEqual(h.calls.length, 1);
  link.listeners.get('click')({ isTrusted: true });
  link.listeners.get('click')({ isTrusted: true });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.calls[1])), ['event', 'internal_search_result_click', { tool_slug: 'heparin' }]);
  assert.strictEqual(h.calls.length, 2, 'A result target is counted once for the current query.');
  h.search('SYNTHETIC_PRIVATE_CASE weight 70 Hb 8 note'); h.flush();
  assert.strictEqual(h.calls.at(-1)[2].result_count_bucket, 'zero');
  assert(!JSON.stringify(h.calls).includes('SYNTHETIC_PRIVATE'));
  h.search('/'); h.dispatch('keydown', { key: 'Enter' }); h.flush();
  assert.strictEqual(h.calls.at(-1)[2].result_count_bucket, 'multiple');
  h.search('bsa');
  const stale = h.links()[0];
  h.search('gdp');
  stale.listeners.get('click')({ isTrusted: true });
  const beforeClick = h.calls.length;
  h.links()[0].listeners.get('click')({ isTrusted: true }); h.flush();
  assert.deepStrictEqual(h.calls.slice(beforeClick).map(call => call[1]), ['internal_search', 'internal_search_result_click'],
    'A quick selection flushes its current search before the selection, without a timer duplicate.');
  assert.strictEqual(h.calls.at(-1)[2].tool_slug, 'gdp');
  h.search('bsa');
  const middleLink = h.links()[0];
  middleLink.listeners.get('auxclick')({ isTrusted: true, button: 2 });
  assert.strictEqual(h.timers.size, 1, 'Right-click must not finalize a search.');
  middleLink.listeners.get('auxclick')({ isTrusted: true, button: 1 }); h.flush();
  assert.strictEqual(h.calls.at(-1)[2].tool_slug, 'bsa', 'Middle-click selection is counted without changing native navigation.');
  const selectedBefore = h.calls.length;
  h.search('lbm'); h.links()[0].listeners.get('click')({ isTrusted: true, defaultPrevented: true });
  assert.strictEqual(h.calls.length, selectedBefore, 'Prevented navigation must not count a selection.');
  h.input.value = 'SYNTHETIC_STALE'; h.flush();

  assert.strictEqual(h.storage.getSetCount(), 0, 'Search text must not enter storage.');
}
{
  const h = createSearchAnalyticsHarness();
  h.search('gdp'); h.search(''); h.flush();
  h.search('bsa'); h.dispatch('keydown', { key: 'Escape' }); h.flush();
  assert.strictEqual(h.calls.length, 0, 'Clear and Escape cancel unfinished searches.');
  h.dispatch('compositionstart');
  h.search('산소', { isComposing: true }); h.dispatch('keydown', { key: 'Enter', isComposing: true }); h.flush();
  assert.strictEqual(h.calls.length, 0, 'IME composition Enter is not a search submission.');
  h.input.value = '산소전달'; h.dispatch('compositionend');
  h.search('산소전달'); h.flush();
  assert.strictEqual(h.calls.length, 1, 'Korean composition commits once after it settles.');
  h.search('bsa'); h.document.hidden = true; h.flush();
  assert.strictEqual(h.calls.length, 1, 'Hidden documents do not finalize a pending search.');
  h.document.hidden = false;
  h.search('gdp'); h.window.dispatchEvent({ type: 'pagehide' }); h.flush();
  assert.strictEqual(h.calls.length, 1, 'Navigation away cancels unfinished search.');
  h.search('heparin'); h.input.value = 'SYNTHETIC_PROGRAMMATIC'; h.flush();
  assert.strictEqual(h.calls.length, 1, 'A programmatically changed value cannot finalize stale results.');
}
for (const options of [{ href: 'https://preview.perfusion-tools.pages.dev/' }, { optOut: '1' }, { storageThrows: true }]) {
  const h = createSearchAnalyticsHarness(options);
  h.search('gdp'); h.links()[0].listeners.get('click')({ isTrusted: true }); h.flush();
  assert.strictEqual(h.calls.length, 0);
  assert.strictEqual(h.scripts.length, 0, 'Excluded search workflows initialize no vendors or event queue.');
  assert.strictEqual(h.links()[0].href, '/gdp/', 'Search and native links work with analytics disabled.');
}
{
  const h = createSearchAnalyticsHarness();
  h.window.gtag = () => { throw new Error('Analytics failure'); };
  assert.doesNotThrow(() => { h.search('bsa'); h.flush(); h.links()[0].listeners.get('click')({ isTrusted: true }); });
  delete h.window.perfusionSearchAnalytics;
  assert.doesNotThrow(() => { h.search('gdp'); h.flush(); h.links()[0].listeners.get('click')({ isTrusted: true }); });
  assert.strictEqual(h.links()[0].href, '/gdp/');
}
{
  const h = createSearchAnalyticsHarness();
  h.search('gdp');
  h.window.localStorage.getItem = () => '1'; h.flush();
  h.window.localStorage.getItem = () => null;
  h.links()[0].listeners.get('click')({ isTrusted: true }); h.flush();
  assert.strictEqual(h.calls.length, 0, 'A blocked search must not be queued or replayed after opt-in.');
}
const maskedHome = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert(/<div[^>]*id="pt-tool-search-results"[^>]*data-clarity-mask="true"/.test(maskedHome),
  'Dynamic search results inherit explicit masking before insertion.');
console.log('Home search analytics settlement, privacy, Korean IME, deduplication and disabled workflows passed.');
