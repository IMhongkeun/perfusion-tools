'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.join(__dirname, '..');
const distRoot = path.join(repoRoot, 'dist');
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');

// Manifest: installable metadata and icons that exist in the deployed output.
const manifestSource = read(repoRoot, 'manifest.webmanifest');
assert.strictEqual(read(distRoot, 'manifest.webmanifest'), manifestSource, 'dist manifest must match source.');
const manifest = JSON.parse(manifestSource);
assert.strictEqual(manifest.start_url, '/', 'App should open on the home page.');
assert.strictEqual(manifest.scope, '/', 'App scope must cover every calculator route.');
assert.strictEqual(manifest.display, 'standalone', 'Installed app should open without browser chrome.');
// Chrome on Android treats "any" as full-sensor rotation and ignores the phone's rotation lock;
// leaving orientation unset lets the installed app follow the user's own rotation setting.
assert(!('orientation' in manifest), 'Manifest must not force an orientation; the app should follow the device rotation setting.');
assert(manifest.name && manifest.short_name, 'Manifest needs name and short_name.');
const iconSizes = manifest.icons.map(icon => icon.sizes);
assert(iconSizes.includes('192x192') && iconSizes.includes('512x512'), 'Chromium install requires 192px and 512px icons.');
assert(manifest.icons.some(icon => icon.purpose === 'maskable'), 'Android adaptive icons need a maskable icon.');
for (const icon of manifest.icons) {
  assert(fs.existsSync(path.join(distRoot, icon.src.slice(1))), `${icon.src} must be copied into dist/.`);
}
assert(fs.existsSync(path.join(distRoot, 'icons', 'apple-touch-icon.png')), 'iOS home-screen icon must be deployed.');

// Every public page links the manifest and loads pwa.js once, after the shared scripts.
const pageFiles = ['index.html', 'bsa', 'gdp', 'heparin', 'predicted-hct', 'lbm', 'timecalc', 'z-score',
  'quick-reference', 'research', 'cannula-pressure-drop', 'circuit-pressure', 'cpb-setup', 'priming-volume', 'unit-converter',
  'info', 'privacy', 'terms', 'contact']
  .map(entry => (entry.endsWith('.html') ? entry : `${entry}/index.html`))
  .concat(['research/template.html']);
for (const file of pageFiles) {
  const html = read(repoRoot, file);
  const count = pattern => (html.match(pattern) || []).length;
  assert.strictEqual(count(/<link rel="manifest" href="\/manifest\.webmanifest" \/>/g), 1, `${file} must link the manifest once.`);
  assert.strictEqual(count(/<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png" \/>/g), 1, `${file} must declare the iOS icon once.`);
  assert.strictEqual(count(/<script src="\/pwa\.js"><\/script>/g), 1, `${file} must load pwa.js once.`);
  assert(html.indexOf('/pwa.js') > html.indexOf('/main.js'), `${file} must load pwa.js after main.js (calculator registry).`);
  if (file !== 'research/template.html') assert.strictEqual(read(distRoot, file), html, `${file} source and dist must match.`);
}
const adminHtml = read(repoRoot, 'admin/feedback/index.html');
assert(!adminHtml.includes('/pwa.js'), 'Admin pages must not offer app installation.');

// Service worker: dist copy is the source with a content-hash version injected by the build.
const swSource = read(repoRoot, 'sw.js');
const swDist = read(distRoot, 'sw.js');
const versionMatch = swDist.match(/const buildVersion = '([0-9a-f]{12})';/);
assert(versionMatch, 'dist/sw.js must contain a 12-character content-hash build version.');
assert(!swDist.includes('__PERFUSIONTOOLS_BUILD_VERSION__'), 'Build must replace the version placeholder.');
assert.strictEqual(swDist, swSource.replace('__PERFUSIONTOOLS_BUILD_VERSION__', versionMatch[1]),
  'dist/sw.js must differ from source only by the injected build version.');

const precacheBlock = swSource.match(/const precacheUrls = \[([\s\S]*?)\];/)[1];
const precacheUrls = Array.from(precacheBlock.matchAll(/'([^']+)'/g), match => match[1]);
for (const url of precacheUrls) {
  const file = url.endsWith('/') ? path.join(url.slice(1), 'index.html') : url.slice(1);
  assert(fs.existsSync(path.join(distRoot, file)), `Precached ${url} must exist in dist/.`);
}
for (const file of pageFiles.filter(file => file !== 'research/template.html')) {
  const route = file === 'index.html' ? '/' : `/${file.replace('index.html', '')}`;
  assert(precacheUrls.includes(route), `${route} must be available offline.`);
}
assert(/request\.method !== 'GET'\) return;/.test(swSource), 'Only GET requests may be handled.');
assert(swSource.includes("const bypassPathPrefixes = ['/api/', '/admin/'];"), 'Feedback API and admin must bypass the cache.');
const externalHosts = swSource.match(/const cacheableExternalHosts = new Set\(\[([^\]]*)\]\)/)[1];
assert(!/google-analytics|googletagmanager|clarity|googlesyndication|doubleclick/.test(externalHosts),
  'Analytics and ad requests must never be cached or intercepted.');
assert(swSource.includes('return matchOffline(request);') && swSource.includes('const response = await fetch(request);'),
  'Same-origin requests must stay network-first so online users always get the deployed formulas.');

// The release precache is immutable at runtime so offline HTML/JS/data always come from one deploy.
assert(swSource.includes("!precachedKeys.has(key)"), 'Runtime responses must not overwrite precached release files.');
assert(!/cache\.put\(cacheKeyFor\(request\)/.test(swSource), 'Network responses must not be written over the release cache unconditionally.');

// Offline redirect aliases mirror every local 301 in _redirects that changes the page (not just a trailing slash).
const redirects = read(repoRoot, '_redirects');
const rewritesToHome = new Set(Array.from(redirects.matchAll(/^(\/\S*)\s+\/\s+200$/gm), match => match[1]));
const swSandbox = {
  self: { location: { origin: 'https://perfusiontools.com' }, addEventListener() {} },
  URL, Headers, Response, Promise, Set, Object, JSON, Date
};
vm.createContext(swSandbox);
vm.runInContext(swSource, swSandbox);
// Top-level const bindings are not context properties; read them through the context.
const aliases = vm.runInContext('offlineRedirectAliases', swSandbox);
for (const match of redirects.matchAll(/^(\/[^\s*]*)\s+(\/\S*)\s+301$/gm)) {
  const source = match[1].replace(/\/+$/, '');
  let target = match[2];
  if (target === `${source}/` || source.startsWith('/research/')) continue;
  if (rewritesToHome.has(target)) target = '/';
  assert.strictEqual(aliases[source], target, `Offline alias for ${source} must resolve to ${target} like _redirects.`);
}

// Offline lookups: exact page, redirect alias, missing slash, rewrite to home; marked as the saved copy.
const cachedPages = new Map(['/', '/gdp/', '/z-score/', '/bsa/', '/info/', '/privacy/'].map(route => [`https://perfusiontools.com${route}`, route]));
const cachedDocument = route => `<!doctype html><html><head>\n<title>${route}</title></head><body><header>${route}</header></body></html>`;
const fakeCache = { match: async key => {
  if (cachedPages.has(key)) return new Response(cachedDocument(cachedPages.get(key)));
  if (key === 'https://perfusiontools.com/main.js') return new Response('// main');
  return undefined;
} };
swSandbox.caches = { open: async () => fakeCache };
async function offlineBody(pathname, mode) {
  const response = await swSandbox.matchOffline({ url: `https://perfusiontools.com${pathname}`, mode });
  assert.strictEqual(response.headers.get('X-PerfusionTools-Offline-Copy'), '1', `${pathname} must be marked as an offline copy.`);
  const html = await response.text();
  const marker = '<meta name="perfusiontools-offline-copy" content="1" />';
  assert.strictEqual(html.split(marker).length - 1, 1, `${pathname} document must carry exactly one offline-copy marker.`);
  assert(html.indexOf(marker) > html.indexOf('<head>') && html.indexOf(marker) < html.indexOf('<title>'),
    'The marker belongs inside <head>, not inside <header>.');
  return html.match(/<title>(.*?)<\/title>/)[1];
}

// pwa.js runtime logic, loaded without a DOM.
const pwaSource = read(repoRoot, 'pwa.js');
assert.strictEqual(read(distRoot, 'pwa.js'), pwaSource, 'dist/pwa.js must match source.');
assert(!/localStorage\.setItem\([^)]*(value|result|input)/i.test(pwaSource), 'pwa.js must not store calculator values.');
const sandbox = { window: {} };
vm.runInNewContext(pwaSource, sandbox);
const pwa = sandbox.window.PerfusionToolsPwa;
assert(pwa, 'pwa.js must expose its pure helpers.');

let engagement = pwa.defaultEngagement();
engagement = pwa.recordVisit(engagement, '2026-11-01', true);
engagement = pwa.recordVisit(engagement, '2026-11-01', true);
engagement = pwa.recordVisit(engagement, '2026-11-01', true);
assert.strictEqual(engagement.visitDays, 1, 'Repeat views on one day count as one visit day.');
assert.strictEqual(engagement.calculatorViews, 3);
const now = new Date('2026-11-02T10:00:00');
assert.strictEqual(pwa.shouldOfferInstall(engagement, now), false, 'A single heavy day is not yet a returning user.');
engagement = pwa.recordVisit(engagement, '2026-11-02', false);
assert.strictEqual(engagement.visitDays, 2);
assert.strictEqual(pwa.shouldOfferInstall(engagement, now), true, 'Offer after two visit days and three calculator views.');

const fewViews = pwa.recordVisit(pwa.recordVisit(pwa.defaultEngagement(), '2026-11-01', true), '2026-11-02', false);
assert.strictEqual(pwa.shouldOfferInstall(fewViews, now), false, 'Home-page visits alone must not trigger the offer.');

const dismissed = Object.assign({}, engagement, { dismissedAt: '2026-11-01T10:00:00Z' });
assert.strictEqual(pwa.shouldOfferInstall(dismissed, new Date('2026-11-20T10:00:00Z')), false, 'Dismissal snoozes the offer.');
assert.strictEqual(pwa.shouldOfferInstall(dismissed, new Date('2026-12-05T10:00:00Z')), true, 'Offer may return after the snooze period.');
assert.strictEqual(pwa.shouldOfferInstall(Object.assign({}, engagement, { installed: true }), now), false, 'Never offer once installed.');

const corrupted = pwa.normalizeEngagement({ visitDays: 'x', calculatorViews: -4, installed: 'yes' });
assert.deepStrictEqual(JSON.parse(JSON.stringify(corrupted)), JSON.parse(JSON.stringify(pwa.defaultEngagement())),
  'Corrupted storage must reset safely.');

const iphoneSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const iphoneChrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const galaxy = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
assert.deepStrictEqual({ ...pwa.detectPlatform(iphoneSafari, 'iPhone', 5) }, { name: 'ios', canShowIosGuide: true });
assert.deepStrictEqual({ ...pwa.detectPlatform(iphoneChrome, 'iPhone', 5) }, { name: 'ios', canShowIosGuide: false });
assert.deepStrictEqual({ ...pwa.detectPlatform(iphoneSafari.replace('iPhone', 'Macintosh'), 'MacIntel', 5) }, { name: 'ios', canShowIosGuide: true },
  'iPadOS reports a Mac user agent with touch points.');
assert.strictEqual(pwa.detectPlatform(galaxy, 'Linux armv8l', 5).name, 'android');

// Install analytics carry only allowlisted event names and a platform label.
const analyticsSource = read(repoRoot, 'analytics.js');
const sentEvents = [];
const analyticsWindow = { gtag: (...args) => sentEvents.push(args), location: new URL('https://perfusiontools.com/'), localStorage: { getItem: () => null }, dataLayer: [] };
const fakeDocument = { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [] };
vm.runInNewContext(analyticsSource, { window: analyticsWindow, document: fakeDocument, Date, URL });
sentEvents.length = 0;
const pwaAnalytics = analyticsWindow.perfusionPwaAnalytics;
assert.strictEqual(pwaAnalytics.track('pwa_install_prompt_shown', 'android'), true);
assert.strictEqual(pwaAnalytics.track('pwa_launch', 'not-a-platform'), true);
assert.strictEqual(pwaAnalytics.track('calculator_value_42', 'ios'), false, 'Unknown events must be rejected.');
assert.deepStrictEqual(JSON.parse(JSON.stringify(sentEvents)), [
  ['event', 'pwa_install_prompt_shown', { pwa_platform: 'android' }],
  ['event', 'pwa_launch', {}]
]);

analyticsWindow.location = new URL('https://preview.perfusion-tools.pages.dev/');
const beforeDisabledPwa = sentEvents.length;
assert.strictEqual(pwaAnalytics.track('pwa_launch', 'ios'), false);
assert.strictEqual(sentEvents.length, beforeDisabledPwa, 'Disabled analytics must not queue PWA telemetry.');

(async () => {
  assert.strictEqual(await offlineBody('/gdp/', 'navigate'), '/gdp/');
  assert.strictEqual(await offlineBody('/do2i/', 'navigate'), '/gdp/', 'Legacy /do2i bookmark must open the GDP calculator offline.');
  assert.strictEqual(await offlineBody('/phn-echo', 'navigate'), '/z-score/', 'Legacy /phn-echo must open the Z-score calculator offline.');
  assert.strictEqual(await offlineBody('/bsa', 'navigate'), '/bsa/', 'Missing trailing slash must still match.');
  assert.strictEqual(await offlineBody('/unknown-page/', 'navigate'), '/', 'Uncached navigations fall back to the home document.');
  assert.strictEqual(await offlineBody('/privacy/', 'navigate'), '/privacy/', 'Standalone informational pages open their own offline copy.');
  assert.strictEqual(await offlineBody('/faq', 'navigate'), '/info/', 'Legacy /faq must open the About page offline.');
  assert.strictEqual(await offlineBody('/gdp/?from=bookmark', 'navigate'), '/gdp/', 'Query strings must not break offline lookup.');
  const cachedScript = await swSandbox.matchOffline({ url: 'https://perfusiontools.com/main.js', mode: 'no-cors' });
  assert.strictEqual(await cachedScript.text(), '// main', 'Scripts must be served unmodified from the offline copy.');
  assert.strictEqual(cachedScript.headers.get('X-PerfusionTools-Offline-Copy'), '1');
  assert(pwaSource.includes('meta[name="perfusiontools-offline-copy"]'), 'pwa.js must read the offline-copy marker.');
  const missingAsset = await swSandbox.matchOffline({ url: 'https://perfusiontools.com/missing.js', mode: 'no-cors' });
  assert.strictEqual(missingAsset.type, 'error', 'Uncached assets must fail rather than return the home page.');
  console.log(`PWA tests passed: ${precacheUrls.length} precached URLs, build ${versionMatch[1]}, ${pageFiles.length} pages wired.`);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
