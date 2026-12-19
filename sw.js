/**
 * PerfusionTools service worker.
 *
 * Caching policy (chosen so calculators never silently run stale formulas):
 * - Same-origin pages and assets are NETWORK-FIRST. Online users always get the
 *   deployed files; the cache is only used when the network request fails.
 * - All calculator pages and shared assets are precached on install so the
 *   tools work offline after the first visit. That release copy is never
 *   overwritten at runtime: a newer deploy fetched while this worker is still
 *   active must not end up paired with this release's HTML/JS offline.
 *   Pages outside the precache list (e.g. research issues) are added on first view.
 * - Responses served from the offline copy carry an X-PerfusionTools-Offline-Copy
 *   header, and offline page documents also get a <meta name="perfusiontools-offline-copy">
 *   marker. pwa.js reads the marker, so the saved-copy notice appears whenever the page
 *   itself came from the cache, even if the browser reports navigator.onLine === true
 *   or the connection returns before the page finishes loading.
 * - Each deploy gets a new build version (a content hash injected by
 *   scripts/build.js). A new version replaces this worker immediately and
 *   deletes the previous version's cache, so offline copies never mix releases.
 * - Analytics, ads, the feedback API, and admin pages are never intercepted.
 *
 * No calculator inputs, results, or patient data are stored here.
 */
'use strict';

// Replaced with a content hash in dist/sw.js by `npm run build`.
const buildVersion = '__PERFUSIONTOOLS_BUILD_VERSION__';
const versionCacheName = `perfusiontools-${buildVersion}`;
// Third-party font assets do not change with our deploys.
// v2: drops the v1 copy of the retired Tailwind Play CDN script.
const externalCacheName = 'perfusiontools-external-v2';
const metaPath = '/__pwa-meta.json';

const precacheUrls = [
  '/',
  '/bsa/',
  '/gdp/',
  '/oxygen-extraction-ratio/',
  '/heparin/',
  '/predicted-hct/',
  '/lbm/',
  '/timecalc/',
  '/z-score/',
  '/quick-reference/',
  '/research/',
  '/cannula-pressure-drop/',
  '/circuit-pressure/',
  '/cpb-setup/',
  '/priming-volume/',
  '/unit-converter/',
  '/info/',
  '/privacy/',
  '/terms/',
  '/contact/',
  '/main.js',
  '/oxygen-extraction-ratio/calculator.js',
  '/tool-workspace.js',
  '/analytics.js',
  '/pwa.js',
  '/mobile.css',
  '/tailwind.css',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/data/cannula-pressure-drop.json',
  '/icons/icon-192.png',
  '/icons/apple-touch-icon.png'
];

// Tailwind is now built into /tailwind.css and precached with the release above.
// Nothing external needs precaching; fonts are still cached at runtime.
const externalPrecacheUrls = [];
const cacheableExternalHosts = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
const bypassPathPrefixes = ['/api/', '/admin/'];
const offlineCopyHeader = 'X-PerfusionTools-Offline-Copy';
const offlineCopyMarker = '<meta name="perfusiontools-offline-copy" content="1" />';

// Offline equivalents of the 301 aliases in _redirects (server redirects cannot run offline).
// Keys have no trailing slash; tests/pwa.test.js keeps this in sync with _redirects.
const offlineRedirectAliases = Object.freeze({
  '/do2i': '/gdp/',
  '/home': '/',
  '/faq': '/info/',
  '/time': '/timecalc/',
  '/phn-echo': '/z-score/',
  '/ph-echo': '/z-score/'
});

function writeMeta(cache, savedAt) {
  const body = JSON.stringify({ version: buildVersion, savedAt });
  return cache.put(metaPath, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
}

async function precacheExternalAssets() {
  const cache = await caches.open(externalCacheName);
  for (const url of externalPrecacheUrls) {
    try {
      const response = await fetch(new Request(url, { mode: 'no-cors' }));
      await cache.put(url, response);
    } catch (_) {
      // Styling falls back to runtime caching on the next online page view.
    }
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(versionCacheName);
    // cache: 'reload' bypasses the HTTP cache so the precache matches this deploy.
    await cache.addAll(precacheUrls.map(url => new Request(url, { cache: 'reload' })));
    await writeMeta(cache, new Date().toISOString());
    await precacheExternalAssets();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const staleNames = names.filter(name => name.startsWith('perfusiontools-')
      && name !== versionCacheName && name !== externalCacheName);
    await Promise.all(staleNames.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

function cacheKeyFor(request) {
  // Query strings never change page content here; drop them so offline lookups match.
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  return url.href;
}

const precachedKeys = new Set(precacheUrls.map(url => new URL(url, self.location.origin).href));

async function markAsOfflineCopy(response, isPageDocument) {
  const headers = new Headers(response.headers);
  headers.set(offlineCopyHeader, '1');
  const init = { status: response.status, statusText: response.statusText, headers };
  if (!isPageDocument) return new Response(response.body, init);

  // Stamp the document itself so the page knows it is the saved copy, independent of later network checks.
  const html = await response.text();
  // Every page declares its <title> inside the document head, so the marker goes right before it.
  const titleIndex = html.search(/<title[\s>]/i);
  const marked = titleIndex >= 0
    ? `${html.slice(0, titleIndex)}${offlineCopyMarker}\n  ${html.slice(titleIndex)}`
    : `${offlineCopyMarker}\n${html}`;
  headers.delete('Content-Length');
  return new Response(marked, init);
}

async function findOffline(cache, request) {
  const key = cacheKeyFor(request);
  const exact = await cache.match(key);
  if (exact || request.mode !== 'navigate') return exact;

  const url = new URL(key);
  const pathWithoutSlash = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  const alias = offlineRedirectAliases[pathWithoutSlash];
  if (alias) return cache.match(`${url.origin}${alias}`);

  // /bsa and /bsa/ are the same page (see _redirects).
  const withSlash = await cache.match(`${url.origin}${pathWithoutSlash}/`);
  if (withSlash) return withSlash;
  // Any other uncached navigation falls back to the home document.
  return cache.match(`${url.origin}/`);
}

async function matchOffline(request) {
  const cache = await caches.open(versionCacheName);
  const cached = await findOffline(cache, request);
  return cached ? markAsOfflineCopy(cached, request.mode === 'navigate') : Response.error();
}

async function networkFirst(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    const key = cacheKeyFor(request);
    // Only pages outside this release's precache are added; precached files stay as installed.
    if (response.ok && response.type === 'basic' && !precachedKeys.has(key)) {
      const copy = response.clone();
      event.waitUntil((async () => {
        const cache = await caches.open(versionCacheName);
        if (!(await cache.match(key))) await cache.put(key, copy);
      })());
    }
    return response;
  } catch (_) {
    return matchOffline(request);
  }
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(externalCacheName);
  const cached = await cache.match(event.request);
  const refresh = fetch(event.request).then(response => {
    // Opaque (status 0) responses are expected for no-cors CDN scripts.
    if (response.ok || response.type === 'opaque') return cache.put(event.request, response.clone()).then(() => response);
    return response;
  });
  if (cached) {
    event.waitUntil(refresh.catch(() => undefined));
    return cached;
  }
  return refresh;
}

async function serveMeta() {
  const cache = await caches.open(versionCacheName);
  const cached = await cache.match(metaPath);
  return cached || new Response(JSON.stringify({ version: buildVersion, savedAt: null }),
    { headers: { 'Content-Type': 'application/json' } });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (url.pathname === metaPath) {
      event.respondWith(serveMeta());
      return;
    }
    if (url.pathname === '/sw.js') return;
    if (bypassPathPrefixes.some(prefix => url.pathname.startsWith(prefix))) return;
    event.respondWith(networkFirst(event));
    return;
  }

  // Everything else (GA4, Clarity, AdSense, PubMed links) goes straight to the network.
  if (cacheableExternalHosts.has(url.hostname)) event.respondWith(staleWhileRevalidate(event));
});
