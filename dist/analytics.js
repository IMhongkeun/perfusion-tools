'use strict';

// A repeated script evaluation must not reload vendors or reset document deduplication.
(function initializeAnalytics() {
  if (window.__perfusionToolsAnalyticsInitialized) return;
  window.__perfusionToolsAnalyticsInitialized = true;

  const gaMeasurementId = 'G-WZYBQ2VC7E';
  const clarityProjectId = 'v9kiiq48nz';
  const clarityScriptUrl = `https://www.clarity.ms/tag/${clarityProjectId}`;
  const analyticsOptOutKey = 'perfusiontools.analytics.optOut';
  const productionAnalyticsHosts = new Set(['perfusiontools.com']);
  const analyticsRoutes = new Set([
    '/', '/bsa/', '/gdp/', '/oxygen-extraction-ratio/', '/heparin/', '/predicted-hct/', '/priming-volume/',
    '/z-score/', '/cannula-pressure-drop/', '/circuit-pressure/', '/cpb-setup/', '/lbm/',
    '/unit-converter/', '/timecalc/', '/quick-reference/', '/research/',
    '/info/', '/privacy/', '/terms/', '/contact/',
    // RESEARCH_ROUTES_START
    '/research/2026-12-20/',
    '/research/2026-12-13/',
    '/research/2026-12-06/',
    '/research/2026-11-29/',
    '/research/2026-11-22/',
    '/research/2026-11-15/',
    '/research/2026-11-08/',
    '/research/2026-11-01/',
    '/research/2026-10-25/',
    // RESEARCH_ROUTES_END
  ]);
  // No clinical recording until vendor recordings (including attributes, SVGs and
  // charts) have been independently verified. GA4's allowlists do not protect Clarity.
  const claritySafeRoutes = new Set([
    '/', '/circuit-pressure/', '/quick-reference/', '/info/', '/privacy/', '/terms/', '/contact/'
  ]);

  function getAnalyticsPath(path = window.location.pathname) {
    return path.endsWith('/') ? path : `${path}/`;
  }

  function hasPrivateUrlParts(url) {
    return Boolean(url.search || url.hash || url.username || url.password);
  }

  let analyticsDocumentBlocked = false;

  function isApprovedAnalyticsUrl(url) {
    return url.protocol === 'https:' && productionAnalyticsHosts.has(url.hostname) &&
      !url.port && !hasPrivateUrlParts(url) && analyticsRoutes.has(getAnalyticsPath(url.pathname));
  }

  function isAnalyticsEligible() {
    if (analyticsDocumentBlocked) return false;
    try {
      const url = new URL(window.location.href);
      return isApprovedAnalyticsUrl(url) && window.localStorage.getItem(analyticsOptOutKey) !== '1';
    } catch (_) {
      // If the persistent opt-out cannot be read, collect nothing.
      return false;
    }
  }

  // Register before the Google tag can register automatic history listeners. Once
  // a document has an unsafe URL, GA4 stays disabled until the next document load.
  function blockUnsafeAnalyticsUrl(url) {
    try {
      if (isApprovedAnalyticsUrl(new URL(url, window.location.href))) return;
    } catch (_) {}
    analyticsDocumentBlocked = true;
    window[`ga-disable-${gaMeasurementId}`] = true;
  }

  function guardAnalyticsHistory() {
    for (const method of ['pushState', 'replaceState']) {
      const original = window.history?.[method];
      if (typeof original !== 'function') continue;
      window.history[method] = function guardedAnalyticsHistory(...args) {
        if (args[2] != null) blockUnsafeAnalyticsUrl(args[2]);
        return original.apply(this, args);
      };
    }
    for (const eventName of ['popstate', 'hashchange']) {
      window.addEventListener?.(eventName, () => blockUnsafeAnalyticsUrl(window.location.href), true);
    }
  }

  function getPrivatePageMetadata() {
    const pagePath = getAnalyticsPath();
    let referrer = '';
    try {
      // Never retain referrer paths, queries, fragments or credentials.
      const url = new URL(document.referrer);
      if (url.protocol === 'https:' || url.protocol === 'http:') referrer = url.origin;
    } catch (_) {}
    return {
      page_location: `https://perfusiontools.com${pagePath}`,
      page_path: pagePath,
      // Fixed route identifiers avoid future case labels in document.title.
      page_title: pagePath === '/' ? 'PerfusionTools' : `PerfusionTools ${pagePath}`,
      page_referrer: referrer
    };
  }

  function initializeClarity() {
    if (window.__perfusionToolsClarityInitialized) return;
    if (!isAnalyticsEligible() || !claritySafeRoutes.has(getAnalyticsPath())) return;
    try {
      // Mask the stable ancestor BEFORE the vendor sees any DOM. Descendants added
      // later inherit masking synchronously, without a MutationObserver race.
      if (document.body?.getAttribute('data-clarity-mask') !== 'true' ||
          document.querySelector('[data-clarity-unmask]')) return;
      // Clarity has no supported client-side referrer sanitizer. Fail closed for
      // referrer paths/parameters, including cross-page visits from clinical tools.
      if (document.referrer) {
        const referrer = new URL(document.referrer);
        if (hasPrivateUrlParts(referrer) || referrer.pathname !== '/') return;
      }
      const scripts = document.getElementsByTagName('script');
      for (const script of scripts) {
        const source = script.getAttribute('src') || script.src || '';
        if (source === clarityScriptUrl || source.startsWith(`${clarityScriptUrl}?`)) return;
      }
      window.__perfusionToolsClarityInitialized = true;
      window.clarity = window.clarity || function clarity() {
        (window.clarity.q = window.clarity.q || []).push(arguments);
      };
      const clarityScript = document.createElement('script');
      clarityScript.async = true;
      clarityScript.src = clarityScriptUrl;
      clarityScript.referrerPolicy = 'no-referrer';
      clarityScript.onerror = function ignoreClarityLoadError() {};
      document.head.appendChild(clarityScript);
    } catch (_) {
      // Analytics must never interfere with calculator behavior.
    }
  }

  // Keep the APIs below available as no-ops on excluded documents. Do not create
  // vendor queues on those documents: nothing can be transmitted later.
  if (isAnalyticsEligible()) {
    guardAnalyticsHistory();
    try {
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
      // Clinical data must never be used for advertising/user-data matching,
      // regardless of remote Google tag capabilities. This is a permanent denial,
      // not a consent UI and not an enablement of advertising.
      window.gtag('consent', 'default', {
        ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
      });
      window.gtag('set', 'user_data', null);
      window.gtag('js', new Date());
      window.gtag('config', gaMeasurementId, {
        ...getPrivatePageMetadata(), send_page_view: false, user_data: null,
        allow_google_signals: false, allow_ad_personalization_signals: false
      });
      const gaScript = document.createElement('script');
      gaScript.async = true;
      gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}`;
      gaScript.referrerPolicy = 'no-referrer';
      document.head.appendChild(gaScript);
    } catch (_) {}
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initializeClarity, { once: true });
    } else {
      initializeClarity();
    }
  }

  window.trackAnalyticsPageView = function trackAnalyticsPageView() {
    if (!isAnalyticsEligible() || typeof window.gtag !== 'function') return false;
    try {
      const metadata = getPrivatePageMetadata();
      // Keep automatic engagement metadata aligned after supported SPA navigation.
      window.gtag('set', metadata);
      window.gtag('event', 'page_view', metadata);
      return true;
    } catch (_) { return false; }
  };
  window.trackAnalyticsPageView();

  // Calculator events intentionally accept identifiers only. Keeping the route and
  // mode allowlists here prevents callers from accidentally forwarding form state,
  // result text, or any other arbitrary properties to GA4.
  const calculatorAnalyticsModes = Object.freeze({
    predicted_hct: new Set(['pre', 'onpump']),
    unit_converter: new Set(['flow', 'pressure', 'cannula', 'patient']),
    timecalc: new Set(['record', 'live', 'transplant']),
    oxygen_extraction_ratio: new Set(['saturation', 'content'])
  });
  const calculatorAnalyticsSlugs = new Set([
    'bsa', 'gdp', 'heparin', 'predicted_hct', 'priming_volume', 'z_score',
    'cannula_pressure_drop', 'lbm', 'unit_converter', 'timecalc', 'oxygen_extraction_ratio'
  ]);
  const calculatorAnalyticsState = { started: new Set(), completed: new Set() };

  function sendCalculatorEvent(eventName, calculatorSlug, calculatorMode) {
    if (!isAnalyticsEligible() || !calculatorAnalyticsSlugs.has(calculatorSlug) || typeof window.gtag !== 'function') return false;
    const parameters = { calculator_slug: calculatorSlug };
    const allowedModes = calculatorAnalyticsModes[calculatorSlug];
    if (allowedModes && allowedModes.has(calculatorMode)) parameters.calculator_mode = calculatorMode;
    try {
      window.gtag('event', eventName, parameters);
      return true;
    } catch (_) {
      return false;
    }
  }

  window.perfusionCalculatorAnalytics = Object.freeze({
    start(calculatorSlug, calculatorMode, isTrustedInteraction) {
      if (isTrustedInteraction !== true || calculatorAnalyticsState.started.has(calculatorSlug)) return false;
      if (!sendCalculatorEvent('calculator_start', calculatorSlug, calculatorMode)) return false;
      calculatorAnalyticsState.started.add(calculatorSlug);
      return true;
    },
    complete(calculatorSlug, calculatorMode) {
      const allowedModes = calculatorAnalyticsModes[calculatorSlug];
      if (allowedModes && calculatorMode !== undefined && !allowedModes.has(calculatorMode)) return false;
      const contextKey = `${calculatorSlug}:${allowedModes?.has(calculatorMode) ? calculatorMode : 'default'}`;
      if (!calculatorAnalyticsState.started.has(calculatorSlug) || calculatorAnalyticsState.completed.has(contextKey)) return false;
      if (!sendCalculatorEvent('calculation_complete', calculatorSlug, calculatorMode)) return false;
      calculatorAnalyticsState.completed.add(contextKey);
      return true;
    },
    copy(calculatorSlug, calculatorMode, isTrustedInteraction) {
      if (isTrustedInteraction !== true) return false;
      return sendCalculatorEvent('result_copy', calculatorSlug, calculatorMode);
    }
  });

  // Home tool discovery accepts only coarse counts and fixed tool identifiers.
  // Never accept search text, hashes, arbitrary event names or caller properties.
  const searchResultBuckets = new Set(['zero', 'one', 'multiple']);
  const searchToolSlugs = new Set([
    'bsa', 'gdp', 'heparin', 'predicted_hct', 'priming_volume', 'z_score',
    'cannula_pressure_drop', 'circuit_pressure', 'quick_reference', 'lbm',
    'unit_converter', 'timecalc', 'oxygen_extraction_ratio'
  ]);

  function sendSearchEvent(eventName, parameters, isTrustedInteraction) {
    if (isTrustedInteraction !== true || !isAnalyticsEligible() ||
        getAnalyticsPath() !== '/' || typeof window.gtag !== 'function') return false;
    try {
      window.gtag('event', eventName, parameters);
      return true;
    } catch (_) { return false; }
  }

  window.perfusionSearchAnalytics = Object.freeze({
    search(resultBucket, isTrustedInteraction) {
      if (!searchResultBuckets.has(resultBucket)) return false;
      return sendSearchEvent('internal_search', { result_count_bucket: resultBucket }, isTrustedInteraction);
    },
    select(toolSlug, isTrustedInteraction) {
      if (!searchToolSlugs.has(toolSlug)) return false;
      return sendSearchEvent('internal_search_result_click', { tool_slug: toolSlug }, isTrustedInteraction);
    }
  });

  // App-install events carry only a fixed event name and platform label so install
  // adoption and home-screen launches can be measured without any page or form state.
  const pwaAnalyticsEvents = new Set([
    'pwa_install_prompt_shown', 'pwa_install_accepted', 'pwa_install_dismissed', 'pwa_installed', 'pwa_launch'
  ]);
  const pwaAnalyticsPlatforms = new Set(['android', 'ios', 'desktop']);

  window.perfusionPwaAnalytics = Object.freeze({
    track(eventName, platform) {
      if (!isAnalyticsEligible() || !pwaAnalyticsEvents.has(eventName) || typeof window.gtag !== 'function') return false;
      const parameters = {};
      if (pwaAnalyticsPlatforms.has(platform)) parameters.pwa_platform = platform;
      try {
        window.gtag('event', eventName, parameters);
        return true;
      } catch (_) {
        return false;
      }
    }
  });

})();
