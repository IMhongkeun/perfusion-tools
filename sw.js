/**
 * PerfusionTools service worker.
 *
 * Caching policy (chosen so calculators never silently run stale formulas):
 * - Same-origin pages and assets are NETWORK-FIRST. Online users always get the
 *   deployed files; the cache is only used when the network request fails.
 * - Every successful network response refreshes the copy kept for offline use.
 * - All calculator pages and shared assets are precached on install so the
 *   tools work offline after the first visit.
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
// Third-party style/font assets do not change with our deploys.
const externalCacheName = 'perfusiontools-external-v1';
const metaPath = '/__pwa-meta.json';

const precacheUrls = [
  '/',
  '/bsa/',
  '/gdp/',
  '/heparin/',
  '/predicted-hct/',
  '/lbm/',
  '/timecalc/',
  '/z-score/',
  '/quick-reference/',
  '/research/',
  '/cannula-pressure-drop/',
  '/priming-volume/',
  '/unit-converter/',
  '/main.js',
  '/tool-workspace.js',
  '/analytics.js',
  '/pwa.js',
  '/mobile.css',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/data/cannula-pressure-drop.json',
  '/icons/icon-192.png',
  '/icons/apple-touch-icon.png'
];

// Tailwind is loaded from its CDN on every page; without it offline pages lose styling.
const externalPrecacheUrls = ['https://cdn.tailwindcss.com'];
const cacheableExternalHosts = new Set(['cdn.tailwindcss.com', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const bypassPathPrefixes = ['/api/', '/admin/'];

function writeMeta(cache, lastSyncedAt) {
  const body = JSON.stringify({ version: buildVersion, lastSyncedAt });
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

async function matchOffline(request) {
  const cache = await caches.open(versionCacheName);
  const key = cacheKeyFor(request);
  const exact = await cache.match(key);
  if (exact) return exact;

  if (request.mode === 'navigate') {
    const url = new URL(key);
    // /bsa and /bsa/ are the same page (see _redirects).
    if (!url.pathname.endsWith('/')) {
      const withSlash = await cache.match(`${url.origin}${url.pathname}/`);
      if (withSlash) return withSlash;
    }
    // /info/, /privacy/, /terms/, /contact/ are rewritten to the home document.
    const home = await cache.match(`${url.origin}/`);
    if (home) return home;
  }
  return Response.error();
}

async function networkFirst(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil((async () => {
        const cache = await caches.open(versionCacheName);
        await cache.put(cacheKeyFor(request), copy);
        if (request.mode === 'navigate') await writeMeta(cache, new Date().toISOString());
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
  return cached || new Response(JSON.stringify({ version: buildVersion, lastSyncedAt: null }),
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
