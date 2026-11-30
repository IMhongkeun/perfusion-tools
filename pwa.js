/**
 * Installable-app support for PerfusionTools.
 *
 * - Registers the service worker (offline copies of the calculators).
 * - Offers "install to home screen" only after real use: the visitor has come
 *   back on at least two different days and opened calculator pages at least
 *   three times. Android/desktop Chromium gets a one-tap Install button; iOS
 *   Safari (which has no install API) gets Share → Add to Home Screen steps.
 * - Shows a small notice while offline so users know they are on the saved copy.
 *
 * Stored in localStorage: visit-day and page-view counters plus dismissal time.
 * No calculator inputs, results, or patient data are read or stored.
 */
(function () {
  'use strict';

  const engagementStorageKey = 'perfusiontools_pwa_engagement_v1';
  const launchSessionKey = 'perfusiontools_pwa_launch_tracked';
  const requiredVisitDays = 2;
  const requiredCalculatorViews = 3;
  const dismissSnoozeDays = 30;
  const bannerDelayMs = 4000;
  const millisecondsPerDay = 24 * 60 * 60 * 1000;

  function defaultEngagement() {
    return { lastVisitDay: null, visitDays: 0, calculatorViews: 0, dismissedAt: null, installed: false };
  }

  function toCount(value) {
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  function normalizeEngagement(value) {
    const base = defaultEngagement();
    if (!value || typeof value !== 'object') return base;
    return {
      lastVisitDay: typeof value.lastVisitDay === 'string' ? value.lastVisitDay : null,
      visitDays: toCount(value.visitDays),
      calculatorViews: toCount(value.calculatorViews),
      dismissedAt: typeof value.dismissedAt === 'string' ? value.dismissedAt : null,
      installed: value.installed === true
    };
  }

  function localDayKey(date) {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function recordVisit(engagement, dayKey, isCalculatorPage) {
    const next = Object.assign({}, engagement);
    if (next.lastVisitDay !== dayKey) {
      next.visitDays += 1;
      next.lastVisitDay = dayKey;
    }
    if (isCalculatorPage) next.calculatorViews += 1;
    return next;
  }

  function shouldOfferInstall(engagement, now) {
    if (engagement.installed) return false;
    if (engagement.visitDays < requiredVisitDays) return false;
    if (engagement.calculatorViews < requiredCalculatorViews) return false;
    if (engagement.dismissedAt) {
      const dismissedTime = Date.parse(engagement.dismissedAt);
      if (Number.isFinite(dismissedTime) && now.getTime() - dismissedTime < dismissSnoozeDays * millisecondsPerDay) {
        return false;
      }
    }
    return true;
  }

  function detectPlatform(userAgent, platform, maxTouchPoints) {
    const isIos = /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
    if (isIos) {
      // Only Safari exposes "Add to Home Screen" reliably on iOS.
      const isSafari = !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent);
      return { name: 'ios', canShowIosGuide: isSafari };
    }
    if (/Android/.test(userAgent)) return { name: 'android', canShowIosGuide: false };
    return { name: 'desktop', canShowIosGuide: false };
  }

  // Exposed for regression tests; contains no browser side effects.
  window.PerfusionToolsPwa = Object.freeze({
    defaultEngagement,
    normalizeEngagement,
    localDayKey,
    recordVisit,
    shouldOfferInstall,
    detectPlatform,
    requiredVisitDays,
    requiredCalculatorViews,
    dismissSnoozeDays
  });

  if (typeof document === 'undefined' || !document.body || typeof navigator === 'undefined') return;

  function readEngagement() {
    try {
      return normalizeEngagement(JSON.parse(window.localStorage.getItem(engagementStorageKey) || 'null'));
    } catch (_) {
      return defaultEngagement();
    }
  }

  function saveEngagement(engagement) {
    try {
      window.localStorage.setItem(engagementStorageKey, JSON.stringify(engagement));
    } catch (_) {
      // Private browsing: the install offer simply never appears.
    }
  }

  function trackPwaEvent(eventName, platformName) {
    const api = window.perfusionPwaAnalytics;
    if (api && typeof api.track === 'function') api.track(eventName, platformName);
  }

  function isCalculatorPath(pathname) {
    const registry = Array.isArray(window.PerfusionToolsCalculatorRegistry) ? window.PerfusionToolsCalculatorRegistry : [];
    return registry.some(tool => tool && tool.path === pathname);
  }

  function isStandalone() {
    const displayModeStandalone = typeof window.matchMedia === 'function'
      && window.matchMedia('(display-mode: standalone)').matches;
    return displayModeStandalone || navigator.standalone === true;
  }

  const platform = detectPlatform(navigator.userAgent || '', navigator.platform || '', navigator.maxTouchPoints || 0);
  let engagement = recordVisit(readEngagement(), localDayKey(new Date()), isCalculatorPath(window.location.pathname));
  let deferredInstallPrompt = null;
  let bannerTimer = null;
  let banner = null;

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // The site works normally online without offline support.
      });
    });
  }

  function hideBanner() {
    if (banner) banner.remove();
    banner = null;
  }

  function dismissBanner() {
    engagement = Object.assign({}, engagement, { dismissedAt: new Date().toISOString() });
    saveEngagement(engagement);
    trackPwaEvent('pwa_install_dismissed', platform.name);
    hideBanner();
  }

  async function acceptInstall() {
    if (!deferredInstallPrompt) return;
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    hideBanner();
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        trackPwaEvent('pwa_install_accepted', platform.name);
      } else {
        dismissBanner();
      }
    } catch (_) {
      // Ignore browsers that do not report the user's choice.
    }
  }

  const shareIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" '
    + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="pt-install-share-icon">'
    + '<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';

  function buildBanner(useIosGuide) {
    const element = document.createElement('section');
    element.className = 'pt-install-banner';
    element.setAttribute('role', 'region');
    element.setAttribute('aria-label', 'Install Perfusion Tools');

    const title = useIosGuide ? 'Add Perfusion Tools to your Home Screen' : 'Install Perfusion Tools';
    const text = useIosGuide
      ? `Tap ${shareIcon} <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Calculators open full-screen and keep working without a network connection.`
      : 'Open your calculators from the home screen. They keep working without a network connection.';
    const primaryLabel = useIosGuide ? 'Got it' : 'Install';

    element.innerHTML = '<img class="pt-install-icon" src="/icons/icon-192.png" alt="" width="40" height="40" />'
      + '<div class="pt-install-copy">'
      + `<p class="pt-install-title">${title}</p>`
      + `<p class="pt-install-text">${text}</p>`
      + '</div>'
      + '<div class="pt-install-actions">'
      + `<button type="button" class="pt-button pt-button-primary pt-install-primary">${primaryLabel}</button>`
      + (useIosGuide ? '' : '<button type="button" class="pt-install-dismiss">Not now</button>')
      + '</div>';

    element.querySelector('.pt-install-primary').addEventListener('click', useIosGuide ? dismissBanner : acceptInstall);
    const dismissButton = element.querySelector('.pt-install-dismiss');
    if (dismissButton) dismissButton.addEventListener('click', dismissBanner);
    return element;
  }

  function showBanner() {
    bannerTimer = null;
    if (banner || !shouldOfferInstall(engagement, new Date()) || isStandalone()) return;
    const useIosGuide = !deferredInstallPrompt && platform.canShowIosGuide;
    if (!deferredInstallPrompt && !useIosGuide) return;
    banner = buildBanner(useIosGuide);
    document.body.appendChild(banner);
    trackPwaEvent('pwa_install_prompt_shown', platform.name);
  }

  function scheduleBanner() {
    if (bannerTimer || banner || !shouldOfferInstall(engagement, new Date())) return;
    bannerTimer = window.setTimeout(showBanner, bannerDelayMs);
  }

  function markInstalled() {
    engagement = Object.assign({}, engagement, { installed: true });
    saveEngagement(engagement);
  }

  function setupInstallOffer() {
    if (isStandalone()) {
      markInstalled();
      let alreadyTracked = false;
      try {
        alreadyTracked = window.sessionStorage.getItem(launchSessionKey) === 'true';
        window.sessionStorage.setItem(launchSessionKey, 'true');
      } catch (_) {
        alreadyTracked = true;
      }
      if (!alreadyTracked) trackPwaEvent('pwa_launch', platform.name);
      return;
    }

    window.addEventListener('beforeinstallprompt', event => {
      // Hold the browser's own mini-infobar until the visitor has actually used the tools.
      event.preventDefault();
      deferredInstallPrompt = event;
      scheduleBanner();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      markInstalled();
      hideBanner();
      trackPwaEvent('pwa_installed', platform.name);
    });

    if (platform.canShowIosGuide) scheduleBanner();
  }

  let offlineNotice = null;

  function formatSyncTime(isoString) {
    const time = Date.parse(isoString || '');
    if (!Number.isFinite(time)) return '';
    return new Date(time).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  async function readOfflineMeta() {
    try {
      const response = await fetch('/__pwa-meta.json', { cache: 'no-store' });
      return response.ok ? await response.json() : null;
    } catch (_) {
      return null;
    }
  }

  // navigator.onLine stays true on Wi-Fi without internet, so also ask the service worker
  // whether a tiny same-origin request had to be answered from the offline copy.
  function pageCameFromOfflineCopy() {
    return Boolean(document.querySelector('meta[name="perfusiontools-offline-copy"]'));
  }

  async function isUsingOfflineCopy() {
    // The service worker stamps documents it served from the saved copy; that answer stays true
    // for this page even if the connection comes back before this check runs.
    if (pageCameFromOfflineCopy()) return true;
    if (navigator.onLine === false) return true;
    try {
      const response = await fetch('/favicon.svg', { cache: 'no-store' });
      return response.headers.get('X-PerfusionTools-Offline-Copy') === '1';
    } catch (_) {
      return true;
    }
  }

  async function updateOfflineNotice() {
    const controlled = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
    if (!controlled || !(await isUsingOfflineCopy())) {
      if (offlineNotice) offlineNotice.hidden = true;
      return;
    }
    if (!offlineNotice) {
      offlineNotice = document.createElement('p');
      offlineNotice.className = 'pt-offline-status';
      offlineNotice.setAttribute('role', 'status');
      // Tapping hides the notice until the connection changes again, so it never blocks a calculator field.
      offlineNotice.addEventListener('click', () => { offlineNotice.hidden = true; });
      document.body.appendChild(offlineNotice);
    }
    const meta = await readOfflineMeta();
    const syncedText = meta && meta.savedAt ? ` from ${formatSyncTime(meta.savedAt)}` : '';
    const versionText = meta && meta.version ? ` (build ${String(meta.version).slice(0, 7)})` : '';
    // Kept to one short line on phones; the build id stays available on long-press/hover.
    offlineNotice.textContent = `Offline · saved copy${syncedText}`;
    offlineNotice.title = `Using the copy saved on this device${syncedText}${versionText}. Tap to hide.`;
    offlineNotice.hidden = false;
  }

  saveEngagement(engagement);
  registerServiceWorker();
  setupInstallOffer();
  window.addEventListener('online', updateOfflineNotice);
  window.addEventListener('offline', updateOfflineNotice);
  updateOfflineNotice();
})();
