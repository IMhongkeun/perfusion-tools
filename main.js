'use strict';

//
// GDP Calculator summary
// - Allows selecting preset or custom target DO₂i values, then calculates required pump flow.
// - Computes CaO₂, current DO₂i (when flow is given), and classifies status vs. the chosen target.
// - Gauge visual centers around the target DO₂i and shows adequacy bands with inline messaging.
// Normothermic baseline only; DO₂i targets are anchored at 37 °C without temperature adjustments.

// -----------------------------
// Theme Management (Dark Mode)
// -----------------------------
const html = document.documentElement;
const themeToggle = document.getElementById('theme-toggle');
const sunIcon = document.getElementById('icon-sun');
const moonIcon = document.getElementById('icon-moon');
const themeColorMeta = document.getElementById('theme-color-meta');

function updateThemeColor(isDark) {
  if (!themeColorMeta) return;
  themeColorMeta.setAttribute('content', isDark ? '#0f172a' : '#f8fafc');
}

function updateThemeUI(isDark) {
  if (isDark) {
    html.classList.add('dark');
    sunIcon.classList.remove('hidden');
    moonIcon.classList.add('hidden');
    localStorage.setItem('theme', 'dark');
  } else {
    html.classList.remove('dark');
    sunIcon.classList.add('hidden');
    moonIcon.classList.remove('hidden');
    localStorage.setItem('theme', 'light');
  }

  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  updateThemeColor(isDark);
}

const savedTheme = localStorage.getItem('theme');
const initialIsDark = savedTheme === 'dark';
updateThemeUI(initialIsDark);

themeToggle.addEventListener('click', () => {
  const isDark = html.classList.contains('dark');
  updateThemeUI(!isDark);
});

// -----------------------------
// Utilities & Core Formulas
// -----------------------------
function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

function parseTimeToMinutes(str) {
  if (!str) return null;
  const cleaned = str.trim();
  const numericOnly = cleaned.replace(/\D/g, '');
  if (numericOnly.length === 4) {
    const h = Number(numericOnly.slice(0, 2));
    const m = Number(numericOnly.slice(2, 4));
    if (h > 23 || m > 59) return null;
    return h * 60 + m;
  }
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(cleaned);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23) return null;
  return h * 60 + m;
}

function formatDuration(mins) {
  if (mins == null || mins < 0) return '-';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 1) return `${mins} min`;
  return `${mins} min (${h}hr ${String(m).padStart(2, '0')}min)`;
}

function formatMinutesToHHMM(totalMins) {
  const h = Math.floor(totalMins / 60);
  const m = Math.max(totalMins % 60, 0);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function getCurrentTimeHHMM() {
  const now = new Date();
  const hh = now.getHours().toString().padStart(2, '0');
  const mm = now.getMinutes().toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

const CANONICAL_BASE = 'https://perfusiontools.com';
const FALLBACK_META = {
  title: 'Calculator – Perfusion Tools',
  description: 'Comprehensive perfusion calculators for CPB & ECMO including BSA, Heparin dosing, and more.',
  canonicalPath: '/',
  robots: 'index,follow'
};

function getRouteMeta(path) {
  const metaSource = window.routeMeta || {};
  const rawNormalized = window.normalizeRoute
    ? window.normalizeRoute(path)
    : path;
  const normalized = typeof rawNormalized === 'string' && rawNormalized.length > 1 && rawNormalized.endsWith('/')
    ? rawNormalized.slice(0, -1)
    : rawNormalized;
  return metaSource[normalized] || metaSource['/'] || FALLBACK_META;
}

function updateMetaForRoute(path) {
  const meta = getRouteMeta(path);

  if (window.applyRouteMeta) window.applyRouteMeta(path);

  const setContent = (selector, attr, value) => {
    const tag = document.querySelector(selector);
    if (tag && value) tag.setAttribute(attr, value);
  };

  setContent('meta[name="description"]', 'content', meta.description || FALLBACK_META.description);
  setContent('meta[property="og:title"]', 'content', meta.title || FALLBACK_META.title);
  setContent('meta[property="og:description"]', 'content', meta.description || FALLBACK_META.description);
  setContent('meta[name="twitter:title"]', 'content', meta.title || FALLBACK_META.title);
  setContent('meta[name="twitter:description"]', 'content', meta.description || FALLBACK_META.description);

  let robotsTag = document.querySelector('meta[name="robots"]');
  if (!robotsTag) {
    robotsTag = document.createElement('meta');
    robotsTag.setAttribute('name', 'robots');
    document.head.appendChild(robotsTag);
  }
  robotsTag.setAttribute('content', meta.robots || FALLBACK_META.robots);

  const canonicalTag = document.querySelector('link[rel="canonical"]');
  if (canonicalTag) {
    const canonicalPath = meta.canonicalPath || FALLBACK_META.canonicalPath || '/';
    canonicalTag.setAttribute('href', `${CANONICAL_BASE}${canonicalPath}`);
  }
}

const RECENT_CALCULATORS_STORAGE_KEY = 'perfusiontools_recent_calculators';
const MAX_RECENT_CALCULATORS = 3;
let calculatorDiscoveryPageshowInitialized = false;

// Shared source of truth for the home directory and recent-route validation.
const CALCULATOR_REGISTRY = [
  { path: '/cpb-setup/', category: 'flow', icon: 'CPB', title: 'CPB Setup', description: 'Plan a bypass case on one page, from patient size and dilution to pump flow and anticoagulation.', searchAliases: ['bypass setup', 'pump setup', 'CPB planning', '체외순환 셋업', '체외순환 준비', '셋업'] },
  { path: '/gdp/', category: 'flow', icon: 'O₂', title: 'DO₂i / GDP Calculator', description: 'Indexed oxygen delivery and target pump flow.', searchAliases: ['DO2', 'oxygen delivery', '산소전달', '산소 전달', '목표지향적 관류'] },
  { path: '/oxygen-extraction-ratio/', category: 'flow', icon: 'ER', title: 'Oxygen Extraction Ratio (O₂ER)', description: 'Compare saturation and oxygen content estimates with paired blood gases.', searchAliases: ['O2ER', 'OER', 'O2 extraction', 'oxygen consumption', 'SvO2', 'VO2i', '산소추출률', '산소추출비'] },
  { path: '/bsa/', category: 'flow', icon: 'BSA', title: 'BSA Calculator', description: 'Body surface area for indexed perfusion planning.' },
  { path: '/lbm/', category: 'flow', icon: 'LBM', title: 'Lean Body Mass Calculator', description: 'Lean body mass and dosing weight references.' },
  { path: '/predicted-hct/', category: 'blood', icon: 'Hct', title: 'Predicted Hematocrit', description: 'Estimated hematocrit after CPB priming.', searchAliases: ['Hct', 'hemodilution', 'haemodilution', 'haematocrit', '혈액희석', '혈액 희석', '헤마토크릿'] },
  { path: '/priming-volume/', category: 'blood', icon: 'mL', title: 'Priming Volume Calculator', description: 'Tubing prime volume from inner diameter and length.' },
  { path: '/heparin/', category: 'anticoagulation', icon: 'ACT', title: 'Heparin Calculator', description: 'Adult CPB heparin and protamine planning support.', searchAliases: ['ACT', 'activated clotting', 'anticoagulation', 'UFH', 'heparin resistance', '헤파린', '프로타민', '항응고'] },
  { path: '/cannula-pressure-drop/', category: 'circuit', icon: 'ΔP', title: 'Cannula Pressure Drop', description: 'Explore 224 manufacturer cannula pressure and flow datasets.', searchAliases: ['cannulae', 'delta P', 'ΔP', 'Avalon', '캐뉼라', '캐눌라', '압력강하', '압력 강하'] },
  { path: '/circuit-pressure/', category: 'circuit', icon: 'P', title: 'Circuit Pressure & Drainage', description: 'Reference for CPB and ECMO circuit pressures by measurement site.', searchAliases: ['VAVD', 'venous drainage', '정맥 배액', '정맥배액', '회로 압력', '회로압력'] },
  { path: '/quick-reference/', category: 'circuit', icon: 'CPB', title: 'Quick Reference', description: 'Concise CPB and ECMO clinical reference tables.' },
  { path: '/timecalc/', category: 'time', icon: 'min', title: 'Time Calculator', description: 'Track bypass, aortic cross clamp, and case intervals.' },
  { path: '/unit-converter/', category: 'time', icon: '↔', title: 'Unit Converter', description: 'Convert perfusion pressure, flow, and blood gas units.' },
  { path: '/z-score/', category: 'pediatric', icon: 'Z', title: 'Pediatric Echo Z-score', description: 'Published pediatric cardiac dimension references.' }
];
const FEATURED_CALCULATOR_ROUTES = ['/bsa/', '/gdp/', '/predicted-hct/', '/cannula-pressure-drop/'];

const HOME_COPY = {
  recent: 'Recently used',
  clear: 'Clear recent',
  all: 'All calculators',
  categories: {
    flow: 'Flow & Oxygenation',
    blood: 'Blood, Hemodilution & Volume',
    anticoagulation: 'Anticoagulation',
    circuit: 'Cannula, Circuit & ECMO',
    time: 'Time & Conversion',
    pediatric: 'Pediatric'
  }
};

function normalizeCalculatorPath(path) {
  if (typeof path !== 'string' || !/^\/[a-z0-9-]+\/?$/.test(path)) return null;
  return `${path.replace(/\/$/, '')}/`;
}

function getCalculatorByRoute(path) {
  const normalized = normalizeCalculatorPath(path);
  return normalized ? CALCULATOR_REGISTRY.find(calculator => calculator.path === normalized) || null : null;
}

function readRecentCalculatorRoutes(storage) {
  try {
    const storageArea = storage || window.localStorage;
    const parsed = JSON.parse(storageArea.getItem(RECENT_CALCULATORS_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(normalizeCalculatorPath).filter(path => getCalculatorByRoute(path)))].slice(0, MAX_RECENT_CALCULATORS);
  } catch (_) {
    return [];
  }
}

function saveVisitedCalculator(path, storage) {
  const calculator = getCalculatorByRoute(path);
  if (!calculator) return [];
  const recent = [calculator.path, ...readRecentCalculatorRoutes(storage).filter(route => route !== calculator.path)].slice(0, MAX_RECENT_CALCULATORS);
  try { (storage || window.localStorage).setItem(RECENT_CALCULATORS_STORAGE_KEY, JSON.stringify(recent)); } catch (_) { return []; }
  return recent;
}

function focusAllCalculatorsHeading() {
  const heading = document.getElementById('all-calculators-heading');
  if (!heading || !heading.isConnected || heading.closest('[hidden], .hidden')) return;
  try { heading.focus({ preventScroll: true }); } catch (_) { heading.focus(); }
}

function clearRecentCalculatorRoutes(storage) {
  try { (storage || window.localStorage).removeItem(RECENT_CALCULATORS_STORAGE_KEY); } catch (_) { /* Normal navigation remains available. */ }
  renderRecentCalculators([]);
  focusAllCalculatorsHeading();
}

function createCalculatorRow(calculator) {
  const link = document.createElement('a');
  link.href = calculator.path;
  link.dataset.route = '';
  link.className = 'calculator-directory-row';
  link.innerHTML = `<span class="calculator-directory-icon rounded-lg bg-slate-100 dark:bg-primary-800 text-accent-600 dark:text-accent-400 inline-flex items-center justify-center text-xs font-bold" aria-hidden="true">${calculator.icon}</span><span class="calculator-directory-copy"><span class="block text-sm font-semibold text-primary-900 dark:text-white">${calculator.title}</span><span class="calculator-directory-description block text-xs leading-5 text-slate-600 dark:text-slate-300">${calculator.description}</span></span><span class="calculator-directory-chevron text-accent-500" aria-hidden="true">›</span>`;
  return link;
}

function createCalculatorListItem(calculator) {
  const item = document.createElement('li');
  item.appendChild(createCalculatorRow(calculator));
  return item;
}

function renderCalculatorDirectory() {
  const container = document.getElementById('calculator-category-list');
  if (!container) return;
  const allHeading = document.getElementById('all-calculators-heading');
  if (allHeading) allHeading.textContent = HOME_COPY.all;
  container.replaceChildren();
  Object.entries(HOME_COPY.categories).forEach(([category, label]) => {
    const calculators = CALCULATOR_REGISTRY.filter(item => item.category === category);
    if (!calculators.length) return;
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.className = 'mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
    heading.textContent = label;
    const list = document.createElement('ul');
    list.className = 'calculator-category-grid grid gap-2';
    const headingId = `calculator-category-${category}`;
    heading.id = headingId;
    list.setAttribute('aria-labelledby', headingId);
    calculators.forEach(calculator => list.appendChild(createCalculatorListItem(calculator)));
    section.append(heading, list);
    container.appendChild(section);
  });
}

function renderFeaturedCalculators() {
  const list = document.getElementById('featured-calculator-list');
  if (!list || list.childElementCount) return;
  FEATURED_CALCULATOR_ROUTES.map(getCalculatorByRoute).filter(Boolean).forEach(calculator => {
    const item = createCalculatorListItem(calculator);
    item.firstElementChild.classList.add('pt-tool-card');
    list.appendChild(item);
  });
}

function renderRecentCalculators(routes = readRecentCalculatorRoutes()) {
  const section = document.getElementById('recent-calculators');
  const list = document.getElementById('recent-calculator-list');
  if (!section || !list) return;
  const calculators = routes.map(getCalculatorByRoute).filter(Boolean).slice(0, MAX_RECENT_CALCULATORS);
  section.classList.toggle('hidden', calculators.length === 0);
  list.replaceChildren();
  if (!calculators.length) return;
  document.getElementById('recent-calculators-heading').textContent = HOME_COPY.recent;
  const clearButton = document.getElementById('clear-recent-calculators');
  clearButton.textContent = HOME_COPY.clear;
  clearButton.setAttribute('aria-label', HOME_COPY.clear);
  calculators.forEach(calculator => list.appendChild(createCalculatorListItem(calculator)));
}

function isHomeCalculatorDirectoryContext() {
  const path = window.normalizeRoute ? window.normalizeRoute(window.location.pathname || '/') : (window.location.pathname || '/');
  return (path === '/' || path === '/index.html') && Boolean(document.getElementById('calculator-category-list'));
}

function handleCalculatorDiscoveryPageshow() {
  const currentPath = window.normalizeRoute ? window.normalizeRoute(window.location.pathname || '/') : (window.location.pathname || '/');
  const calculator = getCalculatorByRoute(currentPath);
  if (calculator) {
    saveVisitedCalculator(calculator.path);
    return;
  }
  if (!isHomeCalculatorDirectoryContext()) return;
  try { renderRecentCalculators(); } catch (_) { /* BFCache restoration must not block navigation. */ }
}

function initCalculatorDiscoveryPageshow() {
  if (calculatorDiscoveryPageshowInitialized) return;
  window.addEventListener('pageshow', handleCalculatorDiscoveryPageshow);
  calculatorDiscoveryPageshowInitialized = true;
}

let initialHomeDiscoveryRendered = false;

function renderInitialHomeDiscovery(allowInactiveHome = false) {
  if ((!allowInactiveHome && !isHomeCalculatorDirectoryContext()) || initialHomeDiscoveryRendered) return;
  renderFeaturedCalculators();
  renderCalculatorDirectory();
  renderRecentCalculators();
  initialHomeDiscoveryRendered = true;
}

function initCalculatorDiscovery() {
  initCalculatorDiscoveryPageshow();
  renderInitialHomeDiscovery();
  const calculator = getCalculatorByRoute(window.location.pathname);
  if (calculator) saveVisitedCalculator(calculator.path);
  if (!initialHomeDiscoveryRendered) renderRecentCalculators();
  const clearButton = document.getElementById('clear-recent-calculators');
  if (clearButton && clearButton.dataset.recentClearInitialized !== 'true') {
    clearButton.addEventListener('click', () => clearRecentCalculatorRoutes());
    clearButton.dataset.recentClearInitialized = 'true';
  }
}

if (typeof window !== 'undefined') {
  window.PerfusionToolsCalculatorRegistry = CALCULATOR_REGISTRY;
  window.PerfusionToolsRecentCalculators = { readRecentCalculatorRoutes, saveVisitedCalculator, clearRecentCalculatorRoutes, renderRecentCalculators };
}

const TOP_NAV_ITEMS = [
  { path: '/', label: 'Home' },
  { path: '/cpb-setup/', label: 'CPB Setup' },
  { path: '/bsa/', label: 'BSA' },
  { path: '/lbm/', label: 'LBM' },
  { path: '/gdp/', label: 'GDP' },
  { path: '/oxygen-extraction-ratio/', label: 'O₂ER' },
  { path: '/heparin/', label: 'Heparin' },
  { path: '/predicted-hct/', label: 'Predicted Hct' },
  { path: '/z-score/', label: 'Z-score' },
  { path: '/priming-volume/', label: 'Priming Volume' },
  { path: '/timecalc/', label: 'Time' },
  { path: '/quick-reference/', label: 'Quick Reference' },
  { path: '/cannula-pressure-drop/', label: 'Cannula Pressure Drop' },
  { path: '/circuit-pressure/', label: 'Circuit Pressure' },
  { path: '/unit-converter/', label: 'Unit Converter' },
  { path: '/info/', label: 'Info' },
];

function initStandaloneTopNav() {
  // The integrated homepage already ships its own full top nav.
  if (document.querySelector('header .pt-primary-nav')) return;

  const headerRow = document.querySelector('header .max-w-7xl');
  const themeBtn = el('theme-toggle');
  if (!headerRow || !themeBtn) return;

  const currentPath = window.normalizeRoute
    ? window.normalizeRoute(window.location.pathname || '/')
    : (window.location.pathname || '/');

  let nav = el('global-top-nav');
  if (!nav) {
    nav = document.createElement('nav');
    nav.id = 'global-top-nav';
    nav.className = 'hidden md:flex flex-1 items-center gap-1 text-sm font-medium overflow-x-auto whitespace-nowrap max-w-[68%] ml-auto pr-1';
    headerRow.insertBefore(nav, themeBtn);
  }

  const renderTopNavItem = (item) => {
    const normalizedItemPath = item.path.endsWith('/') && item.path !== '/'
      ? item.path.slice(0, -1) : item.path;
    const isActive = currentPath === normalizedItemPath;
    return `<a href="${item.path}" class="nav-link pt-nav-link"${isActive ? ' aria-current="page"' : ''}>${item.label}</a>`;
  };

  // Desktop categories live in the sidebar; preserve TOP_NAV_ITEMS for mobile.
  const desktopItems = [
    { path: '/#all-calculators-heading', label: 'Calculators' },
    { path: '/quick-reference/', label: 'Clinical Reference' }
  ];
  nav.innerHTML = desktopItems.map(renderTopNavItem).join('');

  // Two concise links fit the desktop header; no overflow arrow is needed.
}

function attachTopNavOverflowArrow(nav, buttonId) {
  if (!nav) return;
  const headerRow = document.querySelector('header .max-w-7xl');
  const themeBtn = el('theme-toggle');
  if (!headerRow || !themeBtn) return;

  let nextBtn = el(buttonId);
  if (!nextBtn) {
    nextBtn = document.createElement('button');
    nextBtn.id = buttonId;
    nextBtn.type = 'button';
    nextBtn.className = 'hidden md:inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 dark:border-primary-700 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-primary-800 transition-colors';
    nextBtn.innerHTML = '→';
    headerRow.insertBefore(nextBtn, themeBtn);
  }

  const updateButtonVisibility = () => {
    const hasOverflow = nav.scrollWidth - nav.clientWidth > 8;
    const atEnd = nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 8;
    nextBtn.classList.toggle('hidden', !hasOverflow || atEnd);
  };

  nextBtn.onclick = () => {
    nav.scrollBy({ left: 220, behavior: 'smooth' });
    setTimeout(updateButtonVisibility, 180);
  };

  nav.addEventListener('scroll', updateButtonVisibility);
  window.addEventListener('resize', updateButtonVisibility);
  setTimeout(updateButtonVisibility, 50);
}

// Keep the horizontally scrolled mobile calculator menu in the same place when
// standard anchor navigation loads another calculator page in the current tab.
const MOBILE_CALCULATOR_NAV_PENDING_SCROLL_KEY = 'perfusiontools.mobileCalculatorNav.pendingScroll';
const MOBILE_CALCULATOR_NAV_PENDING_SCROLL_MAX_AGE_MS = 30_000;
const MOBILE_CALCULATOR_ROUTES = new Set(TOP_NAV_ITEMS
  .map((item) => item.path)
  .filter((path) => path !== '/' && path !== '/info/')
  .map((path) => path.replace(/\/$/, '')));

function normalizeMobileCalculatorRoute(path) {
  const normalizedPath = window.normalizeRoute
    ? window.normalizeRoute(path)
    : (`/${String(path || '').replace(/^\/+|\/+$/g, '')}` || '/');
  return normalizedPath.length > 1 && normalizedPath.endsWith('/')
    ? normalizedPath.slice(0, -1)
    : normalizedPath;
}

function isValidMobileCalculatorRoute(path) {
  return typeof path === 'string' && MOBILE_CALCULATOR_ROUTES.has(normalizeMobileCalculatorRoute(path));
}

function consumeMobileCalculatorNavScroll() {
  let storedValue;
  try {
    storedValue = window.sessionStorage.getItem(MOBILE_CALCULATOR_NAV_PENDING_SCROLL_KEY);
    if (storedValue === null) return null;
    window.sessionStorage.removeItem(MOBILE_CALCULATOR_NAV_PENDING_SCROLL_KEY);
  } catch (_error) {
    return null;
  }

  try {
    const payload = JSON.parse(storedValue);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    if (!Number.isFinite(payload.scrollLeft) || payload.scrollLeft < 0) return null;
    if (!isValidMobileCalculatorRoute(payload.destination)) return null;
    if (!Number.isFinite(payload.savedAt)) return null;
    const ageMs = Date.now() - payload.savedAt;
    if (ageMs < 0 || ageMs > MOBILE_CALCULATOR_NAV_PENDING_SCROLL_MAX_AGE_MS) return null;
    return {
      scrollLeft: payload.scrollLeft,
      destination: normalizeMobileCalculatorRoute(payload.destination)
    };
  } catch (_error) {
    return null;
  }
}

function saveMobileCalculatorNavScroll(nav, link, event) {
  if (!nav || !link || !event || event.defaultPrevented) return;
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const linkTarget = String(link.target || '').toLowerCase();
  if ((linkTarget && linkTarget !== '_self') || link.hasAttribute('download')) return;
  if (nav.scrollWidth <= nav.clientWidth || !Number.isFinite(nav.scrollLeft) || nav.scrollLeft < 0) return;

  let destinationUrl;
  try {
    destinationUrl = new URL(link.href, window.location.origin);
  } catch (_error) {
    return;
  }
  if (destinationUrl.origin !== window.location.origin || !isValidMobileCalculatorRoute(destinationUrl.pathname)) return;

  const payload = {
    scrollLeft: nav.scrollLeft,
    destination: normalizeMobileCalculatorRoute(destinationUrl.pathname),
    savedAt: Date.now()
  };
  try {
    window.sessionStorage.setItem(MOBILE_CALCULATOR_NAV_PENDING_SCROLL_KEY, JSON.stringify(payload));
  } catch (_error) {
    // Storage can be unavailable in privacy modes; normal anchor navigation continues.
  }
}

function revealActiveMobileCalculatorNavItem(nav) {
  const currentPath = window.location.pathname.replace(/\/$/, '') || '/';
  const activeLink = Array.from(nav.querySelectorAll('a[href]')).find((link) => {
    const linkPath = new URL(link.href, window.location.origin).pathname.replace(/\/$/, '') || '/';
    return linkPath === currentPath;
  });
  if (!activeLink) return;

  const visibleStart = nav.scrollLeft;
  const visibleEnd = visibleStart + nav.clientWidth;
  const linkStart = activeLink.offsetLeft;
  const linkEnd = linkStart + activeLink.offsetWidth;
  if (linkStart < visibleStart) nav.scrollLeft = linkStart;
  else if (linkEnd > visibleEnd) nav.scrollLeft = linkEnd - nav.clientWidth;
}

function initMobileCalculatorNav() {
  const nav = document.querySelector('[data-mobile-calculator-nav]');
  if (!nav) return;
  const pendingScroll = consumeMobileCalculatorNavScroll();
  const currentRoute = normalizeMobileCalculatorRoute(window.location.pathname);

  nav.querySelectorAll('a[href]').forEach((link) => {
    const linkRoute = normalizeMobileCalculatorRoute(new URL(link.href, window.location.origin).pathname);
    if (linkRoute === currentRoute) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    link.addEventListener('click', (event) => saveMobileCalculatorNavScroll(nav, link, event));
  });

  requestAnimationFrame(() => {
    if (nav.scrollWidth <= nav.clientWidth) return;
    if (pendingScroll && pendingScroll.destination === currentRoute) {
      const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
      nav.scrollLeft = Math.min(pendingScroll.scrollLeft, maxScroll);
      return;
    }
    revealActiveMobileCalculatorNavItem(nav);
  });
}

const BSA = {
  Mosteller(h, w) {
    return Math.sqrt((h * w) / 3600);
  },
  DuBois(h, w) {
    return 0.007184 * Math.pow(h, 0.725) * Math.pow(w, 0.425);
  },
  Haycock(h, w) {
    return 0.024265 * Math.pow(h, 0.3964) * Math.pow(w, 0.5378);
  },
  // Boyd: BSA = 0.0003207 × H(cm)^0.3 × W(g)^(0.7285 − 0.0188 × log10(W(g))).
  Boyd(h, w) {
    const wGrams = (w || 0) * 1000;
    const exponent = 0.7285 - (0.0188 * Math.log10(Math.max(wGrams, 1)));
    return 0.0003207 * Math.pow(h, 0.3) * Math.pow(wGrams, exponent);
  },
  GehanGeorge(h, w) {
    return 0.0235 * Math.pow(h, 0.42246) * Math.pow(w, 0.51456);
  },
};

function computeBSA(h, w, method) {
  if (typeof h !== 'number' || typeof w !== 'number' || !Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return 0;
  const fn = BSA[method] || BSA.Mosteller;
  return fn(h, w);
}

const BSA_UNIT = {
  metric: 'metric',
  imperial: 'imperial'
};

const CM_PER_INCH = 2.54;
const KG_PER_LB = 0.45359237;
let bsaInputUnit = BSA_UNIT.metric;
const bsaFlowNumericClass = "bsa-flow-number text-xs font-semibold [font-variant-numeric:tabular-nums_lining-nums] [font-feature-settings:'tnum'_1,'lnum'_1]";

function toMetricBsaInputs(heightValue, weightValue, inputUnit) {
  if (inputUnit === BSA_UNIT.imperial) {
    return {
      heightCm: heightValue * CM_PER_INCH,
      weightKg: weightValue * KG_PER_LB
    };
  }

  return {
    heightCm: heightValue,
    weightKg: weightValue
  };
}

function convertBsaInputValue(value, fromUnit, toUnit, type) {
  if (!Number.isFinite(value) || value <= 0 || fromUnit === toUnit) return value;

  if (type === 'height') {
    return fromUnit === BSA_UNIT.metric ? (value / CM_PER_INCH) : (value * CM_PER_INCH);
  }
  return fromUnit === BSA_UNIT.metric ? (value / KG_PER_LB) : (value * KG_PER_LB);
}

function getStandaloneBsaComparisonRows(heightCm, weightKg, selectedMethod, formulaOptions) {
  return formulaOptions.map(({ value, label }) => ({
    formula: value,
    label,
    bsa: computeBSA(heightCm, weightKg, value),
    selected: value === selectedMethod
  }));
}

function updateBsaUnitUi() {
  const isMetric = bsaInputUnit === BSA_UNIT.metric;
  const metricBtn = el('bsa-unit-metric');
  const imperialBtn = el('bsa-unit-imperial');
  const heightUnit = el('bsa-height-unit');
  const weightUnit = el('bsa-weight-unit');
  const heightInput = el('bsa_height');
  const weightInput = el('bsa_weight');

  if (metricBtn) {
    metricBtn.className = isMetric
      ? 'px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary-900 text-white dark:bg-primary-700'
      : 'px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-primary-800';
  }

  if (imperialBtn) {
    imperialBtn.className = isMetric
      ? 'px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-primary-800'
      : 'px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary-900 text-white dark:bg-primary-700';
  }

  if (heightUnit) heightUnit.textContent = isMetric ? 'cm' : 'inches';
  if (weightUnit) weightUnit.textContent = isMetric ? 'kg' : 'lb';
  if (heightInput) heightInput.placeholder = isMetric ? '170' : '66.9';
  if (weightInput) weightInput.placeholder = isMetric ? '70' : '154.3';
}

function renderBmi25ReferenceFlowList(bmi25ReferenceBsa) {
  const bmi25FlowList = el('bsa-bmi25-flow-list');
  if (!bmi25FlowList) return;

  bmi25FlowList.innerHTML = '';
  if (!(bmi25ReferenceBsa > 0)) return;

  for (let ciTenths = 10; ciTenths <= 30; ciTenths += 2) {
    const ci = ciTenths / 10;
    const flow = ci * bmi25ReferenceBsa;
    const row = document.createElement('div');
    const isCi24 = Math.abs(ci - 2.4) < 0.05;
    row.className = `grid grid-cols-[1fr_auto] items-center py-1.5 px-2 text-sm border-b border-blue-100 dark:border-blue-900/60 last:border-0 gap-3 ${isCi24 ? 'bg-blue-100/70 dark:bg-blue-800/30' : ''}`;
    row.innerHTML = `<span class="${bsaFlowNumericClass} text-blue-800 dark:text-blue-200">CI ${ci.toFixed(1)}</span><span class="${bsaFlowNumericClass} text-right text-blue-900 dark:text-blue-100">${flow.toFixed(2)} L/min</span>`;
    bmi25FlowList.appendChild(row);
  }

}

function updateBsaFlowList(bsaVal, weightKg) {
  const list = el('bsa-flow-list');
  if (!list) return;

  list.innerHTML = '';
  if (!(Number.isFinite(bsaVal) && bsaVal > 0)) {
    list.innerHTML = '<p class="text-xs text-slate-500 dark:text-slate-400">Enter height and weight to populate the flow table.</p>';
    return;
  }

  const hasValidWeight = Number.isFinite(weightKg) && weightKg > 0;
  const header = document.createElement('div');
  header.className = 'hidden sm:grid sm:grid-cols-[0.75fr_1fr_1.3fr] items-center px-2 pb-1.5 text-[10px] font-bold tracking-wider text-slate-400 dark:text-slate-500 gap-3 border-b border-slate-100 dark:border-primary-800';
  header.innerHTML = '<span>CI</span><span class="text-right">flow</span><span class="text-right">ml/kg/min</span>';
  list.appendChild(header);

  for (let ciTenths = 10; ciTenths <= 30; ciTenths += 2) {
    const ci = ciTenths / 10;
    // BSA-indexed flow: flowLpm = BSA(m²) × cardiac index (L/min/m²).
    const flowLpm = ci * bsaVal;
    // Weight-indexed equivalent: mL/kg/min = (flowLpm × 1000) ÷ weight(kg).
    const mlKgMin = hasValidWeight ? Math.round((flowLpm * 1000) / weightKg) : null;
    const desktopEquivalentText = mlKgMin === null ? '—' : `${mlKgMin} <span class="font-medium opacity-75">mL/kg/min</span>`;
    const mobileEquivalentText = mlKgMin === null ? '— mL/kg/min' : `≈ ${mlKgMin} mL/kg/min`;
    const row = document.createElement('div');
    const highlight = Math.abs(ci - 2.4) < 0.05;
    row.className = 'grid grid-cols-[1fr_auto] sm:grid-cols-[0.75fr_1fr_1.3fr] items-center min-h-[3.25rem] sm:min-h-0 py-2 sm:py-1.5 px-2 text-sm border-b border-slate-100 dark:border-primary-800 last:border-0 gap-x-3 gap-y-1' + (highlight ? ' bg-amber-50 dark:bg-amber-900/20' : '');
    const ciClass = `${bsaFlowNumericClass} ${highlight ? 'text-amber-700 dark:text-amber-200' : 'text-slate-500 dark:text-slate-400'}`;
    const flowClass = `${bsaFlowNumericClass} text-right ${highlight ? 'text-amber-800 dark:text-amber-100' : 'text-primary-900 dark:text-white'}`;
    const equivalentClass = `${bsaFlowNumericClass} col-span-2 sm:col-span-1 text-[11px] sm:text-xs text-left sm:text-right ${highlight ? 'text-amber-700 dark:text-amber-200' : 'text-slate-500 dark:text-slate-400'}`;
    row.innerHTML = `<span class="${ciClass}">CI ${ci.toFixed(1)}</span><span class="${flowClass}">${flowLpm.toFixed(2)} L/min</span><span class="${equivalentClass}"><span class="sm:hidden">${mobileEquivalentText}</span><span class="hidden sm:inline">${desktopEquivalentText}</span></span>`;
    list.appendChild(row);
  }
}

function updateStandaloneBsa() {
  const bsaMethodLabelMap = {
    Mosteller: 'Mosteller',
    DuBois: 'Du Bois',
    Haycock: 'Haycock',
    GehanGeorge: 'Gehan-George',
    Boyd: 'Boyd'
  };
  const hRaw = num('bsa_height');
  const wRaw = num('bsa_weight');
  const method = el('bsa-method-standalone') ? el('bsa-method-standalone').value : 'Mosteller';
  const formulaCompareEl = el('bsa-formula-compare');
  const bmiDisplay = el('bsa-bmi-display');
  const obesityBadge = el('bsa-obesity-badge');
  const bmi25FlowCard = el('bsa-bmi25-flow-card');
  const bmi25ReferenceBsaEl = el('bsa-bmi25-reference-bsa');
  const bmi25ReferenceWeightEl = el('bsa-bmi25-reference-weight');

  const metricInput = toMetricBsaInputs(hRaw, wRaw, bsaInputUnit);
  const h = metricInput.heightCm;
  const w = metricInput.weightKg;
  const useImperialUnits = bsaInputUnit !== BSA_UNIT.metric;
  showInputWarning('bsa_height-range-warning', getPlausibleRangeWarning('heightCm', h, { useImperialUnits }));
  showInputWarning('bsa_weight-range-warning', getPlausibleRangeWarning('weightKg', w, { useImperialUnits }));

  const v = computeBSA(h, w, method);
  const resultEl = el('bsa-result');
  if (resultEl) {
    resultEl.textContent = v ? v.toFixed(2) : '—';
  }
  const resultDisplay = el('bsa-result-display');
  if (resultDisplay) {
    resultDisplay.textContent = v ? `${v.toFixed(2)} m²` : '—';
  }
  const methodActive = el('bsa-method-active');
  if (methodActive) methodActive.textContent = bsaMethodLabelMap[method] || method;

  if (bmiDisplay) {
    if (h > 0 && w > 0) {
      const heightMeters = h / 100;
      const bmi = w / (heightMeters * heightMeters);
      bmiDisplay.textContent = `BMI: ${bmi.toFixed(1)} kg/m²`;

      if (obesityBadge) {
        obesityBadge.classList.toggle('hidden', bmi < 30);
        obesityBadge.textContent = bmi >= 30 ? `Obese BMI ${bmi.toFixed(1)}` : 'Obese BMI —';
      }

      if (bmi25FlowCard) {
        const isObese = bmi >= 30;
        bmi25FlowCard.classList.toggle('hidden', !isObese);
        if (isObese) {
          const bmi25ReferenceWeightKg = 25 * Math.pow(heightMeters, 2);
          const bmi25ReferenceBsa = computeBSA(h, bmi25ReferenceWeightKg, method);
          if (bmi25ReferenceBsaEl) bmi25ReferenceBsaEl.textContent = `${bmi25ReferenceBsa.toFixed(2)} m²`;
          if (bmi25ReferenceWeightEl) bmi25ReferenceWeightEl.textContent = `${bmi25ReferenceWeightKg.toFixed(1)} kg`;
          renderBmi25ReferenceFlowList(bmi25ReferenceBsa);

        } else {
          if (bmi25ReferenceBsaEl) bmi25ReferenceBsaEl.textContent = '—';
          if (bmi25ReferenceWeightEl) bmi25ReferenceWeightEl.textContent = '—';
        }
      }
    } else {
      bmiDisplay.textContent = 'BMI: —';
      if (obesityBadge) {
        obesityBadge.classList.add('hidden');
        obesityBadge.textContent = 'Obese BMI —';
      }
      if (bmi25FlowCard) bmi25FlowCard.classList.add('hidden');
      if (bmi25ReferenceBsaEl) bmi25ReferenceBsaEl.textContent = '—';
      if (bmi25ReferenceWeightEl) bmi25ReferenceWeightEl.textContent = '—';
    }
  }

  if (formulaCompareEl) {
    if (!v) {
      formulaCompareEl.innerHTML = '<p class="text-xs text-slate-500 dark:text-slate-400">Enter height and weight to compare formulas.</p>';
    } else {
      const formulaOptions = Array.from(el('bsa-method-standalone').options).map((option) => ({
        value: option.value,
        label: option.textContent.trim()
      }));
      const rows = getStandaloneBsaComparisonRows(h, w, method, formulaOptions);

      const tableRows = rows.map((row) => `
        <tr${row.selected ? ' aria-current="true"' : ''} class="border-t border-slate-100 dark:border-primary-700/60 ${row.selected ? 'bg-accent-50/70 dark:bg-accent-500/10' : ''}">
          <td class="py-1.5 pr-2 text-slate-600 dark:text-slate-300 ${row.selected ? 'font-semibold' : ''}">${row.label}${row.selected ? ' <span class="ml-1 inline-flex rounded-full bg-accent-100 dark:bg-accent-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-accent-700 dark:text-accent-300">Selected</span>' : ''}</td>
          <td class="py-1.5 text-right font-semibold text-primary-900 dark:text-white">${row.bsa.toFixed(3)} m²</td>
        </tr>
      `).join('');

      formulaCompareEl.innerHTML = `
        <table class="w-full text-xs">
          <thead>
            <tr class="text-slate-500 dark:text-slate-400">
              <th class="text-left font-semibold py-1">Formula</th>
              <th class="text-right font-semibold py-1">BSA</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      `;
    }
  }

  updateBsaFlowList(v, w);
}

function setBsaUnit(nextUnit) {
  if (!nextUnit || nextUnit === bsaInputUnit) return;

  const heightInput = el('bsa_height');
  const weightInput = el('bsa_weight');
  const currentHeight = heightInput ? Number(heightInput.value) : NaN;
  const currentWeight = weightInput ? Number(weightInput.value) : NaN;

  if (heightInput && Number.isFinite(currentHeight) && currentHeight > 0) {
    const convertedHeight = convertBsaInputValue(currentHeight, bsaInputUnit, nextUnit, 'height');
    heightInput.value = Number.isFinite(convertedHeight) ? convertedHeight.toFixed(1) : '';
  }

  if (weightInput && Number.isFinite(currentWeight) && currentWeight > 0) {
    const convertedWeight = convertBsaInputValue(currentWeight, bsaInputUnit, nextUnit, 'weight');
    const weightDecimals = nextUnit === BSA_UNIT.imperial ? 2 : 1;
    weightInput.value = Number.isFinite(convertedWeight) ? convertedWeight.toFixed(weightDecimals) : '';
  }

  bsaInputUnit = nextUnit;
  updateBsaUnitUi();
  updateStandaloneBsa();
}

function removeLegacyBsaPatientPayload() {
  try {
    localStorage.removeItem('patientDataFromBSA');
  } catch (_) {
    // Storage cleanup failure must not block application initialization.
  }
}

function calcCaO2(hb, sao2pct, pao2) {
  const s = clamp((sao2pct || 0) / 100, 0, 1);
  return (1.34 * (hb || 0) * s) + (0.0031 * (pao2 || 0));
}

function calcDO2i(flowLmin, bsa, cao2) {
  if (!bsa || bsa <= 0) return 0;
  const fi = flowLmin / bsa;
  return fi * cao2 * 10;
}


const UNIT_LABELS = {
  flowInput: 'L/min',
  flowOutputMlMin: 'mL/min',
  flowOutputMlKgMin: 'mL/kg/min',
  flowWeightInput: 'kg',
  pressureMmhg: 'mmHg',
  pressureKpa: 'kPa',
  pressureCmh2o: 'cmH₂O',
  pressurePsi: 'psi',
  pressureBar: 'bar'
};
const CANNULA_PRESSURE_DROP_DATA_URL = '/data/cannula-pressure-drop.json';
let cannulaPressureDropDataPromise = null;

async function loadCannulaPressureDropData() {
  if (cannulaPressureDropDataPromise) return cannulaPressureDropDataPromise;

  cannulaPressureDropDataPromise = fetch(CANNULA_PRESSURE_DROP_DATA_URL, { cache: 'default' })
    .then(response => {
      if (!response.ok) throw new Error(`Unable to load cannula pressure-drop data (${response.status})`);
      return response.json();
    })
    .then(payload => {
      if (!payload || !Array.isArray(payload.items)) {
        throw new Error('Invalid cannula pressure-drop data format');
      }
      return payload.items.map(normalizePressureDropEntry);
    })
    .catch(error => {
      cannulaPressureDropDataPromise = null;
      throw error;
    });

  return cannulaPressureDropDataPromise;
}


// Hamilton Needle Gauge Chart: nominal needle outer diameters, checked 2026-12-03.
// https://www.hamiltoncompany.com/knowledge-base/article/needle-gauge-chart
// Standard numeric gauges only; not a universal or IV catheter diameter table.
const CANNULA_GAUGE_LOOKUP = [
  { gauge: 10, diameterMm: 3.404 },
  { gauge: 11, diameterMm: 3.048 },
  { gauge: 12, diameterMm: 2.769 },
  { gauge: 13, diameterMm: 2.413 },
  { gauge: 14, diameterMm: 2.109 },
  { gauge: 15, diameterMm: 1.829 },
  { gauge: 16, diameterMm: 1.651 },
  { gauge: 17, diameterMm: 1.473 },
  { gauge: 18, diameterMm: 1.270 },
  { gauge: 19, diameterMm: 1.067 },
  { gauge: 20, diameterMm: 0.908 },
  { gauge: 21, diameterMm: 0.819 },
  { gauge: 22, diameterMm: 0.718 },
  { gauge: 23, diameterMm: 0.642 },
  { gauge: 24, diameterMm: 0.566 },
  { gauge: 25, diameterMm: 0.515 },
  { gauge: 26, diameterMm: 0.464 },
  { gauge: 27, diameterMm: 0.413 },
  { gauge: 28, diameterMm: 0.362 },
  { gauge: 29, diameterMm: 0.337 },
  { gauge: 30, diameterMm: 0.312 },
  { gauge: 31, diameterMm: 0.261 },
  { gauge: 32, diameterMm: 0.235 },
  { gauge: 33, diameterMm: 0.210 },
  { gauge: 34, diameterMm: 0.159 }
];

function initUnitConverterLabels() {
  const flowInputLabel = el('unit-label-flow-input');
  const flowWeightLabel = el('unit-label-flow-weight-input');
  const flowOutputMlMinLabel = el('unit-label-flow-output-mlmin');
  const flowOutputMlKgMinLabel = el('unit-label-flow-output-mlkgmin');
  const pressureMmhgLabel = el('unit-label-pressure-mmhg');
  const pressureKpaClinicalLabel = el('unit-label-pressure-kpa-clinical');
  const pressureCmh2oLabel = el('unit-label-pressure-cmh2o');
  const pressurePsiLabel = el('unit-label-pressure-psi');
  const pressureKpaGasLabel = el('unit-label-pressure-kpa-gas');
  const pressureBarLabel = el('unit-label-pressure-bar');
  const pressureMmhgUnit = el('unit-pressure-mmhg-unit');
  const pressureKpaClinicalUnit = el('unit-pressure-kpa-clinical-unit');
  const pressureCmh2oUnit = el('unit-pressure-cmh2o-unit');
  const pressurePsiUnit = el('unit-pressure-psi-unit');
  const pressureKpaGasUnit = el('unit-pressure-kpa-gas-unit');
  const pressureBarUnit = el('unit-pressure-bar-unit');
  const flowFormulaMlMin = el('unit-flow-formula-mlmin');
  const flowFormulaMlKgMin = el('unit-flow-formula-mlkgmin');
  const pressureFromSelect = el('unit-pressure-from');

  if (flowInputLabel) flowInputLabel.textContent = `Flow (${UNIT_LABELS.flowInput})`;
  if (flowWeightLabel) flowWeightLabel.textContent = `Weight (${UNIT_LABELS.flowWeightInput})`;
  if (flowOutputMlMinLabel) flowOutputMlMinLabel.textContent = UNIT_LABELS.flowOutputMlMin;
  if (flowOutputMlKgMinLabel) flowOutputMlKgMinLabel.textContent = UNIT_LABELS.flowOutputMlKgMin;
  if (pressureMmhgLabel) pressureMmhgLabel.textContent = UNIT_LABELS.pressureMmhg;
  if (pressureKpaClinicalLabel) pressureKpaClinicalLabel.textContent = UNIT_LABELS.pressureKpa;
  if (pressureCmh2oLabel) pressureCmh2oLabel.textContent = UNIT_LABELS.pressureCmh2o;
  if (pressurePsiLabel) pressurePsiLabel.textContent = UNIT_LABELS.pressurePsi;
  if (pressureKpaGasLabel) pressureKpaGasLabel.textContent = UNIT_LABELS.pressureKpa;
  if (pressureBarLabel) pressureBarLabel.textContent = UNIT_LABELS.pressureBar;
  if (pressureMmhgUnit) pressureMmhgUnit.textContent = UNIT_LABELS.pressureMmhg;
  if (pressureKpaClinicalUnit) pressureKpaClinicalUnit.textContent = UNIT_LABELS.pressureKpa;
  if (pressureCmh2oUnit) pressureCmh2oUnit.textContent = UNIT_LABELS.pressureCmh2o;
  if (pressurePsiUnit) pressurePsiUnit.textContent = UNIT_LABELS.pressurePsi;
  if (pressureKpaGasUnit) pressureKpaGasUnit.textContent = UNIT_LABELS.pressureKpa;
  if (pressureBarUnit) pressureBarUnit.textContent = UNIT_LABELS.pressureBar;

  if (flowFormulaMlMin) {
    flowFormulaMlMin.innerHTML = `<strong>Formula:</strong> ${UNIT_LABELS.flowOutputMlMin} = ${UNIT_LABELS.flowInput} × 1000`;
  }
  if (flowFormulaMlKgMin) {
    flowFormulaMlKgMin.innerHTML = `<strong>Formula:</strong> ${UNIT_LABELS.flowOutputMlKgMin} = (${UNIT_LABELS.flowInput} × 1000) / weight(kg)`;
  }

  if (pressureFromSelect) {
    const labelsByValue = {
      mmhg: UNIT_LABELS.pressureMmhg,
      kpa: UNIT_LABELS.pressureKpa,
      cmh2o: UNIT_LABELS.pressureCmh2o,
      psi: UNIT_LABELS.pressurePsi,
      bar: UNIT_LABELS.pressureBar
    };
    Array.from(pressureFromSelect.options).forEach(option => {
      const label = labelsByValue[option.value];
      if (label) option.textContent = label;
    });
  }
}
function updateUnitConverterFlow() {
  const flowLminInput = el('unit-flow-lmin');
  const weightInput = el('unit-flow-weight');
  const mlMinOutput = el('unit-flow-mlmin');
  const mlKgMinOutput = el('unit-flow-mlkgmin');
  if (!flowLminInput || !weightInput || !mlMinOutput || !mlKgMinOutput) return;

  const setWeightRequiredStyle = (isRequired) => {
    mlKgMinOutput.classList.toggle('text-sm', isRequired);
    mlKgMinOutput.classList.toggle('font-medium', isRequired);
    mlKgMinOutput.classList.toggle('text-slate-400', isRequired);
    mlKgMinOutput.classList.toggle('dark:text-slate-500', isRequired);
    mlKgMinOutput.classList.toggle('text-xl', !isRequired);
    mlKgMinOutput.classList.toggle('font-bold', !isRequired);
    mlKgMinOutput.classList.toggle('text-primary-900', !isRequired);
    mlKgMinOutput.classList.toggle('dark:text-white', !isRequired);
  };

  const flowLmin = parseFloat(flowLminInput.value);
  const weightKg = parseFloat(weightInput.value);

  if (!(flowLmin >= 0)) {
    mlMinOutput.textContent = '—';
    mlKgMinOutput.textContent = 'Weight required';
    setWeightRequiredStyle(true);
    return;
  }

  // Base conversion formula: mL/min = L/min × 1000.
  const flowMlMin = flowLmin * 1000;
  mlMinOutput.textContent = `${flowMlMin.toFixed(0)} ${UNIT_LABELS.flowOutputMlMin}`;

  if (!(weightKg > 0)) {
    mlKgMinOutput.textContent = 'Weight required';
    setWeightRequiredStyle(true);
    return;
  }

  // Flow index formula: mL/kg/min = (L/min × 1000) / weight(kg).
  const flowMlKgMin = flowMlMin / weightKg;
  mlKgMinOutput.textContent = `${flowMlKgMin.toFixed(2)} ${UNIT_LABELS.flowOutputMlKgMin}`;
  setWeightRequiredStyle(false);
}

function setUnitConverterTab(activeTab) {
  const flowTabButton = el('unit-tab-flow');
  const pressureTabButton = el('unit-tab-pressure');
  const cannulaTabButton = el('unit-tab-cannula');
  const flowPanel = el('unit-panel-flow');
  const pressurePanel = el('unit-panel-pressure');
  const cannulaPanel = el('unit-panel-cannula');
  if (!flowTabButton || !pressureTabButton || !cannulaTabButton || !flowPanel || !pressurePanel || !cannulaPanel) return;

  // The patient & lab tab was added later, so a page without it keeps working.
  const patientTabButton = el('unit-tab-patient');
  const patientPanel = el('unit-panel-patient');
  const tabButtons = {
    flow: flowTabButton,
    pressure: pressureTabButton,
    cannula: cannulaTabButton
  };
  const tabPanels = {
    flow: flowPanel,
    pressure: pressurePanel,
    cannula: cannulaPanel
  };
  if (patientTabButton && patientPanel) {
    tabButtons.patient = patientTabButton;
    tabPanels.patient = patientPanel;
  }
  const normalizedTab = Object.keys(tabPanels).includes(activeTab) ? activeTab : 'flow';

  Object.entries(tabPanels).forEach(([tabKey, tabPanel]) => {
    tabPanel.classList.toggle('hidden', tabKey !== normalizedTab);
  });

  Object.entries(tabButtons).forEach(([tabKey, tabButton]) => {
    const isActive = tabKey === normalizedTab;
    tabButton.classList.toggle('bg-accent-500/15', isActive);
    tabButton.classList.toggle('text-accent-700', isActive);
    tabButton.classList.toggle('dark:text-accent-300', isActive);
    tabButton.classList.toggle('text-slate-600', !isActive);
    tabButton.classList.toggle('dark:text-slate-300', !isActive);
  });
}

function updateUnitConverterPressure() {
  const valueInput = el('unit-pressure-value');
  const fromUnitSelect = el('unit-pressure-from');
  const mmhgOutput = el('unit-pressure-mmhg-value');
  const kpaClinicalOutput = el('unit-pressure-kpa-clinical-value');
  const cmh2oOutput = el('unit-pressure-cmh2o-value');
  const psiOutput = el('unit-pressure-psi-value');
  const kpaGasOutput = el('unit-pressure-kpa-gas-value');
  const barOutput = el('unit-pressure-bar-value');

  if (!valueInput || !fromUnitSelect || !mmhgOutput || !kpaClinicalOutput || !cmh2oOutput || !psiOutput || !kpaGasOutput || !barOutput) return;

  const inputValue = parseFloat(valueInput.value);
  if (!Number.isFinite(inputValue)) {
    [mmhgOutput, kpaClinicalOutput, cmh2oOutput, psiOutput, kpaGasOutput, barOutput].forEach(output => {
      output.textContent = '—';
    });
    return;
  }

  const fromUnit = fromUnitSelect.value;
  let kpaValue = 0;

  // Pressure conversion uses kPa as canonical unit.
  // mmHg -> kPa: kPa = mmHg × 0.133322
  // cmH₂O -> mmHg: mmHg = cmH₂O × 0.735559, then mmHg -> kPa
  // psi -> kPa: kPa = psi × 6.89476
  // bar -> kPa: kPa = bar × 100
  if (fromUnit === 'mmhg') kpaValue = inputValue * 0.133322;
  else if (fromUnit === 'kpa') kpaValue = inputValue;
  else if (fromUnit === 'cmh2o') kpaValue = (inputValue * 0.735559) * 0.133322;
  else if (fromUnit === 'psi') kpaValue = inputValue * 6.89476;
  else if (fromUnit === 'bar') kpaValue = inputValue * 100;

  // kPa -> mmHg: mmHg = kPa × 7.50062
  // mmHg -> cmH₂O: cmH₂O = mmHg × 1.35951
  // kPa -> psi: psi = kPa / 6.89476
  // kPa -> bar: bar = kPa / 100
  const mmhgValue = kpaValue * 7.50062;
  const cmh2oValue = mmhgValue * 1.35951;
  const psiValue = kpaValue / 6.89476;
  const barValue = kpaValue / 100;

  mmhgOutput.textContent = mmhgValue.toFixed(1);
  kpaClinicalOutput.textContent = kpaValue.toFixed(2);
  cmh2oOutput.textContent = cmh2oValue.toFixed(1);
  psiOutput.textContent = psiValue.toFixed(2);
  kpaGasOutput.textContent = kpaValue.toFixed(2);
  barOutput.textContent = barValue.toFixed(2);
}

// Patient and laboratory units that differ between countries. The calculators on this site take
// kg, cm, g/dL and mmHg, so these only convert an entered value; nothing here feeds a calculator.
const UNIT_POUNDS_PER_KG = 2.2046226218;
const UNIT_CM_PER_INCH = 2.54;
// Hemoglobin SI conversion: g/dL × 0.6206 = mmol/L (hemoglobin monomer, molar mass 16 114.5 g/mol).
const UNIT_HB_MMOL_L_PER_G_DL = 0.6206;

function convertUnitConverterPatientValue(quantity, value, fromUnit) {
  if (!Number.isFinite(value) || value < 0) return null;
  if (quantity === 'weight') {
    const kg = fromUnit === 'lb' ? value / UNIT_POUNDS_PER_KG : value;
    return { kg, lb: kg * UNIT_POUNDS_PER_KG };
  }
  if (quantity === 'height') {
    const cm = fromUnit === 'in' ? value * UNIT_CM_PER_INCH : value;
    return { cm, in: cm / UNIT_CM_PER_INCH };
  }
  const gdl = fromUnit === 'mmoll' ? value / UNIT_HB_MMOL_L_PER_G_DL : value;
  return { gdl, mmoll: gdl * UNIT_HB_MMOL_L_PER_G_DL };
}

function updateUnitConverterPatient() {
  if (!el('unit-patient-weight')) return;
  const rows = [
    { quantity: 'weight', decimals: { kg: 1, lb: 1 } },
    { quantity: 'height', decimals: { cm: 1, in: 1 } },
    { quantity: 'hb', decimals: { gdl: 1, mmoll: 2 } }
  ];
  rows.forEach(({ quantity, decimals }) => {
    const valueInput = el(`unit-patient-${quantity}`);
    const fromSelect = el(`unit-patient-${quantity}-from`);
    const converted = valueInput && fromSelect
      ? convertUnitConverterPatientValue(quantity, parseFloat(valueInput.value), fromSelect.value)
      : null;
    Object.entries(decimals).forEach(([unit, places]) => {
      const output = el(`unit-patient-${quantity}-${unit}`);
      if (output) output.textContent = converted ? converted[unit].toFixed(places) : '—';
    });
  });
}

function getClosestGaugeReferenceByMm(diameterMm) {
  if (!Number.isFinite(diameterMm) || !(diameterMm > 0)) return null;

  const referenceDiameters = CANNULA_GAUGE_LOOKUP.map(entry => entry.diameterMm);
  const minDiameterMm = Math.min(...referenceDiameters);
  const maxDiameterMm = Math.max(...referenceDiameters);
  // Allow only floating-point roundoff at the lookup endpoints after Fr / 3.
  const roundoffTolerance = Number.EPSILON * Math.max(1, diameterMm, maxDiameterMm);
  if (diameterMm < minDiameterMm - roundoffTolerance || diameterMm > maxDiameterMm + roundoffTolerance) return null;

  return CANNULA_GAUGE_LOOKUP.reduce((closest, entry) => {
    if (!closest) return entry;
    const nextDiff = Math.abs(entry.diameterMm - diameterMm);
    const currentDiff = Math.abs(closest.diameterMm - diameterMm);
    return nextDiff < currentDiff ? entry : closest;
  }, null);
}

function updateCannulaInputMode() {
  const sizeTypeSelect = el('cannula-size-type');
  const frMmWrap = el('cannula-fr-mm-wrap');
  const frMmLabel = el('cannula-fr-mm-label');
  const frMmInput = el('cannula-fr-mm-value');
  const gaugeWrap = el('cannula-gauge-wrap');
  if (!sizeTypeSelect || !frMmWrap || !frMmLabel || !frMmInput || !gaugeWrap) return;

  const isGaugeMode = sizeTypeSelect.value === 'gauge';
  frMmWrap.classList.toggle('hidden', isGaugeMode);
  gaugeWrap.classList.toggle('hidden', !isGaugeMode);

  if (sizeTypeSelect.value === 'mm') {
    frMmLabel.textContent = 'Diameter (mm)';
    frMmInput.placeholder = '2.00';
  } else {
    frMmLabel.textContent = 'French size (Fr)';
    frMmInput.placeholder = '6';
  }
}

function updateCannulaConverter() {
  const sizeTypeSelect = el('cannula-size-type');
  const frMmInput = el('cannula-fr-mm-value');
  const gaugeSelect = el('cannula-gauge-value');
  const mmOutput = el('cannula-output-mm');
  const frOutput = el('cannula-output-fr');
  const gaugeOutput = el('cannula-output-gauge');
  const noteOutput = el('cannula-output-note');

  if (!sizeTypeSelect || !frMmInput || !gaugeSelect || !mmOutput || !frOutput || !gaugeOutput || !noteOutput) return;

  const sizeType = sizeTypeSelect.value;
  let diameterMm = null;
  let frenchSize = null;
  let gaugeReferenceText = '—';
  let clinicalNote = 'Select a size type and enter a value to convert.';

  if (sizeType === 'gauge') {
    const selectedGauge = Number(gaugeSelect.value);
    const gaugeEntry = CANNULA_GAUGE_LOOKUP.find(entry => entry.gauge === selectedGauge);
    if (gaugeEntry) {
      diameterMm = gaugeEntry.diameterMm;
      // French formula: Fr = outer diameter(mm) × 3.
      frenchSize = gaugeEntry.diameterMm * 3;
      gaugeReferenceText = `${gaugeEntry.gauge}G (Hamilton needle reference)`;
      clinicalNote = 'Gauge to mm and Gauge to Fr values are approximate and depend on device and manufacturer.';
    }
  } else {
    const inputValue = parseFloat(frMmInput.value);
    if (Number.isFinite(inputValue) && inputValue >= 0) {
      if (sizeType === 'fr') {
        frenchSize = inputValue;
        // French to diameter formula: diameter(mm) = Fr ÷ 3.
        diameterMm = inputValue / 3;
      } else if (sizeType === 'mm') {
        diameterMm = inputValue;
        // Diameter to French formula: Fr = diameter(mm) × 3.
        frenchSize = inputValue * 3;
      }

      const closestGauge = getClosestGaugeReferenceByMm(diameterMm);
      if (closestGauge) {
        gaugeReferenceText = `Closest ~${closestGauge.gauge}G (Hamilton needle OD ${closestGauge.diameterMm.toFixed(3)} mm)`;
        clinicalNote = 'Fr to mm conversion is exact by definition; Gauge reference shown here is approximate.';
      } else if (Number.isFinite(diameterMm)) {
        gaugeReferenceText = 'Outside available needle Gauge reference';
        clinicalNote = 'Fr to mm conversion is exact by definition. No Gauge match is shown outside the available lookup diameter range; check the manufacturer’s specification.';
      }
    }
  }

  mmOutput.textContent = Number.isFinite(diameterMm) ? `${diameterMm.toFixed(sizeType === 'gauge' ? 3 : 2)} mm` : '—';
  frOutput.textContent = Number.isFinite(frenchSize) ? `${frenchSize.toFixed(1)} Fr` : '—';
  gaugeOutput.textContent = gaugeReferenceText;
  noteOutput.textContent = clinicalNote;
}


function normalizePressureDropKey(value) {
  return String(value || '').trim().toLowerCase();
}

function getPressureDropSizeOptionValue(entry) {
  const connectionSite = entry.connectionSite || '';
  const connectorSize = entry.connectorSize || '';
  const cannulaOrderCode = entry.cannulaOrderCode || '';
  const outerDiameterFr = Number.isFinite(entry.outerDiameterFr) ? entry.outerDiameterFr : '';
  return `${entry.size || ''}||${connectionSite}||${connectorSize}||${cannulaOrderCode}||${outerDiameterFr}`;
}

function parsePressureDropSizeOptionValue(value) {
  const [size = '', connectionSite = '', connectorSize = '', cannulaOrderCode = '', outerDiameterFr = ''] = String(value || '').split('||');
  return { size, connectionSite, connectorSize, cannulaOrderCode, outerDiameterFr: parseFloat(outerDiameterFr) };
}

function findPressureDropEntry({ manufacturer, category, model, size }, entries = []) {
  const selectedSize = parsePressureDropSizeOptionValue(size);
  const normalizedManufacturer = normalizePressureDropKey(manufacturer);
  const normalizedCategory = normalizePressureDropKey(category);
  const normalizedModel = normalizePressureDropKey(model);
  const normalizedSize = normalizePressureDropKey(selectedSize.size);
  const normalizedConnectionSite = normalizePressureDropKey(selectedSize.connectionSite);
  const selectedOuterDiameterFr = selectedSize.outerDiameterFr;

  if (!normalizedManufacturer || !normalizedCategory || !normalizedModel || !normalizedSize) return null;

  return entries.find(entry => (
    normalizePressureDropKey(entry.manufacturer) === normalizedManufacturer &&
    normalizePressureDropKey(entry.category) === normalizedCategory &&
    normalizePressureDropKey(entry.model) === normalizedModel &&
    normalizePressureDropKey(entry.size) === normalizedSize &&
    (!normalizedConnectionSite || normalizePressureDropKey(entry.connectionSite) === normalizedConnectionSite) &&
    (!selectedSize.connectorSize || normalizePressureDropKey(entry.connectorSize) === normalizePressureDropKey(selectedSize.connectorSize)) &&
    (!selectedSize.cannulaOrderCode || normalizePressureDropKey(entry.cannulaOrderCode) === normalizePressureDropKey(selectedSize.cannulaOrderCode)) &&
    (!Number.isFinite(selectedOuterDiameterFr) || entry.outerDiameterFr === selectedOuterDiameterFr)
  )) || null;
}

function normalizePressureDropSeries(series, contextLabel = 'Pressure series') {
  if (!series || !Array.isArray(series.points)) throw new Error(`${contextLabel} must include pressure-flow points`);
  const pressuresByFlow = new Map();
  const points = [];
  series.points.forEach(point => {
    if (!Number.isFinite(point?.flow) || !Number.isFinite(point?.pressureDrop) || point.flow < 0) {
      throw new Error(`${contextLabel} contains an invalid pressure-flow point`);
    }
    if (pressuresByFlow.has(point.flow)) {
      if (pressuresByFlow.get(point.flow) !== point.pressureDrop) {
        throw new Error(`${contextLabel} contains conflicting pressures for the same flow value`);
      }
      return;
    }
    pressuresByFlow.set(point.flow, point.pressureDrop);
    points.push({ flow: point.flow, pressureDrop: point.pressureDrop });
  });
  points.sort((left, right) => left.flow - right.flow);
  return { ...series, id: series.id || 'pressure-drop', label: series.label || 'Pressure drop', lineStyle: series.lineStyle || 'solid', points };
}

function normalizePressureDropEntry(entry) {
  const rawSeries = Array.isArray(entry?.pressureSeries) && entry.pressureSeries.length
    ? entry.pressureSeries
    : [{ id: 'pressure-drop', label: 'Pressure drop', semanticType: 'pressure-drop', lineStyle: 'solid', points: entry?.points || [] }];
  const pressureSeries = rawSeries.map(series => normalizePressureDropSeries(series, `${entry?.manufacturer || 'Cannula'} ${series.label || 'series'}`));
  return { ...entry, points: pressureSeries[0].points, pressureSeries };
}

function getPressureDropSeries(entry) {
  if (Array.isArray(entry?.pressureSeries) && entry.pressureSeries.length) return entry.pressureSeries;
  return [{ id: 'pressure-drop', label: 'Pressure drop', semanticType: 'pressure-drop', lineStyle: 'solid', points: entry?.points || [] }];
}

const PRESSURE_DROP_EXACT_FLOW_TOLERANCE = 1e-6;
// Allow limited estimates only to verified source chart endpoints.
const PRESSURE_DROP_ENDPOINT_MAX_GAP_L_MIN = 0.05;
const PRESSURE_DROP_ENDPOINT_EPSILON = 1e-9;

function getValidPressureDropPoints(points) {
  if (!Array.isArray(points)) return [];
  return points
    .filter(point => Number.isFinite(point.flow) && Number.isFinite(point.pressureDrop))
    .sort((a, b) => a.flow - b.flow);
}

function findExactPressureDropPoint(points, targetFlow) {
  if (!Number.isFinite(targetFlow)) return null;
  const validPoints = getValidPressureDropPoints(points);
  return validPoints.find(point => Math.abs(point.flow - targetFlow) <= PRESSURE_DROP_EXACT_FLOW_TOLERANCE + Number.EPSILON) || null;
}

function getPressureDropVerifiedEndpointFlow(entry, points) {
  const verifiedFlow = entry?.verifiedChartMaxFlowLMin;
  const validPoints = getValidPressureDropPoints(points);
  if (!Number.isFinite(verifiedFlow) || validPoints.length < 2) return null;
  const gap = verifiedFlow - validPoints[validPoints.length - 1].flow;
  // A shared chart axis alone is not sufficient: verify each specific product's endpoint.
  return gap > 0 && gap <= PRESSURE_DROP_ENDPOINT_MAX_GAP_L_MIN + PRESSURE_DROP_ENDPOINT_EPSILON
    ? verifiedFlow : null;
}

function interpolatePressureDrop(points, targetFlow, verifiedChartMaxFlow = null) {
  if (!Number.isFinite(targetFlow)) return { state: 'invalid', value: null };
  const validPoints = getValidPressureDropPoints(points);
  if (!validPoints.length) return { state: 'no_points', value: null };
  const minFlow = validPoints[0].flow;
  const maxFlow = validPoints[validPoints.length - 1].flow;
  if (targetFlow < minFlow) return { state: 'out_of_range', value: null, minFlow, maxFlow };
  if (targetFlow > maxFlow) {
    const gap = verifiedChartMaxFlow - maxFlow;
    if (validPoints.length >= 2 && Number.isFinite(verifiedChartMaxFlow) &&
      gap > 0 && gap <= PRESSURE_DROP_ENDPOINT_MAX_GAP_L_MIN + PRESSURE_DROP_ENDPOINT_EPSILON &&
      targetFlow <= verifiedChartMaxFlow + PRESSURE_DROP_ENDPOINT_EPSILON) {
      const last = validPoints[validPoints.length - 1];
      const previous = validPoints[validPoints.length - 2];
      const width = last.flow - previous.flow;
      if (width > 0) {
        // Limited endpoint extrapolation only; never add a fabricated manufacturer point.
        const slope = (last.pressureDrop - previous.pressureDrop) / width;
        const estimate = last.pressureDrop + slope * (targetFlow - last.flow);
        if (Number.isFinite(estimate)) return { state: 'endpoint_adjusted', value: estimate,
          minFlow, maxFlow, verifiedChartMaxFlow };
      }
    }
    return { state: 'out_of_range', value: null, minFlow, maxFlow };
  }
  // Exact raw manufacturer points take priority over fitted or interpolated estimates.
  const exactPoint = findExactPressureDropPoint(validPoints, targetFlow);
  if (exactPoint) return { state: 'exact', value: exactPoint.pressureDrop, flow: exactPoint.flow, minFlow, maxFlow };
  for (let i = 0; i < validPoints.length - 1; i += 1) {
    const left = validPoints[i]; const right = validPoints[i + 1];
    if (targetFlow > left.flow && targetFlow < right.flow) {
      const ratio = (targetFlow - left.flow) / (right.flow - left.flow);
      // Linear interpolation between adjacent raw manufacturer chart points.
      return { state: 'interpolated', value: left.pressureDrop + ((right.pressureDrop - left.pressureDrop) * ratio), minFlow, maxFlow };
    }
  }
  return { state: 'out_of_range', value: null, minFlow, maxFlow };
}

function interpolatePressureDropForEntry(entry, points, targetFlow) {
  return interpolatePressureDrop(points, targetFlow, getPressureDropVerifiedEndpointFlow(entry, points));
}
function fitPressureDropPowerLaw(points) {
  const positivePoints = getValidPressureDropPoints(points).filter(point => point.flow > 0 && point.pressureDrop > 0);
  if (positivePoints.length < 2) return null;

  // Power-law model for pressure drop curves: ΔP = a × Q^b.
  // Fit is computed in log-log space, with Q=0 handled separately as ΔP=0.
  const logPoints = positivePoints.map(point => ({ x: Math.log(point.flow), y: Math.log(point.pressureDrop) }));
  const meanX = logPoints.reduce((sum, point) => sum + point.x, 0) / logPoints.length;
  const meanY = logPoints.reduce((sum, point) => sum + point.y, 0) / logPoints.length;
  const denominator = logPoints.reduce((sum, point) => sum + ((point.x - meanX) ** 2), 0);
  if (!(denominator > 0)) return null;

  const rawExponent = logPoints.reduce((sum, point) => sum + ((point.x - meanX) * (point.y - meanY)), 0) / denominator;
  const exponent = Math.min(Math.max(rawExponent, 0.2), 4);
  const intercept = meanY - (exponent * meanX);
  const coefficient = Math.exp(intercept);
  if (!(coefficient > 0) || !(exponent > 0)) return null;

  const estimate = flow => {
    if (!(flow > 0)) return 0;
    return coefficient * (flow ** exponent);
  };
  const maxRelativeError = positivePoints.reduce((maxError, point) => {
    const fittedDrop = estimate(point.flow);
    const relativeError = Math.abs(fittedDrop - point.pressureDrop) / Math.max(point.pressureDrop, 1);
    return Math.max(maxError, relativeError);
  }, 0);

  return maxRelativeError <= 0.45 ? { estimate, type: 'power-law' } : null;
}

function createMonotonePressureDropModel(points) {
  const validPoints = getValidPressureDropPoints(points);
  if (validPoints.length < 2) return null;

  const flows = validPoints.map(point => point.flow);
  const drops = validPoints.map(point => point.pressureDrop);
  const intervalCount = validPoints.length - 1;
  const intervalWidths = [];
  const intervalSlopes = [];
  for (let i = 0; i < intervalCount; i += 1) {
    intervalWidths.push(flows[i + 1] - flows[i]);
    intervalSlopes.push((drops[i + 1] - drops[i]) / intervalWidths[i]);
  }

  // Fritsch-Carlson monotone cubic interpolation preserves increasing pressure-drop data
  // and avoids overshoot between digitized manufacturer chart points.
  const tangents = new Array(validPoints.length).fill(0);
  tangents[0] = intervalSlopes[0];
  tangents[validPoints.length - 1] = intervalSlopes[intervalCount - 1];
  for (let i = 1; i < intervalCount; i += 1) {
    if (intervalSlopes[i - 1] * intervalSlopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const widthSum = intervalWidths[i - 1] + intervalWidths[i];
      tangents[i] = (3 * widthSum) / (((widthSum + intervalWidths[i]) / intervalSlopes[i - 1]) + ((widthSum + intervalWidths[i - 1]) / intervalSlopes[i]));
    }
  }

  const estimate = flow => {
    if (flow <= flows[0]) return drops[0];
    if (flow >= flows[flows.length - 1]) return drops[drops.length - 1];
    let index = 0;
    while (index < intervalCount - 1 && flow > flows[index + 1]) index += 1;
    const width = intervalWidths[index];
    const t = (flow - flows[index]) / width;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = (2 * t3) - (3 * t2) + 1;
    const h10 = t3 - (2 * t2) + t;
    const h01 = (-2 * t3) + (3 * t2);
    const h11 = t3 - t2;
    return (h00 * drops[index]) + (h10 * width * tangents[index]) + (h01 * drops[index + 1]) + (h11 * width * tangents[index + 1]);
  };

  return { estimate, type: 'monotone-cubic' };
}

function createPressureDropCurveModel(points) {
  return fitPressureDropPowerLaw(points) || createMonotonePressureDropModel(points);
}

function buildPressureDropAxisTicks(minValue, maxValue, tickCount = 4) {
  const safeMin = Number.isFinite(minValue) ? minValue : 0;
  const safeMax = Number.isFinite(maxValue) ? maxValue : safeMin;
  const count = Math.max(Math.floor(tickCount), 2);
  if (Math.abs(safeMax - safeMin) < Number.EPSILON) return [safeMin];
  return Array.from({ length: count }, (_, index) => {
    const ratio = index / (count - 1);
    return safeMin + ((safeMax - safeMin) * ratio);
  }).filter(Number.isFinite);
}

function formatPressureDropAxisTick(value, range = 0) {
  if (!Number.isFinite(value)) return '';
  const absRange = Math.abs(range);
  const decimals = absRange > 0 && absRange < 1 ? 2 : (absRange > 0 && absRange < 10 ? 1 : 0);
  return value.toFixed(decimals).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

function formatSignedPressureDrop(value, decimals = 1) {
  if (!Number.isFinite(value)) return '—';
  const displayThreshold = 0.5 * (10 ** -decimals);
  const roundedValue = Math.abs(value) < displayThreshold ? 0 : value;
  return `${roundedValue > 0 ? '+' : ''}${roundedValue.toFixed(decimals)}`;
}

const PRESSURE_DROP_PRODUCT_COLORS = ['#1e40af', '#2563eb', '#38a3e0', '#8ac9ed'];

function getPressureDropLegendLayout(entryCount, columns = 2) {
  const safeEntryCount = Math.max(0, Math.floor(entryCount));
  const safeColumns = Math.max(1, Math.floor(columns));
  const rowHeight = 12;
  const rowCount = Math.ceil(safeEntryCount / safeColumns);
  return {
    rowCount,
    topPadding: 18 + (rowCount * rowHeight),
    positions: Array.from({ length: safeEntryCount }, (_, index) => ({
      x: 58 + ((index % safeColumns) * 178),
      y: 10 + (Math.floor(index / safeColumns) * rowHeight)
    }))
  };
}

function drawPressureDropSeriesChart(svgNode, pressureSeries, targetFlow, estimates = [], options = {}) {
  const renderedSeries = pressureSeries
    .map((item, originalIndex) => ({
      ...item,
      originalIndex,
      estimate: estimates[originalIndex],
      points: getValidPressureDropPoints(item.points)
    }))
    .filter(item => item.points.length);
  if (!svgNode || !renderedSeries.length) return;
  const width = 420; const height = 200;
  const legendLayout = getPressureDropLegendLayout(options.showLegend === false ? 0 : renderedSeries.length);
  const padding = { left: 58, right: 18, top: legendLayout.topPadding, bottom: 42 };
  const allPoints = renderedSeries.flatMap(item => item.points);
  const minFlow = Math.min(...allPoints.map(point => point.flow));
  const verifiedEndpointFlows = renderedSeries.map(item => item.endpointMaxFlow).filter(Number.isFinite);
  const maxFlow = Math.max(...allPoints.map(point => point.flow), ...verifiedEndpointFlows);
  const rawMinDrop = Math.min(...allPoints.map(point => point.pressureDrop));
  const rawMaxDrop = Math.max(...allPoints.map(point => point.pressureDrop));
  const adjustedDrops = renderedSeries.filter(item => item.estimate?.state === 'endpoint_adjusted' && Number.isFinite(item.estimate.value)).map(item => item.estimate.value);
  const crossesZero = rawMinDrop < 0 && rawMaxDrop > 0;
  const minDrop = Math.min(0, rawMinDrop, ...adjustedDrops);
  const maxDrop = Math.max(0, rawMaxDrop, ...adjustedDrops);
  const pressureRange = Math.max(maxDrop - minDrop, 1);
  const scaleX = flow => padding.left + ((flow - minFlow) / Math.max(maxFlow - minFlow, 0.0001)) * (width - padding.left - padding.right);
  const scaleY = drop => height - padding.bottom - ((drop - minDrop) / pressureRange) * (height - padding.top - padding.bottom);
  const plotRight = width - padding.right;
  const plotBottom = height - padding.bottom;
  const plotMiddleY = padding.top + ((plotBottom - padding.top) / 2);
  const xTicks = buildPressureDropAxisTicks(minFlow, maxFlow, 4);
  const yTicks = buildPressureDropAxisTicks(minDrop, maxDrop, 5);
  const xGridlines = xTicks.map(flow => `<line x1="${scaleX(flow).toFixed(1)}" y1="${padding.top}" x2="${scaleX(flow).toFixed(1)}" y2="${plotBottom}" stroke="currentColor" stroke-opacity="0.10" stroke-width="0.75" />`).join('');
  const yGridlines = yTicks.map(drop => `<line x1="${padding.left}" y1="${scaleY(drop).toFixed(1)}" x2="${plotRight}" y2="${scaleY(drop).toFixed(1)}" stroke="currentColor" stroke-opacity="0.10" stroke-width="0.75" />`).join('');
  const xLabels = xTicks.map(flow => `<text x="${Math.min(Math.max(scaleX(flow), padding.left + 7), plotRight - 7).toFixed(1)}" y="${(plotBottom + 19).toFixed(1)}" font-size="14" text-anchor="middle" fill="currentColor" opacity="0.85">${formatPressureDropAxisTick(flow, maxFlow - minFlow)}</text>`).join('');
  const yLabels = yTicks.map(drop => `<text x="${padding.left - 6}" y="${scaleY(drop).toFixed(1)}" font-size="14" text-anchor="end" dominant-baseline="middle" fill="currentColor" opacity="0.65">${formatPressureDropAxisTick(drop, pressureRange)}</text>`).join('');
  const getColor = (item, index) => PRESSURE_DROP_PRODUCT_COLORS[(Number.isInteger(item.colorIndex) ? item.colorIndex : index) % PRESSURE_DROP_PRODUCT_COLORS.length];
  const showRawPoints = options.showRawPoints === true;
  const traces = renderedSeries.map((item, index) => {
    const color = getColor(item, index);
    const displayLabel = item.displayLabel || item.label;
    const dash = item.lineStyle === 'dashed' ? ' stroke-dasharray="7 4"' : '';
    const path = item.points.map((point, pointIndex) => `${pointIndex ? 'L' : 'M'} ${scaleX(point.flow).toFixed(1)} ${scaleY(point.pressureDrop).toFixed(1)}`).join(' ');
    const rawPointMarkers = showRawPoints
      ? item.points.map(point => `<circle data-raw-pressure-point="true" cx="${scaleX(point.flow).toFixed(1)}" cy="${scaleY(point.pressureDrop).toFixed(1)}" r="2" fill="white" stroke="${color}" stroke-width="1.2"><title>${displayLabel}; Flow: ${point.flow.toFixed(2)} L/min; Signed pressure: ${formatSignedPressureDrop(point.pressureDrop)} mmHg</title></circle>`).join('')
      : '';
    const lastPoint = item.points[item.points.length - 1];
    const endpointLine = item.estimate?.state === 'endpoint_adjusted' && Number.isFinite(targetFlow)
      ? `<line data-endpoint-adjusted="true" x1="${scaleX(lastPoint.flow).toFixed(1)}" y1="${scaleY(lastPoint.pressureDrop).toFixed(1)}" x2="${scaleX(targetFlow).toFixed(1)}" y2="${scaleY(item.estimate.value).toFixed(1)}" stroke="${color}" stroke-width="2" stroke-dasharray="3 3" />` : '';
    return `<g aria-label="${displayLabel} pressure series"><path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${dash} />${rawPointMarkers}${endpointLine}</g>`;
  }).join('');
  const zeroLine = crossesZero ? `<line data-zero-pressure-line="true" x1="${padding.left}" y1="${scaleY(0).toFixed(1)}" x2="${plotRight}" y2="${scaleY(0).toFixed(1)}" stroke="currentColor" stroke-opacity="0.75" stroke-width="1.5" />` : '';
  const targetMarkers = renderedSeries.map((item, index) => {
    if (!Number.isFinite(targetFlow) || !Number.isFinite(item.estimate?.value)) return '';
    const color = getColor(item, index);
    const displayLabel = item.displayLabel || item.label;
    return `<circle data-series-id="${item.id || item.originalIndex}" cx="${scaleX(targetFlow).toFixed(1)}" cy="${scaleY(item.estimate.value).toFixed(1)}" r="4" fill="${color}" stroke="white" stroke-width="1.5"><title>${displayLabel}; Target flow: ${targetFlow.toFixed(2)} L/min; ${item.estimate?.state === 'endpoint_adjusted' ? '≈ Estimated' : 'Signed'} pressure: ${formatSignedPressureDrop(item.estimate.value)} mmHg</title></circle>`;
  }).join('');
  const legend = options.showLegend === false ? '' : renderedSeries.map((item, index) => {
    const position = legendLayout.positions[index];
    return `<g data-legend-index="${index}" transform="translate(${position.x} ${position.y})"><line x1="0" y1="0" x2="18" y2="0" stroke="${getColor(item, index)}" stroke-width="2.5"${item.lineStyle === 'dashed' ? ' stroke-dasharray="7 4"' : ''}/><text x="23" y="3" font-size="8" fill="currentColor">${item.displayLabel || item.label}</text></g>`;
  }).join('');
  const targetLine = options.showTargetFlowLine && Number.isFinite(targetFlow) && targetFlow >= minFlow && targetFlow <= maxFlow
    ? `<line data-target-flow-line="true" x1="${scaleX(targetFlow).toFixed(1)}" y1="${padding.top}" x2="${scaleX(targetFlow).toFixed(1)}" y2="${plotBottom}" stroke="currentColor" stroke-opacity="0.6" stroke-dasharray="4 3"><title>Target flow: ${targetFlow.toFixed(2)} L/min</title></line>`
    : '';
  svgNode.dataset.includesNegativePressure = String(rawMinDrop < 0);
  svgNode.dataset.includesPositivePressure = String(rawMaxDrop > 0);
  svgNode.dataset.zeroReferenceLine = String(crossesZero);
  svgNode.dataset.curveMode = options.curveMode || 'linear';
  svgNode.dataset.legendRows = String(legendLayout.rowCount);
  svgNode.dataset.plotTop = String(padding.top);
  svgNode.dataset.plotLeft = String(padding.left);
  svgNode.dataset.plotRight = String(plotRight);
  svgNode.dataset.plotBottom = String(plotBottom);
  svgNode.dataset.minFlow = String(minFlow);
  svgNode.dataset.maxFlow = String(maxFlow);
  svgNode.dataset.minDrop = String(minDrop);
  svgNode.dataset.pressureRange = String(pressureRange);
  svgNode.innerHTML = `${xGridlines}${yGridlines}${zeroLine}<line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${plotBottom}" stroke="currentColor" stroke-opacity="0.35" />${traces}${targetLine}${targetMarkers}${legend}${xLabels}${yLabels}<text x="${plotRight}" y="${height - 8}" font-size="14" text-anchor="end" fill="currentColor" opacity="0.65">Flow [L/min]</text><text x="14" y="${plotMiddleY.toFixed(1)}" transform="rotate(-90 14 ${plotMiddleY.toFixed(1)})" font-size="14" text-anchor="middle" fill="currentColor" opacity="0.65">Pressure drop [mmHg]</text>`;
}

function drawPressureDropChart(svgNode, points, targetFlow, estimatedPressureDrop, options = {}) {
  drawPressureDropSeriesChart(svgNode, [{ id: 'pressure-drop', label: 'Pressure drop', lineStyle: 'solid', points }], targetFlow, [{ value: estimatedPressureDrop }], options);
}


function getPressureDropProductFamily(entry) {
  const model = String(entry.model || '');
  if (model.includes('HLS')) return 'HLS Cannulae';
  if (model.includes('EOPA 3D')) return 'EOPA 3D';
  if (model.includes('EOPA')) return 'EOPA';
  if (model.includes('Select 3D II')) return 'Select 3D II';
  if (model.includes('Select Series')) return 'Select Series';
  if (model.includes('DLP')) return 'DLP';
  if (model.includes('Bio-Medicus Multi-stage')) return 'Bio-Medicus';
  if (model.includes('Bio-Medicus NextGen')) return 'Bio-Medicus NextGen';
  if (model.includes('RAP')) return 'MICS Cannulae — RAP Femoral Venous Cannulae';
  return 'Other';
}

function setSelectOptions(selectNode, options, placeholder) {
  if (!selectNode) return;
  selectNode.innerHTML = '';
  const base = document.createElement('option');
  base.value = '';
  base.textContent = placeholder;
  selectNode.appendChild(base);
  options.forEach(option => {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    selectNode.appendChild(node);
  });
}


function renderAvailableCurveDatasets(entries = []) {
  const wrap = el('pressure-drop-available-list');
  if (!wrap) return;
  const curveEntries = entries.filter(entry => Array.isArray(entry.points) && entry.points.length > 0);
  const grouped = {};
  curveEntries.forEach(entry => {
    const manufacturer = entry.manufacturer || 'Unknown';
    const family = getPressureDropProductFamily(entry);
    const model = entry.model || 'Unknown model';
    grouped[manufacturer] = grouped[manufacturer] || {};
    grouped[manufacturer][family] = grouped[manufacturer][family] || {};
    grouped[manufacturer][family][model] = grouped[manufacturer][family][model] || new Set();
    const sizeLabel = entry.connectionSite ? `${entry.size || 'Unknown size'} (${entry.connectionSite})` : (entry.size || 'Unknown size');
    grouped[manufacturer][family][model].add(sizeLabel);
  });

  const parts = [];
  Object.keys(grouped).sort().forEach(manufacturer => {
    parts.push(`<div><p class="font-semibold">${manufacturer}</p>`);
    Object.keys(grouped[manufacturer]).sort().forEach(family => {
      parts.push(`<p class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">${family}</p><ul class="pl-3 list-disc">`);
      Object.keys(grouped[manufacturer][family]).sort().forEach(model => {
        const sizes = Array.from(grouped[manufacturer][family][model]).sort().join(', ');
        parts.push(`<li><span class="font-medium">${model}</span>: ${sizes}</li>`);
      });
      parts.push('</ul>');
    });
    parts.push('</div>');
  });
  wrap.innerHTML = parts.join('');
}

function syncPressureDropSelectors(changedLevel = 'manufacturer', entries = []) {
  const manufacturerSelect = el('pressure-drop-manufacturer');
  const familySelect = el('pressure-drop-product-family');
  const categoryInput = el('pressure-drop-category');
  const modelSelect = el('pressure-drop-model');
  const sizeSelect = el('pressure-drop-size');
  if (!manufacturerSelect || !familySelect || !categoryInput || !modelSelect || !sizeSelect) return;

  const byManufacturer = entries.filter(entry => !manufacturerSelect.value || entry.manufacturer === manufacturerSelect.value);
  if (changedLevel === 'manufacturer') {
    setSelectOptions(familySelect, [...new Set(byManufacturer.map(entry => getPressureDropProductFamily(entry)))].map(v => ({ value: v, label: v })), 'Select product family');
    modelSelect.value = ''; sizeSelect.value = ''; categoryInput.value = '';
    setSelectOptions(modelSelect, [], 'Select model'); setSelectOptions(sizeSelect, [], 'Select size');
    if (familySelect.options.length === 2) { familySelect.value = familySelect.options[1].value; syncPressureDropSelectors('family'); }
    return;
  }
  const byFamily = byManufacturer.filter(entry => getPressureDropProductFamily(entry) === familySelect.value);
  if (changedLevel === 'family') {
    setSelectOptions(modelSelect, [...new Set(byFamily.map(entry => entry.model))].map(v => ({ value: v, label: v })), 'Select model');
    sizeSelect.value=''; categoryInput.value=''; setSelectOptions(sizeSelect, [], 'Select size');
    if (modelSelect.options.length === 2) { modelSelect.value = modelSelect.options[1].value; syncPressureDropSelectors('model'); }
    return;
  }
  const byModel = byFamily.filter(entry => entry.model === modelSelect.value);
  if (changedLevel === 'model') {
    setSelectOptions(sizeSelect, byModel.map(entry => {
      const connectionLabel = entry.connectionSite ? ` — ${entry.connectionSite}` : '';
      const connectorLabel = entry.connectorSize ? ` — ${entry.connectorSize}` : '';
      const orderCodeLabel = entry.cannulaOrderCode ? ` — ${entry.cannulaOrderCode}` : '';
      const dataLabel = (entry.points || []).length ? 'curve available' : 'metadata only';
      return { value: getPressureDropSizeOptionValue(entry), label: `${entry.size}${connectionLabel}${connectorLabel}${orderCodeLabel} — ${dataLabel}` };
    }), 'Select size');
    categoryInput.value='';
    if (sizeSelect.options.length === 2) { sizeSelect.value = sizeSelect.options[1].value; syncPressureDropSelectors('size'); }
    return;
  }
  const selectedSize = parsePressureDropSizeOptionValue(sizeSelect.value);
  const match = byModel.find(entry => (
    entry.size === selectedSize.size &&
    (!selectedSize.connectionSite || entry.connectionSite === selectedSize.connectionSite) &&
    (!selectedSize.connectorSize || entry.connectorSize === selectedSize.connectorSize) &&
    (!selectedSize.cannulaOrderCode || entry.cannulaOrderCode === selectedSize.cannulaOrderCode) &&
    (!Number.isFinite(selectedSize.outerDiameterFr) || entry.outerDiameterFr === selectedSize.outerDiameterFr)
  ));
  categoryInput.value = match ? match.category : '';
}

function formatPressureDropDataStatus(status) {
  if (status === 'digitized-curve-cleaned') return 'Digitized curve, cleaned';
  if (status === 'digitized-curve') return 'Digitized curve';
  return status || '—';
}

function isDigitizedPressureDropCurve(entry) {
  return String(entry?.dataStatus || '').toLowerCase().includes('digitized') && Array.isArray(entry?.points) && entry.points.length > 0;
}

function getPressureDropReferenceSourceText(entry) {
  if (isDigitizedPressureDropCurve(entry)) return 'Digitized manufacturer pressure-loss curve';
  return 'Manufacturer pressure-drop reference data';
}

function formatPressureDropFlowValue(flow) {
  if (!Number.isFinite(flow)) return '—';
  if (Math.abs(flow) < 0.005) return '0';
  return Number.isInteger(flow) ? flow.toFixed(1) : flow.toFixed(2).replace(/0$/, '');
}

function getPressureDropRangeText(validPoints, fallbackLabel = '') {
  if (fallbackLabel) return `${fallbackLabel} L/min`;
  if (!validPoints.length) return '—';
  const minFlow = validPoints[0].flow;
  const maxFlow = validPoints[validPoints.length - 1].flow;
  return `${formatPressureDropFlowValue(minFlow)}–${formatPressureDropFlowValue(maxFlow)} L/min`;
}

function getPressureDropPanelNote(entry, hasEstimate = false) {
  const baseNote = entry?.digitizationNote || 'Digitized manually from manufacturer-published pressure-loss chart; values are approximate.';
  if (!hasEstimate) return baseNote;
  return `${baseNote} Smoothed/interpolated values are approximate and may differ from direct bench testing.`;
}

function getPressureDropProductMetadataText(entry) {
  if (!entry || !Number.isFinite(entry.outerDiameterFr) || !Number.isFinite(entry.outerDiameterMm)) return '';
  const formatLengthMetadata = (label, lengthIn, lengthCm) => {
    if (Number.isFinite(lengthIn) && Number.isFinite(lengthCm)) return `${label}: ${lengthIn} in (${lengthCm} cm)`;
    if (Number.isFinite(lengthCm)) return `${label}: ${lengthCm} cm`;
    return '';
  };
  const formatLengthRangeMetadata = (label, lengthRangeIn, lengthRangeCm) => {
    if (lengthRangeIn && lengthRangeCm) return `${label}: ${lengthRangeIn} in (${lengthRangeCm} cm)`;
    if (lengthRangeCm) return `${label}: ${lengthRangeCm} cm`;
    return '';
  };
  const cannulaOrderCodeLabel = entry.cannulaOrderCodeLabel || 'Cannula order code';
  const parts = [
    `Outer diameter: ${entry.outerDiameterFr} Fr (${entry.outerDiameterMm.toFixed(1)} mm)`,
    formatLengthMetadata('Overall length', entry.overallLengthIn, entry.overallLengthCm),
    formatLengthRangeMetadata('Overall length', entry.overallLengthRangeIn, entry.overallLengthRangeCm),
    formatLengthMetadata('Tip length', entry.tipLengthIn, entry.tipLengthCm),
    entry.connectionSite ? `Connection site: ${entry.connectionSite}` : '',
    entry.connectorSize ? `Connector: ${entry.connectorSize}` : '',
    entry.cannulaOrderCode ? `${cannulaOrderCodeLabel}: ${entry.cannulaOrderCode}` : '',
    entry.cannulaKitOrderCode ? `Cannula kit order code: ${entry.cannulaKitOrderCode}` : '',
    entry.cartonQuantity ? `Carton quantity: ${entry.cartonQuantity}` : ''
  ].filter(Boolean);
  return parts.join('; ');
}

function updatePressureDropReference() {
  const manufacturerInput = el('pressure-drop-manufacturer'); const categorySelect = el('pressure-drop-category'); const familySelect = el('pressure-drop-product-family'); const modelInput = el('pressure-drop-model'); const sizeInput = el('pressure-drop-size'); const targetFlowInput = el('pressure-drop-target-flow');
  const statusMessage = el('pressure-drop-status-message'); const sourceWrap = el('pressure-drop-source'); const sourceLabel = el('pressure-drop-source-label'); const sourceUrl = el('pressure-drop-source-url'); const testMedium = el('pressure-drop-test-medium'); const dataStatus = el('pressure-drop-data-status'); const digitizationNote = el('pressure-drop-digitization-note'); const connectionSite = el('pressure-drop-connection-site'); const notes = el('pressure-drop-notes'); const productMeta = el('pressure-drop-product-meta');
  const chartWrap = el('pressure-drop-chart-wrap'); const chartNode = el('pressure-drop-chart'); const curveMeta = el('pressure-drop-curve-meta'); const selectedModel = el('pressure-drop-selected-model'); const rangeText = el('pressure-drop-range'); const interpNote = el('pressure-drop-interp-note');
  const referenceSource = el('pressure-drop-reference-source'); const estimateCard = el('pressure-drop-estimate-card'); const estimateValue = el('pressure-drop-estimate-value'); const estimateContext = el('pressure-drop-estimate-context'); const rangeWrap = el('pressure-drop-chart-range-wrap'); const rangeStatus = el('pressure-drop-range-status'); const panelDataStatusWrap = el('pressure-drop-data-status-wrap'); const panelDataStatus = el('pressure-drop-panel-data-status');
  if (!manufacturerInput || !categorySelect || !familySelect || !modelInput || !sizeInput || !targetFlowInput || !statusMessage || !sourceWrap || !sourceLabel || !sourceUrl || !testMedium || !notes || !chartWrap || !chartNode || !curveMeta || !selectedModel || !rangeText || !interpNote || !referenceSource || !estimateCard || !estimateValue || !estimateContext || !rangeWrap || !rangeStatus || !panelDataStatusWrap || !panelDataStatus) return;

  chartWrap.classList.add('hidden'); curveMeta.classList.add('hidden'); sourceWrap.classList.add('hidden'); interpNote.classList.add('hidden'); estimateCard.classList.add('hidden'); rangeWrap.classList.add('hidden'); panelDataStatusWrap.classList.add('hidden');
  referenceSource.textContent = 'Select a cannula to view pressure-drop reference data.';
  statusMessage.textContent = 'Pressure-drop data is not available for this model yet. Pressure drop cannot be estimated from Fr size alone.';
  estimateValue.textContent = '—'; estimateContext.textContent = '—'; rangeText.textContent = '—'; rangeStatus.textContent = '—'; panelDataStatus.textContent = '—';
  if (chartNode) chartNode.innerHTML = '';

  if (!manufacturerInput.value || !familySelect.value || !modelInput.value || !sizeInput.value) {
    statusMessage.textContent = 'Select a manufacturer, product family, model, and size to view available pressure-drop reference data.';
    return;
  }

  const match = findPressureDropEntry({ manufacturer: manufacturerInput.value, category: categorySelect.value, model: modelInput.value, size: sizeInput.value });
  if (!match) {
    referenceSource.textContent = 'No pressure-drop reference data for selected cannula';
    statusMessage.textContent = 'Pressure-drop data is not available for this model yet. Pressure drop cannot be estimated from Fr size alone.';
    return;
  }

  const validPoints = getValidPressureDropPoints(match.points);
  if (!validPoints.length) {
    referenceSource.textContent = 'Direct bench-data table unavailable';
    statusMessage.textContent = 'Manufacturer-specific curve data has not been added for this model yet.';
    return;
  }

  const targetFlowText = targetFlowInput.value.trim();
  const hasTargetFlow = targetFlowText !== '';
  const targetFlow = hasTargetFlow ? parseFloat(targetFlowText) : NaN;
  const result = hasTargetFlow ? interpolatePressureDropForEntry(match, validPoints, targetFlow) : { state: 'invalid', value: null };
  const useLinearOnly = match.interpolationMode === 'linear';
  const curveModel = useLinearOnly ? null : createPressureDropCurveModel(validPoints);
  const chartOptions = useLinearOnly ? { curveMode: 'linear' } : {};
  const flowRangeLabel = match.referenceFlowRangeLabel || '';
  const formattedDataStatus = formatPressureDropDataStatus(match.dataStatus);
  const rangeDisplayText = getPressureDropRangeText(validPoints, flowRangeLabel);

  referenceSource.textContent = getPressureDropReferenceSourceText(match);
  panelDataStatus.textContent = formattedDataStatus;
  rangeText.textContent = rangeDisplayText;
  selectedModel.textContent = `${match.manufacturer} / ${match.model} / ${match.category} / ${match.size}${match.connectionSite ? ` / ${match.connectionSite}` : ''}`;
  interpNote.textContent = match.interpolationNote || 'Digitized from manufacturer chart; fitted/interpolated pressure drop is approximate.';
  curveMeta.classList.remove('hidden'); sourceWrap.classList.remove('hidden'); rangeWrap.classList.remove('hidden'); panelDataStatusWrap.classList.remove('hidden'); chartWrap.classList.remove('hidden'); interpNote.classList.remove('hidden');
  sourceLabel.textContent = match.sourceLabel || '—'; sourceUrl.textContent = match.sourceUrl ? `${match.sourceUrl}${Number.isInteger(match.sourcePage) ? ` (chart on page ${match.sourcePage})` : ''}` : '—'; testMedium.textContent = `Test medium: ${match.testMedium || '—'}`; dataStatus.textContent = `Data status: ${formattedDataStatus}`; digitizationNote.textContent = `Digitization note: ${match.digitizationNote || '—'}`; if (connectionSite) connectionSite.textContent = `Connection site: ${match.connectionSite || '—'}`; notes.textContent = `Notes: ${match.notes || '—'}`;
  if (productMeta) {
    const metadataText = getPressureDropProductMetadataText(match);
    productMeta.textContent = metadataText ? `Product metadata: ${metadataText}` : '';
    productMeta.classList.toggle('hidden', !metadataText);
  }

  if (!hasTargetFlow || result.state === 'invalid') {
    rangeStatus.textContent = 'Enter target flow to check whether it falls within the digitized chart range.';
    statusMessage.textContent = getPressureDropPanelNote(match, false);
    drawPressureDropChart(chartNode, validPoints, NaN, NaN, chartOptions);
    return;
  }

  if (result.state === 'exact' || result.state === 'interpolated' || result.state === 'endpoint_adjusted') {
    const estimatedPressureDrop = result.state === 'interpolated' && curveModel ? curveModel.estimate(targetFlow) : result.value;
    const markerFlow = result.state === 'exact' && Number.isFinite(result.flow) ? result.flow : targetFlow;
    estimateValue.textContent = (result.state === 'endpoint_adjusted' ? '≈ ' : '') + estimatedPressureDrop.toFixed(1);
    estimateContext.textContent = `at ${targetFlow.toFixed(1)} L/min`;
    estimateCard.classList.remove('hidden');
    rangeStatus.textContent = result.state === 'endpoint_adjusted' ? '≈ Limited estimate to verified manufacturer chart boundary (not a source point).' : 'Target flow within digitized chart range.';
    statusMessage.textContent = getPressureDropPanelNote(match, true);
    drawPressureDropSeriesChart(chartNode, [{ id: 'pressure-drop', label: 'Pressure drop', points: validPoints, endpointMaxFlow: getPressureDropVerifiedEndpointFlow(match, validPoints) }], markerFlow, [{ ...result, value: estimatedPressureDrop }], chartOptions);
    return;
  }

  if (result.state === 'out_of_range') {
    rangeStatus.textContent = 'Target flow outside digitized chart range; estimate may require extrapolation.';
    statusMessage.textContent = match.outOfRangeMessage || 'Target flow is outside the manufacturer chart range. Pressure drop is not estimated.';
    drawPressureDropChart(chartNode, validPoints, NaN, NaN, chartOptions);
    return;
  }

  rangeStatus.textContent = 'Reference flow range is available in manufacturer chart data.';
  statusMessage.textContent = getPressureDropPanelNote(match, false);
  drawPressureDropChart(chartNode, validPoints, NaN, NaN, chartOptions);
}
const TUBING_PRESET_ACTIVE_CLASSES = ['border-accent-500', 'bg-accent-500/10', 'text-accent-700', 'dark:text-accent-300', 'shadow-sm'];
const TUBING_PRESET_INACTIVE_CLASSES = ['border-slate-200', 'dark:border-primary-700', 'text-slate-700', 'dark:text-slate-200'];

function setTubingPresetSelection(selectedButton = null) {
  document.querySelectorAll('[data-tubing-inch]').forEach((button) => {
    const isSelected = button === selectedButton;
    button.setAttribute('aria-pressed', String(isSelected));
    button.classList.remove(...TUBING_PRESET_ACTIVE_CLASSES, ...TUBING_PRESET_INACTIVE_CLASSES);
    button.classList.add(...(isSelected ? TUBING_PRESET_ACTIVE_CLASSES : TUBING_PRESET_INACTIVE_CLASSES));
  });
}

function resetTubingPresetConverter() {
  setTubingPresetSelection(null);
  setText('tubing-output-cm', '—');
  setText('tubing-output-mm', '—');
  setText('tubing-output-fr', '—');
}

function updateTubingPresetConverter(inchValue, selectedButton = null) {
  if (!(inchValue > 0)) return;
  setTubingPresetSelection(selectedButton);
  // Formulas:
  // mm = inch × 25.4
  // cm = mm / 10
  // Fr-equivalent = mm × 3
  const diameterMm = inchValue * 25.4;
  const diameterCm = diameterMm / 10;
  const frEquivalent = diameterMm * 3;
  setText('tubing-output-cm', `${diameterCm.toFixed(4)} cm`);
  setText('tubing-output-mm', `${diameterMm.toFixed(3)} mm`);
  setText('tubing-output-fr', `${frEquivalent.toFixed(1)} Fr ≈ ${Math.round(frEquivalent)} Fr`);
}



const PATIENT_TYPE_COEFS = {
  adult_m: 70,
  adult_f: 65,
  child: 75,
  infant: 80,
  neonate: 90
};

function ebvCoef(pttype) {
  return PATIENT_TYPE_COEFS[pttype] || 70;
}

function createHctErrorResult(message, fields = {}) {
  return {
    validationMessage: message,
    invalidInput: true,
    invalidCurrentVolume: false,
    invalidFinalVolume: false,
    ...fields
  };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateHctFiniteNumber(value, label) {
  if (!isFiniteNumber(value)) return `${label} must be a finite number.`;
  return '';
}

function validateHctPositiveNumber(value, label) {
  const finiteMessage = validateHctFiniteNumber(value, label);
  if (finiteMessage) return finiteMessage;
  if (!(value > 0)) return `${label} must be greater than 0.`;
  return '';
}

function validateHctNonNegativeNumber(value, label) {
  const finiteMessage = validateHctFiniteNumber(value, label);
  if (finiteMessage) return finiteMessage;
  if (value < 0) return `${label} cannot be negative.`;
  return '';
}

function validateHctPercent(value, label) {
  const finiteMessage = validateHctFiniteNumber(value, label);
  if (finiteMessage) return finiteMessage;
  if (!(value > 0 && value <= 100)) return `${label} must be greater than 0 and no more than 100%.`;
  return '';
}

function firstValidationMessage(validations) {
  return validations.find(Boolean) || '';
}

function calculatePreCpbHct({ patientType, ebvCoef: ebvCoefValue, weightKg, preCpbHct, primeVolumeMl, additionalCrystalloidMl = 0, ultrafiltrationRemovedMl = 0, rbcUnits = 0, rbcVolumePerUnitMl = 300, rbcUnitHct = 60, replaceCrystalloidInPrime = false }) {
  const hasExplicitEbvCoef = ebvCoefValue !== undefined;
  const safeEbvCoef = hasExplicitEbvCoef ? ebvCoefValue : ebvCoef(patientType);
  const validationMessage = firstValidationMessage([
    validateHctPositiveNumber(safeEbvCoef, 'EBV coefficient'),
    validateHctPositiveNumber(weightKg, 'Weight'),
    validateHctPercent(preCpbHct, 'Pre-CPB Hct'),
    validateHctNonNegativeNumber(primeVolumeMl, 'Prime volume'),
    validateHctNonNegativeNumber(additionalCrystalloidMl, 'Additional crystalloid volume'),
    validateHctNonNegativeNumber(ultrafiltrationRemovedMl, 'UF/HF removal volume'),
    validateHctNonNegativeNumber(rbcUnits, 'RBC units'),
    rbcUnits > 0 ? validateHctPositiveNumber(rbcVolumePerUnitMl, 'RBC unit volume') : '',
    rbcUnits > 0 ? validateHctPercent(rbcUnitHct, 'RBC product Hct') : ''
  ]);

  if (validationMessage) {
    return createHctErrorResult(validationMessage, {
      ebvMl: null,
      patientRbcMl: null,
      transfusedRbcVolumeMl: null,
      transfusedRbcCellVolumeMl: null,
      effectiveCrystalloidPrimeMl: null,
      effectivePrimeVolumeMl: null,
      deductedCrystalloidMl: null,
      rbcExceedsPrime: false,
      totalVolumeMl: null,
      finalRbcVolumeMl: null,
      resultHctPercent: null
    });
  }

  const ebvMl = safeEbvCoef * weightKg;
  const patientRbcMl = ebvMl * (preCpbHct / 100);
  const hasRbcPrime = rbcUnits > 0;
  const transfusedRbcVolumeMl = hasRbcPrime ? rbcUnits * rbcVolumePerUnitMl : 0;
  const transfusedRbcCellVolumeMl = hasRbcPrime ? transfusedRbcVolumeMl * (rbcUnitHct / 100) : 0;
  // When replaceCrystalloidInPrime is enabled, RBC added to the prime replaces an equal crystalloid volume
  // down to 0 mL crystalloid so total circuit prime stays fixed unless RBC volume itself exceeds primeVolumeMl.
  const deductedCrystalloidMl = replaceCrystalloidInPrime && hasRbcPrime ? Math.min(primeVolumeMl, transfusedRbcVolumeMl) : 0;
  const effectiveCrystalloidPrimeMl = primeVolumeMl - deductedCrystalloidMl;
  const effectivePrimeVolumeMl = effectiveCrystalloidPrimeMl + transfusedRbcVolumeMl;
  const rbcExceedsPrime = Boolean(replaceCrystalloidInPrime && hasRbcPrime && transfusedRbcVolumeMl > primeVolumeMl);
  const totalVolumeMl = ebvMl + effectivePrimeVolumeMl + additionalCrystalloidMl - ultrafiltrationRemovedMl;
  const finalRbcVolumeMl = patientRbcMl + transfusedRbcCellVolumeMl;

  if (!(totalVolumeMl > 0)) {
    return createHctErrorResult('Final volume must be greater than 0. Check prime volume, RBC prime, and removals.', {
      ebvMl,
      patientRbcMl,
      transfusedRbcVolumeMl,
      transfusedRbcCellVolumeMl,
      effectiveCrystalloidPrimeMl,
      effectivePrimeVolumeMl,
      deductedCrystalloidMl,
      rbcExceedsPrime,
      totalVolumeMl,
      finalRbcVolumeMl,
      resultHctPercent: null,
      invalidInput: false,
      invalidFinalVolume: true
    });
  }

  // RBC-free fluid removal cannot leave final total volume smaller than total RBC volume (Hct > 100%).
  if (totalVolumeMl < finalRbcVolumeMl) {
    return createHctErrorResult('Final volume cannot be smaller than total RBC volume (predicted Hct would exceed 100%). Check UF/HF removal volume.', {
      ebvMl,
      patientRbcMl,
      transfusedRbcVolumeMl,
      transfusedRbcCellVolumeMl,
      effectiveCrystalloidPrimeMl,
      effectivePrimeVolumeMl,
      deductedCrystalloidMl,
      rbcExceedsPrime,
      totalVolumeMl,
      finalRbcVolumeMl,
      resultHctPercent: null,
      invalidInput: false,
      invalidFinalVolume: true
    });
  }

  const resultHctPercent = (finalRbcVolumeMl / totalVolumeMl) * 100;
  return { ebvMl, patientRbcMl, transfusedRbcVolumeMl, transfusedRbcCellVolumeMl, effectiveCrystalloidPrimeMl, effectivePrimeVolumeMl, deductedCrystalloidMl, rbcExceedsPrime, totalVolumeMl, finalRbcVolumeMl, resultHctPercent, validationMessage: '', invalidInput: false, invalidCurrentVolume: false, invalidFinalVolume: false };
}

function computePredictedHct({ pttype, weight, pre, prime, fluids = 0, removed = 0, rbcUnits = 0, rbcUnitVol = 300, rbcHct = 60, ebvCoefValue, replaceCrystalloidInPrime = false }) {
  const r = calculatePreCpbHct({ patientType: pttype, ebvCoef: ebvCoefValue, weightKg: weight, preCpbHct: pre, primeVolumeMl: prime, additionalCrystalloidMl: fluids, ultrafiltrationRemovedMl: removed, rbcUnits, rbcVolumePerUnitMl: rbcUnitVol, rbcUnitHct: rbcHct, replaceCrystalloidInPrime });
  return { ebv: r.ebvMl, totalVol: r.totalVolumeMl, hct: r.resultHctPercent, effectiveCrystalloidPrimeMl: r.effectiveCrystalloidPrimeMl, effectivePrimeVolumeMl: r.effectivePrimeVolumeMl, transfusedRbcVolumeMl: r.transfusedRbcVolumeMl, rbcExceedsPrime: r.rbcExceedsPrime, validationMessage: r.validationMessage, invalidInput: r.invalidInput, invalidFinalVolume: r.invalidFinalVolume };
}

function computeOnPumpHctAdjustment({ patientType, weightKg, ebvCoefValue, primeVolume, netIoChange = 0, currentHct, addedCrystalloid = 0, rbcUnits = 0, rbcUnitVol = 300, rbcUnitHct = 60, ultrafiltrationRemoved = 0, matchRbcWithHf = false }) {
  const hasExplicitEbvCoef = ebvCoefValue !== undefined;
  const safeEbvCoef = hasExplicitEbvCoef ? ebvCoefValue : ebvCoef(patientType);
  const validationMessage = firstValidationMessage([
    validateHctPositiveNumber(weightKg, 'Weight'),
    validateHctPositiveNumber(safeEbvCoef, 'EBV coefficient'),
    validateHctNonNegativeNumber(primeVolume, 'Initial prime volume'),
    validateHctFiniteNumber(netIoChange, 'Fluid balance since CPB start'),
    validateHctPercent(currentHct, 'Current Hct'),
    validateHctNonNegativeNumber(addedCrystalloid, 'Crystalloid/colloid addition'),
    validateHctNonNegativeNumber(rbcUnits, 'RBC units'),
    validateHctPositiveNumber(rbcUnitVol, 'RBC unit volume'),
    validateHctPercent(rbcUnitHct, 'RBC product Hct'),
    validateHctNonNegativeNumber(ultrafiltrationRemoved, 'UF/HF removal volume')
  ]);

  if (validationMessage) {
    return createHctErrorResult(validationMessage, {
      ebv: null,
      baseCpbVolume: null,
      currentTotalVolume: null,
      currentRbcVolume: null,
      addedRbcVolume: null,
      totalRbcProductVolume: null,
      autoHfRemoved: null,
      totalHfRemoved: null,
      finalTotalVolume: null,
      predictedHct: null,
      hctChange: null
    });
  }

  const ebv = weightKg * safeEbvCoef;
  const baseCpbVolume = ebv + primeVolume;
  const currentTotalVolume = baseCpbVolume + netIoChange;
  const totalRbcProductVolume = rbcUnits * rbcUnitVol;
  const addedRbcVolume = totalRbcProductVolume * (rbcUnitHct / 100);
  // When matchRbcWithHf is enabled, an equal volume of RBC-free fluid is removed via HF to keep RBC transfusion volume-neutral.
  const autoHfRemoved = matchRbcWithHf ? totalRbcProductVolume : 0;
  const totalHfRemoved = autoHfRemoved + ultrafiltrationRemoved;
  const finalTotalVolume = currentTotalVolume + addedCrystalloid + totalRbcProductVolume - totalHfRemoved;
  const hasValidCurrentVolume = Number.isFinite(currentTotalVolume) && currentTotalVolume > 0;
  const hasValidFinalVolume = Number.isFinite(finalTotalVolume) && finalTotalVolume > 0;
  const invalidCurrentVolume = !hasValidCurrentVolume;
  const invalidFinalVolume = hasValidCurrentVolume && !hasValidFinalVolume;
  const volumeValidationMessage = invalidCurrentVolume
    ? 'Current total volume must be greater than 0. Check the fluid added and removed since CPB start.'
    : invalidFinalVolume
      ? 'Final volume must be greater than 0. Check planned additions and removals.'
      : '';

  if (invalidCurrentVolume) {
    return { ebv, baseCpbVolume, currentTotalVolume, currentRbcVolume: null, addedRbcVolume, totalRbcProductVolume, autoHfRemoved, totalHfRemoved, finalTotalVolume, predictedHct: null, hctChange: null, invalidInput: false, invalidCurrentVolume, invalidFinalVolume, validationMessage: volumeValidationMessage };
  }

  // Current Hct is assumed to already include prior dilution, transfusion, and HF/UF effects.
  const currentRbcVolume = currentTotalVolume * (currentHct / 100);
  if (invalidFinalVolume) {
    return { ebv, baseCpbVolume, currentTotalVolume, currentRbcVolume, addedRbcVolume, totalRbcProductVolume, autoHfRemoved, totalHfRemoved, finalTotalVolume, predictedHct: null, hctChange: null, invalidInput: false, invalidCurrentVolume, invalidFinalVolume, validationMessage: volumeValidationMessage };
  }

  // Planned HF/UF removal is modeled as RBC-free fluid removal, so final total volume cannot be smaller than total RBC volume (Hct > 100%).
  const totalRbcVolume = currentRbcVolume + addedRbcVolume;
  if (finalTotalVolume < totalRbcVolume) {
    return {
      ebv,
      baseCpbVolume,
      currentTotalVolume,
      currentRbcVolume,
      addedRbcVolume,
      totalRbcProductVolume,
      autoHfRemoved,
      totalHfRemoved,
      finalTotalVolume,
      predictedHct: null,
      hctChange: null,
      invalidInput: false,
      invalidCurrentVolume: false,
      invalidFinalVolume: true,
      validationMessage: 'Final volume cannot be smaller than total RBC volume (predicted Hct would exceed 100%). Check UF/HF removal volume.'
    };
  }

  const predictedHct = (totalRbcVolume / finalTotalVolume) * 100;
  const hctChange = predictedHct - currentHct;
  return { ebv, baseCpbVolume, currentTotalVolume, currentRbcVolume, addedRbcVolume, totalRbcProductVolume, autoHfRemoved, totalHfRemoved, finalTotalVolume, predictedHct, hctChange, invalidInput: false, invalidCurrentVolume, invalidFinalVolume, validationMessage: '' };
}

function computeTargetHctScenarios({ currentTotalVolume, currentRbcVolume, currentHct, targetHct, rbcVolPerUnit, rbcProductHctPercent }) {
  const V = currentTotalVolume || 0;
  const R = currentRbcVolume || 0;
  const T = (targetHct || 0) / 100;
  const P = (rbcProductHctPercent || 0) / 100;
  const U = rbcVolPerUnit || 0;
  const result = { message: '', noAdjustment: null, dilution: null, rbcOnly: null, rbcNeutral: null, hfUfOnly: null };
  const withUnits = (requiredRbcMl) => ({ requiredRbcMl, requiredUnits: U > 0 ? requiredRbcMl / U : null });

  if (targetHct === 0) {
    result.message = 'Enter a target Hct to compare adjustment scenarios.';
    result.invalidTargetHct = true;
    return result;
  }
  if (!isFiniteNumber(targetHct)) {
    result.message = 'Target Hct must be a finite number.';
    result.invalidTargetHct = true;
    return result;
  }
  if (!(targetHct > 0 && targetHct <= 100)) {
    result.message = 'Target Hct must be greater than 0 and no more than 100%.';
    result.invalidTargetHct = true;
    return result;
  }
  if (!Number.isFinite(V) || !(V > 0)) {
    result.message = 'Current total volume must be greater than 0.';
    return result;
  }
  if (!(currentHct > 0) || !(R > 0)) {
    result.message = 'Current Hct must be greater than 0.';
    return result;
  }
  const hctTolerance = 0.05;
  const targetMatchesCurrent = Math.abs(targetHct - currentHct) < hctTolerance;
  if (targetMatchesCurrent) {
    result.noAdjustment = { currentHct, targetHct, finalVolume: V };
    return result;
  }
  if (targetHct < currentHct) {
    result.message = 'Target Hct is below the current Hct.';
    const crystalloidToAdd = R / T - V;
    if (crystalloidToAdd > 0) {
      result.dilution = { crystalloidToAdd, finalVolume: V + crystalloidToAdd, expectedHct: (R / (V + crystalloidToAdd)) * 100 };
    }
    return result;
  }

  result.message = 'Alternative scenarios to reach the target from the current on-pump state.';

  if (P > 0) {
    if (targetHct < rbcProductHctPercent) {
      // RBC only: (R + P × RBC mL) / (V + RBC mL) = T.
      const requiredRbcMl = (T * V - R) / (P - T);
      if (requiredRbcMl >= 0) {
        const finalVolume = V + requiredRbcMl;
        result.rbcOnly = { ...withUnits(requiredRbcMl), finalVolume, expectedHct: ((R + P * requiredRbcMl) / finalVolume) * 100 };
      }
    } else {
      result.rbcOnly = { notApplicable: 'Target Hct must be lower than RBC product Hct for RBC-only calculation.' };
    }

    // RBC + neutral HF/UF: add RBC product and remove the same volume to keep total volume near V.
    const requiredRbcMl = (T * V - R) / P;
    if (requiredRbcMl >= 0) {
      result.rbcNeutral = { ...withUnits(requiredRbcMl), requiredHfUfMl: requiredRbcMl, finalVolume: V, expectedHct: ((R + P * requiredRbcMl) / V) * 100 };
    }
  } else {
    result.rbcOnly = { notApplicable: 'RBC product Hct must be greater than 0 for RBC calculations.' };
    result.rbcNeutral = { notApplicable: 'RBC product Hct must be greater than 0 for RBC calculations.' };
  }

  // HF/UF only: remove RBC-free fluid until R / final volume = T.
  const requiredRemovalMl = V - (R / T);
  if (requiredRemovalMl >= 0) {
    const finalVolume = V - requiredRemovalMl;
    result.hfUfOnly = { requiredRemovalMl, finalVolume, expectedHct: (R / finalVolume) * 100 };
  }
  return result;
}

// -----------------------------
// Heparin management (new UI)
// -----------------------------
// Devine Ideal Body Weight (IBW) formula using metric inputs:
// Male: 50 + 0.91 × (height_cm − 152.4)
// Female: 45.5 + 0.91 × (height_cm − 152.4)
function computeDevineIbw(heightCm, sex) {
  if (!(heightCm > 0)) return null;
  const offset = heightCm - 152.4;
  if (sex === 'male') return 50 + 0.91 * offset;
  if (sex === 'female') return 45.5 + 0.91 * offset;
  return null;
}

let hepDoseUnit = 300;
let hepBsaMethod = 'DuBois';
// Planned initial bolus from Section 1, kept only so the "Use planned bolus" button can copy it.
// The protamine section never uses the plan unless the user enters or copies the given dose.
let hepPlannedInitialBolus = null;
// Initial UFH given follows the planned bolus until the user types an amount (as on CPB Setup).
let hepGivenFollowsPlan = true;
const HEPARIN_BSA_METHOD_LABELS = {
  Mosteller: 'Mosteller',
  DuBois: 'Du Bois'
};
const HEPARIN_QUICK_PROTOCOL_ACT_LOW_COPY = 'If ACT below target: reassess sample/device/heparin delivery and follow institutional protocol';

function syncHeparinQuickProtocolCopy() {
  const steps = el('hep2-quick-steps')?.querySelectorAll('li');
  if (steps && steps.length >= 4) {
    steps[3].textContent = HEPARIN_QUICK_PROTOCOL_ACT_LOW_COPY;
  }
}

function setHepDoseButtons(activeDose) {
  document.querySelectorAll('[data-hep-dose]').forEach(btn => {
    if (!btn.dataset.hepDose) return;
    const isActive = Number(btn.dataset.hepDose) === activeDose;
    btn.classList.toggle('active-dose', isActive);
  });
}

const CPB_HEPARIN_ABW_FACTOR = 0.4;

function computeHeparinPlan({ heightCm, weightKg, sex, doseUnit, weightStrategy, bsaMethod = 'DuBois' }) {
  if (!(heightCm > 0) || !(weightKg > 0)) return null;
  const bmi = weightKg / Math.pow(heightCm / 100, 2);
  const ibw = computeDevineIbw(heightCm, sex) || weightKg;
  const excess = weightKg - ibw;
  // Adjusted body weight uses one factor, 0.4, at every BMI of 30 or more.
  // 0.4 is the factor with direct comparative data in obesity (Myzienski, Pharmacotherapy 2010;30:324;
  // Nguyen, Hosp Pharm 2025;60:601-7, both heparin infusions for venous thromboembolism, not CPB).
  // No CPB guideline or trial sets a factor or a BMI cut-off, so no second factor is applied above BMI 40.
  const abwStandard = ibw + CPB_HEPARIN_ABW_FACTOR * excess;

  let dosingWeight = weightKg;
  let strategyLabel = 'TBW (Standard)';
  let alertLevel = 'low';

  if (weightStrategy === 'auto') {
    if (bmi < 30) {
      dosingWeight = weightKg;
      strategyLabel = 'TBW (Standard)';
    } else {
      dosingWeight = abwStandard;
      strategyLabel = 'ABW (0.4 correction)';
      // ACT becomes a less reliable guide as BMI rises, so the cue stays stronger above 40.
      alertLevel = bmi >= 40 ? 'high' : 'medium';
    }
  } else if (weightStrategy === 'tbw') {
    dosingWeight = weightKg;
    strategyLabel = 'TBW (Manual)';
  } else if (weightStrategy === 'ibw') {
    dosingWeight = ibw;
    strategyLabel = 'IBW (Manual)';
  } else if (weightStrategy === 'abw') {
    dosingWeight = abwStandard;
    strategyLabel = 'ABW (Manual)';
  }

  const initialBolus = Math.round(dosingWeight * doseUnit);
  const tbwBolus = Math.round(weightKg * doseUnit);
  const difference = tbwBolus - initialBolus;
  const isHighDose = initialBolus > 40000;

  // Adult CPB BSA formula selection uses the shared calculator formulas:
  // Mosteller = sqrt(H × W / 3600), DuBois = 0.007184 × H^0.725 × W^0.425.
  const bsaActual = computeBSA(heightCm, weightKg, bsaMethod);
  let bsaCapped = false;
  if (bmi > 35 && bsaActual > 2.5) {
    bsaCapped = true;
  }

  return {
    bmi,
    ibw,
    abw: abwStandard,
    tbw: weightKg,
    dosingWeight,
    strategyLabel,
    alertLevel,
    initialBolus,
    tbwBolus,
    difference,
    isHighDose,
    bsaActual,
    bsaCapped,
  };
}

function updateHeparinResistanceChecklist() {
  const items = Array.from(document.querySelectorAll('.hep2-resistance-check'));
  if (!items.length) return;

  let score = 0;
  let forceHighCue = false;
  items.forEach((item) => {
    if (!item.checked) return;
    score += Number.parseInt(item.dataset.points || '0', 10) || 0;
    if (item.dataset.forceHigh === 'true') forceHighCue = true;
  });

  let level = 'low';
  let label = 'Low cue';
  let message = 'Low heparin resistance cue. Continue institutional ACT/heparin monitoring.';
  let style = 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:border-emerald-500/30';

  if (forceHighCue || score >= 6) {
    level = 'high';
    label = 'High cue';
    message = 'High heparin resistance cue. If ACT remains below target despite high UFH exposure, consider heparin resistance evaluation, AT activity, heparin concentration/anti-Xa if available, AT concentrate or plasma per institutional protocol, and team discussion.';
    style = 'bg-red-50 text-red-800 border-red-200 dark:bg-red-500/10 dark:text-red-200 dark:border-red-500/30';
  } else if (score >= 3) {
    level = 'moderate';
    label = 'Moderate cue';
    message = 'Moderate heparin resistance cue. Recheck ACT, confirm heparin delivery, sample quality, and ACT device validity. Consider AT activity or heparin concentration if available.';
    style = 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:border-amber-500/30';
  }

  const output = el('hep2-resistance-check-output');
  if (output) {
    output.dataset.level = level;
    output.className = `rounded-xl border px-3 py-2 text-sm ${style}`;
  }
  const scoreLabel = score === 1 ? '1 point' : `${score} points`;
  const setText = (id, value) => {
    const node = el(id);
    if (node) node.textContent = value;
  };
  setText('hep2-resistance-check-label', label);
  setText('hep2-resistance-check-score', scoreLabel);
  setText('hep2-resistance-check-message', message);
}

function updatePlannedBolusButton(plannedInitialBolus) {
  hepPlannedInitialBolus = Number.isFinite(plannedInitialBolus) ? plannedInitialBolus : null;
  const button = el('hep2-use-planned-bolus');
  if (!button) return;
  const hasPlan = hepPlannedInitialBolus !== null;
  const givenInput = el('hep2-initial-ufh-given');
  if (hepGivenFollowsPlan && givenInput) {
    const planText = hasPlan ? String(hepPlannedInitialBolus) : '';
    if (givenInput.value !== planText) givenInput.value = planText;
  }
  const givenIsPlan = hepGivenFollowsPlan && hasPlan;
  button.disabled = !hasPlan;
  button.textContent = hasPlan ? `Use planned bolus (${hepPlannedInitialBolus.toLocaleString()} U)` : 'Use planned bolus';
  // The button only brings the plan back after the amount was changed by hand.
  if (button.classList) button.classList.toggle('hidden', !hasPlan || givenIsPlan);
  const note = el('hep2-initial-ufh-given-note');
  if (note) note.textContent = givenIsPlan
    ? 'From the planned bolus above. Change it if the dose given differs.'
    : 'Enter the dose actually given.';
}

function updateHeparinUI() {
  syncHeparinQuickProtocolCopy();
  updatePrimeHeparinDefaultNote();
  updateHeparinResistanceChecklist();

  const heightInput = el('hep2-height');
  const weightInput = el('hep2-weight');
  const sex = el('hep2-sex')?.value || 'male';
  const weightStrategy = el('hep2-weight-strategy')?.value || 'auto';

  const height = parseFloat(heightInput?.value);
  const weight = parseFloat(weightInput?.value);
  const readOptionalNumber = (id) => {
    const node = el(id);
    if (!node || node.value === '') return null;
    const value = parseFloat(node.value);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const additionalUfh = readOptionalNumber('hep2-additional-ufh') ?? 0;
  const primeHeparin = readOptionalNumber('hep2-prime-heparin') ?? 0;
  const customUfhReference = readOptionalNumber('hep2-custom-ufh');
  // A negative amount is always a typing error: say so, and withhold the totals and protamine that would use it.
  const isNegativeInput = (id) => {
    const node = el(id);
    if (!node || node.value === '') return false;
    return parseFloat(node.value) < 0;
  };
  showInputWarning('hep2-initial-ufh-given-negative-warning', isNegativeInput('hep2-initial-ufh-given') ? 'Negative value: enter the dose actually given.' : '');
  showInputWarning('hep2-additional-ufh-negative-warning', isNegativeInput('hep2-additional-ufh') ? 'Negative value: enter 0 if none. Totals that use it are not calculated.' : '');
  showInputWarning('hep2-prime-heparin-negative-warning', isNegativeInput('hep2-prime-heparin') ? 'Negative value: enter 0 if none. Totals that use it are not calculated.' : '');
  showInputWarning('hep2-custom-ufh-negative-warning', isNegativeInput('hep2-custom-ufh') ? 'Negative values are not used. Enter a positive UFH reference.' : '');
  const protamineBasis = el('hep2-protamine-basis')?.value || 'total';
  const protamineMode = el('hep2-protamine-ratio-mode')?.value || '0.8';
  const protamineCustom = readOptionalNumber('hep2-protamine-ratio-custom');
  const protamineRatio = protamineMode === 'custom' ? protamineCustom : parseFloat(protamineMode);

  const setText = (id, text) => {
    const node = el(id);
    if (node) node.textContent = text;
  };

  const heightError = el('hep2-height-error');
  const weightError = el('hep2-weight-error');

  const hasHeight = heightInput && heightInput.value !== '';
  const hasWeight = weightInput && weightInput.value !== '';

  const heightValid = height > 50 && height < 250;
  const weightValid = weight > 20 && weight < 300;

  if (heightError) heightError.classList.toggle('hidden', !hasHeight || heightValid);
  if (weightError) weightError.classList.toggle('hidden', !hasWeight || weightValid);

  const placeholder = el('hep2-placeholder');
  const results = el('hep2-results');
  const sensitivity = el('hep2-sensitivity');

  if (!(heightValid && weightValid)) {
    if (results) results.classList.add('hidden');
    if (placeholder) placeholder.classList.remove('hidden');
    if (sensitivity) sensitivity.classList.add('hidden');
    const recapEmpty = el('hep2-recap-empty');
    const recapValues = el('hep2-recap-values');
    if (recapEmpty) recapEmpty.classList.remove('hidden');
    if (recapValues) recapValues.classList.add('hidden');
    ['hep2-systemic-ufh', 'hep2-systemic-ufh-kg', 'hep2-ufh-reference-used', 'hep2-selected-basis', 'hep2-selected-ratio', 'hep2-protamine-mg', 'hep2-protamine-rounded', 'hep2-ratio-label'].forEach(id => setText(id, '-'));
    updatePlannedBolusButton(null);
    ['hep2-resistance-cue', 'hep2-protamine-ratio-warn', 'hep2-protamine-high-warn'].forEach(id => {
      const node = el(id);
      if (node) node.classList.add('hidden');
    });
    return;
  }

  const selectedBsaMethod = HEPARIN_BSA_METHOD_LABELS[hepBsaMethod] ? hepBsaMethod : 'DuBois';
  const plan = computeHeparinPlan({ heightCm: height, weightKg: weight, sex, doseUnit: hepDoseUnit, weightStrategy, bsaMethod: selectedBsaMethod });
  if (!plan) {
    if (results) results.classList.add('hidden');
    if (placeholder) placeholder.classList.remove('hidden');
    if (sensitivity) sensitivity.classList.add('hidden');
    updatePlannedBolusButton(null);
    return;
  }

  const bsaMethodLabel = HEPARIN_BSA_METHOD_LABELS[selectedBsaMethod];
  setText('hep2-bsa-method-current', `(${bsaMethodLabel})`);
  document.querySelectorAll('[data-hep-bsa-method]').forEach((option) => {
    const isSelected = option.dataset.hepBsaMethod === selectedBsaMethod;
    option.setAttribute('aria-selected', String(isSelected));
    option.classList.toggle('bg-accent-500/10', isSelected);
    option.classList.toggle('text-accent-600', isSelected);
    option.classList.toggle('dark:text-accent-400', isSelected);
  });
  setText('hep2-bmi', plan.bmi.toFixed(1));
  setText('hep2-ibw', plan.ibw.toFixed(1));
  setText('hep2-bsa', plan.bsaActual.toFixed(2));
  setText('hep2-abw', plan.abw.toFixed(1));
  setText('hep2-dosing-weight', plan.dosingWeight.toFixed(1));
  setText('hep2-dosing-note', plan.strategyLabel);

  const capBadge = el('hep2-bsa-cap');
  if (capBadge) capBadge.classList.toggle('hidden', !plan.bsaCapped);

  setText('hep2-initial-bolus', plan.initialBolus.toLocaleString());
  updatePlannedBolusButton(plan.initialBolus);
  // The field follows the planned bolus until the user types a dose (updatePlannedBolusButton fills it).
  const initialUfhGiven = readOptionalNumber('hep2-initial-ufh-given');
  const givenIsPlan = hepGivenFollowsPlan && initialUfhGiven !== null && initialUfhGiven === hepPlannedInitialBolus;
  const hasInitialUfhGiven = initialUfhGiven !== null;
  const recapEmpty = el('hep2-recap-empty');
  const recapValues = el('hep2-recap-values');
  if (recapEmpty) recapEmpty.classList.add('hidden');
  if (recapValues) recapValues.classList.remove('hidden');
  setText('hep2-recap-initial', `${plan.initialBolus.toLocaleString()} U`);
  setText('hep2-recap-weight', `${plan.dosingWeight.toFixed(1)} kg`);
  setText('hep2-recap-strategy', plan.strategyLabel);
  setText('hep2-recap-dose', `${hepDoseUnit} U/kg`);

  const weightBreakdown = el('hep2-weight-breakdown');
  if (weightBreakdown) {
    const tbw = plan.tbw.toFixed(1);
    const ibw = plan.ibw.toFixed(1);
    const abw04 = plan.abw.toFixed(1);
    if (weightStrategy === 'auto') {
      if (plan.bmi < 30) {
        weightBreakdown.innerHTML = `Dosing weight = TBW = ${tbw} kg (BMI < 30 → TBW used).`;
      } else {
        weightBreakdown.innerHTML = `ABW (0.4 rule) = IBW + 0.4 × (TBW − IBW)<br>= ${ibw} kg + 0.4 × (${tbw} − ${ibw}) kg<br>= ${abw04} kg`;
      }
    } else if (weightStrategy === 'tbw') {
      weightBreakdown.innerHTML = `Dosing weight = TBW = ${tbw} kg (manual choice).`;
    } else if (weightStrategy === 'ibw') {
      weightBreakdown.innerHTML = `Dosing weight = IBW (Devine) = ${ibw} kg.`;
    } else {
      weightBreakdown.innerHTML = `Dosing weight = ABW (manual) = IBW + 0.4 × (TBW − IBW) = ${abw04} kg.`;
    }
    weightBreakdown.classList.remove('hidden');
  }

  const highDose = el('hep2-high-dose');
  if (highDose) highDose.classList.toggle('hidden', !plan.isHighDose);

  const diffNote = el('hep2-diff-note');
  if (diffNote) {
    if (plan.difference !== 0) {
      const sign = plan.difference > 0 ? '+' : '';
      diffNote.textContent = `TBW would be ${plan.tbwBolus.toLocaleString()} U (${sign}${plan.difference.toLocaleString()})`;
      diffNote.classList.remove('hidden');
    } else {
      diffNote.textContent = '';
      diffNote.classList.add('hidden');
    }
  }


  // Track systemic UFH exposure for a simple heparin resistance safety cue.
  // Formula: cumulative systemic UFH = initial patient bolus + additional systemic UFH during CPB.
  // Circuit prime heparin is intentionally excluded from this resistance cue because it may not be systemic.
  // Without the initial dose given, cumulative exposure is unknown, so no total or cue is shown.
  const additionalUfhNegative = isNegativeInput('hep2-additional-ufh');
  const hasSystemicTotal = hasInitialUfhGiven && !additionalUfhNegative;
  const cumulativeSystemicUfh = hasSystemicTotal ? initialUfhGiven + additionalUfh : null;
  const cumulativeSystemicPerKg = hasSystemicTotal ? cumulativeSystemicUfh / plan.dosingWeight : null;
  const systemicPrompt = additionalUfhNegative ? 'Correct additional UFH' : 'Enter initial UFH given';
  setText('hep2-systemic-ufh', hasSystemicTotal ? `${Math.round(cumulativeSystemicUfh).toLocaleString()} U` : systemicPrompt);
  setText('hep2-systemic-ufh-kg', hasSystemicTotal ? `${cumulativeSystemicPerKg.toFixed(1)} U/kg` : '-');

  const resistanceCue = el('hep2-resistance-cue');
  if (resistanceCue) resistanceCue.classList.toggle('hidden', !hasSystemicTotal || cumulativeSystemicPerKg < 500);

  // Protamine estimate formula: protamine mg = UFH reference amount / 100 × selected ratio.
  // The basis selector controls which UFH reference amount is used.
  // Total and initial bases need the initial dose actually given; the custom basis does not.
  const hasNegativeExtraUfh = additionalUfhNegative || isNegativeInput('hep2-prime-heparin');
  const totalUfh = hasInitialUfhGiven && !hasNegativeExtraUfh ? initialUfhGiven + additionalUfh + primeHeparin : null;
  let ufhReference = totalUfh;
  let ufhReferenceLabel = 'total UFH administered';
  if (protamineBasis === 'initial') {
    ufhReference = initialUfhGiven;
    ufhReferenceLabel = 'initial systemic UFH bolus';
  } else if (protamineBasis === 'custom') {
    ufhReference = customUfhReference;
    ufhReferenceLabel = 'custom UFH reference';
  }
  const needsInitialUfhGiven = protamineBasis !== 'custom' && !hasInitialUfhGiven;

  const hasUfhReference = Number.isFinite(ufhReference) && ufhReference > 0;
  const protamineValid = Number.isFinite(protamineRatio) && protamineRatio > 0;
  const protamineMg = hasUfhReference && protamineValid ? (ufhReference / 100) * protamineRatio : null;
  // Protamine is sold at 10 mg/mL and drawn up in 1 mL steps: round to the nearest 10 mg and show the volume.
  const protamineDrawUp = Number.isFinite(protamineMg) ? roundProtamineForDrawUp(protamineMg) : null;
  let ufhReferenceText = '-';
  // Say when the initial dose in the reference is the plan, not an entered amount.
  const planNote = givenIsPlan && protamineBasis !== 'custom' ? ', initial = planned bolus' : '';
  if (hasUfhReference) ufhReferenceText = `${Math.round(ufhReference).toLocaleString()} U (${ufhReferenceLabel}${planNote})`;
  else if (needsInitialUfhGiven) ufhReferenceText = 'Enter initial UFH given';
  else if (protamineBasis === 'total' && hasNegativeExtraUfh) ufhReferenceText = 'Correct the negative UFH entry';
  setText('hep2-ufh-reference-used', ufhReferenceText);
  setText('hep2-selected-basis', ufhReferenceLabel);
  setText('hep2-selected-ratio', protamineValid ? `${protamineRatio.toFixed(2)} mg / 100 U heparin` : '-');
  setText('hep2-protamine-mg', Number.isFinite(protamineMg) ? `${protamineMg.toFixed(1)} mg` : '-');
  setText('hep2-protamine-rounded', protamineDrawUp ? `${protamineDrawUp.mg.toLocaleString()} mg = ${protamineDrawUp.ml} mL` : '-');

  const ratioLabelNode = el('hep2-ratio-label');
  let ratioLabel = '-';
  if (protamineValid) {
    if (protamineRatio === 0.6) ratioLabel = '0.6 conservative';
    else if (protamineRatio === 0.8) ratioLabel = '0.8 balanced';
    else if (protamineRatio === 0.9) ratioLabel = '0.9 intermediate';
    else if (protamineRatio === 1.0) ratioLabel = '1.0 traditional';
    else ratioLabel = `${protamineRatio.toFixed(2)} custom`;
  }
  if (ratioLabelNode) ratioLabelNode.textContent = ratioLabel;
  const ratioWarn = el('hep2-protamine-ratio-warn');
  if (ratioWarn) ratioWarn.classList.toggle('hidden', !(protamineValid && protamineRatio > 1.0));
  const highWarn = el('hep2-protamine-high-warn');
  if (highWarn) highWarn.classList.toggle('hidden', !(Number.isFinite(protamineMg) && protamineMg >= 400));

  const referenceWeight = plan.dosingWeight;
  const selectedDoseUnit = hepDoseUnit;
  const referenceDose = Math.round(referenceWeight * selectedDoseUnit);
  const referenceLabel = weightStrategy === 'auto' ? 'selected auto strategy' : plan.strategyLabel;
  const sensAbwWeight = plan.abw;
  const sensAbwDose = Math.round(sensAbwWeight * selectedDoseUnit);
  setText('hep2-sens-abw-label', 'ABW (0.4)');
  const sensTbwDose = Math.round(plan.tbw * selectedDoseUnit);
  const sensIbwDose = Math.round(plan.ibw * selectedDoseUnit);
  setText('hep2-sens-abw-wt', `${sensAbwWeight.toFixed(1)} kg`);
  setText('hep2-sens-abw-dose', `${sensAbwDose.toLocaleString()} U (${(sensAbwDose - referenceDose >= 0 ? '+' : '')}${(sensAbwDose - referenceDose).toLocaleString()} vs ${referenceLabel})`);
  setText('hep2-sens-tbw-wt', `${plan.tbw.toFixed(1)} kg`);
  setText('hep2-sens-tbw-dose', `${sensTbwDose.toLocaleString()} U (${(sensTbwDose - referenceDose >= 0 ? '+' : '')}${(sensTbwDose - referenceDose).toLocaleString()} vs ${referenceLabel})`);
  setText('hep2-sens-ibw-wt', `${plan.ibw.toFixed(1)} kg`);
  setText('hep2-sens-ibw-dose', `${sensIbwDose.toLocaleString()} U (${(sensIbwDose - referenceDose >= 0 ? '+' : '')}${(sensIbwDose - referenceDose).toLocaleString()} vs ${referenceLabel})`);

  const pedsWarning = el('hep2-peds-warning');
  if (pedsWarning) pedsWarning.classList.toggle('hidden', !(weight < 20 || height < 120));

  const extremeObesity = el('hep2-extreme-obesity');
  if (extremeObesity) extremeObesity.classList.toggle('hidden', plan.bmi < 50);

  const obesityBlock = el('hep2-obesity-warning');
  if (obesityBlock) obesityBlock.classList.toggle('hidden', plan.alertLevel !== 'high');

  if (sensitivity) sensitivity.classList.remove('hidden');
  if (results) results.classList.remove('hidden');
  if (placeholder) placeholder.classList.add('hidden');
}

const HEPARIN_SITE_DEFAULT_DOSE_UNITS_PER_KG = 300;
// Protamine sulfate is supplied at 10 mg/mL (50 mg/5 mL, 250 mg/25 mL); doses are drawn up to the nearest 1 mL.
const HEPARIN_PROTAMINE_ROUND_MG = 10;
const HEPARIN_PROTAMINE_MG_PER_ML = 10;
// Below 50 mg (small children) a 10 mg step is too coarse and can round a real dose to 0, so use 1 mg (0.1 mL).
const HEPARIN_PROTAMINE_SMALL_DOSE_MG = 50;
function roundProtamineForDrawUp(mg) {
  if (!(mg > 0)) return null;
  const step = mg < HEPARIN_PROTAMINE_SMALL_DOSE_MG ? 1 : HEPARIN_PROTAMINE_ROUND_MG;
  const roundedMg = Math.round(mg / step) * step;
  return { mg: roundedMg, ml: Math.round(roundedMg / HEPARIN_PROTAMINE_MG_PER_ML * 10) / 10 };
}

function setProtamineRatioSelection(ratio) {
  const select = el('hep2-protamine-ratio-mode');
  if (!select || !select.options) return;
  const customInput = el('hep2-protamine-ratio-custom');
  const preset = Array.from(select.options).find(option => option.value !== 'custom' && parseFloat(option.value) === ratio);
  if (preset) {
    select.value = preset.value;
    if (customInput) customInput.value = '';
  } else {
    select.value = 'custom';
    if (customInput) customInput.value = String(ratio);
  }
  const wrap = el('hep2-protamine-ratio-custom-wrap');
  if (wrap) wrap.classList.toggle('hidden', select.value !== 'custom');
  refreshInstitutionDefaultSelectSummary(select);
}

// Shows the custom UFH field and the help text that match the selected protamine basis.
function updateProtamineBasisUi() {
  const basis = el('hep2-protamine-basis')?.value || 'total';
  const customWrap = el('hep2-custom-ufh-wrap');
  const help = el('hep2-protamine-basis-help');
  if (customWrap) customWrap.classList.toggle('hidden', basis !== 'custom');
  if (help) {
    if (basis === 'initial') {
      help.textContent = 'Uses the first systemic UFH bolus as the reference amount. This may reduce protamine exposure, but does not account for later additional UFH or measured residual heparin.';
    } else if (basis === 'custom') {
      help.textContent = 'Use when local protocol, heparin concentration monitoring, Hepcon/HMS, anti-Xa, or clinical assessment provides a preferred UFH reference amount.';
    } else {
      help.textContent = 'Uses total entered UFH exposure as the protamine reference. Simple and common, but may overestimate reversal needs when CPB duration is long.';
    }
  }
}

// A saved circuit prime heparin is only a suggestion: it counts for this case only after "Include in this case"
// (or typing a value), like the planned bolus. The field itself always holds what reached this patient.
function primeHeparinSuggestionText(units) {
  return `Saved prime ${Number(units).toLocaleString('en-US')} U \u00b7 Include in this case`;
}

function updatePrimeHeparinDefaultNote() {
  const note = el('hep2-prime-heparin-default-note');
  if (!note) return;
  const input = el('hep2-prime-heparin');
  const saved = readInstitutionDefaults().values.circuitPrimeHeparinUnits;
  const show = saved !== undefined && Boolean(input) && String(input.value).trim() === '';
  const includeButton = el('hep2-prime-heparin-include');
  if (includeButton) includeButton.textContent = show ? primeHeparinSuggestionText(saved) : '';
  if (note.classList) {
    if (show) note.classList.remove('hidden');
    else note.classList.add('hidden');
  }
}

function setProtamineBasisSelection(basis) {
  const select = el('hep2-protamine-basis');
  if (!select || !select.options) return;
  if (!Array.from(select.options).some(option => option.value === basis)) return;
  select.value = basis;
  refreshInstitutionDefaultSelectSummary(select);
}

function applyHeparinInstitutionDefaults() {
  const savedValues = readInstitutionDefaults().values;
  if (savedValues.heparinDoseUnitsPerKg !== undefined) hepDoseUnit = savedValues.heparinDoseUnitsPerKg;
  if (savedValues.protamineRatio !== undefined) setProtamineRatioSelection(savedValues.protamineRatio);
  if (savedValues.protamineBasis !== undefined) setProtamineBasisSelection(savedValues.protamineBasis);
  // The saved circuit prime heparin is offered, not filled in (see updatePrimeHeparinDefaultNote).
  updatePrimeHeparinDefaultNote();
}

function applyHeparinSiteDefaults() {
  hepDoseUnit = HEPARIN_SITE_DEFAULT_DOSE_UNITS_PER_KG;
  const select = el('hep2-protamine-ratio-mode');
  const siteOption = select && select.options ? Array.from(select.options).find(option => option.defaultSelected) : null;
  setProtamineRatioSelection(siteOption ? parseFloat(siteOption.value) : 0.8);
  const basisSelect = el('hep2-protamine-basis');
  const siteBasisOption = basisSelect && basisSelect.options
    ? Array.from(basisSelect.options).find(option => option.defaultSelected) || basisSelect.options[0]
    : null;
  if (siteBasisOption) setProtamineBasisSelection(siteBasisOption.value);
  const primeHeparinInput = el('hep2-prime-heparin');
  if (primeHeparinInput) primeHeparinInput.value = primeHeparinInput.defaultValue || '';
}

function getHeparinInstitutionDefaultsConfig() {
  return {
    containerId: 'hep2-institution-defaults',
    keys: ['heparinDoseUnitsPerKg', 'protamineRatio', 'protamineBasis', 'circuitPrimeHeparinUnits'],
    readCurrentValues: () => {
      const result = { values: {}, invalidLabels: [] };
      collectInstitutionDefaultInput(result, 'heparinDoseUnitsPerKg', hepDoseUnit);
      const mode = el('hep2-protamine-ratio-mode')?.value || '';
      const ratioValue = mode === 'custom' ? el('hep2-protamine-ratio-custom')?.value : mode;
      // A blank custom ratio is invalid here (the page cannot calculate with it), so refuse the save
      // rather than silently keeping an older saved ratio.
      if (mode === 'custom' && String(ratioValue ?? '').trim() === '') result.invalidLabels.push(describeInstitutionDefaultRange('protamineRatio'));
      else collectInstitutionDefaultInput(result, 'protamineRatio', ratioValue);
      collectInstitutionDefaultInput(result, 'protamineBasis', el('hep2-protamine-basis')?.value);
      // The field is usually blank (the saved value is only offered), so a blank field keeps the saved value.
      // "Remove saved" next to the suggestion deletes it.
      const primeHeparinValue = el('hep2-prime-heparin')?.value;
      if (String(primeHeparinValue ?? '').trim() !== '') collectInstitutionDefaultInput(result, 'circuitPrimeHeparinUnits', primeHeparinValue);
      return result;
    },
    applySiteDefaults: applyHeparinSiteDefaults,
    onChange: () => {
      setHepDoseButtons(hepDoseUnit);
      updateProtamineBasisUi();
      updateHeparinUI();
    }
  };
}

function initHeparinManagement() {
  // Avoid double-binding listeners if this initializer runs more than once (e.g., repeated hash navigation)
  if (initHeparinManagement.initialized) {
    updateHeparinUI();
    return;
  }
  initHeparinManagement.initialized = true;

  applyHeparinInstitutionDefaults();
  setHepDoseButtons(hepDoseUnit);

  document.querySelectorAll('[data-hep-dose]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.hepDose);
      hepDoseUnit = Number.isFinite(val) ? val : hepDoseUnit;
      setHepDoseButtons(hepDoseUnit);
      updateHeparinUI();
    });
  });

  const bsaMethodToggle = el('hep2-bsa-method-toggle');
  const bsaMethodMenu = el('hep2-bsa-method-menu');
  if (bsaMethodToggle && bsaMethodMenu) {
    const closeBsaMethodMenu = () => {
      bsaMethodMenu.classList.add('hidden');
      bsaMethodToggle.setAttribute('aria-expanded', 'false');
    };

    bsaMethodToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      const isOpen = !bsaMethodMenu.classList.contains('hidden');
      bsaMethodMenu.classList.toggle('hidden', isOpen);
      bsaMethodToggle.setAttribute('aria-expanded', String(!isOpen));
    });

    bsaMethodMenu.querySelectorAll('[data-hep-bsa-method]').forEach((option) => {
      option.addEventListener('click', () => {
        const nextMethod = option.dataset.hepBsaMethod;
        if (HEPARIN_BSA_METHOD_LABELS[nextMethod]) {
          hepBsaMethod = nextMethod;
          updateHeparinUI();
        }
        closeBsaMethodMenu();
      });
    });

    document.addEventListener('click', closeBsaMethodMenu);
  }

  const weightInfoToggle = el('hep2-weight-info-toggle');
  const weightInfo = el('hep2-weight-info');
  if (weightInfoToggle && weightInfo) {
    weightInfoToggle.addEventListener('click', () => {
      weightInfo.classList.toggle('hidden');
    });
  }

  const resistanceToggle = el('hep2-resistance-toggle');
  const resistanceContent = el('hep2-resistance-content');
  if (resistanceToggle && resistanceContent) {
    resistanceToggle.setAttribute('aria-expanded', 'false');
    resistanceToggle.addEventListener('click', () => {
      const isExpanded = resistanceToggle.getAttribute('aria-expanded') === 'true';
      const nextState = !isExpanded;
      resistanceToggle.setAttribute('aria-expanded', String(nextState));
      resistanceContent.classList.toggle('hidden', !nextState);
      const chevron = resistanceToggle.querySelector('[data-chevron]');
      if (chevron) chevron.classList.toggle('rotate-180', nextState);
    });
  }

  document.querySelectorAll('.hep2-resistance-check').forEach((node) => {
    node.addEventListener('change', updateHeparinResistanceChecklist);
  });
  updateHeparinResistanceChecklist();

  ['hep2-height', 'hep2-weight', 'hep2-sex', 'hep2-weight-strategy'].forEach(id => {
    const node = el(id);
    if (node) node.addEventListener('input', updateHeparinUI);
    if (node && node.tagName === 'SELECT') node.addEventListener('change', updateHeparinUI);
    if (node && node.type === 'checkbox') node.addEventListener('change', updateHeparinUI);
  });

  const toggleProtamineCustom = () => {
    const wrap = el('hep2-protamine-ratio-custom-wrap');
    if (wrap) wrap.classList.toggle('hidden', (el('hep2-protamine-ratio-mode')?.value || '') !== 'custom');
  };
  ['hep2-protamine-ratio-mode', 'hep2-protamine-basis'].forEach(id => {
    const node = el(id);
    if (node) node.addEventListener('change', () => { toggleProtamineCustom(); updateProtamineBasisUi(); updateHeparinUI(); });
  });
  const initialUfhGivenInput = el('hep2-initial-ufh-given');
  if (initialUfhGivenInput) initialUfhGivenInput.addEventListener('input', () => { hepGivenFollowsPlan = false; updateHeparinUI(); });
  const usePlannedBolusButton = el('hep2-use-planned-bolus');
  if (usePlannedBolusButton && initialUfhGivenInput) {
    // Brings the planned bolus back after a typed dose, and follows the plan again.
    usePlannedBolusButton.addEventListener('click', () => {
      if (!Number.isFinite(hepPlannedInitialBolus)) return;
      hepGivenFollowsPlan = true;
      initialUfhGivenInput.value = String(hepPlannedInitialBolus);
      updateHeparinUI();
    });
  }
  const primeHeparinInput = el('hep2-prime-heparin');
  const primeIncludeButton = el('hep2-prime-heparin-include');
  if (primeIncludeButton && primeHeparinInput) {
    primeIncludeButton.addEventListener('click', () => {
      const saved = readInstitutionDefaults().values.circuitPrimeHeparinUnits;
      if (saved === undefined) return;
      primeHeparinInput.value = String(saved);
      updateHeparinUI();
    });
  }
  const primeForgetButton = el('hep2-prime-heparin-forget');
  if (primeForgetButton) {
    primeForgetButton.addEventListener('click', () => {
      clearInstitutionDefaults(['circuitPrimeHeparinUnits']);
      renderInstitutionDefaultsBar(getHeparinInstitutionDefaultsConfig());
      updateHeparinUI();
    });
  }
  ['hep2-additional-ufh', 'hep2-prime-heparin', 'hep2-custom-ufh', 'hep2-protamine-ratio-custom'].forEach(id => {
    const node = el(id);
    if (node) node.addEventListener('input', updateHeparinUI);
  });
  toggleProtamineCustom();
  updateProtamineBasisUi();
  renderInstitutionDefaultsBar(getHeparinInstitutionDefaultsConfig());

  updateHeparinUI();
}
initHeparinManagement.initialized = false;

// -----------------------------
// LBM Calculation (NEW)
// -----------------------------
function computeLBM({ sex, h, w, formula }) {
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return 0;
  let lbm;
  if (formula === 'Boer') {
    lbm = sex === 'male'
      ? 0.407 * w + 0.267 * h - 19.2
      : 0.252 * w + 0.473 * h - 48.3;
  } else {
    lbm = sex === 'male'
      ? 0.32810 * w + 0.33929 * h - 29.5336
      : 0.29569 * w + 0.41813 * h - 43.2933;
  }
  return Number.isFinite(lbm) && lbm > 0 ? lbm : 0;
}

function bmiCategory(bmi) {
  if (!Number.isFinite(bmi) || bmi <= 0) return '—';
  if (bmi < 18.5) return 'Underweight';
  if (bmi < 25) return 'Normal weight';
  if (bmi < 30) return 'Overweight';
  return 'Obesity';
}

// -----------------------------
// DOM Helpers
// -----------------------------
function el(id) {
  return document.getElementById(id);
}

function num(id) {
  const n = el(id);
  return n ? (parseFloat(n.value) || 0) : 0;
}

function setText(id, text) {
  const n = el(id);
  if (n) n.innerHTML = text;
}

function hasRequiredElements(ids) {
  return ids.every((id) => !!el(id));
}

// Plausible input ranges used only to warn about likely typos or unit mistakes.
// These are NOT clinical limits: values outside a range are still calculated and shown.
// The ranges are wide enough to include neonates because Predicted Hct supports neonatal patients.
// Imperial display uses CM_PER_INCH and KG_PER_LB defined with the BSA unit helpers.
const PLAUSIBLE_INPUT_RANGES = {
  heightCm: { min: 45, max: 220, unit: 'cm' },
  weightKg: { min: 2, max: 250, unit: 'kg' },
  hemoglobinGdl: { min: 4, max: 20, unit: 'g/dL' },
  hematocritPercent: { min: 12, max: 60, unit: '%' },
  // O2ER blood gas fields. Low partial pressures most often mean a kPa value typed into an mmHg field.
  arterialPo2Mmhg: { min: 50, max: 700, unit: 'mmHg' },
  venousPo2Mmhg: { min: 15, max: 150, unit: 'mmHg' },
  venousSaturationPercent: { min: 30, max: 95, unit: '%' }
};
function formatPlausibleRangeText(rangeKey, useImperialUnits = false) {
  const range = PLAUSIBLE_INPUT_RANGES[rangeKey];
  if (!range) return '';
  if (useImperialUnits && rangeKey === 'heightCm') {
    return `about ${Math.round(range.min / CM_PER_INCH)}–${Math.round(range.max / CM_PER_INCH)} in`;
  }
  if (useImperialUnits && rangeKey === 'weightKg') {
    return `about ${Math.round(range.min / KG_PER_LB)}–${Math.round(range.max / KG_PER_LB)} lb`;
  }
  const unitText = range.unit === '%' ? '%' : ` ${range.unit}`;
  return `${range.min}–${range.max}${unitText}`;
}

// Returns a warning message when a positive value falls outside the plausible range, otherwise ''.
// Blank, zero, and negative values are left to each calculator's required-field validation.
// The value must be in the range's own unit (cm, kg, g/dL, %); useImperialUnits only changes the displayed range.
function getPlausibleRangeWarning(rangeKey, value, { useImperialUnits = false } = {}) {
  const range = PLAUSIBLE_INPUT_RANGES[rangeKey];
  if (!range || !Number.isFinite(value) || value <= 0) return '';
  if (value >= range.min && value <= range.max) return '';

  let hint = 'Check for a typo or unit mistake.';
  if (rangeKey === 'hemoglobinGdl' && value >= 40 && value <= 250) {
    hint = 'This looks like g/L; this field uses g/dL.';
  } else if (rangeKey === 'hematocritPercent' && value < 1) {
    hint = 'Enter Hct as a percentage (for example 33, not 0.33).';
  } else if ((rangeKey === 'arterialPo2Mmhg' || rangeKey === 'venousPo2Mmhg') && value < range.min) {
    hint = 'This may be kPa; this field uses mmHg (1 kPa ≈ 7.5 mmHg).';
  } else if (rangeKey === 'heightCm' && !useImperialUnits && value < 3) {
    hint = 'This looks like meters; this field uses cm.';
  }
  return `Outside the expected range (${formatPlausibleRangeText(rangeKey, useImperialUnits)}). ${hint} The result is still shown.`;
}

function showInputWarning(warningId, message) {
  const warningEl = el(warningId);
  if (!warningEl) return;
  warningEl.textContent = message || '';
  if (!warningEl.classList) return;
  if (message) warningEl.classList.remove('hidden');
  else warningEl.classList.add('hidden');
}

// -----------------------------
// Institution defaults (saved only in this browser)
// -----------------------------
// Protocol values that differ between hospitals (RBC unit volume/Hct, EBV coefficients, prime, target DO2i,
// heparin dose, protamine ratio). They are saved only when the user presses "Save", only in this browser,
// and only for the keys listed below, so patient values (height, weight, Hb, Hct) can never be stored.
// With nothing saved, every calculator keeps its documented site defaults.
// The accepted ranges only reject implausible entries; they are not clinical limits.
const INSTITUTION_DEFAULTS_STORAGE_KEY = 'perfusiontools.institutionDefaults';
const INSTITUTION_DEFAULTS_SCHEMA_VERSION = 1;
const INSTITUTION_DEFAULT_FIELDS = {
  primeVolumeMl: { label: 'Prime volume', unit: 'mL', min: 0, max: 3000 },
  rbcUnitVolumeMl: { label: 'RBC unit volume', unit: 'mL', min: 100, max: 500 },
  rbcUnitHctPercent: { label: 'RBC product Hct', unit: '%', min: 40, max: 90 },
  ebvCoefAdultMale: { label: 'EBV adult male', unit: 'mL/kg', min: 40, max: 120 },
  ebvCoefAdultFemale: { label: 'EBV adult female', unit: 'mL/kg', min: 40, max: 120 },
  ebvCoefChild: { label: 'EBV child', unit: 'mL/kg', min: 40, max: 120 },
  ebvCoefInfant: { label: 'EBV infant', unit: 'mL/kg', min: 40, max: 120 },
  ebvCoefNeonate: { label: 'EBV neonate', unit: 'mL/kg', min: 40, max: 120 },
  targetDo2i: { label: 'Target DO₂i', unit: 'mL/min/m²', min: 200, max: 600 },
  gdpBsaMethod: { label: 'BSA formula', options: ['Mosteller', 'DuBois', 'Haycock', 'Boyd'] },
  heparinDoseUnitsPerKg: { label: 'Heparin initial dose', unit: 'U/kg', options: [250, 300, 350, 400] },
  protamineRatio: { label: 'Protamine ratio', unit: 'mg / 100 U', min: 0.1, max: 2 },
  // Routine heparin added to the circuit prime. Saving with the field blank removes the saved value.
  circuitPrimeHeparinUnits: { label: 'Circuit prime heparin', unit: 'U', min: 0, max: 20000 },
  // Only the basis is saved; a custom UFH reference amount is a per-case value and is never stored.
  protamineBasis: {
    label: 'Protamine calculation basis',
    options: ['total', 'initial', 'custom'],
    optionLabels: { total: 'Total UFH administered', initial: 'Initial systemic UFH bolus', custom: 'Custom UFH reference' }
  }
};
const EBV_COEF_DEFAULT_KEYS = {
  adult_m: 'ebvCoefAdultMale',
  adult_f: 'ebvCoefAdultFemale',
  child: 'ebvCoefChild',
  infant: 'ebvCoefInfant',
  neonate: 'ebvCoefNeonate'
};

function getInstitutionDefaultsStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch (_) {
    // Storage can be blocked (privacy mode, embedded views); calculators keep site defaults.
    return null;
  }
}

// Returns the value if it is acceptable for the key, otherwise undefined.
function sanitizeInstitutionDefaultValue(key, value) {
  const field = INSTITUTION_DEFAULT_FIELDS[key];
  if (!field) return undefined;
  if (field.options) {
    const match = field.options.find(option => String(option) === String(value));
    return match === undefined ? undefined : match;
  }
  const numberValue = typeof value === 'number' ? value : (String(value ?? '').trim() === '' ? NaN : Number(value));
  if (!Number.isFinite(numberValue) || numberValue < field.min || numberValue > field.max) return undefined;
  return numberValue;
}

function readInstitutionDefaults(storage = getInstitutionDefaultsStorage()) {
  const empty = { values: {}, savedAt: null };
  if (!storage) return empty;
  let parsed = null;
  try {
    parsed = JSON.parse(storage.getItem(INSTITUTION_DEFAULTS_STORAGE_KEY) || 'null');
  } catch (_) {
    return empty;
  }
  if (!parsed || parsed.version !== INSTITUTION_DEFAULTS_SCHEMA_VERSION || typeof parsed.values !== 'object' || !parsed.values) return empty;
  const values = {};
  Object.keys(INSTITUTION_DEFAULT_FIELDS).forEach(key => {
    const value = sanitizeInstitutionDefaultValue(key, parsed.values[key]);
    if (value !== undefined) values[key] = value;
  });
  return { values, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null };
}

function writeInstitutionDefaultValues(values, storage) {
  if (!storage) return false;
  try {
    if (!Object.keys(values).length) {
      storage.removeItem(INSTITUTION_DEFAULTS_STORAGE_KEY);
    } else {
      storage.setItem(INSTITUTION_DEFAULTS_STORAGE_KEY, JSON.stringify({
        version: INSTITUTION_DEFAULTS_SCHEMA_VERSION,
        savedAt: new Date().toISOString(),
        values
      }));
    }
    return true;
  } catch (_) {
    return false;
  }
}

// Merges known keys into the saved defaults. Nothing is written if any value is out of range.
// removeKeys: optional fields the user left blank on purpose; they are removed in the same write.
function saveInstitutionDefaults(partialValues, storage = getInstitutionDefaultsStorage(), removeKeys = []) {
  const invalidKeys = [];
  const accepted = {};
  Object.keys(partialValues || {}).forEach(key => {
    if (!INSTITUTION_DEFAULT_FIELDS[key]) return;
    const value = sanitizeInstitutionDefaultValue(key, partialValues[key]);
    if (value === undefined) invalidKeys.push(key);
    else accepted[key] = value;
  });
  if (invalidKeys.length) return { ok: false, invalidKeys };
  if (!storage) return { ok: false, invalidKeys: [], storageUnavailable: true };
  const merged = { ...readInstitutionDefaults(storage).values, ...accepted };
  (removeKeys || []).forEach(key => { if (!(key in accepted)) delete merged[key]; });
  const ok = writeInstitutionDefaultValues(merged, storage);
  return { ok, invalidKeys: [], storageUnavailable: !ok };
}

function clearInstitutionDefaults(keys, storage = getInstitutionDefaultsStorage()) {
  if (!storage) return false;
  const remaining = { ...readInstitutionDefaults(storage).values };
  (keys || []).forEach(key => { delete remaining[key]; });
  return writeInstitutionDefaultValues(remaining, storage);
}

function getInstitutionDefault(key) {
  return readInstitutionDefaults().values[key];
}

function formatInstitutionDefault(key, value) {
  const field = INSTITUTION_DEFAULT_FIELDS[key];
  if (!field) return '';
  const unitText = !field.unit ? '' : (field.unit === '%' ? '%' : ` ${field.unit}`);
  // Show ratios as 1.0 / 0.85 rather than 1 / 0.85.
  let valueText = value;
  if (key === 'protamineRatio') valueText = Number.isInteger(value * 10) ? value.toFixed(1) : value.toFixed(2);
  else if (field.optionLabels && field.optionLabels[value]) return `${field.label}: ${field.optionLabels[value]}`;
  return `${field.label} ${valueText}${unitText}`;
}

function describeInstitutionDefaultRange(key) {
  const field = INSTITUTION_DEFAULT_FIELDS[key];
  if (!field) return '';
  if (field.options) {
    const optionTexts = field.options.map(option => (field.optionLabels && field.optionLabels[option]) || option);
    return `${field.label} must be one of ${optionTexts.join(', ')}`;
  }
  return `${field.label} must be ${field.min}–${field.max} ${field.unit}`;
}

// Local calendar date (YYYY-MM-DD) of the last save, or '' when unknown.
function formatInstitutionDefaultsSavedDate(savedAt) {
  const date = savedAt ? new Date(savedAt) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function escapeInstitutionDefaultsText(text) {
  return String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

// Renders the "my defaults" bar for one calculator page.
// config.keys: keys this page uses; config.readCurrentValues(): { values, invalidLabels } from the page inputs;
// config.applySiteDefaults(): puts the page back on site defaults; config.onChange(): recalculates.
// config.note (optional): one short line about what this page saves.
// Small line icons for save / reset buttons (decorative; the button text carries the meaning).
const SAVE_ICON_SVG = '<svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/></svg>';
const RESET_ICON_SVG = '<svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

function renderInstitutionDefaultsBar(config, message = '') {
  const container = el(config.containerId);
  if (!container || typeof container.querySelector !== 'function') return;
  const { values, savedAt } = readInstitutionDefaults();
  const savedEntries = config.keys.filter(key => values[key] !== undefined);
  const savedDate = formatInstitutionDefaultsSavedDate(savedAt);
  const statusText = savedEntries.length
    ? `Using your saved defaults${savedDate ? ` (saved ${savedDate})` : ''}: ${savedEntries.map(key => formatInstitutionDefault(key, values[key])).join(' · ')}.`
    : 'Site defaults in use. Save your institution\'s values to reuse them on this device.';
  const boxClass = savedEntries.length
    ? 'border-accent-500/60 bg-accent-500/5 dark:bg-accent-500/10'
    : 'border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800/40';
  container.innerHTML = `
    <div class="rounded-xl border ${boxClass} p-3 text-xs space-y-2" data-institution-defaults-bar>
      <p class="font-semibold text-primary-900 dark:text-white">Institution defaults</p>
      <p data-defaults-status class="text-slate-700 dark:text-slate-200">${escapeInstitutionDefaultsText(statusText)}</p>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-defaults-save class="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-accent-600 bg-accent-600 px-3 py-2 font-semibold text-white hover:bg-accent-700 dark:border-accent-500 dark:bg-accent-600">${SAVE_ICON_SVG}<span>Save current values as my defaults</span></button>
        ${savedEntries.length ? `<button type="button" data-defaults-reset class="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 dark:border-primary-700 bg-white dark:bg-primary-900 px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 hover:border-accent-500">${RESET_ICON_SVG}<span>Reset to site defaults</span></button>` : ''}
      </div>
      ${config.note ? `<p class="text-slate-600 dark:text-slate-300">${escapeInstitutionDefaultsText(config.note)}</p>` : ''}
      <p class="text-slate-500 dark:text-slate-400">Saved only in this browser on this device. These defaults never include patient values.</p>
      <p data-defaults-message class="font-medium text-accent-700 dark:text-accent-400" aria-live="polite">${escapeInstitutionDefaultsText(message)}</p>
    </div>`;

  const saveButton = container.querySelector('[data-defaults-save]');
  if (saveButton) {
    saveButton.addEventListener('click', () => {
      const { values: currentValues, invalidLabels = [], removeKeys = [] } = config.readCurrentValues();
      if (invalidLabels.length) {
        renderInstitutionDefaultsBar(config, `Not saved: ${invalidLabels.join('; ')}.`);
        return;
      }
      if (!Object.keys(currentValues).length && !removeKeys.length) {
        renderInstitutionDefaultsBar(config, 'Nothing to save yet: enter the values you want as defaults first.');
        return;
      }
      const result = saveInstitutionDefaults(currentValues, undefined, removeKeys);
      if (result.ok) {
        if (typeof config.onSaved === 'function') {
          // onSaved can change visible inputs (e.g. refill a cleared EBV coefficient),
          // so recalculate to keep the results in step with what is shown.
          config.onSaved();
          config.onChange();
        }
        renderInstitutionDefaultsBar(config, 'Saved. These values will be used on this device next time.');
      }
      else if (result.invalidKeys.length) renderInstitutionDefaultsBar(config, `Not saved: ${result.invalidKeys.map(describeInstitutionDefaultRange).join('; ')}.`);
      else renderInstitutionDefaultsBar(config, 'Could not save: this browser is blocking local storage.');
    });
  }
  const resetButton = container.querySelector('[data-defaults-reset]');
  if (resetButton) {
    resetButton.addEventListener('click', () => {
      if (!clearInstitutionDefaults(config.keys)) {
        renderInstitutionDefaultsBar(config, 'Could not reset: this browser is blocking local storage. Saved defaults are unchanged.');
        return;
      }
      config.applySiteDefaults();
      config.onChange();
      renderInstitutionDefaultsBar(config, 'Site defaults restored.');
    });
  }
}

// Collects a page input into a defaults object, reporting out-of-range entries by label.
function collectInstitutionDefaultInput(target, key, rawValue) {
  if (String(rawValue ?? '').trim() === '') return;
  const value = sanitizeInstitutionDefaultValue(key, rawValue);
  if (value === undefined) target.invalidLabels.push(describeInstitutionDefaultRange(key));
  else target.values[key] = value;
}

// Programmatic select changes do not fire 'change', so refresh the mobile selection summary
// (the text shown under long select labels) when it exists on the page.
function refreshInstitutionDefaultSelectSummary(select) {
  if (select && typeof refreshMobileSelectionSummary === 'function') refreshMobileSelectionSummary(select);
}

function hasGdpCalculatorDom() {
  return hasRequiredElements([
    'view-do2i',
    'h_cm',
    'w_kg',
    'bsa-method',
    'bsa',
    'flow',
    'hb',
    'sao2',
    'pao2',
    'gdp-warning',
    'cao2-result',
    'required-flow',
    'current-do2i',
    'gdp-status-text',
    'gdp-status-detail'
  ]);
}

// -----------------------------
// GDP Interaction
// -----------------------------
  const gdpIds = ['h_cm', 'w_kg', 'bsa', 'bsa-method', 'flow', 'hb', 'sao2', 'pao2'];
  const GDP_Q10 = 2.2;
  const GDP_DEFAULT_TEMPERATURE_C = 37;
  // The cited Q10 data (Baraka 1991) cover adult venous temperatures of 25–37°C.
  const GDP_Q10_EVIDENCE_MIN_C = 25;
  let lastChangedId = null;
  let bsaManualOverride = false;
  // The BSA field shows two decimals, but DO2i and the required flow are computed from the unrounded
  // value behind it, so the GDP page and the CPB Setup page report the same DO2i for one patient.
  let autoBsaExact = null;
  let targetDO2i = 280;
  let targetMode = 'preset'; // 'preset' | 'custom'

  function getGdpTemperatureC() {
    const input = el('gdp-temp-c');
    const value = input ? parseFloat(input.value) : GDP_DEFAULT_TEMPERATURE_C;
    if (!Number.isFinite(value)) return GDP_DEFAULT_TEMPERATURE_C;
    return clamp(value, 20, 37);
  }

  function getGdpInputs() {
    // A BSA the user typed is used exactly as typed; an auto-filled one keeps its full precision.
    const bsaShown = el('bsa').value;
    const bsaVal = !bsaManualOverride && autoBsaExact && bsaShown === autoBsaExact.toFixed(2)
      ? String(autoBsaExact)
      : bsaShown;
    const hbVal = el('hb').value;
    const sao2Val = el('sao2').value;
    const pao2Val = el('pao2').value;
    const flowVal = el('flow').value;
    const temperatureC = getGdpTemperatureC();

    return {
      bsaVal,
      hbVal,
      sao2Val,
      pao2Val,
      flowVal,
      temperatureC
    };
  }

  function calculateGdpVo2Fraction(temperatureC) {
    // Q10 temperature correction: VO2 fraction = Q10 ^ ((temperatureC - 37) / 10).
    // This estimates relative metabolic demand during hypothermic CPB and is not a pump-flow prescription.
    return Math.pow(GDP_Q10, (temperatureC - GDP_DEFAULT_TEMPERATURE_C) / 10);
  }

  function computeGdpResults(inputs) {
    const bsa = parseFloat(inputs.bsaVal) || 0;
    const flow = parseFloat(inputs.flowVal) || 0;
    const hb = parseFloat(inputs.hbVal) || 0;
    const sao2 = parseFloat(inputs.sao2Val) || 0;
    const pao2 = parseFloat(inputs.pao2Val) || 0;
    const temperatureC = Number.isFinite(inputs.temperatureC) ? inputs.temperatureC : GDP_DEFAULT_TEMPERATURE_C;
    const vo2Fraction = calculateGdpVo2Fraction(temperatureC);
    const currentCI = bsa ? flow / bsa : 0;
    const cao2 = calcCaO2(hb, sao2, pao2);
    const currentDO2i = flow ? calcDO2i(flow, bsa, cao2) : 0;
    const baseTarget = targetDO2i;
    const normothermicMin = Math.round(baseTarget * 0.9);
    const normothermicMax = Math.round(baseTarget * 1.1);
    const flowTargetDo2i = (normothermicMin + normothermicMax) / 2;
    const requiredFlow = calcRequiredFlowLmin(flowTargetDo2i, bsa, cao2);
    const tempAdjustedDo2Reference = baseTarget * vo2Fraction;
    const tempAdjustedReferenceFlow = requiredFlow * vo2Fraction;

    return {
      bsa,
      hb,
      sao2,
      pao2,
      flow,
      temperatureC,
      vo2Fraction,
      currentCI,
      cao2,
      requiredFlow,
      tempAdjustedDo2Reference,
      tempAdjustedReferenceFlow,
      currentDO2i,
      baseTarget,
      normothermicMin,
      normothermicMax,
      recommendedMin: normothermicMin,
      recommendedMax: normothermicMax
    };
  }

function updateBSA() {
  const heightInput = el('h_cm');
  const weightInput = el('w_kg');
  const methodInput = el('bsa-method');
  const bsaOutput = el('bsa');
  if (!heightInput || !weightInput || !methodInput || !bsaOutput) return;

  const autoFields = ['h_cm', 'w_kg', 'bsa-method'];
  if (bsaManualOverride && !autoFields.includes(lastChangedId)) {
    setText('bsa-hint', bsaOutput.value ? 'manual' : 'auto-calc');
    return;
  }

  if (autoFields.includes(lastChangedId)) {
    bsaManualOverride = false;
  }

  const h = parseFloat(heightInput.value) || 0;
  const w = parseFloat(weightInput.value) || 0;
  const method = methodInput.value;
  const v = computeBSA(h, w, method);
  const out = v ? v.toFixed(2) : '';
  autoBsaExact = v || null;
  bsaOutput.value = out;
  setText('bsa-hint', out ? 'calculated' : 'auto-calc');
}

function calcRequiredFlowLmin(target, bsa, cao2) {
  if (!target || !bsa || !cao2) return 0;
  // DO2i = (Flow / BSA) * CaO2 * 10  →  Flow = DO2i * BSA / (CaO2 * 10)
  return (target * bsa) / (cao2 * 10);
}

function updateTargetDisplay() {
  ['target-260', 'target-280', 'target-300', 'target-360', 'target-custom-pill'].forEach(id => {
    const btn = el(id);
    if (!btn) return;
    const active =
      (id === 'target-260' && targetDO2i === 260 && targetMode === 'preset') ||
      (id === 'target-280' && targetDO2i === 280 && targetMode === 'preset') ||
      (id === 'target-300' && targetDO2i === 300 && targetMode === 'preset') ||
      (id === 'target-360' && targetDO2i === 360 && targetMode === 'preset') ||
      (id === 'target-custom-pill' && targetMode === 'custom');
    btn.className = 'px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors ' + (active
      ? 'bg-accent-500/10 border-accent-500 text-accent-600 dark:text-accent-400 shadow-sm'
      : 'bg-white dark:bg-primary-800 border-slate-200 dark:border-primary-700 text-slate-600 dark:text-slate-300 hover:border-accent-500/50');
  });
}

function formatGdpTemperature(temperatureC) {
  const safeTemperature = Number.isFinite(temperatureC) ? clamp(temperatureC, 20, 37) : GDP_DEFAULT_TEMPERATURE_C;
  return `${safeTemperature.toFixed(1)}°C`;
}

function updateGdpTemperatureDisplay(temperatureC, vo2Fraction) {
  const safeTemperature = Number.isFinite(temperatureC) ? clamp(temperatureC, 20, 37) : GDP_DEFAULT_TEMPERATURE_C;
  const slider = el('gdp-temp-slider');
  const input = el('gdp-temp-c');
  const fraction = Number.isFinite(vo2Fraction) ? vo2Fraction : calculateGdpVo2Fraction(safeTemperature);
  const temperatureLabel = formatGdpTemperature(safeTemperature);

  if (slider && document.activeElement !== slider) slider.value = String(safeTemperature);
  if (input && document.activeElement !== input) input.value = safeTemperature.toFixed(1);
  setText('gdp-temp-display', temperatureLabel);
  showInputWarning('gdp-temp-range-warning', safeTemperature < GDP_Q10_EVIDENCE_MIN_C
    ? 'Below 25°C, the Q10 estimate goes beyond the cited adult CPB data (25–37°C). The result is still shown; do not use it alone to set flow.'
    : '');
  setText('gdp-vo2-fraction', `${Math.round(fraction * 100)}%`);
  setText('corrected-flow-label', `Q10 reference flow (${temperatureLabel})`);
  setText('corrected-row-label', `${temperatureLabel} Q10 reference`);

  document.querySelectorAll('[data-gdp-temp-preset]').forEach((button) => {
    const preset = Number(button.dataset.gdpTempPreset);
    const active = Math.abs(preset - safeTemperature) < 0.05;
    button.className = 'gdp-temp-preset min-h-9 px-2.5 py-1.5 text-[11px] font-semibold rounded-full border transition-colors ' + (active
      ? 'bg-accent-500/10 border-accent-500 text-accent-600 dark:text-accent-400 shadow-sm'
      : 'bg-white dark:bg-primary-800 border-slate-200 dark:border-primary-700 text-slate-600 dark:text-slate-300 hover:border-accent-500/50');
  });
}

function updateGDP() {
  if (!hasGdpCalculatorDom()) return;

  updateBSA();

  const inputs = getGdpInputs();
  const results = computeGdpResults(inputs);

  // Out-of-range warnings never block the calculation; they only flag likely typos or unit mistakes.
  showInputWarning('h_cm-range-warning', getPlausibleRangeWarning('heightCm', parseFloat(el('h_cm').value)));
  showInputWarning('w_kg-range-warning', getPlausibleRangeWarning('weightKg', parseFloat(el('w_kg').value)));
  showInputWarning('hb-range-warning', getPlausibleRangeWarning('hemoglobinGdl', results.hb));
  // calcCaO2 clamps SaO2 to 0–100%, so say so instead of silently using 100%.
  showInputWarning('sao2-range-warning', results.sao2 > 100 ? 'SaO₂ above 100% is calculated as 100%.' : '');

  const warningEl = el('gdp-warning');
  const requiredFieldChecks = [
    ['BSA', inputs.bsaVal, results.bsa, el('bsa')],
    ['Hemoglobin', inputs.hbVal, results.hb, el('hb')],
    ['SaO₂', inputs.sao2Val, results.sao2, el('sao2')],
    ['PaO₂', inputs.pao2Val, results.pao2, el('pao2')]
  ];
  const isBlankInput = (rawValue) => String(rawValue ?? '').trim() === '';
  const requiredMissing = requiredFieldChecks
    .filter(([, rawValue, , input]) => isBlankInput(rawValue) && !input?.validity?.badInput)
    .map(([label]) => label);
  const invalidNumberFields = requiredFieldChecks
    .filter(([, rawValue, parsedValue, input]) => input?.validity?.badInput ||
      (!isBlankInput(rawValue) && !Number.isFinite(parsedValue)))
    .map(([label]) => label);
  // A typed 0 (or negative) is not blank, so name it explicitly instead of leaving the missing list empty.
  const nonPositiveFields = requiredFieldChecks
    .filter(([, rawValue, parsedValue, input]) => !input?.validity?.badInput &&
      !isBlankInput(rawValue) && Number.isFinite(parsedValue) && !(parsedValue > 0))
    .map(([label]) => label);
  if (!targetDO2i) requiredMissing.push('Target DO₂i');
  const requiredMessages = [];
  if (requiredMissing.length) requiredMessages.push(`Enter required fields: ${requiredMissing.join(', ')}.`);
  if (nonPositiveFields.length) requiredMessages.push(`${nonPositiveFields.join(', ')} must be greater than 0.`);
  if (invalidNumberFields.length) requiredMessages.push(`${invalidNumberFields.join(', ')} must be finite numbers.`);
  if (!requiredMessages.length && (!Number.isFinite(results.cao2) || !Number.isFinite(results.requiredFlow))) {
    requiredMessages.push('Inputs are too large to calculate a finite result. Check the entered values.');
  }
  // Blank current flow is optional. A supplied invalid flow must not be shown as
  // a negative/non-finite DO2i, while valid target-flow planning remains usable.
  const flowInput = el('flow');
  const flowHasInput = !isBlankInput(inputs.flowVal) || flowInput?.validity?.badInput;
  const hasValidFlowInput = flowHasInput && !flowInput?.validity?.badInput &&
    Number.isFinite(results.flow) && results.flow > 0;
  const hasValidCurrentFlow = hasValidFlowInput && Number.isFinite(results.currentDO2i);
  const flowValidationMessage = flowHasInput && !hasValidFlowInput
    ? 'Current flow must be a finite number greater than 0.'
    : hasValidFlowInput && !hasValidCurrentFlow
      ? 'Current flow and oxygen-content inputs must produce a finite DO₂i. Check the entered values.' : '';

  const statusText = el('gdp-status-text');
  const statusDetail = el('gdp-status-detail');
  setText('gdp-selected-target', targetDO2i ? `${Math.round(targetDO2i)} <span class="text-xs font-medium text-slate-300">mL/min/m²</span>` : '—');
  setText('gdp-target-difference', '—');
  setText('gdp-target-band', targetDO2i ? `${results.normothermicMin}–${results.normothermicMax} mL/min/m² (selected target ±10%)` : 'Select a target to display the ±10% band.');
  const cao2Hidden = el('cao2');
  if (cao2Hidden) cao2Hidden.value = results.cao2 ? results.cao2.toFixed(2) : '';

  if (requiredMessages.length || !results.bsa || !results.hb || !results.sao2 || !results.pao2 || !targetDO2i) {
    if (warningEl) {
      warningEl.textContent = requiredMessages.join(' ') || 'Enter required fields.';
      warningEl.classList.remove('hidden');
    }
    setText('cao2-result', '—');
    setText('required-flow', '—');
    setText('temp-reference-flow', '—');
    setText('normothermia-flow', '—');
    setText('normothermia-do2-floor', targetDO2i ? `${Math.round(targetDO2i)} mL/min/m²` : '—');
    setText('corrected-flow-table', '—');
    setText('corrected-do2-floor', results.tempAdjustedDo2Reference ? `${Math.round(results.tempAdjustedDo2Reference)} mL/min/m²` : '—');
    setText('current-do2i', '—');
    const adequacyBar = el('gdp-adequacy-bar');
    if (adequacyBar) {
      adequacyBar.style.width = '0%';
      adequacyBar.className = 'h-full w-0 rounded-full bg-slate-400 transition-all duration-500 ease-out';
    }
    updateGdpTemperatureDisplay(results.temperatureC, results.vo2Fraction);
    if (statusText) statusText.textContent = 'No data';
    if (statusDetail) statusDetail.textContent = 'Enter required fields to calculate flow and DO₂i.';
    return;
  }

  if (warningEl) {
    warningEl.textContent = flowValidationMessage;
    if (flowValidationMessage) warningEl.classList.remove('hidden');
    else warningEl.classList.add('hidden');
  }

  updateGdpTemperatureDisplay(results.temperatureC, results.vo2Fraction);
  setText('cao2-result', results.cao2 ? `${results.cao2.toFixed(2)} <span class="text-xs font-medium text-slate-300">mL O₂/dL</span>` : '—');
  setText('required-flow', results.requiredFlow ? `${results.requiredFlow.toFixed(2)} <span class="text-xs font-medium text-slate-300">L/min</span>` : '—');
  setText('temp-reference-flow', results.tempAdjustedReferenceFlow ? `${results.tempAdjustedReferenceFlow.toFixed(2)} <span class="text-xs font-medium text-emerald-100/90">L/min</span>` : '—');
  setText('normothermia-flow', results.requiredFlow ? `${results.requiredFlow.toFixed(2)} L/min` : '—');
  setText('normothermia-do2-floor', results.baseTarget ? `${Math.round(results.baseTarget)} mL/min/m²` : '—');
  setText('corrected-flow-table', results.tempAdjustedReferenceFlow ? `${results.tempAdjustedReferenceFlow.toFixed(2)} L/min` : '—');
  setText('corrected-do2-floor', results.tempAdjustedDo2Reference ? `${Math.round(results.tempAdjustedDo2Reference)} mL/min/m²` : '—');
  setText('current-do2i', hasValidCurrentFlow && results.currentDO2i > 0 ? `${Math.round(results.currentDO2i)} <span class="text-xs font-medium text-slate-300">mL/min/m²</span>` : '—');

  let statusLabel = 'No data';
  let detail = 'Enter current pump flow to evaluate DO₂i.';
  let adequacyWidth = '0%';
  let adequacyColor = 'bg-slate-400';

  const lowerTarget = results.recommendedMin;
  const upperTarget = results.recommendedMax;

  if (hasValidCurrentFlow && results.currentDO2i > 0) {
    // Compare the displayed integers so the difference agrees with the visible values.
    const displayedDifference = Math.round(results.currentDO2i) - Math.round(results.baseTarget);
    const comparisonLabel = displayedDifference < 0 ? 'Below selected target'
      : displayedDifference > 0 ? 'Above selected target' : 'At selected target (rounded)';
    setText('gdp-target-difference', `${displayedDifference > 0 ? '+' : ''}${displayedDifference} <span class="text-xs font-medium text-slate-300">mL/min/m²</span>`);
    const adequacyDenominator = upperTarget > 0 ? upperTarget * 1.1 : targetDO2i || 1;
    adequacyWidth = `${clamp((results.currentDO2i / adequacyDenominator) * 100, 0, 100)}%`;

    // The headline is the comparison with the selected target; the ±10% band is secondary context.
    // Otherwise a value below target (e.g. 266 vs 280) would read "Within target band" first.
    statusLabel = comparisonLabel;
    let bandPosition = 'Within display band';
    if (results.currentDO2i < lowerTarget) {
      bandPosition = 'Below display band';
      adequacyColor = 'bg-gradient-to-r from-amber-500 to-red-500';
    } else if (results.currentDO2i > upperTarget) {
      bandPosition = 'Above display band';
      adequacyColor = 'bg-gradient-to-r from-sky-500 to-blue-500';
    } else if (displayedDifference < 0) {
      adequacyColor = 'bg-gradient-to-r from-amber-400 to-amber-500';
    } else {
      adequacyColor = 'bg-gradient-to-r from-emerald-500 to-emerald-400';
    }
    detail = `${bandPosition}: ${lowerTarget}–${upperTarget} mL/min/m² (selected target ±10%).`;
  }

  const adequacyBar = el('gdp-adequacy-bar');
  if (adequacyBar) {
    adequacyBar.style.width = adequacyWidth;
    adequacyBar.className = `h-full rounded-full transition-all duration-500 ease-out ${adequacyColor}`;
  }
  if (statusText) statusText.textContent = statusLabel;
  if (statusDetail) statusDetail.textContent = detail;
}

const GDP_SITE_DEFAULT_TARGET_DO2I = 280;
const GDP_TARGET_PRESETS = [260, 280, 300, 360];

// Target DO2i to start from: the saved institution default, otherwise the site default (280).
function applyGdpTargetDefault() {
  const savedTarget = getInstitutionDefault('targetDo2i');
  const target = savedTarget !== undefined ? savedTarget : GDP_SITE_DEFAULT_TARGET_DO2I;
  const customInput = el('target-custom');
  targetDO2i = target;
  if (GDP_TARGET_PRESETS.includes(target)) {
    targetMode = 'preset';
    if (customInput) customInput.value = '';
  } else {
    targetMode = 'custom';
    if (customInput) customInput.value = String(target);
  }
}

function applyGdpInstitutionDefaults() {
  applyGdpTargetDefault();
  const savedMethod = getInstitutionDefault('gdpBsaMethod');
  const methodSelect = el('bsa-method');
  if (methodSelect && savedMethod !== undefined) methodSelect.value = savedMethod;
}

function applyGdpSiteDefaults() {
  targetDO2i = GDP_SITE_DEFAULT_TARGET_DO2I;
  targetMode = 'preset';
  const customInput = el('target-custom');
  if (customInput) customInput.value = '';
  const methodSelect = el('bsa-method');
  if (methodSelect && methodSelect.options) {
    const siteOption = Array.from(methodSelect.options).find(option => option.defaultSelected) || methodSelect.options[0];
    if (siteOption) methodSelect.value = siteOption.value;
  }
}

function getGdpInstitutionDefaultsConfig() {
  return {
    containerId: 'gdp-institution-defaults',
    keys: ['targetDo2i', 'gdpBsaMethod'],
    readCurrentValues: () => {
      const result = { values: {}, invalidLabels: [] };
      // A blank or non-positive custom target is 0 here and fails range validation,
      // so Save is refused instead of silently keeping an older saved target.
      collectInstitutionDefaultInput(result, 'targetDo2i', targetDO2i);
      collectInstitutionDefaultInput(result, 'gdpBsaMethod', el('bsa-method')?.value);
      return result;
    },
    applySiteDefaults: applyGdpSiteDefaults,
    onChange: () => {
      lastChangedId = 'bsa-method';
      updateTargetDisplay();
      updateGDP();
    }
  };
}

function resetGDP() {
  ['h_cm', 'w_kg', 'bsa', 'flow', 'hb', 'pao2'].forEach(id => {
    const n = el(id);
    if (n) n.value = '';
  });
  const sao2El = el('sao2');
  if (sao2El) sao2El.value = '100';
  // Reset returns to the user's saved target DO2i when one exists, otherwise to the site default.
  applyGdpTargetDefault();
  bsaManualOverride = false;
  autoBsaExact = null;
  const cao2El = el('cao2');
  if (cao2El) cao2El.value = '';
  const tempInput = el('gdp-temp-c');
  const tempSlider = el('gdp-temp-slider');
  if (tempInput) tempInput.value = String(GDP_DEFAULT_TEMPERATURE_C);
  if (tempSlider) tempSlider.value = String(GDP_DEFAULT_TEMPERATURE_C);
  updateTargetDisplay();
  updateGDP();
}

// -----------------------------
// Predicted Hct Interaction
// -----------------------------
// Fluid balance already given/removed since CPB start, taken from the pump I/O record.
// Returns NaN for negative or unreadable entries so they are never calculated as 0.
function getOnPumpNetIoChange() {
  const [added, removed] = ['onpump_added_since_cpb', 'onpump_removed_since_cpb'].map(readHctNumericInputValue);
  if (!(added >= 0) || !(removed >= 0)) return NaN;
  return added - removed;
}

function readOptionalNumericInputValue(id) {
  const node = el(id);
  if (!node) return undefined;
  // Native number inputs expose incomplete exponents/signs as value='' with
  // badInput=true. They must not become an optional zero or EBV fallback.
  if (node.validity?.badInput) return NaN;
  const rawValue = String(node.value ?? '').trim();
  if (rawValue === '') return undefined;
  const parsedValue = Number(rawValue);
  return Number.isFinite(parsedValue) ? parsedValue : NaN;
}


function readHctNumericInputValue(id) {
  const value = readOptionalNumericInputValue(id);
  return value === undefined ? 0 : value;
}

function clearTargetHctOutputs(message = 'Enter a target Hct to compare adjustment scenarios.') {
  const messageEl = el('target-hct-message');
  const cardsEl = el('target-hct-cards');
  const dilutionCardEl = el('target-dilution-card');
  if (messageEl) messageEl.textContent = message;
  if (cardsEl) cardsEl.classList.add('hidden');
  if (dilutionCardEl) {
    dilutionCardEl.classList.add('hidden');
    dilutionCardEl.innerHTML = '';
  }
  ['target_rbc_only', 'target_rbc_neutral', 'target_hfuf_only'].forEach((id) => {
    const node = el(id);
    const secondaryNode = el(`${id}_secondary`);
    if (node) node.innerHTML = '';
    if (secondaryNode) {
      secondaryNode.innerHTML = '';
      secondaryNode.textContent = '';
    }
  });
}

function clearPredictedHctPrimaryOutputs(message = '') {
  setText('ebv', '—');
  setText('total_vol', '—');
  setText('pred_hct', '—');
  if (message) clearTargetHctOutputs(message);
}

function formatFiniteMl(value) {
  return Number.isFinite(value) ? value.toFixed(0) : '—';
}

function formatFiniteHct(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)}%` : '—';
}

function getHctResultStatus(isOnPumpMode, validationMessage) {
  if (!validationMessage) return { label: 'Estimated result', message: '' };
  const requiredInputs = isOnPumpMode
    ? [['wt_hct', 'Weight'], ['current_hct', 'Current Hct'], ['prime', 'Prime volume'], ['onpump_rbc_unit_vol', 'RBC unit volume'], ['onpump_rbc_hct', 'RBC product Hct']]
    : [['wt_hct', 'Weight'], ['pre_hct', 'Pre-CPB Hct'], ['prime', 'Prime volume']];
  if (!isOnPumpMode && num('rbc_units') > 0) {
    requiredInputs.push(['rbc_unit_vol', 'RBC unit volume'], ['rbc_hct', 'RBC product Hct']);
  }
  const missingInputs = requiredInputs.filter(([id]) => {
    const input = el(id);
    return input && !String(input.value ?? '').trim() && !input.validity?.badInput;
  }).map(([, label]) => label);
  if (missingInputs.length) return { label: 'Input required', message: `Enter required fields: ${missingInputs.join(', ')}.` };
  const hasInvalidRbcPrime = isOnPumpMode && getEffectivePrePrimeVolumeString() === 'NaN';
  return { label: 'Check inputs', message: hasInvalidRbcPrime ? 'Check RBC units and volume per unit in the shared setup.' : validationMessage };
}

function updateHctRangeWarnings() {
  // Out-of-range warnings never block the calculation; they only flag likely typos or unit mistakes.
  showInputWarning('wt_hct-range-warning', getPlausibleRangeWarning('weightKg', readOptionalNumericInputValue('wt_hct')));
  showInputWarning('pre_hct-range-warning', getPlausibleRangeWarning('hematocritPercent', readOptionalNumericInputValue('pre_hct')));
  showInputWarning('current_hct-range-warning', getPlausibleRangeWarning('hematocritPercent', readOptionalNumericInputValue('current_hct')));
  showInputWarning('onpump_balance-warning', Number.isNaN(getOnPumpNetIoChange()) ? 'Enter Added and Removed as amounts of 0 mL or more.' : '');
}

function getEffectivePrePrimeVolumeString() {
  const primeEl = el('prime');
  if (!primeEl) return '';
  const rawPrimeText = String(primeEl.value ?? '').trim();
  if (rawPrimeText === '') return '';
  const primeVal = readOptionalNumericInputValue('prime');
  if (!Number.isFinite(primeVal) || primeVal < 0) return primeEl.value;
  const rbcUnits = readHctNumericInputValue('rbc_units');
  if (rbcUnits === 0) return String(primeVal);
  const rbcUnitVol = readHctNumericInputValue('rbc_unit_vol');
  // Unreadable or negative RBC prime entries must not be dropped from the shared On-pump baseline.
  if (!(rbcUnits > 0) || !(rbcUnitVol > 0)) return 'NaN';
  const rbcVol = rbcUnits * rbcUnitVol;
  const replaceCrystalloid = Boolean(el('rbc_replace_prime')?.checked);
  return String(replaceCrystalloid ? Math.max(primeVal, rbcVol) : primeVal + rbcVol);
}

// On-pump takes patient and prime values straight from the shared setup. Only the RBC product
// assumptions have their own On-pump fields; they follow Pre-CPB until the user edits them.
const ONPUMP_SYNCED_FIELDS = ['onpump_rbc_unit_vol', 'onpump_rbc_hct'];
// A change to either of these means a different patient, so earlier direct edits no longer apply.
const PRE_PATIENT_IDENTITY_FIELDS = ['pttype', 'wt_hct'];

function releaseOnPumpOverrides() {
  let released = false;
  ONPUMP_SYNCED_FIELDS.forEach((id) => {
    const input = el(id);
    if (input?.dataset?.manualOverride !== 'true') return;
    delete input.dataset.manualOverride;
    released = true;
  });
  return released;
}

// Clearing a directly edited field hands it back to the Pre-CPB value.
function restoreOnPumpSyncIfCleared(input) {
  if (!input || !ONPUMP_SYNCED_FIELDS.includes(input.id)) return false;
  if (input.validity?.badInput || String(input.value ?? '').trim() !== '') return false;
  delete input.dataset.manualOverride;
  syncPreBaselineToOnPump();
  return true;
}

function syncPreBaselineToOnPump(changedPreId = null) {
  if (PRE_PATIENT_IDENTITY_FIELDS.includes(changedPreId) && releaseOnPumpOverrides()) changedPreId = null;
  const fieldPairs = [
    ['rbc_unit_vol', 'onpump_rbc_unit_vol'],
    ['rbc_hct', 'onpump_rbc_hct']
  ];
  const copyField = (preId, onPumpId, { onlyIfEmpty = false } = {}) => {
    const preEl = el(preId);
    const onPumpEl = el(onPumpId);
    if (!preEl || !onPumpEl || onPumpEl.dataset?.manualOverride === 'true') return;
    if (onlyIfEmpty && String(onPumpEl.value ?? '').trim() !== '') return;
    onPumpEl.value = preEl.value;
  };
  if (changedPreId) {
    fieldPairs.forEach(([preId, onPumpId]) => {
      if (preId === changedPreId) copyField(preId, onPumpId);
      else if (changedPreId === 'wt_hct' || changedPreId === 'pre_hct') copyField(preId, onPumpId, { onlyIfEmpty: true });
    });
    return;
  }
  fieldPairs.forEach(([preId, onPumpId]) => copyField(preId, onPumpId));
}

const RESERVOIR_MAX_SCALE_ML = 4500;
const RESERVOIR_LOW_LEVEL_ML = 200;
// Illustrative drawing only. Scales follow common hardshell capacities (about 1,000 mL neonatal/infant,
// 4,500 mL adult, e.g. Affinity Fusion). Low bands sit at or above typical manufacturer minimums and are not safety limits.
const RESERVOIR_PEDIATRIC_MAX_WEIGHT_KG = 15;
const RESERVOIR_PROFILES = {
  adult: { name: 'adult', maxScaleMl: RESERVOIR_MAX_SCALE_ML, lowLevelMl: RESERVOIR_LOW_LEVEL_ML, funnelLevelMl: 500, majorTicksMl: [4500, 4000, 3000, 2000, 1000], minorTicksMl: [3500, 2500, 1500], inputStep: 50, placeholder: 'e.g., 1000' },
  pediatric: { name: 'neonatal–pediatric', maxScaleMl: 1000, lowLevelMl: 50, funnelLevelMl: 125, majorTicksMl: [1000, 750, 500, 250], minorTicksMl: [875, 625, 375], inputStep: 10, placeholder: 'e.g., 200' }
};

// Missing or implausible weight keeps the adult drawing.
function getReservoirProfile(weightKg) {
  return Number.isFinite(weightKg) && weightKg > 0 && weightKg <= RESERVOIR_PEDIATRIC_MAX_WEIGHT_KG
    ? RESERVOIR_PROFILES.pediatric
    : RESERVOIR_PROFILES.adult;
}

// Ticks on the straight wall move with the scale; the funnel and low-level ticks keep fixed positions.
function buildReservoirUpperTicks(profile) {
  const y = (volumeMl) => Number(reservoirVolumeToY(volumeMl, profile.maxScaleMl).toFixed(1));
  const line = (volumeMl, endX) => `<line x1="42" y1="${y(volumeMl)}" x2="${endX}" y2="${y(volumeMl)}" stroke="#64748b" stroke-width="1" />`;
  const label = (volumeMl) => `<text x="38" y="${Number((y(volumeMl) + 3).toFixed(1))}" text-anchor="end" class="hsvr-tick-text">${volumeMl}</text>`;
  return [
    ...profile.majorTicksMl.map(volumeMl => line(volumeMl, 52) + label(volumeMl)),
    ...profile.minorTicksMl.map(volumeMl => line(volumeMl, 50))
  ].join('');
}

function applyReservoirProfile(profile) {
  const { maxScaleMl, lowLevelMl, funnelLevelMl } = profile;
  const upperTicks = el('hsvr-upper-ticks');
  if (upperTicks) upperTicks.innerHTML = buildReservoirUpperTicks(profile);
  setText('hsvr-tick-funnel', String(funnelLevelMl));
  setText('hsvr-tick-low', String(lowLevelMl));
  const basis = profile === RESERVOIR_PROFILES.pediatric ? ` (weight ≤ ${RESERVOIR_PEDIATRIC_MAX_WEIGHT_KG} kg)` : '';
  setText('hsvr-caption', `Illustrative ${maxScaleMl.toLocaleString()} mL ${profile.name} scale${basis} · Low band ≤ ${lowLevelMl} mL`);
  const levelInput = el('onpump_reservoir_level');
  if (levelInput) {
    levelInput.placeholder = profile.placeholder;
    levelInput.step = String(profile.inputStep);
  }
}

// Each scale maps its low, funnel and full volumes onto the same three heights of the drawing.
function reservoirVolumeToY(volumeMl, maxScaleMl = RESERVOIR_MAX_SCALE_ML) {
  const { lowLevelMl, funnelLevelMl } = maxScaleMl === RESERVOIR_PROFILES.pediatric.maxScaleMl
    ? RESERVOIR_PROFILES.pediatric
    : RESERVOIR_PROFILES.adult;
  const v = Math.max(0, Math.min(maxScaleMl, Number(volumeMl) || 0));
  if (v <= lowLevelMl) return 282 - (v / lowLevelMl) * 24;
  if (v <= funnelLevelMl) return 258 - ((v - lowLevelMl) / (funnelLevelMl - lowLevelMl)) * 26;
  return 232 - ((v - funnelLevelMl) / (maxScaleMl - funnelLevelMl)) * 182;
}

function hctToBloodPalette(hctPercent) {
  const h = Number.isFinite(hctPercent) && hctPercent > 0 ? Math.max(15, Math.min(42, hctPercent)) : 28;
  const t = (h - 15) / (42 - 15);
  const lerp = (a, b) => Math.round(a + (b - a) * t);
  const top = `rgb(${lerp(236, 112)}, ${lerp(104, 8)}, ${lerp(98, 20)})`;
  const mid = `rgb(${lerp(216, 82)}, ${lerp(66, 4)}, ${lerp(68, 14)})`;
  const bottom = `rgb(${lerp(176, 48)}, ${lerp(38, 2)}, ${lerp(46, 8)})`;
  const meniscus = `rgb(${lerp(248, 142)}, ${lerp(148, 24)}, ${lerp(136, 36)})`;
  return { top, mid, bottom, meniscus, dot: mid };
}

function computeReservoirLevelPreview({ currentLevelMl, addedCrystalloid = 0, totalRbcProductVolume = 0, autoHfRemoved = 0, additionalUfRemoved = 0, currentHct = null, predictedHct = null, maxCapacityMl = RESERVOIR_MAX_SCALE_ML, lowLevelMl = RESERVOIR_LOW_LEVEL_ML }) {
  if (currentLevelMl === null || currentLevelMl === undefined) {
    return { state: 'empty', currentLevelMl: null, predictedLevelMl: null, displayLevelMl: null, netDeltaMl: 0, rbcNetVolumeMl: 0, temporaryRbcSpikeMl: 0, message: '' };
  }
  if (!Number.isFinite(currentLevelMl) || currentLevelMl < 0) {
    return { state: 'invalid', currentLevelMl, predictedLevelMl: null, displayLevelMl: null, netDeltaMl: 0, rbcNetVolumeMl: 0, temporaryRbcSpikeMl: 0, message: 'Enter a current reservoir level of 0 mL or greater.' };
  }
  if (!Number.isFinite(addedCrystalloid) || addedCrystalloid < 0
    || !Number.isFinite(totalRbcProductVolume) || totalRbcProductVolume < 0
    || !Number.isFinite(autoHfRemoved) || autoHfRemoved < 0
    || !Number.isFinite(additionalUfRemoved) || additionalUfRemoved < 0) {
    return { state: 'invalid', currentLevelMl, predictedLevelMl: null, displayLevelMl: null, netDeltaMl: 0, rbcNetVolumeMl: 0, temporaryRbcSpikeMl: 0, message: 'Check planned fluid, RBC, and HF/UF volume inputs.' };
  }
  const safeFluid = addedCrystalloid;
  const safeRbc = totalRbcProductVolume;
  const safeAutoHf = autoHfRemoved;
  const safeAdditionalUf = additionalUfRemoved;
  const rbcNetVolumeMl = safeRbc - safeAutoHf;
  const netDeltaMl = safeFluid + rbcNetVolumeMl - safeAdditionalUf;
  const predictedLevelMl = currentLevelMl + netDeltaMl;
  const displayLevelMl = Math.max(0, predictedLevelMl);
  let state = 'normal';
  let message = '';
  if (predictedLevelMl <= 0) {
    state = 'depleted';
    message = 'Insufficient reservoir volume — planned removal exceeds the current level.';
  } else if (predictedLevelMl > maxCapacityMl) {
    state = 'over_capacity';
    message = `Estimated level (${Math.round(predictedLevelMl).toLocaleString()} mL) exceeds the ${maxCapacityMl.toLocaleString()} mL visual scale.`;
  } else if (predictedLevelMl <= lowLevelMl) {
    state = 'low';
    message = `Low-level caution zone (≤ ${lowLevelMl} mL) — check your reservoir's minimum operating level.`;
  }
  return {
    state,
    currentLevelMl,
    predictedLevelMl,
    displayLevelMl,
    netDeltaMl,
    addedCrystalloid: safeFluid,
    totalRbcProductVolume: safeRbc,
    autoHfRemoved: safeAutoHf,
    additionalUfRemoved: safeAdditionalUf,
    rbcNetVolumeMl,
    temporaryRbcSpikeMl: safeAutoHf > 0 ? safeRbc : 0,
    currentPalette: hctToBloodPalette(currentHct),
    predictedPalette: hctToBloodPalette(predictedHct ?? currentHct),
    currentY: reservoirVolumeToY(currentLevelMl, maxCapacityMl),
    predictedY: reservoirVolumeToY(displayLevelMl, maxCapacityMl),
    message
  };
}

function sloshReservoir(fluidGroup, drawn) {
  const slosh = el('hsvr-slosh');
  if (!slosh?.classList || !fluidGroup?.dataset || fluidGroup.dataset.drawn === drawn) return;
  fluidGroup.dataset.drawn = drawn;
  slosh.classList.remove('is-sloshing');
  slosh.getBoundingClientRect?.(); // force a reflow so the animation restarts
  slosh.classList.add('is-sloshing');
}

function updateReservoirPreview(onPumpResult, { currentHct, addedCrystalloid, rbcUnits = 0, rbcUnitVol = 300, additionalUfRemoved, matchRbcWithHf }) {
  const svg = el('hsvr-svg');
  if (!svg) return;
  const profile = getReservoirProfile(readOptionalNumericInputValue('wt_hct'));
  applyReservoirProfile(profile);
  const levelInput = el('onpump_reservoir_level');
  const rawLevel = levelInput && levelInput.validity?.badInput ? NaN : readOptionalNumericInputValue('onpump_reservoir_level');
  // Calculate planned RBC product volume independently from validated volume inputs so missing/invalid
  // unrelated Hct inputs (e.g., blank current Hct) never drop a valid RBC addition to 0 mL.
  let totalRbcProductVolume = 0;
  if (!Number.isFinite(rbcUnits) || rbcUnits < 0) {
    totalRbcProductVolume = NaN;
  } else if (rbcUnits > 0) {
    totalRbcProductVolume = (Number.isFinite(rbcUnitVol) && rbcUnitVol > 0) ? (rbcUnits * rbcUnitVol) : NaN;
  }
  const autoHfRemoved = Number.isFinite(totalRbcProductVolume)
    ? (matchRbcWithHf ? totalRbcProductVolume : 0)
    : NaN;
  const preview = computeReservoirLevelPreview({
    currentLevelMl: rawLevel,
    addedCrystalloid,
    totalRbcProductVolume,
    autoHfRemoved,
    additionalUfRemoved,
    currentHct: Number.isFinite(currentHct) && currentHct > 0 ? currentHct : null,
    predictedHct: onPumpResult.predictedHct,
    maxCapacityMl: profile.maxScaleMl,
    lowLevelMl: profile.lowLevelMl
  });

  svg.setAttribute('data-state', preview.state);
  const fluidGroup = el('hsvr-fluid-group');
  const currentMarker = el('hsvr-current-marker');
  const stopTop = el('hsvr-blood-stop-top');
  const stopMid = el('hsvr-blood-stop-mid');
  const stopBottom = el('hsvr-blood-stop-bottom');
  const meniscus = el('hsvr-meniscus');
  const readoutMain = el('hsvr-readout-main');
  const readoutSub = el('hsvr-readout-sub');
  const badge = el('reservoir_status_badge');
  const alertEl = el('reservoir_alert_message');
  const waterfall = el('reservoir_waterfall');
  const spikeNote = el('reservoir_spike_note');

  if (preview.state === 'empty' || preview.state === 'invalid') {
    const isLevelInvalid = preview.state === 'invalid' && (!Number.isFinite(rawLevel) || rawLevel < 0);
    if (fluidGroup && fluidGroup.style) { fluidGroup.style.transform = 'translateY(282px)'; fluidGroup.style.opacity = '0'; }
    if (fluidGroup?.dataset) delete fluidGroup.dataset.drawn;
    if (currentMarker && currentMarker.style) { currentMarker.style.transform = 'translateY(282px)'; currentMarker.style.opacity = '0'; }
    if (readoutMain) readoutMain.textContent = preview.state === 'invalid' ? (isLevelInvalid ? 'Check level' : 'Check volumes') : 'Enter level';
    if (readoutSub) readoutSub.textContent = preview.state === 'invalid' ? (isLevelInvalid ? 'Must be ≥ 0 mL' : 'Invalid fluid/RBC/UF') : 'Optional preview';
    if (badge && badge.classList) badge.classList.add('hidden');
    if (waterfall && waterfall.classList) waterfall.classList.add('hidden');
    if (spikeNote && spikeNote.classList) spikeNote.classList.add('hidden');
    if (alertEl) {
      alertEl.textContent = preview.message;
      if (alertEl.classList) alertEl.classList.toggle('hidden', !preview.message);
      alertEl.className = `${preview.message ? '' : 'hidden '}rounded-lg px-3 py-2 text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:border-amber-800`;
    }
    return;
  }

  if (stopTop) stopTop.setAttribute('stop-color', preview.predictedPalette.top);
  if (stopMid) stopMid.setAttribute('stop-color', preview.predictedPalette.mid);
  if (stopBottom) stopBottom.setAttribute('stop-color', preview.predictedPalette.bottom);
  if (meniscus) meniscus.setAttribute('fill', preview.predictedPalette.meniscus);
  if (fluidGroup && fluidGroup.style) {
    fluidGroup.style.transform = `translateY(${preview.predictedY.toFixed(1)}px)`;
    fluidGroup.style.opacity = preview.displayLevelMl > 0 ? '1' : '0';
  }
  sloshReservoir(fluidGroup, `${preview.predictedY.toFixed(1)}|${preview.predictedPalette.mid}`);
  if (currentMarker && currentMarker.style) {
    currentMarker.style.transform = `translateY(${preview.currentY.toFixed(1)}px)`;
    currentMarker.style.opacity = preview.currentLevelMl > 0 ? '1' : '0';
  }
  const signedDelta = `${preview.netDeltaMl > 0 ? '+' : preview.netDeltaMl < 0 ? '−' : '±'}${formatTargetVolume(Math.abs(preview.netDeltaMl))} mL`;
  if (readoutMain) readoutMain.textContent = preview.state === 'depleted' ? '0 mL (low)' : `${formatTargetVolume(preview.displayLevelMl)} mL`;
  if (readoutSub) readoutSub.textContent = `Now ${formatTargetVolume(preview.currentLevelMl)} · ${signedDelta}`;

  if (badge) {
    const badgeMap = {
      normal: { text: 'Within scale', cls: 'rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' },
      low: { text: 'Low-level zone', cls: 'rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
      depleted: { text: 'Insufficient level', cls: 'rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200' },
      over_capacity: { text: 'Over scale', cls: 'rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200' }
    };
    const meta = badgeMap[preview.state];
    badge.textContent = meta.text;
    badge.className = meta.cls;
  }
  if (alertEl) {
    const isDanger = preview.state === 'depleted' || preview.state === 'over_capacity';
    alertEl.textContent = preview.message;
    alertEl.className = `${preview.message ? '' : 'hidden '}rounded-lg px-3 py-2 text-xs font-semibold ${isDanger ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-900/30 dark:text-red-200 dark:border-red-800' : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:border-amber-800'}`;
  }
  if (waterfall && waterfall.classList) waterfall.classList.remove('hidden');
  const curDot = el('reservoir_current_dot');
  const predDot = el('reservoir_predicted_dot');
  if (curDot && curDot.style) curDot.style.backgroundColor = preview.currentPalette.dot;
  if (predDot && predDot.style) predDot.style.backgroundColor = preview.predictedPalette.dot;
  setText('reservoir_current_val', `${formatTargetVolume(preview.currentLevelMl)} mL`);

  const rowFluid = el('reservoir_row_fluid');
  if (rowFluid && rowFluid.classList) rowFluid.classList.toggle('hidden', !(preview.addedCrystalloid > 0));
  setText('reservoir_fluid_val', `+${formatTargetVolume(preview.addedCrystalloid)} mL`);

  const rowRbc = el('reservoir_row_rbc');
  if (rowRbc && rowRbc.classList) rowRbc.classList.toggle('hidden', !(preview.totalRbcProductVolume > 0));
  setText('reservoir_rbc_label', preview.autoHfRemoved > 0 ? 'RBC (matched with HF)' : 'RBC addition');
  setText('reservoir_rbc_val', preview.autoHfRemoved > 0
    ? `±0 mL (+${formatTargetVolume(preview.totalRbcProductVolume)} / −${formatTargetVolume(preview.autoHfRemoved)})`
    : `+${formatTargetVolume(preview.totalRbcProductVolume)} mL`);

  const rowUf = el('reservoir_row_uf');
  if (rowUf && rowUf.classList) rowUf.classList.toggle('hidden', !(preview.additionalUfRemoved > 0));
  setText('reservoir_uf_val', `−${formatTargetVolume(preview.additionalUfRemoved)} mL`);

  setText('reservoir_predicted_val', `${formatTargetVolume(preview.displayLevelMl)} mL`);
  setText('reservoir_delta_val', `(${signedDelta})`);
  if (spikeNote) {
    const hasSpike = preview.temporaryRbcSpikeMl > 0;
    spikeNote.textContent = hasSpike
      ? `Note: if RBC (+${formatTargetVolume(preview.temporaryRbcSpikeMl)} mL) is added before matching HF removal, reservoir level rises temporarily.`
      : '';
    if (spikeNote.classList) spikeNote.classList.toggle('hidden', !hasSpike);
  }
}

function updateHct() {
  updateHctRangeWarnings();
  const preModeEl = el('hct-pre-mode');
  const onPumpModeEl = el('hct-onpump-mode');
  const leftLabelEl = el('hct-left-label');
  const onPumpExtraResultsEl = el('onpump-extra-results');
  const primaryResultsEl = el('hct-primary-results');
  const rightLabelEl = el('hct-right-label');
  // Unified single-screen layout: Pre-CPB and On-pump stay visible together.
  if (preModeEl && preModeEl.classList) preModeEl.classList.remove('hidden');
  if (onPumpModeEl && onPumpModeEl.classList) onPumpModeEl.classList.remove('hidden');
  if (onPumpExtraResultsEl && onPumpExtraResultsEl.classList) onPumpExtraResultsEl.classList.remove('hidden');
  if (primaryResultsEl && primaryResultsEl.classList) primaryResultsEl.classList.remove('hidden');
  const modeHelpEl = el('hct-mode-help');

  // 1) Pre-CPB calculation and outputs
  const pttype = el('pttype')?.value;
  const replaceCrystalloidInPrime = Boolean(el('rbc_replace_prime')?.checked);
  const prePayload = {
    pttype,
    weight: readHctNumericInputValue('wt_hct'),
    pre: readHctNumericInputValue('pre_hct'),
    // Blank prime stays undefined so it is reported as a required field instead of being calculated as 0 mL.
    prime: readOptionalNumericInputValue('prime'),
    fluids: 0,
    removed: 0,
    rbcUnits: readHctNumericInputValue('rbc_units'),
    rbcUnitVol: readHctNumericInputValue('rbc_unit_vol'),
    rbcHct: readHctNumericInputValue('rbc_hct'),
    ebvCoefValue: readOptionalNumericInputValue('ebv_coef'),
    replaceCrystalloidInPrime
  };
  const preResult = computePredictedHct(prePayload);
  const preStatus = getHctResultStatus(false, preResult.validationMessage);
  const preStatusEl = el('hct-pre-result-status');
  if (preStatusEl) preStatusEl.textContent = preStatus.label;
  if (leftLabelEl) leftLabelEl.textContent = 'EBV';
  if (rightLabelEl) rightLabelEl.textContent = 'Total Vol';
  const primeSplitEl = el('hct-pre-prime-split');
  if (preResult.validationMessage) {
    if (primeSplitEl) {
      primeSplitEl.textContent = '';
      if (primeSplitEl.classList) primeSplitEl.classList.add('hidden');
    }
    clearPredictedHctPrimaryOutputs(preStatus.message);
    if (modeHelpEl) modeHelpEl.textContent = `Pre-CPB: ${preStatus.message}`;
  } else {
    if (primeSplitEl) {
      const showPrimeSplit = replaceCrystalloidInPrime && preResult.transfusedRbcVolumeMl > 0;
      primeSplitEl.textContent = showPrimeSplit
        ? (preResult.rbcExceedsPrime
          ? `RBC prime (${formatTargetVolume(preResult.transfusedRbcVolumeMl)} mL) exceeds entered prime (${formatTargetVolume(prePayload.prime)} mL); crystalloid prime reduced to 0 mL (${formatTargetVolume(preResult.effectivePrimeVolumeMl)} mL total prime).`
          : `Prime split: ${formatTargetVolume(preResult.effectiveCrystalloidPrimeMl)} mL crystalloid + ${formatTargetVolume(preResult.transfusedRbcVolumeMl)} mL RBC = ${formatTargetVolume(preResult.effectivePrimeVolumeMl)} mL total prime.`)
        : '';
      if (primeSplitEl.classList) primeSplitEl.classList.toggle('hidden', !showPrimeSplit);
    }
    if (modeHelpEl) modeHelpEl.textContent = '';
    setText('ebv', formatFiniteMl(preResult.ebv));
    setText('total_vol', formatFiniteMl(preResult.totalVol));
    setText('pred_hct', formatFiniteHct(preResult.hct));
  }

  // Offer the calculated Pre-CPB Hct directly as a 1-tap starting value for On-pump.
  const hasPreHct = !preResult.validationMessage && Number.isFinite(preResult.hct);
  const currentHctInput = el('current_hct');
  if (currentHctInput) currentHctInput.placeholder = hasPreHct ? preResult.hct.toFixed(1) : '24';
  const usePreHctBtn = el('onpump_use_pre_hct');
  if (usePreHctBtn) {
    usePreHctBtn.textContent = hasPreHct ? `Use Pre-CPB (${preResult.hct.toFixed(1)}%)` : 'Use Pre-CPB Hct';
    usePreHctBtn.dataset.preHct = hasPreHct ? preResult.hct.toFixed(1) : '';
    if (usePreHctBtn.classList) usePreHctBtn.classList.toggle('hidden', !hasPreHct);
  }

  // 2) On-pump calculation and outputs
  const matchRbcWithHf = Boolean(el('onpump_match_rbc_hf')?.checked);
  const additionalUfRemoved = readHctNumericInputValue('onpump_removed');
  const onPumpFluids = readHctNumericInputValue('onpump_fluids');
  const onPumpRbcUnits = readHctNumericInputValue('onpump_rbc_units');
  const onPumpRbcUnitVol = readHctNumericInputValue('onpump_rbc_unit_vol');
  // RBC-inclusive prime from the shared setup; a blank prime stays undefined so it is reported as required.
  const effectivePrimeText = getEffectivePrePrimeVolumeString();
  const r = computeOnPumpHctAdjustment({
    patientType: el('pttype')?.value,
    weightKg: readHctNumericInputValue('wt_hct'),
    ebvCoefValue: readOptionalNumericInputValue('ebv_coef'),
    primeVolume: effectivePrimeText === '' ? readOptionalNumericInputValue('prime') : Number(effectivePrimeText),
    currentHct: readHctNumericInputValue('current_hct'),
    netIoChange: getOnPumpNetIoChange(),
    addedCrystalloid: onPumpFluids,
    rbcUnits: onPumpRbcUnits,
    rbcUnitVol: onPumpRbcUnitVol,
    rbcUnitHct: readHctNumericInputValue('onpump_rbc_hct'),
    ultrafiltrationRemoved: additionalUfRemoved,
    matchRbcWithHf
  });
  const hasOnPumpValidation = !!r.validationMessage;
  const hfTotalNoteEl = el('onpump_hf_total_note');
  if (hfTotalNoteEl) {
    const showHfNote = !hasOnPumpValidation && matchRbcWithHf && r.autoHfRemoved > 0;
    hfTotalNoteEl.textContent = showHfNote
      ? `Total HF/UF removed: ${formatTargetVolume(r.totalHfRemoved)} mL (${formatTargetVolume(r.autoHfRemoved)} mL RBC-matched${additionalUfRemoved > 0 ? ` + ${formatTargetVolume(additionalUfRemoved)} mL additional` : ''}).`
      : '';
    if (hfTotalNoteEl.classList) hfTotalNoteEl.classList.toggle('hidden', !showHfNote);
  }
  const onPumpStatus = getHctResultStatus(true, r.validationMessage);
  const onPumpStatusEl = el('hct-onpump-result-status');
  if (onPumpStatusEl) onPumpStatusEl.textContent = onPumpStatus.label;
  setText('current_rbc_vol', Number.isFinite(r.currentRbcVolume) ? `${r.currentRbcVolume.toFixed(0)} mL` : '—');
  setText('added_rbc_vol', Number.isFinite(r.addedRbcVolume) ? `${r.addedRbcVolume.toFixed(0)} mL` : '—');
  setText('onpump_ebv', Number.isFinite(r.ebv) ? `${r.ebv.toFixed(0)} mL` : '—');
  setText('onpump_estimated_volume', Number.isFinite(r.currentTotalVolume) ? `${r.currentTotalVolume.toFixed(0)} mL` : '—');
  setText('onpump_ebv_auto', Number.isFinite(r.ebv) ? `${r.ebv.toFixed(0)} mL` : '—');
  setText('onpump_base_cpb_volume', Number.isFinite(r.baseCpbVolume) ? `${r.baseCpbVolume.toFixed(0)} mL` : '—');
  setText('onpump_estimated_auto', Number.isFinite(r.currentTotalVolume) ? `${r.currentTotalVolume.toFixed(0)} mL` : '—');
  setText('onpump_current_rbc_summary', Number.isFinite(r.currentRbcVolume) ? `${r.currentRbcVolume.toFixed(0)} mL` : '—');
  const resultMessageEl = el('onpump_result_message');
  const resultValuesEl = el('onpump_result_values');
  if (resultMessageEl) {
    resultMessageEl.textContent = onPumpStatus.message;
    resultMessageEl.classList.toggle('hidden', !r.validationMessage);
  }
  if (resultValuesEl) resultValuesEl.classList.toggle('hidden', !!r.validationMessage);
  setText('current_hct_result', r.validationMessage ? '—' : formatFiniteHct(readHctNumericInputValue('current_hct')));
  setText('pred_hct_result', r.predictedHct === null ? '—' : formatFiniteHct(r.predictedHct));
  setText('hct_change', r.hctChange === null ? '' : `(${r.hctChange >= 0 ? '+' : ''}${r.hctChange.toFixed(1)} pt)`);
  setText('current_volume_result', r.validationMessage ? '—' : `${formatTargetVolume(r.currentTotalVolume)} mL`);
  setText('final_volume_result', r.validationMessage ? '—' : `${formatTargetVolume(r.finalTotalVolume)} mL`);
  updateReservoirPreview(r, {
    currentHct: readOptionalNumericInputValue('current_hct'),
    addedCrystalloid: onPumpFluids,
    rbcUnits: onPumpRbcUnits,
    rbcUnitVol: onPumpRbcUnitVol,
    additionalUfRemoved,
    matchRbcWithHf
  });
  updateTargetHctHelper(r);
}

function formatTargetVolume(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString();
}

function formatTargetUnits(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(1);
}

function formatTargetHct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(1);
}

function renderTargetScenario(elementId, scenario, { mainAction, secondaryAction, footer }) {
  const node = el(elementId);
  const secondaryNode = el(`${elementId}_secondary`);
  if (!node) return;
  if (!scenario) {
    node.innerHTML = '<p class="onpump-result-summary__primary">Not applicable</p>';
    if (secondaryNode) secondaryNode.textContent = '';
    return;
  }
  if (scenario.notApplicable) {
    node.innerHTML = '<p class="onpump-result-summary__primary">Not applicable</p>';
    if (secondaryNode) secondaryNode.textContent = 'Target Hct must be lower than RBC product Hct.';
    return;
  }
  const actions = mainAction(scenario).split(' · ').map(action => {
    const groupedUnits = action.replace(/(\d[\d,.]*) (mL|units)\b/g, '<span class="result-unit">$1 $2</span>');
    return `<span class="target-action">${groupedUnits}</span>`;
  });
  node.innerHTML = `<p class="onpump-result-summary__primary">${actions.join('')}</p>`;
  if (secondaryNode) {
    secondaryNode.innerHTML = `${secondaryAction(scenario)}<span class="hidden sm:inline"> · ${footer(scenario)}</span>`;
  }
}

function updateTargetHctHelper(onPumpResult) {
  const messageEl = el('target-hct-message');
  const cardsEl = el('target-hct-cards');
  const dilutionCardEl = el('target-dilution-card');
  if (!messageEl || !cardsEl) return;

  const targetHct = readHctNumericInputValue('target_hct');
  if (onPumpResult.invalidInput || onPumpResult.invalidCurrentVolume || onPumpResult.invalidFinalVolume) {
    const targetMessage = onPumpResult.invalidInput
      ? onPumpResult.validationMessage
      : onPumpResult.invalidFinalVolume
        ? (onPumpResult.finalTotalVolume > 0
          ? 'Planned final volume cannot be smaller than total RBC volume before comparing target Hct scenarios.'
          : 'Planned final volume must be greater than 0 before comparing target Hct scenarios.')
        : 'Enter a valid current total volume to compare target Hct scenarios.';
    clearTargetHctOutputs(targetMessage);
    return;
  }

  const result = computeTargetHctScenarios({
    currentTotalVolume: onPumpResult.currentTotalVolume,
    currentRbcVolume: onPumpResult.currentRbcVolume,
    currentHct: num('current_hct'),
    targetHct,
    rbcVolPerUnit: num('onpump_rbc_unit_vol'),
    rbcProductHctPercent: num('onpump_rbc_hct')
  });

  if (result.invalidTargetHct) {
    clearTargetHctOutputs(result.message);
    return;
  }

  messageEl.textContent = result.message;
  const showStateCard = !!(result.noAdjustment || result.dilution);
  if (dilutionCardEl) {
    dilutionCardEl.classList.toggle('hidden', !showStateCard);
    if (result.noAdjustment) {
      dilutionCardEl.innerHTML = [
        '<div class="sm:flex sm:items-start sm:justify-between sm:gap-4">',
        '<div><p class="onpump-result-summary__label">No adjustment needed</p>',
        '<p class="onpump-result-summary__primary mt-1">Current Hct already matches the target Hct.</p>',
        '<p class="onpump-result-summary__secondary mt-1">No RBC addition or HF/UF removal is required.</p></div>',
        `<div class="onpump-result-summary__secondary mt-2 sm:mt-0 sm:text-right"><p>Hct ${formatTargetHct(result.noAdjustment.currentHct)}% → ${formatTargetHct(result.noAdjustment.targetHct)}%</p><p>Volume unchanged</p></div>`,
        '</div>'
      ].join('');
    } else if (result.dilution) {
      dilutionCardEl.innerHTML = [
        '<div class="sm:flex sm:items-start sm:justify-between sm:gap-4">',
        '<div><p class="onpump-result-summary__label">Dilution option</p>',
        `<p class="onpump-result-summary__secondary mt-0.5">Final ${formatTargetVolume(result.dilution.finalVolume)} mL · Hct ${formatTargetHct(targetHct)}%</p></div>`,
        `<p class="onpump-result-summary__primary mt-2 sm:mt-0 sm:text-right">Add crystalloid/colloid ${formatTargetVolume(result.dilution.crystalloidToAdd)} mL</p>`,
        '</div>'
      ].join('');
    }
  }

  const showCards = !!(result.rbcOnly || result.rbcNeutral || result.hfUfOnly);
  cardsEl.classList.toggle('hidden', !showCards);
  if (!showCards) return;

  renderTargetScenario('target_rbc_only', result.rbcOnly, {
    mainAction: (scenario) => `Add RBC ${formatTargetVolume(scenario.requiredRbcMl)} mL`,
    secondaryAction: (scenario) => `≈ ${formatTargetUnits(scenario.requiredUnits)} units`,
    footer: (scenario) => `Final ${formatTargetVolume(scenario.finalVolume)} mL · Hct ${formatTargetHct(scenario.expectedHct)}%`
  });
  renderTargetScenario('target_rbc_neutral', result.rbcNeutral, {
    mainAction: (scenario) => `Add RBC ${formatTargetVolume(scenario.requiredRbcMl)} mL · Remove HF/UF ${formatTargetVolume(scenario.requiredHfUfMl)} mL`,
    secondaryAction: (scenario) => `≈ ${formatTargetUnits(scenario.requiredUnits)} units`,
    footer: (scenario) => `Final ${formatTargetVolume(scenario.finalVolume)} mL · Hct ${formatTargetHct(scenario.expectedHct)}%`
  });
  renderTargetScenario('target_hfuf_only', result.hfUfOnly, {
    mainAction: (scenario) => `Remove HF/UF ${formatTargetVolume(scenario.requiredRemovalMl)} mL`,
    secondaryAction: () => 'No RBC added',
    footer: (scenario) => `Final ${formatTargetVolume(scenario.finalVolume)} mL · Hct ${formatTargetHct(scenario.expectedHct)}%`
  });
}

function setHctMode(mode) {
  const modeInput = el('hct_mode');
  if (!modeInput) return;
  modeInput.value = mode === 'onpump' ? 'onpump' : 'pre';
  updateHct();
}

function applyDefaultEbvCoef(pttype) {
  const coefInput = el('ebv_coef');
  if (!coefInput) return;
  coefInput.value = ebvCoef(pttype);
}

// Shows a saved coefficient in the patient-type options, e.g. "Adult — Male (68 mL/kg, your default)".
function updateEbvPatientTypeLabels(selectId) {
  const select = el(selectId);
  if (!select || !select.options) return;
  const savedValues = readInstitutionDefaults().values;
  Array.from(select.options).forEach(option => {
    if (!option.dataset.siteLabel) option.dataset.siteLabel = option.textContent;
    const key = EBV_COEF_DEFAULT_KEYS[option.value];
    const savedCoef = key ? savedValues[key] : undefined;
    option.textContent = savedCoef === undefined
      ? option.dataset.siteLabel
      : option.dataset.siteLabel.replace(/\(\d+ mL\/kg\)/, `(${savedCoef} mL/kg, your default)`);
  });
  refreshInstitutionDefaultSelectSummary(select);
}

// Fills the EBV coefficient box with the saved coefficient for the selected patient type.
// A coefficient the user typed is never overwritten; an auto-filled one follows the patient type.
function syncEbvCoefWithInstitutionDefault(selectId, inputId) {
  const select = el(selectId);
  const input = el(inputId);
  if (!select || !input) return;
  const key = EBV_COEF_DEFAULT_KEYS[select.value];
  const savedCoef = key ? getInstitutionDefault(key) : undefined;
  const isAutoFilled = input.dataset.institutionDefault === 'true';
  if (input.value !== '' && !isAutoFilled) return;
  if (savedCoef !== undefined) {
    input.value = String(savedCoef);
    input.dataset.institutionDefault = 'true';
  } else if (isAutoFilled) {
    input.value = '';
    delete input.dataset.institutionDefault;
  }
}

const HCT_INSTITUTION_DEFAULT_INPUTS = [
  ['prime', 'primeVolumeMl'],
  ['rbc_unit_vol', 'rbcUnitVolumeMl'], ['onpump_rbc_unit_vol', 'rbcUnitVolumeMl'],
  ['rbc_hct', 'rbcUnitHctPercent'], ['onpump_rbc_hct', 'rbcUnitHctPercent']
];

function applyHctInstitutionDefaults() {
  const savedValues = readInstitutionDefaults().values;
  HCT_INSTITUTION_DEFAULT_INPUTS.forEach(([id, key]) => {
    const input = el(id);
    if (input && savedValues[key] !== undefined) input.value = String(savedValues[key]);
  });
  updateEbvPatientTypeLabels('pttype');
  syncEbvCoefWithInstitutionDefault('pttype', 'ebv_coef');
}

function applyHctSiteDefaults() {
  // defaultValue is the value written in the page markup, i.e. the documented site default.
  HCT_INSTITUTION_DEFAULT_INPUTS.forEach(([id]) => {
    const input = el(id);
    if (input) input.value = input.defaultValue;
  });
  const coefInput = el('ebv_coef');
  if (coefInput && coefInput.dataset.institutionDefault === 'true') {
    coefInput.value = '';
    delete coefInput.dataset.institutionDefault;
  }
  updateEbvPatientTypeLabels('pttype');
}

function readHctInstitutionDefaultInputs() {
  const isOnPumpMode = (el('hct_mode')?.value || 'pre') === 'onpump';
  // Patient and crystalloid prime values only exist in the shared setup.
  const ids = isOnPumpMode
    ? { rbcVolume: 'onpump_rbc_unit_vol', rbcHct: 'onpump_rbc_hct' }
    : { rbcVolume: 'rbc_unit_vol', rbcHct: 'rbc_hct' };
  const result = { values: {}, invalidLabels: [] };
  collectInstitutionDefaultInput(result, 'primeVolumeMl', el('prime')?.value);
  collectInstitutionDefaultInput(result, 'rbcUnitVolumeMl', el(ids.rbcVolume)?.value);
  collectInstitutionDefaultInput(result, 'rbcUnitHctPercent', el(ids.rbcHct)?.value);
  const coefKey = EBV_COEF_DEFAULT_KEYS[el('pttype')?.value];
  if (coefKey) collectInstitutionDefaultInput(result, coefKey, el('ebv_coef')?.value);
  return result;
}

function getHctInstitutionDefaultsConfig() {
  return {
    containerId: 'hct-institution-defaults',
    keys: ['primeVolumeMl', 'rbcUnitVolumeMl', 'rbcUnitHctPercent', ...Object.values(EBV_COEF_DEFAULT_KEYS)],
    readCurrentValues: readHctInstitutionDefaultInputs,
    applySiteDefaults: applyHctSiteDefaults,
    onSaved: applyHctInstitutionDefaults,
    onChange: () => updateHct()
  };
}

// -----------------------------
// LBM Interaction (NEW)
// -----------------------------
function renderLBMFlowTable(bsaActual, bsaLean) {
  const tbody = el('lbm-ci-tbody');
  const hint = el('lbm-ci-hint');
  if (!tbody || !hint) return;

  if (!bsaActual || bsaActual <= 0) {
    tbody.innerHTML = '';
    hint.textContent = 'Enter height and weight to view flow comparison.';
    return;
  }

  const hasLean = bsaLean && bsaLean > 0;
  const rows = [];

  for (let ciTenth = 10; ciTenth <= 30; ciTenth += 2) {
    const ci = ciTenth / 10;
    const flowActual = (ci * bsaActual).toFixed(2);
    const flowLean = hasLean ? (ci * bsaLean).toFixed(2) : null;
    const highlight = Math.abs(ci - 2.4) < 0.001;

    rows.push(`
      <tr class="${highlight ? 'bg-accent-500/5 dark:bg-accent-500/10' : ''}">
        <td class="py-1 pr-4">${ci.toFixed(1)}</td>
        <td class="py-1 pr-4">${flowActual}</td>
        <td class="py-1">${flowLean || '—'}</td>
      </tr>
    `);
  }

  tbody.innerHTML = rows.join('');
  hint.textContent = hasLean
    ? 'Flows scaled by Mosteller BSA (actual vs. lean).'
    : 'LBM unavailable — lean-based flow shows —.';
}

function updateLBM() {
  const h = num('lbm_h_cm');
  const w = num('lbm_w_kg');
  const sex = el('lbm_sex').value;
  const formula = el('lbm_formula').value;
  const bsaMethod = el('lbm_bsa_formula') ? el('lbm_bsa_formula').value : 'Mosteller';

  const bsaLabelMap = {
    Mosteller: 'Mosteller formula',
    DuBois: 'Du Bois formula',
    Haycock: 'Haycock formula',
    GehanGeorge: 'Gehan–George formula',
    Boyd: 'Boyd formula'
  };

  const lbm = computeLBM({ sex, h, w, formula });
  setText(
    'lbm_result',
    lbm
      ? `${lbm.toFixed(1)} <span class="text-lg font-normal text-slate-400">kg</span>`
      : `— <span class="text-lg font-normal text-slate-400">kg</span>`
  );

  const hasPositiveBody = Number.isFinite(h) && Number.isFinite(w) && h > 0 && w > 0;
  const heightM = hasPositiveBody ? h / 100 : 0;
  const bmi = hasPositiveBody ? w / (heightM * heightM) : 0;
  setText('bmi_value', bmi ? bmi.toFixed(1) : '—');
  setText('bmi_badge', bmiCategory(bmi));

  const bsaActual = computeBSA(h, w, bsaMethod);
  const bsaLean = lbm ? computeBSA(h, lbm, bsaMethod) : 0;

  setText('bsa_actual_value', bsaActual ? `${bsaActual.toFixed(2)} m²` : '—');
  setText(
    'bsa_actual_note',
    bsaActual ? bsaLabelMap[bsaMethod] || 'Mosteller formula' : 'Enter height and weight to calculate BSA'
  );
  setText('bsa_lean_value', bsaLean ? `${bsaLean.toFixed(2)} m²` : '—');
  setText(
    'bsa_lean_note',
    lbm
      ? `${bsaLabelMap[bsaMethod] || 'Mosteller formula'} using ${formula} LBM ${lbm.toFixed(1)} kg`
      : hasPositiveBody
        ? 'LBM formula result is not positive for these inputs'
        : 'Enter height and weight to calculate LBM'
  );

  const flowBody = el('lbm-flow-rows');
  if (flowBody) {
    flowBody.innerHTML = '';
    if (!bsaActual && !bsaLean) {
      const row = document.createElement('tr');
      row.innerHTML = '<td class="px-4 py-3 text-sm text-slate-500 dark:text-slate-400" colspan="3">Enter height and weight to populate flows.</td>';
      flowBody.appendChild(row);
    } else {
      for (let ci = 1.0; ci <= 3.0001; ci += 0.2) {
        const tr = document.createElement('tr');
        const isHighlight = ci >= 2.2 && ci <= 2.4;
        if (isHighlight) {
          tr.classList.add('bg-slate-50', 'dark:bg-primary-800/40');
        }
        const flowActual = bsaActual ? (ci * bsaActual).toFixed(2) : '—';
        const flowLean = bsaLean ? (ci * bsaLean).toFixed(2) : '—';
        tr.innerHTML = `
          <td class="px-4 py-2 font-mono text-xs text-slate-600 dark:text-slate-300">${ci.toFixed(1)}</td>
          <td class="px-4 py-2 font-semibold text-primary-900 dark:text-white">${flowActual}</td>
          <td class="px-4 py-2 font-semibold text-emerald-600 dark:text-emerald-400">${flowLean}</td>
        `;
        flowBody.appendChild(tr);
      }
    }
  }
}

// -----------------------------
// Priming Volume Calculator
// -----------------------------
const PRIMING_TUBE_IDS = [
  { key: '1/2', label: '1/2"', idInch: 0.5, idMm: 12.7 },
  { key: '3/8', label: '3/8"', idInch: 0.375, idMm: 9.525 },
  { key: '1/4', label: '1/4"', idInch: 0.25, idMm: 6.35 },
  { key: '3/16', label: '3/16"', idInch: 0.1875, idMm: 4.7625 },
  { key: '3/32', label: '3/32"', idInch: 0.09375, idMm: 2.38125 },
  { key: '1/16', label: '1/16"', idInch: 0.0625, idMm: 1.5875 }
];

function convertLengthToMeters(length, unit) {
  if (!length && length !== 0) return null;
  switch (unit) {
    case 'cm':
      return length / 100;
    case 'm':
      return length;
    case 'ft':
      return length * 0.3048;
    case 'in':
      return length * 0.0254;
    default:
      return length;
  }
}

function calculatePrimingVolumeMl(idMm, lengthM, quantity = 1) {
  if (idMm == null || lengthM == null || quantity == null) return null;
  // Formula: V(mL) = (π/4) × ID(mm)^2 × Length(m) × Quantity.
  // Because 1 m = 1000 mm, mm² × m converts to 1000 mm³, which equals 1 mL.
  return (Math.PI / 4) * Math.pow(idMm, 2) * lengthM * quantity;
}

function updatePrimingVolume() {
  const result = getCurrentPrimingTubingSegment();
  const customWrap = el('priming-custom-id-wrap');
  const idMmEl = el('priming-id-mm');
  const mlPerMEl = el('priming-ml-per-m');
  const mlPerCmEl = el('priming-ml-per-cm');
  const lengthMEl = el('priming-length-m');
  const volumeEl = el('priming-volume');
  const lengthError = el('priming-length-error');
  const lengthInput = el('priming-length');
  const addButton = el('priming-add-tubing-item');

  if (customWrap) customWrap.classList.toggle('hidden', result.tubeId !== 'custom');
  if (idMmEl) idMmEl.textContent = result.idReady ? result.idMm.toFixed(4) : '—';
  if (mlPerMEl) mlPerMEl.textContent = result.idReady ? result.mlPerM.toFixed(2) : '—';
  if (mlPerCmEl) mlPerCmEl.textContent = result.idReady ? result.mlPerCm.toFixed(3) : '—';
  if (lengthMEl) lengthMEl.textContent = result.lengthProvided && Number.isFinite(result.lengthM) ? result.lengthM.toFixed(4) : '—';
  if (lengthError) {
    const lengthTouched = lengthInput?.dataset?.touched === 'true';
    const lengthHasInput = !!lengthInput?.value.trim();
    lengthError.classList.toggle('hidden', !(result.lengthInvalid && (lengthTouched || lengthHasInput)));
  }
  if (volumeEl) volumeEl.textContent = result.ready ? result.volumeMl.toFixed(1) : '—';
  if (addButton) addButton.disabled = !result.ready || result.volumeMl <= 0;
}

let primingBuilderItems = [];
let primingNextBuilderItemId = 1;

function readPrimingNonNegative(inputEl) {
  if (!inputEl) return { value: 0, invalid: false, provided: false };
  const raw = inputEl.value.trim();
  if (raw === '') {
    inputEl.classList.remove('ring-1', 'ring-rose-400', 'border-rose-400');
    return { value: 0, invalid: false, provided: false };
  }
  const parsed = parseFloat(raw);
  const invalid = Number.isNaN(parsed) || inputEl.validity?.badInput;
  if (parsed < 0) {
    inputEl.value = '0';
    inputEl.classList.remove('ring-1', 'ring-rose-400', 'border-rose-400');
    return { value: 0, invalid: false, provided: true };
  }
  ['ring-1', 'ring-rose-400', 'border-rose-400'].forEach(cls => inputEl.classList.toggle(cls, invalid));
  return { value: invalid ? 0 : parsed, invalid, provided: true };
}

function escapePrimingHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrimingMl(value, decimals = 1) {
  return Number.isFinite(value) ? value.toFixed(decimals) : '—';
}

function formatPrimingExpressionValue(value) {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
}

function getPrimingTubeByKey(key) {
  return PRIMING_TUBE_IDS.find(item => item.key === key) || null;
}

function getCurrentPrimingTubingSegment() {
  const tubeId = el('priming-id')?.value || '';
  const tube = getPrimingTubeByKey(tubeId);
  const customId = readPrimingNonNegative(el('priming-custom-id'));
  const length = readPrimingNonNegative(el('priming-length'));
  const quantity = readPrimingNonNegative(el('priming-quantity'));
  const unit = el('priming-length-unit')?.value || 'cm';
  const idMm = tubeId === 'custom' ? customId.value : (tube ? tube.idMm : 0);
  const idReady = tubeId === 'custom' ? customId.provided && !customId.invalid && idMm > 0 : !!tube;
  const lengthM = convertLengthToMeters(length.value, unit);
  const lengthInvalid = length.invalid;
  const quantityValue = quantity.provided ? quantity.value : 0;
  const ready = idReady && length.provided && !lengthInvalid && !quantity.invalid && length.value > 0 && quantityValue > 0;
  const volumeMl = ready ? calculatePrimingVolumeMl(idMm, lengthM, quantityValue) : NaN;
  const displayLabel = tube ? tube.label : (tubeId === 'custom' ? `${idMm.toFixed(4)} mm` : '');

  return {
    tubeId,
    tube,
    idMm,
    idReady,
    mlPerM: idReady ? (Math.PI / 4) * Math.pow(idMm, 2) : NaN,
    mlPerCm: idReady ? ((Math.PI / 4) * Math.pow(idMm, 2)) / 100 : NaN,
    lengthM,
    lengthProvided: length.provided,
    lengthInvalid,
    lengthValue: length.value,
    unit,
    quantity: quantityValue,
    ready,
    volumeMl,
    displayLabel
  };
}

function addPrimingBuilderItem(item) {
  if (!item || !Number.isFinite(item.volume) || item.volume <= 0) return;
  primingBuilderItems.push({ ...item, id: primingNextBuilderItemId++ });
  renderPrimingBuilder();
}

function addCurrentPrimingTubingItem() {
  const result = getCurrentPrimingTubingSegment();
  if (!result.ready) return;
  const name = el('priming-segment-name')?.value.trim() || 'Tubing segment';
  const lengthRaw = el('priming-length')?.value.trim() || '0';
  addPrimingBuilderItem({
    item: 'Tubing',
    details: `${name} · ${result.displayLabel}, ${lengthRaw} ${result.unit} × ${formatPrimingExpressionValue(result.quantity)}`,
    volume: result.volumeMl,
    category: 'tubing'
  });
}

function handlePrimingOxygenatorModelChange() {
  const modelSelect = el('priming-oxygenator-model');
  const volumeInput = el('priming-oxygenator-volume');
  if (!modelSelect || !volumeInput) return;
  if (modelSelect.value && modelSelect.value !== 'custom') volumeInput.value = modelSelect.value;
}

function getSelectedOxygenatorLabel() {
  const modelSelect = el('priming-oxygenator-model');
  if (!modelSelect) return 'Oxygenator';
  const selected = modelSelect.options[modelSelect.selectedIndex];
  return selected?.dataset?.label || 'Custom oxygenator';
}

function addPrimingOxygenatorItem() {
  const volume = readPrimingNonNegative(el('priming-oxygenator-volume'));
  if (volume.invalid || volume.value <= 0) return;
  const model = getSelectedOxygenatorLabel();
  addPrimingBuilderItem({ item: 'Oxygenator', details: model, volume: volume.value, category: 'oxygenator' });
}

function renderPrimingBuilder() {
  const emptyEl = el('priming-builder-empty');
  const tableWrap = el('priming-builder-table-wrap');
  const cardWrap = el('priming-builder-cards');
  const body = el('priming-builder-items');
  const hasItems = primingBuilderItems.length > 0;

  if (emptyEl) emptyEl.classList.toggle('hidden', hasItems);
  if (tableWrap) tableWrap.style.display = hasItems ? '' : 'none';
  if (cardWrap) {
    cardWrap.classList.toggle('hidden', !hasItems);
    cardWrap.innerHTML = primingBuilderItems.map(item => `
      <div class="rounded-xl border border-slate-200 dark:border-primary-800 bg-slate-50 dark:bg-primary-900/50 p-3 flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <div class="font-semibold text-slate-700 dark:text-slate-200">${escapePrimingHtml(item.item)}</div>
          <div class="text-xs text-slate-500 dark:text-slate-400 break-words">${escapePrimingHtml(item.details)}</div>
          <div class="mt-1 font-semibold text-primary-900 dark:text-white">${formatPrimingMl(item.volume)} mL</div>
        </div>
        <button type="button" class="priming-delete-builder-item inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-slate-200 dark:border-primary-700 text-lg leading-none text-slate-400 hover:text-rose-500 hover:border-rose-300 transition-colors" data-builder-id="${item.id}" aria-label="Remove item">×</button>
      </div>
    `).join('');
  }
  if (body) {
    body.innerHTML = primingBuilderItems.map(item => `
      <tr>
        <td class="px-3 py-2 align-top font-medium text-slate-700 dark:text-slate-200">${escapePrimingHtml(item.item)}</td>
        <td class="px-3 py-2 align-top text-slate-500 dark:text-slate-400">${escapePrimingHtml(item.details)}</td>
        <td class="px-3 py-2 align-top text-right font-semibold text-primary-900 dark:text-white">${formatPrimingMl(item.volume)} mL</td>
        <td class="px-3 py-2 align-top text-center"><button type="button" class="priming-delete-builder-item inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 dark:border-primary-700 text-lg leading-none text-slate-400 hover:text-rose-500 hover:border-rose-300 transition-colors" data-builder-id="${item.id}" aria-label="Remove item">×</button></td>
      </tr>
    `).join('');
  }
  [body, cardWrap].forEach(container => {
    container?.querySelectorAll('.priming-delete-builder-item').forEach(button => {
      button.addEventListener('click', () => {
        primingBuilderItems = primingBuilderItems.filter(item => item.id !== Number(button.dataset.builderId));
        renderPrimingBuilder();
      });
    });
  });

  const tubingSubtotal = primingBuilderItems.filter(item => item.category === 'tubing').reduce((sum, item) => sum + item.volume, 0);
  const oxygenatorSubtotal = primingBuilderItems.filter(item => item.category === 'oxygenator').reduce((sum, item) => sum + item.volume, 0);
  const total = tubingSubtotal + oxygenatorSubtotal;
  setText('priming-builder-tubing-subtotal', formatPrimingMl(tubingSubtotal));
  setText('priming-builder-oxygenator-subtotal', formatPrimingMl(oxygenatorSubtotal));
  setText('priming-builder-total', formatPrimingMl(total));

  const expression = hasItems
    ? `Total Prime Volume = ${primingBuilderItems.map(item => formatPrimingExpressionValue(item.volume)).join(' + ')} = ${formatPrimingMl(total)} mL`
    : 'Total Prime Volume = 0 mL';
  setText('priming-builder-expression', expression);
}

function clearPrimingBuilderItems() {
  primingBuilderItems = [];
  renderPrimingBuilder();
}

const TIME_LIVE_STORAGE_KEY = 'perfusiontools.timecalc.liveTimers.v1';
const TIME_CASE_STORAGE_KEY = 'perfusiontools.timecalc.caseData.v2';
const TIME_PREFERENCES_STORAGE_KEY = 'perfusiontools.timecalc.preferences.v2';
const TIME_CASE_STALE_MS = 18 * 60 * 60 * 1000;
const TIME_MIN_ROWS = 3;
const TIME_MAX_ROWS = 10;
const TIME_DEFAULT_ROWS = [
  { id: 'row-cpb', eventType: 'cpb' },
  { id: 'row-xclamp', eventType: 'x-clamp' },
  { id: 'row-custom-default', eventType: 'custom' }
];
let timeLiveMode = 'record';
let timeLiveTimers = {};
let timeRows = getDefaultTimeRows();
let timeLiveTickId = null;
let timeCaseStartedAtEpoch = null;
let pendingTimeCaseData = null;
let pendingTimeCaseIsStale = false;
let timeCustomRowCounter = 0;

function setTimeError(inputEl, hasError) {
  if (!inputEl) return;
  ['ring-1', 'ring-rose-400', 'border-rose-400'].forEach(cls => inputEl.classList.toggle(cls, hasError));
}

function getDefaultTimeRows() {
  return TIME_DEFAULT_ROWS.map(row => ({ ...row }));
}

function getDefaultTimeLabel(row) {
  const eventType = typeof row === 'string' ? row : row?.eventType;
  if (eventType === 'cpb') return 'CPB / Pump time';
  if (eventType === 'x-clamp') return 'Aortic cross-clamp';
  return '';
}

function getTimeRowById(rowId) {
  return timeRows.find(row => row.id === rowId) || null;
}

function getTimeRowState(rowId) {
  if (!timeLiveTimers[rowId]) {
    timeLiveTimers[rowId] = { id: rowId, startAtEpoch: null, endAtEpoch: null, running: false, startDisplay: '', endDisplay: '' };
  }
  return timeLiveTimers[rowId];
}

function getTimeRowEventType(rowId) {
  return getTimeRowById(rowId)?.eventType || 'custom';
}

function getTimeRowDom(rowId) {
  return document.querySelector(`#time-rows .time-row[data-row-id="${rowId}"]`);
}

function getOrderedTimeRows() {
  return timeRows.slice();
}

function createCustomTimeRowId() {
  timeCustomRowCounter += 1;
  return `row-custom-${Date.now().toString(36)}-${timeCustomRowCounter.toString(36)}`;
}

function getDefaultTimeRowForOrder(order) {
  if (order === 0) return { id: 'row-cpb', eventType: 'cpb' };
  if (order === 1) return { id: 'row-xclamp', eventType: 'x-clamp' };
  if (order === 2) return { id: 'row-custom-default', eventType: 'custom' };
  return { id: `row-custom-legacy-${order + 1}`, eventType: 'custom' };
}

function normalizeStoredTimeRowEntry(row, order, preserveStoredId = true) {
  const defaultRow = getDefaultTimeRowForOrder(order);
  const eventType = row?.eventType === 'cpb' || row?.eventType === 'x-clamp' ? row.eventType : defaultRow.eventType;
  const id = preserveStoredId && typeof row?.id === 'string' && row.id ? row.id : defaultRow.id;
  return {
    id,
    order,
    eventType,
    startAtEpoch: Number.isFinite(row?.startAtEpoch) ? row.startAtEpoch : null,
    endAtEpoch: Number.isFinite(row?.endAtEpoch) ? row.endAtEpoch : null,
    running: Boolean(row?.running),
    lastUpdatedAtEpoch: Number.isFinite(row?.lastUpdatedAtEpoch) ? row.lastUpdatedAtEpoch : null
  };
}

function normalizeStoredTimeRows(rows) {
  const sourceRows = [];
  if (Array.isArray(rows)) {
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object') return;
      const order = Number.isFinite(row.order) ? row.order : index;
      sourceRows.push(normalizeStoredTimeRowEntry(row, order, true));
    });
  } else if (rows && typeof rows === 'object') {
    const entries = Object.entries(rows);
    const hasZeroKey = entries.some(([key]) => Number(key) === 0);
    entries.forEach(([key, row], entryIndex) => {
      if (!row || typeof row !== 'object') return;
      const numericKey = Number(key);
      const order = Number.isFinite(row.order)
        ? row.order
        : (Number.isFinite(numericKey) ? numericKey - (hasZeroKey ? 0 : 1) : entryIndex);
      if (order < 0) return;
      sourceRows.push(normalizeStoredTimeRowEntry(row, order, false));
    });
  } else {
    return [];
  }

  const seen = new Set();
  const normalized = [];
  sourceRows
    .sort((a, b) => a.order - b.order)
    .forEach(row => {
      if (!row.id || seen.has(row.id)) return;
      normalized.push(row);
      seen.add(row.id);
    });
  return normalized.slice(0, TIME_MAX_ROWS);
}

function ensureMinimumTimeRows(rows) {
  const normalized = Array.isArray(rows) ? rows.slice(0, TIME_MAX_ROWS) : [];
  for (let order = 0; order < TIME_MIN_ROWS; order++) {
    const defaultRow = getDefaultTimeRowForOrder(order);
    if (normalized.some(row => row.id === defaultRow.id)) continue;
    normalized.push({ ...defaultRow, order, startAtEpoch: null, endAtEpoch: null, running: false, lastUpdatedAtEpoch: null });
  }
  return normalized
    .slice(0, TIME_MAX_ROWS)
    .sort((a, b) => a.order - b.order)
    .map((row, index) => ({ ...row, order: index }));
}

function getRowsForRender(rows) {
  return ensureMinimumTimeRows(rows).map(row => ({
    id: row.id,
    eventType: row.eventType || 'custom'
  }));
}

function buildTimeRowHtml(row, index) {
  const rowNumber = index + 1;
  const defaultLabel = getDefaultTimeLabel(row);
  const placeholder = row.eventType === 'custom' ? 'Optional event' : 'Label';
  const canRemove = rowNumber > TIME_MIN_ROWS && row.eventType === 'custom';
  return `
    <div class="time-row rounded-2xl border border-slate-100 dark:border-primary-800/60 bg-white/70 dark:bg-primary-900/40 p-3 space-y-3" data-row-id="${row.id}" data-time-event-type="${row.eventType}">
      <div class="flex items-center gap-2">
        <div class="text-[11px] text-slate-500 dark:text-slate-400">#${rowNumber}</div>
        <input id="time-label-${row.id}" type="text" inputmode="text" value="${defaultLabel}" placeholder="${placeholder}" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-1.5 text-xs focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none" />
        ${canRemove ? `<button type="button" class="time-remove-row rounded-lg border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-300 hover:border-rose-300 hover:text-rose-600" data-row-id="${row.id}">Remove</button>` : ''}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="flex flex-col gap-1">
          <span class="text-[11px] text-slate-500 dark:text-slate-400">Start time</span>
          <div class="flex items-center gap-2">
            <input id="time-start-${row.id}" type="text" inputmode="numeric" placeholder="HH:mm" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none" />
            <button id="time-start-now-${row.id}" type="button" class="time-start-now p-2 rounded-lg border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 hover:bg-slate-100 dark:hover:bg-primary-700 text-slate-600 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-accent-500" data-row-id="${row.id}">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l2.5 2.5M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" /></svg>
            </button>
          </div>
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-[11px] text-slate-500 dark:text-slate-400">End time</span>
          <div class="flex items-center gap-2">
            <input id="time-end-${row.id}" type="text" inputmode="numeric" placeholder="HH:mm" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none" />
            <button id="time-end-now-${row.id}" type="button" class="time-end-now p-2 rounded-lg border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 hover:bg-slate-100 dark:hover:bg-primary-700 text-slate-600 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-accent-500" data-row-id="${row.id}">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l2.5 2.5M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" /></svg>
            </button>
          </div>
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-[11px] text-slate-500 dark:text-slate-400">Duration</span>
          <div id="time-result-${row.id}" class="rounded-xl border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 px-3 py-2 text-sm text-slate-700 dark:text-slate-200">-</div>
        </div>
      </div>
      <div id="time-live-controls-${row.id}" class="time-live-controls hidden flex flex-wrap items-center gap-2 pt-1">
        <span id="time-running-badge-${row.id}" class="hidden rounded-full bg-accent-100 dark:bg-accent-500/20 px-2 py-1 text-[11px] font-semibold text-accent-700 dark:text-accent-300">Running</span>
        <button id="time-live-start-${row.id}" type="button" class="time-live-start rounded-lg border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 disabled:cursor-not-allowed" data-row-id="${row.id}">Start</button>
        <button id="time-live-stop-${row.id}" type="button" class="time-live-stop rounded-lg border border-accent-600 bg-accent-600 px-3 py-1.5 text-xs font-semibold text-white disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:border-primary-700 dark:disabled:bg-primary-800 dark:disabled:text-slate-500 disabled:cursor-not-allowed" data-row-id="${row.id}">Stop</button>
        <button id="time-live-reset-${row.id}" type="button" class="time-live-reset rounded-lg border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-200" data-row-id="${row.id}">Reset</button>
      </div>
      ${row.eventType === 'x-clamp' ? `<button id="cardioplegia-reminder-toggle" type="button" class="hidden w-full items-center justify-between rounded-xl border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 px-3 py-2 text-left text-xs font-semibold text-slate-600 dark:text-slate-200 hover:border-accent-300 dark:hover:border-accent-700 focus:outline-none focus:ring-2 focus:ring-accent-500" aria-controls="cardioplegia-reminder" aria-expanded="false"><span>Cardioplegia reminder</span><span aria-hidden="true">›</span></button>` : ''}
    </div>`;
}

function captureTimeRowDomValues() {
  const values = {};
  getOrderedTimeRows().forEach(row => {
    const labelInput = document.getElementById(`time-label-${row.id}`);
    const startInput = document.getElementById(`time-start-${row.id}`);
    const endInput = document.getElementById(`time-end-${row.id}`);
    if (!labelInput && !startInput && !endInput) return;
    values[row.id] = {
      label: labelInput?.value || '',
      start: startInput?.value || '',
      end: endInput?.value || ''
    };
  });
  return values;
}

function restoreTimeRowDomValues(values = {}) {
  Object.entries(values).forEach(([rowId, rowValues]) => {
    if (!getTimeRowById(rowId)) return;
    const labelInput = document.getElementById(`time-label-${rowId}`);
    const startInput = document.getElementById(`time-start-${rowId}`);
    const endInput = document.getElementById(`time-end-${rowId}`);
    if (labelInput) labelInput.value = rowValues.label || '';
    if (startInput) startInput.value = rowValues.start || '';
    if (endInput) endInput.value = rowValues.end || '';
  });
}

function renderTimeRows(preservedValues = null) {
  const rowsEl = document.getElementById('time-rows');
  if (!rowsEl) return;
  const reminder = document.getElementById('cardioplegia-reminder');
  const reminderHome = document.getElementById('cardioplegia-reminder-home');
  if (reminder && reminderHome) reminderHome.appendChild(reminder);
  rowsEl.innerHTML = timeRows.map(buildTimeRowHtml).join('');
  timeRows.forEach(row => {
    const state = timeLiveTimers[row.id];
    const startInput = document.getElementById(`time-start-${row.id}`);
    const endInput = document.getElementById(`time-end-${row.id}`);
    if (startInput && state?.startAtEpoch) startInput.value = formatEpochToHHMM(state.startAtEpoch);
    if (endInput && state?.endAtEpoch) endInput.value = formatEpochToHHMM(state.endAtEpoch);
    if (state) {
      state.startDisplay = startInput?.value || '';
      state.endDisplay = endInput?.value || '';
    }
    bindTimeRowEvents(row.id);
  });
  if (preservedValues) restoreTimeRowDomValues(preservedValues);
  timeRows.forEach(row => {
    updateTimeRow(row.id);
    updateTimeLiveControls(row.id);
  });
  updateAddTimeRowUi();
  renderCardioplegiaReminder();
  renderTimeCaseSummary();
}

function updateAddTimeRowUi() {
  const addBtn = document.getElementById('time-add-row');
  const statusEl = document.getElementById('time-add-row-status');
  const atMax = timeRows.length >= TIME_MAX_ROWS;
  if (addBtn) addBtn.disabled = atMax;
  if (statusEl) statusEl.textContent = atMax ? 'Maximum 10 events' : '';
}

function addTimeEventRow() {
  if (timeRows.length >= TIME_MAX_ROWS) {
    updateAddTimeRowUi();
    return null;
  }
  const preservedValues = captureTimeRowDomValues();
  const row = { id: createCustomTimeRowId(), eventType: 'custom' };
  timeRows.push(row);
  renderTimeRows(preservedValues);
  saveTimeLiveState();
  renderTimeCaseSummary();
  return row;
}

function removeTimeEventRow(rowId) {
  const rowIndex = timeRows.findIndex(row => row.id === rowId);
  if (rowIndex < TIME_MIN_ROWS || rowIndex === -1) return false;
  const row = timeRows[rowIndex];
  if (row.eventType !== 'custom') return false;
  const state = timeLiveTimers[rowId];
  if (state?.running && !window.confirm('Remove this running event timer?')) return false;
  const preservedValues = captureTimeRowDomValues();
  delete preservedValues[rowId];
  delete timeLiveTimers[rowId];
  timeRows.splice(rowIndex, 1);
  renderTimeRows(preservedValues);
  saveTimeLiveState();
  renderCardioplegiaShortcut();
  renderTimeCaseSummary();
  return true;
}

function formatDurationFromMs(elapsedMs) {
  const safeMs = Math.max(0, elapsedMs || 0);
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const exactTime = [hours, minutes, seconds].map(value => value.toString().padStart(2, '0')).join(':');
  const chartingMinutes = Math.floor(safeMs / 60000);
  const chartingSummary = chartingMinutes < 1 ? '<1 min' : `${chartingMinutes} min`;
  return `${exactTime} (${chartingSummary})`;
}

function formatEpochToHHMM(epochMs) {
  if (!epochMs) return '';
  const date = new Date(epochMs);
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
}

function formatSummaryDuration(totalMinutes) {
  const safeMinutes = Math.max(0, totalMinutes || 0);
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  return `${safeMinutes} min / ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

function getSummaryDurationMinutes(rowId, startMin, endMin, startValue, endValue) {
  const state = timeLiveTimers[rowId];
  const stoppedLiveStateMatchesInputs = Boolean(
    state &&
    state.startAtEpoch &&
    state.endAtEpoch &&
    !state.running &&
    startValue === formatEpochToHHMM(state.startAtEpoch) &&
    endValue === formatEpochToHHMM(state.endAtEpoch)
  );
  if (stoppedLiveStateMatchesInputs) {
    // Stopped Live rows display charting minutes from epoch elapsed time, so the copied
    // summary uses the same floored minute basis instead of recalculating from HH:MM.
    return Math.floor(Math.max(0, state.endAtEpoch - state.startAtEpoch) / 60000);
  }

  let adjustedEnd = endMin;
  if (endMin < startMin && endMin < 24 * 60 && startMin < 24 * 60) adjustedEnd = endMin + 24 * 60;
  let diff = adjustedEnd - startMin;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

function getTimeRowSummary(row) {
  const labelInput = document.getElementById(`time-label-${row.id}`);
  const startInput = document.getElementById(`time-start-${row.id}`);
  const endInput = document.getElementById(`time-end-${row.id}`);
  const state = timeLiveTimers[row.id];

  const enteredLabel = (labelInput?.value || '').trim();
  const defaultLabel = getDefaultTimeLabel(row);
  const isDefaultOptionalRow = row.id === 'row-custom-default';
  const label = enteredLabel || defaultLabel || (isDefaultOptionalRow ? 'Optional event' : '');
  // Added custom rows join the summary as soon as the user gives them a title.
  // The three initial rows are always listed so the summary doubles as a case worksheet.
  if (!label) return null;
  if (!startInput || !endInput || state?.running) return `${label}: —`;

  const startMin = parseTimeToMinutes(startInput.value);
  const endMin = parseTimeToMinutes(endInput.value);
  if (startMin == null || endMin == null) return `${label}: —`;

  const startDisplay = formatMinutesToHHMM(startMin);
  const endDisplay = formatMinutesToHHMM(endMin);
  const durationMinutes = getSummaryDurationMinutes(row.id, startMin, endMin, startDisplay, endDisplay);
  return `${label}: ${startDisplay}–${endDisplay} (${formatSummaryDuration(durationMinutes)})`;
}

function buildTimeCaseSummaryText() {
  const lines = ['Perfusion time summary'];
  getOrderedTimeRows().forEach(row => {
    const rowSummary = getTimeRowSummary(row);
    if (rowSummary) lines.push(rowSummary);
  });

  if (timeLiveMode === 'live') {
    const doseLog = Array.isArray(cardioplegiaReminderState.doseLog) ? cardioplegiaReminderState.doseLog : [];
    const doseText = doseLog.length ? doseLog.map(formatCardioplegiaClock).join(', ') : '—';
    lines.push(`Cardioplegia complete: ${doseText}`);
    const intervalMinutes = getCardioplegiaSummaryIntervalMinutes();
    if (intervalMinutes) lines.push(`Cardioplegia interval setting: ${intervalMinutes} min`);
  }
  return lines.join('\n');
}

function renderTimeCaseSummary(message = '') {
  const preview = document.getElementById('time-summary-preview');
  const status = document.getElementById('time-summary-status');
  if (preview) preview.value = buildTimeCaseSummaryText();
  if (status) status.textContent = message;
}

function fallbackCopyTimeCaseSummary(summaryText) {
  const preview = document.getElementById('time-summary-preview');
  if (!preview) return false;
  preview.value = summaryText;
  preview.focus();
  preview.select();
  try {
    return document.execCommand && document.execCommand('copy');
  } catch (err) {
    return false;
  }
}

async function copyTextWithFallback(text, fallbackCopy) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    try {
      return Boolean(fallbackCopy());
    } catch (_) {
      return false;
    }
  }
}

async function copyTimeCaseSummary(event) {
  const summaryText = buildTimeCaseSummaryText();
  renderTimeCaseSummary('');
  const copied = await copyTextWithFallback(summaryText, () => fallbackCopyTimeCaseSummary(summaryText));
  renderTimeCaseSummary(copied ? 'Summary copied' : 'Copy failed. Select and copy manually.');
  if (copied) {
    window.perfusionCalculatorAnalytics?.copy('timecalc', timeLiveMode, event?.isTrusted === true);
  }
}

function getDefaultCardioplegiaReminderState() {
  return {
    reminderEnabled: true,
    selectedPreset: 'interval-30',
    intervalMinutes: 30,
    customIntervalMinutes: '',
    lastCompletedAtEpoch: null,
    nextDueAtEpoch: null,
    doseLog: []
  };
}

function normalizeCardioplegiaPreset(selectedPreset, intervalMinutes, customIntervalMinutes = '') {
  const validInterval = validateCardioplegiaInterval(intervalMinutes) || 30;
  if (Object.prototype.hasOwnProperty.call(CARDIOPLEGIA_PRESETS, selectedPreset)) {
    return { selectedPreset, intervalMinutes: CARDIOPLEGIA_PRESETS[selectedPreset], customIntervalMinutes: '' };
  }
  if (selectedPreset === 'custom') {
    const validCustom = validateCardioplegiaInterval(customIntervalMinutes) || validInterval;
    return { selectedPreset: 'custom', intervalMinutes: validCustom, customIntervalMinutes: String(validCustom) };
  }

  // Migrate removed Del Nido/Blood preset IDs by their saved interval. Values
  // without a matching quick preset remain visible and editable as Custom.
  const migratedPreset = `interval-${validInterval}`;
  if (Object.prototype.hasOwnProperty.call(CARDIOPLEGIA_PRESETS, migratedPreset)) {
    return { selectedPreset: migratedPreset, intervalMinutes: validInterval, customIntervalMinutes: '' };
  }
  return { selectedPreset: 'custom', intervalMinutes: validInterval, customIntervalMinutes: String(validInterval) };
}

function getTimeRowsSnapshot() {
  return timeRows.map((row, index) => {
    const state = timeLiveTimers[row.id] || {};
    return {
      id: row.id,
      order: index,
      eventType: row.eventType || 'custom',
      startAtEpoch: state.startAtEpoch || null,
      endAtEpoch: state.endAtEpoch || null,
      running: Boolean(state.running),
      lastUpdatedAtEpoch: state.startAtEpoch || state.endAtEpoch || state.running ? Date.now() : null
    };
  });
}

function hasNonDefaultTimeRows(rows) {
  const normalized = ensureMinimumTimeRows(normalizeStoredTimeRows(rows));
  if (normalized.length !== TIME_DEFAULT_ROWS.length) return true;
  return normalized.some((row, index) => row.id !== TIME_DEFAULT_ROWS[index].id || row.eventType !== TIME_DEFAULT_ROWS[index].eventType);
}

function hasTimeCaseRows(rows) {
  const normalized = normalizeStoredTimeRows(rows);
  return normalized.some(row => row.startAtEpoch || row.endAtEpoch || row.running) || hasNonDefaultTimeRows(normalized);
}

function hasTimeCaseData(caseData) {
  return Boolean(
    caseData && (
      hasTimeCaseRows(caseData.rows) ||
      caseData.cardioplegia?.lastCompletedAtEpoch ||
      caseData.cardioplegia?.nextDueAtEpoch ||
      (Array.isArray(caseData.cardioplegia?.doseLog) && caseData.cardioplegia.doseLog.length > 0) ||
      hasTransplantCaseData(caseData.transplant)
    )
  );
}

function buildTimeCaseData() {
  const rows = getTimeRowsSnapshot();
  return {
    caseStartedAtEpoch: timeCaseStartedAtEpoch || Date.now(),
    lastUpdatedAtEpoch: Date.now(),
    rows,
    cardioplegia: {
      intervalMinutes: getCardioplegiaIntervalMinutes(),
      lastCompletedAtEpoch: cardioplegiaReminderState.lastCompletedAtEpoch || null,
      nextDueAtEpoch: cardioplegiaReminderState.nextDueAtEpoch || null,
      doseLog: Array.isArray(cardioplegiaReminderState.doseLog) ? cardioplegiaReminderState.doseLog : [],
      lastUpdatedAtEpoch: Date.now()
    },
    transplant: getTransplantStateSnapshot()
  };
}

function saveTimePreferencesState() {
  try {
    localStorage.setItem(TIME_PREFERENCES_STORAGE_KEY, JSON.stringify({
      mode: timeLiveMode,
      reminderEnabled: cardioplegiaReminderState.reminderEnabled !== false,
      selectedPreset: cardioplegiaReminderState.selectedPreset || 'interval-30',
      intervalMinutes: validateCardioplegiaInterval(cardioplegiaReminderState.intervalMinutes) || 30,
      customIntervalMinutes: cardioplegiaReminderState.customIntervalMinutes || ''
    }));
  } catch (err) {
    // Preferences are optional; the calculator remains usable without storage.
  }
}

function normalizeTimeMode(mode) {
  return ['record', 'live', 'transplant'].includes(mode) ? mode : 'record';
}

function loadTimePreferencesState() {
  // Record is the first workflow and is always the initial view on a new visit.
  timeLiveMode = 'record';
  try {
    const raw = localStorage.getItem(TIME_PREFERENCES_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    const normalizedPreset = normalizeCardioplegiaPreset(saved.selectedPreset, saved.intervalMinutes, saved.customIntervalMinutes);
    cardioplegiaReminderState = {
      ...cardioplegiaReminderState,
      reminderEnabled: saved.reminderEnabled !== false,
      ...normalizedPreset
    };
  } catch (err) {
    timeLiveMode = 'record';
  }
}

function saveTimeCaseData() {
  try {
    const caseData = buildTimeCaseData();
    if (hasTimeCaseData(caseData)) {
      timeCaseStartedAtEpoch = caseData.caseStartedAtEpoch;
      localStorage.setItem(TIME_CASE_STORAGE_KEY, JSON.stringify(caseData));
    } else {
      timeCaseStartedAtEpoch = null;
      localStorage.removeItem(TIME_CASE_STORAGE_KEY);
    }
    localStorage.removeItem(TIME_LIVE_STORAGE_KEY);
    localStorage.removeItem(CARDIOPLEGIA_REMINDER_STORAGE_KEY);
  } catch (err) {
    // localStorage can be unavailable in privacy-restricted contexts; manual calculations still work.
  }
}

function saveTimeLiveState() {
  saveTimePreferencesState();
  if (pendingTimeCaseData) return;
  saveTimeCaseData();
}

function applyTimeCaseData(caseData) {
  if (!caseData) return;
  timeCaseStartedAtEpoch = caseData.caseStartedAtEpoch || Date.now();
  timeLiveTimers = {};
  const normalizedRows = ensureMinimumTimeRows(normalizeStoredTimeRows(caseData.rows));
  timeRows = getRowsForRender(normalizedRows);
  normalizedRows.forEach(row => {
    if (row.startAtEpoch || row.endAtEpoch || row.running) {
      timeLiveTimers[row.id] = {
        id: row.id,
        startAtEpoch: row.startAtEpoch || null,
        endAtEpoch: row.endAtEpoch || null,
        running: Boolean(row.running),
        startDisplay: formatEpochToHHMM(row.startAtEpoch),
        endDisplay: formatEpochToHHMM(row.endAtEpoch)
      };
    }
  });
  if (caseData.cardioplegia) {
    cardioplegiaReminderState.lastCompletedAtEpoch = caseData.cardioplegia.lastCompletedAtEpoch || null;
    cardioplegiaReminderState.nextDueAtEpoch = caseData.cardioplegia.nextDueAtEpoch || null;
    cardioplegiaReminderState.doseLog = Array.isArray(caseData.cardioplegia.doseLog) ? caseData.cardioplegia.doseLog.filter(Number.isFinite) : [];
  }
  transplantState = normalizeStoredTransplantState(caseData.transplant);
  renderTimeRows();
  renderCardioplegiaReminder();
  renderTimeCaseSummary();
  renderTransplantCalculator();
}

function readStoredTimeCaseData() {
  try {
    const raw = localStorage.getItem(TIME_CASE_STORAGE_KEY) || localStorage.getItem(TIME_LIVE_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved.rows) {
      return {
        caseStartedAtEpoch: saved.caseStartedAtEpoch || saved.lastUpdatedAtEpoch || Date.now(),
        lastUpdatedAtEpoch: saved.lastUpdatedAtEpoch || Date.now(),
        rows: normalizeStoredTimeRows(saved.rows),
        cardioplegia: saved.cardioplegia || { intervalMinutes: null, lastCompletedAtEpoch: null, nextDueAtEpoch: null, doseLog: [], lastUpdatedAtEpoch: null },
        transplant: saved.transplant
      };
    }
    return null;
  } catch (err) {
    return null;
  }
}

function showTimeCasePrompt(caseData, isStale) {
  const promptEl = document.getElementById('time-case-prompt');
  const messageEl = document.getElementById('time-case-prompt-message');
  const actionsEl = document.getElementById('time-case-actions');
  if (!promptEl || !messageEl) return;
  promptEl.classList.remove('hidden');
  if (actionsEl) actionsEl.classList.add('hidden');
  messageEl.textContent = isStale
    ? 'Previous case data is old. Continue previous timers or start a new case?'
    : 'Previous case data found. Continue previous timers or start a new case?';
}

function hideTimeCasePrompt() {
  const promptEl = document.getElementById('time-case-prompt');
  const actionsEl = document.getElementById('time-case-actions');
  if (promptEl) promptEl.classList.add('hidden');
  if (actionsEl) actionsEl.classList.remove('hidden');
}

function clearTimecalcCaseData(options = {}) {
  timeRows = getDefaultTimeRows();
  timeLiveTimers = {};
  timeCaseStartedAtEpoch = null;
  pendingTimeCaseData = null;
  pendingTimeCaseIsStale = false;
  cardioplegiaReminderExpanded = false;
  cardioplegiaShortcutDismissed = false;
  cardioplegiaReminderState.lastCompletedAtEpoch = null;
  cardioplegiaReminderState.nextDueAtEpoch = null;
  cardioplegiaReminderState.doseLog = [];
  transplantState = createDefaultTransplantState();
  try {
    localStorage.removeItem(TIME_CASE_STORAGE_KEY);
    localStorage.removeItem(TIME_LIVE_STORAGE_KEY);
    localStorage.removeItem(CARDIOPLEGIA_REMINDER_STORAGE_KEY);
  } catch (err) {
    // Case clear should still reset the in-memory UI when storage is unavailable.
  }
  hideTimeCasePrompt();
  renderTimeRows();
  renderCardioplegiaReminder();
  renderCardioplegiaShortcut();
  renderTimeCaseSummary();
  renderTransplantCalculator();
  if (options.keepPreferences !== false) saveTimePreferencesState();
}

function loadTimeLiveState() {
  loadTimePreferencesState();
  const caseData = readStoredTimeCaseData();
  if (!hasTimeCaseData(caseData)) return;
  pendingTimeCaseData = caseData;
  pendingTimeCaseIsStale = Date.now() - (caseData.lastUpdatedAtEpoch || 0) > TIME_CASE_STALE_MS;
  showTimeCasePrompt(caseData, pendingTimeCaseIsStale);
}

function updateTimeLiveControls(rowId) {
  const rowEl = getTimeRowDom(rowId);
  const controlsEl = document.getElementById(`time-live-controls-${rowId}`);
  const badgeEl = document.getElementById(`time-running-badge-${rowId}`);
  const startBtn = document.getElementById(`time-live-start-${rowId}`);
  const stopBtn = document.getElementById(`time-live-stop-${rowId}`);
  const state = getTimeRowState(rowId);
  const isLive = timeLiveMode === 'live';
  if (controlsEl) controlsEl.classList.toggle('hidden', !isLive);
  if (badgeEl) badgeEl.classList.toggle('hidden', !(isLive && state.running));
  if (rowEl) {
    rowEl.classList.toggle('border-accent-400', isLive && state.running);
    rowEl.classList.toggle('bg-accent-50', isLive && state.running);
    rowEl.classList.toggle('dark:bg-primary-800', isLive && state.running);
  }
  if (startBtn) startBtn.disabled = state.running;
  if (stopBtn) stopBtn.disabled = !state.running;
}

function updateTimeRow(rowId) {
  const startInput = document.getElementById(`time-start-${rowId}`);
  const endInput = document.getElementById(`time-end-${rowId}`);
  const resultEl = document.getElementById(`time-result-${rowId}`);
  if (!startInput || !endInput || !resultEl) return;

  const state = getTimeRowState(rowId);
  const inputMatchesLiveState = startInput.value === (state.startDisplay || '') && endInput.value === (state.endDisplay || '');
  const isLiveModeActive = timeLiveMode === 'live';
  const canUseLiveState = isLiveModeActive && inputMatchesLiveState;
  if (isLiveModeActive && canUseLiveState && state.running && state.startAtEpoch) {
    resultEl.textContent = formatDurationFromMs(Date.now() - state.startAtEpoch);
    resultEl.classList.add('font-semibold', 'text-accent-700', 'dark:text-accent-300');
    updateTimeLiveControls(rowId);
    renderTimeCaseSummary();
    return;
  }
  resultEl.classList.remove('font-semibold', 'text-accent-700', 'dark:text-accent-300');

  if (canUseLiveState && state.startAtEpoch && state.endAtEpoch) {
    resultEl.textContent = formatDurationFromMs(state.endAtEpoch - state.startAtEpoch);
    updateTimeLiveControls(rowId);
    renderTimeCaseSummary();
    return;
  }

  const startMin = parseTimeToMinutes(startInput.value);
  const endMin = parseTimeToMinutes(endInput.value);

  const startRaw = startInput.value.trim();
  const endRaw = endInput.value.trim();
  const startDigits = startRaw.replace(/\D/g, '');
  const endDigits = endRaw.replace(/\D/g, '');

  const startReady = startDigits.length >= 4 || /^\d{1,2}:[0-5]\d$/.test(startRaw);
  const endReady = endDigits.length >= 4 || /^\d{1,2}:[0-5]\d$/.test(endRaw);

  setTimeError(startInput, startReady && startMin == null);
  setTimeError(endInput, endReady && endMin == null);

  if (startMin == null || endMin == null) {
    resultEl.textContent = '-';
    renderTimeCaseSummary();
    return;
  }

  let adjustedEnd = endMin;
  if (endMin < startMin && endMin < 24 * 60 && startMin < 24 * 60) {
    adjustedEnd = endMin + 24 * 60;
  }

  let diff = adjustedEnd - startMin;
  if (diff < 0) diff += 24 * 60;

  resultEl.textContent = formatDuration(diff);
  updateTimeLiveControls(rowId);
  renderTimeCaseSummary();
}

function clearTimeLiveRow(rowId) {
  delete timeLiveTimers[rowId];
  const startInput = document.getElementById(`time-start-${rowId}`);
  const endInput = document.getElementById(`time-end-${rowId}`);
  const resultEl = document.getElementById(`time-result-${rowId}`);
  if (startInput) {
    startInput.value = '';
    setTimeError(startInput, false);
  }
  if (endInput) {
    endInput.value = '';
    setTimeError(endInput, false);
  }
  if (resultEl) resultEl.textContent = '-';
  updateTimeLiveControls(rowId);
  saveTimeLiveState();
  renderTimeCaseSummary();
}

function handleManualTimeEdit(rowId, inputEl) {
  autoFormatTimeInput(inputEl);
  const state = getTimeRowState(rowId);
  const startInput = document.getElementById(`time-start-${rowId}`);
  const endInput = document.getElementById(`time-end-${rowId}`);
  if ((startInput && startInput.value !== (state.startDisplay || '')) || (endInput && endInput.value !== (state.endDisplay || ''))) {
    delete timeLiveTimers[rowId];
  }
  updateTimeRow(rowId);
  updateTimeLiveControls(rowId);
  saveTimeLiveState();
  renderTimeCaseSummary();
}

function setTimeLiveMode(nextMode) {
  timeLiveMode = ['record', 'live', 'transplant'].includes(nextMode) ? nextMode : 'record';
  const recordBtn = document.getElementById('time-mode-record');
  const liveBtn = document.getElementById('time-mode-live');
  const transplantBtn = document.getElementById('time-mode-transplant');
  const notice = document.getElementById('time-live-notice');
  [recordBtn, liveBtn, transplantBtn].forEach(btn => {
    if (!btn) return;
    btn.setAttribute('aria-pressed', 'false');
    btn.classList.remove('bg-accent-600', 'text-white', 'shadow-sm');
    btn.classList.add('text-slate-600', 'dark:text-slate-200');
  });
  const activeBtn = timeLiveMode === 'live' ? liveBtn : (timeLiveMode === 'transplant' ? transplantBtn : recordBtn);
  if (activeBtn) {
    activeBtn.setAttribute('aria-pressed', 'true');
    activeBtn.classList.add('bg-accent-600', 'text-white', 'shadow-sm');
    activeBtn.classList.remove('text-slate-600', 'dark:text-slate-200');
  }
  if (notice) notice.classList.toggle('hidden', timeLiveMode !== 'live');
  document.getElementById('time-standard-content')?.classList.toggle('hidden', timeLiveMode === 'transplant');
  document.getElementById('time-transplant-content')?.classList.toggle('hidden', timeLiveMode !== 'transplant');
  renderCardioplegiaReminder();
  renderCardioplegiaShortcut();
  getOrderedTimeRows().forEach(row => {
    updateTimeRow(row.id);
    updateTimeLiveControls(row.id);
  });
  renderTimeCaseSummary();
  if (pendingTimeCaseData) saveTimePreferencesState();
  else saveTimeLiveState();
}

function bindTimeRowEvents(rowId) {
  const s = document.getElementById(`time-start-${rowId}`);
  const e = document.getElementById(`time-end-${rowId}`);
  const label = document.getElementById(`time-label-${rowId}`);
  const sNow = document.getElementById(`time-start-now-${rowId}`);
  const eNow = document.getElementById(`time-end-now-${rowId}`);
  const liveStart = document.getElementById(`time-live-start-${rowId}`);
  const liveStop = document.getElementById(`time-live-stop-${rowId}`);
  const liveReset = document.getElementById(`time-live-reset-${rowId}`);
  const reminderToggle = getTimeRowEventType(rowId) === 'x-clamp' ? document.getElementById('cardioplegia-reminder-toggle') : null;
  const removeBtn = document.querySelector(`.time-remove-row[data-row-id="${rowId}"]`);
  [s, e, sNow, eNow].forEach(elRef => {
    if (elRef) elRef.removeAttribute('title');
  });
  if (label) {
    label.addEventListener('input', () => {
      saveTimeLiveState();
      renderCardioplegiaShortcut();
      renderTimeCaseSummary();
    });
  }
  if (reminderToggle) {
    reminderToggle.addEventListener('click', () => {
      cardioplegiaReminderExpanded = !cardioplegiaReminderExpanded;
      renderCardioplegiaReminder();
      if (cardioplegiaReminderExpanded) highlightCardioplegiaReminder();
    });
  }
  if (s) {
    s.addEventListener('input', () => handleManualTimeEdit(rowId, s));
    s.addEventListener('blur', () => updateTimeRow(rowId));
  }
  if (e) {
    e.addEventListener('input', () => handleManualTimeEdit(rowId, e));
    e.addEventListener('blur', () => updateTimeRow(rowId));
  }
  if (s && sNow) {
    sNow.addEventListener('click', () => {
      s.value = getCurrentTimeHHMM();
      delete timeLiveTimers[rowId];
      setTimeError(s, false);
      updateTimeRow(rowId);
      updateTimeLiveControls(rowId);
      renderCardioplegiaShortcut();
      saveTimeLiveState();
      renderTimeCaseSummary();
    });
  }
  if (e && eNow) {
    eNow.addEventListener('click', () => {
      e.value = getCurrentTimeHHMM();
      delete timeLiveTimers[rowId];
      setTimeError(e, false);
      updateTimeRow(rowId);
      updateTimeLiveControls(rowId);
      renderCardioplegiaShortcut();
      saveTimeLiveState();
      renderTimeCaseSummary();
    });
  }
  if (s && e && liveStart) {
    liveStart.addEventListener('click', () => {
      const now = Date.now();
      const startDisplay = getCurrentTimeHHMM();
      s.value = startDisplay;
      e.value = '';
      timeLiveTimers[rowId] = { id: rowId, startAtEpoch: now, endAtEpoch: null, running: true, startDisplay, endDisplay: '' };
      if (getTimeRowEventType(rowId) === 'x-clamp') cardioplegiaShortcutDismissed = false;
      setTimeError(s, false);
      setTimeError(e, false);
      updateTimeRow(rowId);
      saveTimeLiveState();
      renderCardioplegiaShortcut();
      renderTimeCaseSummary();
    });
  }
  if (e && liveStop) {
    liveStop.addEventListener('click', () => {
      const state = getTimeRowState(rowId);
      if (!state.running) return;
      const now = Date.now();
      const endDisplay = getCurrentTimeHHMM();
      e.value = endDisplay;
      state.endAtEpoch = now;
      state.running = false;
      state.endDisplay = endDisplay;
      updateTimeRow(rowId);
      saveTimeLiveState();
      renderCardioplegiaShortcut();
      renderTimeCaseSummary();
    });
  }
  if (s && e && liveReset) {
    liveReset.addEventListener('click', () => {
      clearTimeLiveRow(rowId);
      renderCardioplegiaShortcut();
      renderTimeCaseSummary();
    });
  }
  if (removeBtn) removeBtn.addEventListener('click', () => removeTimeEventRow(rowId));
}

function initTimeLiveInterval() {
  if (timeLiveTickId) window.clearInterval(timeLiveTickId);
  timeLiveTickId = window.setInterval(() => {
    getOrderedTimeRows().forEach(row => {
      if (timeLiveMode === 'live' && getTimeRowState(row.id).running) updateTimeRow(row.id);
    });
  }, 1000);
}

function autoFormatTimeInput(inputEl) {
  if (!inputEl) return;
  const raw = inputEl.value || '';
  const digits = raw.replace(/\D/g, '');

  if (digits.length === 4) {
    const hoursNum = Number(digits.slice(0, 2));
    const minsNum = Number(digits.slice(2, 4));

    if (hoursNum > 23 || minsNum > 59) {
      inputEl.value = '';
      setTimeError(inputEl, true);
      return;
    }

    inputEl.value = `${hoursNum.toString().padStart(2, '0')}:${minsNum.toString().padStart(2, '0')}`;
    setTimeError(inputEl, false);
    return;
  }

  if (!raw.length) setTimeError(inputEl, false);
}


const CARDIOPLEGIA_REMINDER_STORAGE_KEY = 'perfusiontools.timecalc.cardioplegiaReminder.v2';
const CARDIOPLEGIA_PRESETS = {
  'interval-30': 30,
  'interval-60': 60,
  'interval-90': 90
};
let cardioplegiaReminderState = {
  reminderEnabled: true,
  selectedPreset: 'interval-30',
  intervalMinutes: 30,
  customIntervalMinutes: '',
  lastCompletedAtEpoch: null,
  nextDueAtEpoch: null,
  doseLog: []
};
let cardioplegiaReminderTickId = null;
let cardioplegiaReminderExpanded = false;
let cardioplegiaShortcutDismissed = false;
let cardioplegiaShortcutConfirmTimeoutId = null;

function formatCardioplegiaClock(epochMs) {
  if (!epochMs) return '—';
  return formatEpochToHHMM(epochMs);
}

function formatCardioplegiaDuration(durationMs) {
  const totalSeconds = Math.floor(Math.max(0, Math.abs(durationMs || 0)) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map(value => value.toString().padStart(2, '0')).join(':');
}

function getCardioplegiaStatus(nowMs = Date.now()) {
  if (!cardioplegiaReminderState.lastCompletedAtEpoch || !cardioplegiaReminderState.nextDueAtEpoch) {
    return { label: 'Not started', remainingMs: null };
  }
  const remainingMs = cardioplegiaReminderState.nextDueAtEpoch - nowMs;
  if (remainingMs > 5 * 60000) return { label: 'On schedule', remainingMs };
  if (remainingMs > 0) return { label: 'Due soon', remainingMs };
  if (Math.abs(remainingMs) < 60000) return { label: 'Due', remainingMs };
  return { label: 'Overdue', remainingMs };
}

function validateCardioplegiaInterval(value) {
  const intervalMinutes = Number.parseInt(value, 10);
  return Number.isInteger(intervalMinutes) && intervalMinutes >= 1 && intervalMinutes <= 180 ? intervalMinutes : null;
}

function getCardioplegiaIntervalMinutes() {
  return validateCardioplegiaInterval(cardioplegiaReminderState.intervalMinutes);
}

function getCardioplegiaSummaryIntervalMinutes() {
  if (cardioplegiaReminderState.selectedPreset === 'custom') {
    return validateCardioplegiaInterval(cardioplegiaReminderState.customIntervalMinutes);
  }
  return getCardioplegiaIntervalMinutes();
}

function isCrossClampLabel(label) {
  const normalized = String(label || '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized.includes('cross-clamp') ||
    normalized.includes('cross clamp') ||
    normalized.includes('x-clamp') ||
    normalized.includes('x clamp') ||
    normalized.includes('aortic clamp') ||
    normalized === 'acc' ||
    normalized.includes(' acc ') ||
    normalized.startsWith('acc ') ||
    normalized.endsWith(' acc');
}

function getRunningCrossClampRow() {
  for (const row of getOrderedTimeRows()) {
    const state = getTimeRowState(row.id);
    if (state.running && getTimeRowEventType(row.id) === 'x-clamp') return { rowId: row.id, eventType: row.eventType };
  }
  return null;
}

function showCardioplegiaShortcutConfirmation(completedAtEpoch, nextDueAtEpoch) {
  const confirmationEl = document.getElementById('cardioplegia-shortcut-confirmation');
  const titleEl = document.getElementById('cardioplegia-shortcut-title');
  if (titleEl) titleEl.textContent = `Cardioplegia timer started · Next due ${formatCardioplegiaClock(nextDueAtEpoch)}`;
  if (!confirmationEl) return;
  confirmationEl.textContent = `Cardioplegia completed at ${formatCardioplegiaClock(completedAtEpoch)} · Next due ${formatCardioplegiaClock(nextDueAtEpoch)}`;
  confirmationEl.classList.remove('hidden');
  if (cardioplegiaShortcutConfirmTimeoutId) window.clearTimeout(cardioplegiaShortcutConfirmTimeoutId);
  cardioplegiaShortcutConfirmTimeoutId = window.setTimeout(() => {
    confirmationEl.classList.add('hidden');
  }, 7000);
}

function getPreferredScrollBehavior() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function highlightCardioplegiaReminder() {
  const root = document.getElementById('cardioplegia-reminder');
  if (!root) return;
  root.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: 'center' });
  root.setAttribute('tabindex', '-1');
  root.focus({ preventScroll: true });
  root.classList.add('ring-2', 'ring-accent-400', 'ring-offset-2', 'dark:ring-offset-primary-950');
  window.setTimeout(() => {
    root.classList.remove('ring-2', 'ring-accent-400', 'ring-offset-2', 'dark:ring-offset-primary-950');
  }, 1800);
}

function temporarilyDisableCardioplegiaShortcutComplete() {
  const completeBtn = document.getElementById('cardioplegia-shortcut-complete');
  if (!completeBtn) return;
  completeBtn.disabled = true;
  window.setTimeout(renderCardioplegiaShortcut, 1500);
}

function renderCardioplegiaShortcut() {
  const shortcutEl = document.getElementById('cardioplegia-shortcut');
  const completeBtn = document.getElementById('cardioplegia-shortcut-complete');
  const titleEl = document.getElementById('cardioplegia-shortcut-title');
  if (!shortcutEl) return;
  const crossClampRow = getRunningCrossClampRow();
  const shouldShow = timeLiveMode === 'live' && Boolean(crossClampRow) && !cardioplegiaShortcutDismissed;
  shortcutEl.classList.toggle('hidden', !shouldShow);
  if (completeBtn) completeBtn.disabled = !getCardioplegiaIntervalMinutes();
  if (titleEl && shouldShow) {
    titleEl.textContent = cardioplegiaReminderState.nextDueAtEpoch
      ? `Cardioplegia timer started · Next due ${formatCardioplegiaClock(cardioplegiaReminderState.nextDueAtEpoch)}`
      : 'X-clamp running · Cardioplegia reminder';
  }
  updateBackToTopVisibility();
}

function completeCardioplegiaDose(source = 'card') {
  const intervalMinutes = getCardioplegiaIntervalMinutes();
  if (!intervalMinutes) return null;
  const completedAtEpoch = Date.now();
  const nextDueAtEpoch = completedAtEpoch + intervalMinutes * 60000;
  cardioplegiaReminderState.lastCompletedAtEpoch = completedAtEpoch;
  cardioplegiaReminderState.nextDueAtEpoch = nextDueAtEpoch;
  cardioplegiaReminderState.doseLog.push(completedAtEpoch);
  saveCardioplegiaReminderState();
  renderCardioplegiaReminder();
  renderCardioplegiaShortcut();
  renderTimeCaseSummary();
  if (source === 'shortcut') {
    showCardioplegiaShortcutConfirmation(completedAtEpoch, nextDueAtEpoch);
    temporarilyDisableCardioplegiaShortcutComplete();
    highlightCardioplegiaReminder();
  }
  return { completedAtEpoch, nextDueAtEpoch };
}

function saveCardioplegiaReminderState() {
  saveTimeLiveState();
}

function loadCardioplegiaReminderState() {
  loadTimePreferencesState();
}

function updateCardioplegiaPresetUi() {
  document.querySelectorAll('.cardioplegia-preset').forEach(button => {
    const isActive = button.dataset.preset === cardioplegiaReminderState.selectedPreset;
    button.classList.toggle('bg-accent-600', isActive);
    button.classList.toggle('text-white', isActive);
    button.classList.toggle('border-accent-600', isActive);
    button.classList.toggle('bg-white', !isActive);
    button.classList.toggle('dark:bg-primary-800', !isActive);
    button.classList.toggle('text-slate-600', !isActive);
    button.classList.toggle('dark:text-slate-200', !isActive);
  });
}

function updateCardioplegiaStatusBadge(status) {
  const badge = document.getElementById('cardioplegia-status');
  if (!badge) return;
  badge.textContent = status.label;
  badge.className = 'rounded-full px-2 py-1 text-[11px] font-semibold';
  if (status.label === 'Due soon') badge.classList.add('bg-amber-100', 'text-amber-700', 'dark:bg-amber-500/20', 'dark:text-amber-200');
  else if (status.label === 'Due' || status.label === 'Overdue') badge.classList.add('bg-rose-100', 'text-rose-700', 'dark:bg-rose-500/20', 'dark:text-rose-200');
  else if (status.label === 'On schedule') badge.classList.add('bg-emerald-100', 'text-emerald-700', 'dark:bg-emerald-500/20', 'dark:text-emerald-200');
  else badge.classList.add('bg-slate-100', 'text-slate-600', 'dark:bg-primary-800', 'dark:text-slate-300');
}

function renderCardioplegiaReminder() {
  const root = document.getElementById('cardioplegia-reminder');
  const customInput = document.getElementById('cardioplegia-custom-interval');
  const validationEl = document.getElementById('cardioplegia-validation');
  const completeBtn = document.getElementById('cardioplegia-complete');
  const undoBtn = document.getElementById('cardioplegia-undo');
  const clearLogBtn = document.getElementById('cardioplegia-clear-log');
  const lastEl = document.getElementById('cardioplegia-last');
  const nextEl = document.getElementById('cardioplegia-next');
  const remainingEl = document.getElementById('cardioplegia-remaining');
  const logEl = document.getElementById('cardioplegia-log');
  if (!root || !completeBtn || !lastEl || !nextEl || !remainingEl || !logEl) return;

  const shouldShow = timeLiveMode === 'live' && cardioplegiaReminderExpanded;
  const crossClampRow = document.querySelector('[data-time-event-type="x-clamp"]');
  const reminderHome = document.getElementById('cardioplegia-reminder-home');
  if (shouldShow && crossClampRow) crossClampRow.after(root);
  else if (reminderHome && root.parentElement !== reminderHome) reminderHome.appendChild(root);
  root.classList.toggle('hidden', !shouldShow);
  const toggleButton = document.getElementById('cardioplegia-reminder-toggle');
  if (toggleButton) {
    toggleButton.classList.toggle('hidden', timeLiveMode !== 'live');
    toggleButton.classList.toggle('flex', timeLiveMode === 'live');
    toggleButton.setAttribute('aria-expanded', String(shouldShow));
  }
  if (customInput && document.activeElement !== customInput) customInput.value = cardioplegiaReminderState.customIntervalMinutes || '';
  document.getElementById('cardioplegia-custom-fields')?.classList.toggle('hidden', cardioplegiaReminderState.selectedPreset !== 'custom');
  document.getElementById('cardioplegia-custom-fields')?.classList.toggle('flex', cardioplegiaReminderState.selectedPreset === 'custom');
  updateCardioplegiaPresetUi();

  const intervalMinutes = getCardioplegiaIntervalMinutes();
  const needsCustom = cardioplegiaReminderState.selectedPreset === 'custom';
  const hasInvalidCustom = needsCustom && !validateCardioplegiaInterval(cardioplegiaReminderState.customIntervalMinutes);
  if (validationEl) validationEl.textContent = hasInvalidCustom ? 'Enter a custom interval from 1 to 180 min.' : '';
  completeBtn.disabled = !intervalMinutes || hasInvalidCustom;
  if (undoBtn) undoBtn.disabled = cardioplegiaReminderState.doseLog.length === 0;
  if (clearLogBtn) clearLogBtn.disabled = cardioplegiaReminderState.doseLog.length === 0;

  lastEl.textContent = formatCardioplegiaClock(cardioplegiaReminderState.lastCompletedAtEpoch);
  nextEl.textContent = formatCardioplegiaClock(cardioplegiaReminderState.nextDueAtEpoch);
  const status = getCardioplegiaStatus(Date.now());
  updateCardioplegiaStatusBadge(status);

  remainingEl.classList.remove('text-rose-600', 'dark:text-rose-300', 'text-amber-700', 'dark:text-amber-200', 'text-accent-700', 'dark:text-accent-300');
  if (status.remainingMs == null) {
    remainingEl.textContent = '—';
  } else if (status.remainingMs < 0) {
    remainingEl.textContent = `Overdue: +${formatCardioplegiaDuration(status.remainingMs)}`;
    remainingEl.classList.add('text-rose-600', 'dark:text-rose-300');
  } else {
    remainingEl.textContent = formatCardioplegiaDuration(status.remainingMs);
    if (status.label === 'Due soon') remainingEl.classList.add('text-amber-700', 'dark:text-amber-200');
    else remainingEl.classList.add('text-accent-700', 'dark:text-accent-300');
  }

  renderCardioplegiaShortcut();
  if (!cardioplegiaReminderState.doseLog.length) {
    logEl.textContent = 'No completed doses yet.';
    return;
  }
  const recentLog = cardioplegiaReminderState.doseLog.slice(-5);
  const moreCount = cardioplegiaReminderState.doseLog.length - recentLog.length;
  const logText = recentLog.map(formatCardioplegiaClock).join(', ');
  logEl.textContent = `Dose log: ${logText}${moreCount > 0 ? `, +${moreCount} more` : ''}`;
  renderCardioplegiaShortcut();
}

function restoreCardioplegiaFromLastLogEntry() {
  const latestCompletedAtEpoch = cardioplegiaReminderState.doseLog[cardioplegiaReminderState.doseLog.length - 1] || null;
  cardioplegiaReminderState.lastCompletedAtEpoch = latestCompletedAtEpoch;
  cardioplegiaReminderState.nextDueAtEpoch = latestCompletedAtEpoch && getCardioplegiaIntervalMinutes()
    ? latestCompletedAtEpoch + getCardioplegiaIntervalMinutes() * 60000
    : null;
}

function initCardioplegiaReminder() {
  const root = document.getElementById('cardioplegia-reminder');
  if (!root) return;
  const customInput = document.getElementById('cardioplegia-custom-interval');
  const completeBtn = document.getElementById('cardioplegia-complete');
  const undoBtn = document.getElementById('cardioplegia-undo');
  const resetBtn = document.getElementById('cardioplegia-reset');
  const clearLogBtn = document.getElementById('cardioplegia-clear-log');

  loadCardioplegiaReminderState();

  document.querySelectorAll('.cardioplegia-preset').forEach(button => {
    button.addEventListener('click', () => {
      const preset = button.dataset.preset;
      cardioplegiaReminderState.selectedPreset = preset;
      if (preset !== 'custom') {
        cardioplegiaReminderState.intervalMinutes = Number(button.dataset.minutes);
      } else {
        const customMinutes = validateCardioplegiaInterval(cardioplegiaReminderState.customIntervalMinutes);
        if (customMinutes) cardioplegiaReminderState.intervalMinutes = customMinutes;
      }
      if (cardioplegiaReminderState.lastCompletedAtEpoch && getCardioplegiaIntervalMinutes()) {
        cardioplegiaReminderState.nextDueAtEpoch = cardioplegiaReminderState.lastCompletedAtEpoch + getCardioplegiaIntervalMinutes() * 60000;
      }
      saveCardioplegiaReminderState();
      renderCardioplegiaReminder();
      renderTimeCaseSummary();
      if (preset === 'custom') customInput?.focus();
    });
  });

  if (customInput) {
    customInput.addEventListener('input', () => {
      cardioplegiaReminderState.selectedPreset = 'custom';
      cardioplegiaReminderState.customIntervalMinutes = customInput.value;
      const customMinutes = validateCardioplegiaInterval(customInput.value);
      if (customMinutes) {
        cardioplegiaReminderState.intervalMinutes = customMinutes;
        if (cardioplegiaReminderState.lastCompletedAtEpoch) cardioplegiaReminderState.nextDueAtEpoch = cardioplegiaReminderState.lastCompletedAtEpoch + customMinutes * 60000;
      }
      saveCardioplegiaReminderState();
      renderCardioplegiaReminder();
      renderTimeCaseSummary();
    });
  }

  if (completeBtn) completeBtn.addEventListener('click', () => completeCardioplegiaDose('card'));

  if (undoBtn) {
    undoBtn.addEventListener('click', () => {
      cardioplegiaReminderState.doseLog.pop();
      restoreCardioplegiaFromLastLogEntry();
      saveCardioplegiaReminderState();
      renderCardioplegiaReminder();
      renderTimeCaseSummary();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      cardioplegiaReminderState.lastCompletedAtEpoch = null;
      cardioplegiaReminderState.nextDueAtEpoch = null;
      saveCardioplegiaReminderState();
      renderCardioplegiaReminder();
      renderTimeCaseSummary();
    });
  }

  if (clearLogBtn) {
    clearLogBtn.addEventListener('click', () => {
      if (!window.confirm('Clear cardioplegia dose log?')) return;
      cardioplegiaReminderState.doseLog = [];
      saveCardioplegiaReminderState();
      renderCardioplegiaReminder();
      renderTimeCaseSummary();
    });
  }


  if (cardioplegiaReminderTickId) window.clearInterval(cardioplegiaReminderTickId);
  cardioplegiaReminderTickId = window.setInterval(renderCardioplegiaReminder, 1000);
  renderCardioplegiaReminder();
}

function initTimeCalculator() {
  document.querySelectorAll('input[list="time-suggestions"]').forEach(input => {
    input.dataset.listId = input.getAttribute('list');
    input.removeAttribute('list');
    input.addEventListener('blur', () => {
      if (input.dataset.listId) input.removeAttribute('list');
    });
  });

  renderTimeRows();
  loadTimeLiveState();

  const recordModeBtn = document.getElementById('time-mode-record');
  const liveModeBtn = document.getElementById('time-mode-live');
  const transplantModeBtn = document.getElementById('time-mode-transplant');
  const newCaseBtn = document.getElementById('time-new-case');
  const addRowBtn = document.getElementById('time-add-row');
  const summaryCopyBtn = document.getElementById('time-summary-copy');
  const continueCaseBtn = document.getElementById('time-case-continue');
  const startNewCaseBtn = document.getElementById('time-case-start-new');

  if (recordModeBtn) recordModeBtn.addEventListener('click', () => setTimeLiveMode('record'));
  if (liveModeBtn) liveModeBtn.addEventListener('click', () => setTimeLiveMode('live'));
  if (transplantModeBtn) transplantModeBtn.addEventListener('click', () => setTimeLiveMode('transplant'));
  if (addRowBtn) addRowBtn.addEventListener('click', addTimeEventRow);
  if (summaryCopyBtn) summaryCopyBtn.addEventListener('click', copyTimeCaseSummary);
  if (newCaseBtn) {
    newCaseBtn.addEventListener('click', () => {
      if (!window.confirm('Clear all Time Calculator case data and start a new case? Interval preferences will be kept.')) return;
      clearTimecalcCaseData({ keepPreferences: true });
    });
  }
  if (continueCaseBtn) {
    continueCaseBtn.addEventListener('click', () => {
      applyTimeCaseData(pendingTimeCaseData);
      pendingTimeCaseData = null;
      pendingTimeCaseIsStale = false;
      hideTimeCasePrompt();
      saveTimeCaseData();
    });
  }
  if (startNewCaseBtn) startNewCaseBtn.addEventListener('click', () => clearTimecalcCaseData({ keepPreferences: true }));

  initCardioplegiaReminder();
  initTransplantCalculator();
  setTimeLiveMode(timeLiveMode);
  initTimeLiveInterval();
  renderTimeCaseSummary();
}

// Transplant time management uses one value per clinical event so linked intervals
// (for example ice out as cold end and warm start) can never diverge.
function createDefaultTransplantState() {
  return {
    activeType: 'lung',
    lung: {
      donorAcc: '', pumpStart: '', pumpEnd: '', procedure: 'bilateral', firstSide: 'left', singleSide: 'left',
      sides: {
        left: { iceOut: '', anastomosisStart: '', reperfusion: '' },
        right: { iceOut: '', anastomosisStart: '', reperfusion: '' }
      }
    },
    heart: { donorAcc: '', iceOut: '', anastomosisStart: '', recipientAccRelease: '', pumpStart: '', pumpEnd: '' }
  };
}

function hasCompletedTransplantInterval(state, type) {
  if (!state) return false;
  if (type === 'heart') {
    const heart = state.heart || {};
    return [
      [heart.donorAcc, heart.iceOut],
      [heart.iceOut, heart.recipientAccRelease],
      [heart.anastomosisStart, heart.recipientAccRelease],
      [heart.pumpStart, heart.pumpEnd]
    ].some(([start, end]) => calculateElapsedMinutes(start, end) !== null);
  }
  const lung = state.lung || {};
  const activeSides = lung.procedure === 'single' ? [lung.singleSide] : ['left', 'right'];
  const pairs = [[lung.pumpStart, lung.pumpEnd]];
  activeSides.forEach(side => {
    const values = lung.sides?.[side] || {};
    pairs.push(
      [lung.donorAcc, values.iceOut],
      [values.iceOut, values.reperfusion],
      [values.anastomosisStart, values.reperfusion]
    );
  });
  return pairs.some(([start, end]) => calculateElapsedMinutes(start, end) !== null);
}

function normalizeStoredTransplantState(saved) {
  const defaults = createDefaultTransplantState();
  if (!saved || typeof saved !== 'object') return defaults;
  const validSide = value => value === 'left' || value === 'right';
  const clockValue = value => typeof value === 'string' ? value.slice(0, 5) : '';
  return {
    activeType: saved.activeType === 'heart' ? 'heart' : 'lung',
    lung: {
      donorAcc: clockValue(saved.lung?.donorAcc),
      pumpStart: clockValue(saved.lung?.pumpStart),
      pumpEnd: clockValue(saved.lung?.pumpEnd),
      procedure: saved.lung?.procedure === 'single' ? 'single' : 'bilateral',
      firstSide: validSide(saved.lung?.firstSide) ? saved.lung.firstSide : 'left',
      singleSide: validSide(saved.lung?.singleSide) ? saved.lung.singleSide : 'left',
      sides: {
        left: {
          iceOut: clockValue(saved.lung?.sides?.left?.iceOut),
          anastomosisStart: clockValue(saved.lung?.sides?.left?.anastomosisStart),
          reperfusion: clockValue(saved.lung?.sides?.left?.reperfusion)
        },
        right: {
          iceOut: clockValue(saved.lung?.sides?.right?.iceOut),
          anastomosisStart: clockValue(saved.lung?.sides?.right?.anastomosisStart),
          reperfusion: clockValue(saved.lung?.sides?.right?.reperfusion)
        }
      }
    },
    heart: {
      donorAcc: clockValue(saved.heart?.donorAcc),
      iceOut: clockValue(saved.heart?.iceOut),
      anastomosisStart: clockValue(saved.heart?.anastomosisStart),
      recipientAccRelease: clockValue(saved.heart?.recipientAccRelease),
      pumpStart: clockValue(saved.heart?.pumpStart),
      pumpEnd: clockValue(saved.heart?.pumpEnd)
    }
  };
}

function getTransplantStateSnapshot() {
  return normalizeStoredTransplantState(transplantState);
}

function hasTransplantCaseData(state) {
  if (!state || typeof state !== 'object') return false;
  const normalized = normalizeStoredTransplantState(state);
  const defaults = createDefaultTransplantState();
  const hasLungSetup = normalized.lung.procedure !== defaults.lung.procedure ||
    normalized.lung.firstSide !== defaults.lung.firstSide ||
    normalized.lung.singleSide !== defaults.lung.singleSide;
  const lungClocks = [
    normalized.lung.donorAcc,
    normalized.lung.pumpStart,
    normalized.lung.pumpEnd,
    ...Object.values(normalized.lung.sides).flatMap(side => [side.iceOut, side.anastomosisStart, side.reperfusion])
  ];
  const heartClocks = [
    normalized.heart.donorAcc,
    normalized.heart.iceOut,
    normalized.heart.anastomosisStart,
    normalized.heart.recipientAccRelease,
    normalized.heart.pumpStart,
    normalized.heart.pumpEnd
  ];
  // activeType is only a view preference, but lung procedure and side choices
  // are case-specific setup that must survive refresh before times are entered.
  return hasLungSetup || [...lungClocks, ...heartClocks].some(Boolean);
}

let transplantState = createDefaultTransplantState();

function parseClockMinutes(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return (hours * 60) + minutes;
}

function normalizeClockInput(value) {
  const trimmed = String(value || '').trim();
  if (/^\d{4}$/.test(trimmed)) {
    const formatted = `${trimmed.slice(0, 2)}:${trimmed.slice(2)}`;
    return parseClockMinutes(formatted) === null ? null : formatted;
  }
  if (/^\d{3}$/.test(trimmed)) {
    const formatted = `0${trimmed[0]}:${trimmed.slice(1)}`;
    return parseClockMinutes(formatted) === null ? null : formatted;
  }
  return parseClockMinutes(trimmed) === null ? null : trimmed;
}

function calculateElapsedMinutes(startTime, endTime) {
  const startMinutes = parseClockMinutes(startTime);
  const endMinutes = parseClockMinutes(endTime);
  if (startMinutes === null || endMinutes === null) return null;
  // Formula: end − start. When end is earlier, add one 24-hour midnight crossing.
  return endMinutes >= startMinutes
    ? endMinutes - startMinutes
    : (endMinutes + (24 * 60)) - startMinutes;
}

function formatTransplantDuration(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0) return '—';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${minutes} min (${hours}hr ${String(minutes % 60).padStart(2, '0')}min)`;
}

function formatTransplantDurationDisplay(minutes) {
  const formatted = formatTransplantDuration(minutes);
  const detailStart = formatted.indexOf(' (');
  if (detailStart < 0) return formatted;
  const minutesText = formatted.slice(0, detailStart);
  const hoursText = formatted.slice(detailStart + 1);
  return `${minutesText}<span class="ml-1 text-[11px] font-medium text-slate-500 dark:text-slate-300">${hoursText}</span>`;
}

function calculateTotalIschemicMinutes(coldStart, iceOut, reperfusion) {
  const coldMinutes = calculateElapsedMinutes(coldStart, iceOut);
  const warmMinutes = calculateElapsedMinutes(iceOut, reperfusion);
  // Total ischemic time = cold ischemic time + warm ischemic time.
  if (!Number.isInteger(coldMinutes) || !Number.isInteger(warmMinutes)) return null;
  const totalMinutes = coldMinutes + warmMinutes;
  // Clock-only entries cannot distinguish a second midnight crossing from
  // out-of-order data, so do not report an ambiguous total of 24 hours or more.
  return totalMinutes < 24 * 60 ? totalMinutes : null;
}

function transplantTotalIschemicCard(side) {
  const sideName = side === 'left' ? 'Left' : 'Right';
  const iceOutPath = `lung.sides.${side}.iceOut`;
  const reperfusionPath = `lung.sides.${side}.reperfusion`;
  const totalMinutes = calculateTotalIschemicMinutes(
    getTransplantPath('lung.donorAcc'),
    getTransplantPath(iceOutPath),
    getTransplantPath(reperfusionPath)
  );
  return `<section data-total-ischemic-side="${side}" class="${totalMinutes === null ? 'hidden ' : ''}rounded-xl border border-cyan-300 dark:border-cyan-700 bg-cyan-50 dark:bg-cyan-950/40 px-3 py-2.5">
    <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
      <h4 class="truncate text-sm font-semibold text-primary-900 dark:text-white">${sideName} Total Ischemic Time</h4>
      <span class="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">Cold + Warm</span>
      <output data-total-ischemic-result aria-live="polite" class="px-3 py-2 font-semibold text-primary-900 dark:text-white min-w-28">${totalMinutes === null ? '' : formatTransplantDurationDisplay(totalMinutes)}</output>
    </div>
  </section>`;
}

function transplantClockIcon() {
  return '<svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l2.5 2.5M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" /></svg>';
}

function transplantEventInput(path, label, value) {
  const invalid = Boolean(value) && parseClockMinutes(value) === null;
  return `<label class="block min-w-0 text-xs font-medium text-slate-600 dark:text-slate-300">
    <span class="mb-1.5 block break-words">${label}</span>
    <span class="grid min-w-0 grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-1.5">
      <input type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="HH:mm" value="${value}" data-transplant-path="${path}" aria-invalid="${invalid}" class="min-w-0 w-full h-10 rounded-xl border ${invalid ? 'border-rose-400 ring-1 ring-rose-400' : 'border-slate-200 dark:border-primary-700'} bg-white dark:bg-primary-800 px-3 py-2 text-sm text-slate-700 dark:text-slate-100 focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none" />
      <button type="button" data-transplant-now="${path}" class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-accent-500" aria-label="Enter current time for ${label}">${transplantClockIcon()}</button>
    </span>
    <span data-transplant-error="${path}" class="${invalid ? '' : 'hidden'} mt-1 block text-[11px] text-rose-600 dark:text-rose-300">Enter a valid 24-hour time (HH:mm).</span>
  </label>`;
}

function transplantDurationCard(title, startLabel, startPath, endLabel, endPath) {
  const start = getTransplantPath(startPath);
  const end = getTransplantPath(endPath);
  return `<section class="rounded-xl border border-slate-200 dark:border-primary-700 bg-white/80 dark:bg-primary-900 px-3 py-2.5">
    <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 sm:items-center">
      <div class="min-w-0"><h4 class="text-sm font-semibold text-primary-900 dark:text-white">${title}</h4><span class="text-[11px] text-slate-500 dark:text-slate-400">${startLabel} → ${endLabel}</span></div>
      <div class="min-w-0 font-mono text-xs font-semibold text-slate-600 dark:text-slate-300"><span data-duration-start="${startPath}">${start || '—'}</span> – <span data-duration-end="${endPath}">${end || '—'}</span></div>
      <output data-duration-result data-duration-start-path="${startPath}" data-duration-end-path="${endPath}" class="rounded-lg bg-accent-50 dark:bg-accent-950/30 px-3 py-2 font-semibold text-primary-900 dark:text-white sm:min-w-28">${formatTransplantDurationDisplay(calculateElapsedMinutes(start, end))}</output>
    </div>
  </section>`;
}

function renderLungSide(side, order) {
  const values = transplantState.lung.sides[side];
  const sideName = side === 'left' ? 'Left' : 'Right';
  const prefix = `lung.sides.${side}`;
  return `<article class="min-w-0 rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4 space-y-3">
    <h3 class="text-base font-semibold text-primary-900 dark:text-white">${sideName} Lung <span class="text-xs text-accent-700 dark:text-accent-300">· ${order}</span></h3>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      ${transplantEventInput(`${prefix}.iceOut`, `${sideName} lung ice out`, values.iceOut)}
      ${transplantEventInput(`${prefix}.anastomosisStart`, `${sideName} lung anastomosis start`, values.anastomosisStart)}
      ${transplantEventInput(`${prefix}.reperfusion`, `${sideName} lung reperfusion`, values.reperfusion)}
    </div>
    <div class="grid grid-cols-1 gap-2">
      ${transplantDurationCard('Cold Ischemic Time', 'Donor ACC', 'lung.donorAcc', 'Ice out', `${prefix}.iceOut`)}
      ${transplantDurationCard('Warm Ischemic Time', 'Ice out', `${prefix}.iceOut`, 'Reperfusion', `${prefix}.reperfusion`)}
      ${transplantDurationCard('Anastomosis Time', 'Anastomosis start', `${prefix}.anastomosisStart`, 'Reperfusion', `${prefix}.reperfusion`)}
      ${transplantTotalIschemicCard(side)}
    </div>
  </article>`;
}

function getLungSidesInDisplayOrder() {
  const lung = transplantState.lung;
  if (lung.procedure === 'single') return [lung.singleSide];
  return lung.firstSide === 'left' ? ['left', 'right'] : ['right', 'left'];
}

function renderTransplantSummary() {
  const summary = buildTransplantSummary(transplantState.activeType);
  return `<section id="transplant-case-summary" class="relative rounded-2xl border border-slate-200 dark:border-primary-800 bg-white/80 dark:bg-primary-900/50 p-4 space-y-3">
    <div class="pr-12"><h3 class="text-sm font-semibold text-primary-900 dark:text-white">Transplant Case Summary</h3><p class="text-[11px] text-slate-500 dark:text-slate-400">Review and copy completed transplant times. Do not include patient identifiers.</p></div>
    <button id="transplant-summary-copy" type="button" class="absolute right-2 top-2 inline-flex h-10 w-10 items-center justify-center rounded-lg border-0 bg-transparent text-slate-400 shadow-none hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-primary-800 dark:hover:text-slate-200 focus:ring-2 focus:ring-accent-500 focus:ring-offset-2 dark:focus:ring-offset-primary-900" aria-label="Copy transplant case summary" title="Copy summary"><svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7.5V6A2.5 2.5 0 0110.5 3.5H18A2.5 2.5 0 0120.5 6v7.5A2.5 2.5 0 0118 16h-1.5M6 8h7.5A2.5 2.5 0 0116 10.5V18a2.5 2.5 0 01-2.5 2.5H6A2.5 2.5 0 013.5 18v-7.5A2.5 2.5 0 016 8z" /></svg></button>
    <textarea id="transplant-summary-preview" readonly rows="9" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 px-3 py-2 font-mono text-xs leading-relaxed text-slate-700 dark:text-slate-100 focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none" aria-label="Transplant case summary">${summary}</textarea>
    <span id="transplant-summary-status" class="block min-h-4 text-[11px] font-semibold text-slate-500 dark:text-slate-400" aria-live="polite"></span>
  </section>`;
}

function renderLungTransplant() {
  const lung = transplantState.lung;
  const sides = getLungSidesInDisplayOrder();
  return `<div class="space-y-4">
    <div class="rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4 space-y-4">
      <h3 class="text-base font-semibold text-primary-900 dark:text-white">Lung transplant setup</h3>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label class="text-xs font-medium text-slate-600 dark:text-slate-300">Transplant type<select data-transplant-setting="procedure" class="mt-1.5 h-10 w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3"><option value="bilateral" ${lung.procedure === 'bilateral' ? 'selected' : ''}>Bilateral</option><option value="single" ${lung.procedure === 'single' ? 'selected' : ''}>Single</option></select></label>
        ${lung.procedure === 'bilateral' ? `<label class="text-xs font-medium text-slate-600 dark:text-slate-300">First implanted lung<select data-transplant-setting="firstSide" class="mt-1.5 h-10 w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3"><option value="left" ${lung.firstSide === 'left' ? 'selected' : ''}>Left first</option><option value="right" ${lung.firstSide === 'right' ? 'selected' : ''}>Right first</option></select></label>` : `<label class="text-xs font-medium text-slate-600 dark:text-slate-300">Implanted side<select data-transplant-setting="singleSide" class="mt-1.5 h-10 w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3"><option value="left" ${lung.singleSide === 'left' ? 'selected' : ''}>Left</option><option value="right" ${lung.singleSide === 'right' ? 'selected' : ''}>Right</option></select></label>`}
        ${transplantEventInput('lung.donorAcc', 'Donor ACC Time', lung.donorAcc)}
      </div>
    </div>
    <div class="grid grid-cols-1 gap-4">${sides.map((side, index) => renderLungSide(side, lung.procedure === 'single' ? 'Single' : `${index + 1}${index === 0 ? 'st' : 'nd'}`)).join('')}</div>
    <section class="rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4 space-y-3">
      <h3 class="text-base font-semibold text-primary-900 dark:text-white">Pump Time</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${transplantEventInput('lung.pumpStart', 'Pump start', lung.pumpStart)}${transplantEventInput('lung.pumpEnd', 'Pump end', lung.pumpEnd)}</div>
      ${transplantDurationCard('Pump Time', 'Pump start', 'lung.pumpStart', 'Pump end', 'lung.pumpEnd')}
    </section>
    ${renderTransplantSummary()}
  </div>`;
}

function renderHeartTransplant() {
  const heart = transplantState.heart;
  return `<div class="space-y-4">
    <div class="rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4">${transplantEventInput('heart.donorAcc', 'Donor ACC Time', heart.donorAcc)}</div>
    <div class="rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4 space-y-4">
      <h3 class="text-base font-semibold text-primary-900 dark:text-white">Heart transplant events</h3>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">${transplantEventInput('heart.iceOut', 'Heart ice out', heart.iceOut)}${transplantEventInput('heart.anastomosisStart', 'Anastomosis start', heart.anastomosisStart)}${transplantEventInput('heart.recipientAccRelease', 'Recipient ACC release', heart.recipientAccRelease)}</div>
    </div>
    <div class="space-y-2">
      ${transplantDurationCard('Cold Ischemic Time', 'Donor ACC', 'heart.donorAcc', 'Heart ice out', 'heart.iceOut')}
      ${transplantDurationCard('Warm Ischemic Time', 'Heart ice out', 'heart.iceOut', 'Recipient ACC release', 'heart.recipientAccRelease')}
      ${transplantDurationCard('Anastomosis Time', 'Anastomosis start', 'heart.anastomosisStart', 'Recipient ACC release', 'heart.recipientAccRelease')}
    </div>
    <section class="rounded-2xl border border-slate-200 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/50 p-4 space-y-3">
      <h3 class="text-base font-semibold text-primary-900 dark:text-white">Pump Time</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${transplantEventInput('heart.pumpStart', 'Pump start', heart.pumpStart)}${transplantEventInput('heart.pumpEnd', 'Pump end', heart.pumpEnd)}</div>
      ${transplantDurationCard('Pump Time', 'Pump start', 'heart.pumpStart', 'Pump end', 'heart.pumpEnd')}
    </section>
    ${renderTransplantSummary()}
  </div>`;
}

function getTransplantPath(path) {
  return path.split('.').reduce((value, key) => value?.[key], transplantState) || '';
}

function setTransplantPath(path, value) {
  const keys = path.split('.');
  const finalKey = keys.pop();
  const target = keys.reduce((object, key) => object[key], transplantState);
  target[finalKey] = value;
}

function summaryDuration(start, end) {
  return formatTransplantDuration(calculateElapsedMinutes(start, end));
}

function getValidSummaryClock(value) {
  return normalizeClockInput(value) || '—';
}

function hasInvalidTransplantClock(type) {
  const state = type === 'heart' ? transplantState.heart : transplantState.lung;
  const activeLungSideClocks = type === 'lung'
    ? getLungSidesInDisplayOrder().flatMap(side => {
      const values = state.sides[side];
      return [values.iceOut, values.anastomosisStart, values.reperfusion];
    })
    : [];
  const clocks = type === 'heart'
    ? [state.donorAcc, state.iceOut, state.anastomosisStart, state.recipientAccRelease, state.pumpStart, state.pumpEnd]
    : [state.donorAcc, state.pumpStart, state.pumpEnd, ...activeLungSideClocks];
  return clocks.some(value => Boolean(value) && normalizeClockInput(value) === null);
}

function buildTransplantSummary(type) {
  if (type === 'heart') {
    const heart = transplantState.heart;
    return ['Heart Transplant Time Summary', '', `Donor ACC Time: ${getValidSummaryClock(heart.donorAcc)}`, `Heart ice out: ${getValidSummaryClock(heart.iceOut)}`, `Anastomosis start: ${getValidSummaryClock(heart.anastomosisStart)}`, `Recipient ACC release: ${getValidSummaryClock(heart.recipientAccRelease)}`, '', `Cold Ischemic Time: ${summaryDuration(heart.donorAcc, heart.iceOut)}`, `Warm Ischemic Time: ${summaryDuration(heart.iceOut, heart.recipientAccRelease)}`, `Anastomosis Time: ${summaryDuration(heart.anastomosisStart, heart.recipientAccRelease)}`, '', `Pump start: ${getValidSummaryClock(heart.pumpStart)}`, `Pump end: ${getValidSummaryClock(heart.pumpEnd)}`, `Pump Time: ${summaryDuration(heart.pumpStart, heart.pumpEnd)}`].join('\n');
  }
  const lung = transplantState.lung;
  const lines = ['Lung Transplant Time Summary', `Procedure: ${lung.procedure === 'bilateral' ? 'Bilateral' : 'Single'}`];
  lines.push(lung.procedure === 'bilateral' ? `Implant order: ${lung.firstSide === 'left' ? 'Left first' : 'Right first'}` : `Implanted side: ${lung.singleSide === 'left' ? 'Left' : 'Right'}`, '', `Donor ACC Time: ${getValidSummaryClock(lung.donorAcc)}`);
  getLungSidesInDisplayOrder().forEach((side, index) => {
    const values = lung.sides[side];
    const sideName = side === 'left' ? 'Left' : 'Right';
    const order = lung.procedure === 'single' ? 'Single' : `${index + 1}${index === 0 ? 'st' : 'nd'}`;
    const totalIschemicMinutes = calculateTotalIschemicMinutes(lung.donorAcc, values.iceOut, values.reperfusion);
    lines.push('', `${sideName} Lung · ${order}`, `Ice out: ${getValidSummaryClock(values.iceOut)}`, `Anastomosis start: ${getValidSummaryClock(values.anastomosisStart)}`, `Reperfusion: ${getValidSummaryClock(values.reperfusion)}`, `Cold Ischemic Time: ${summaryDuration(lung.donorAcc, values.iceOut)}`, `Warm Ischemic Time: ${summaryDuration(values.iceOut, values.reperfusion)}`, `Total Ischemic Time: ${formatTransplantDuration(totalIschemicMinutes)}`, `Anastomosis Time: ${summaryDuration(values.anastomosisStart, values.reperfusion)}`);
  });
  lines.push('', `Pump start: ${getValidSummaryClock(lung.pumpStart)}`, `Pump end: ${getValidSummaryClock(lung.pumpEnd)}`, `Pump Time: ${summaryDuration(lung.pumpStart, lung.pumpEnd)}`);
  return lines.join('\n');
}

function updateTransplantDerivedDisplays() {
  const status = document.getElementById('transplant-summary-status');
  if (status) status.textContent = '';
  document.querySelectorAll('[data-duration-start]').forEach(element => { element.textContent = getTransplantPath(element.dataset.durationStart) || '—'; });
  document.querySelectorAll('[data-duration-end]').forEach(element => { element.textContent = getTransplantPath(element.dataset.durationEnd) || '—'; });
  document.querySelectorAll('[data-duration-result]').forEach(element => {
    const minutes = calculateElapsedMinutes(getTransplantPath(element.dataset.durationStartPath), getTransplantPath(element.dataset.durationEndPath));
    element.innerHTML = formatTransplantDurationDisplay(minutes);
  });
  document.querySelectorAll('[data-total-ischemic-side]').forEach(element => {
    const side = element.dataset.totalIschemicSide;
    const totalMinutes = calculateTotalIschemicMinutes(
      getTransplantPath('lung.donorAcc'),
      getTransplantPath(`lung.sides.${side}.iceOut`),
      getTransplantPath(`lung.sides.${side}.reperfusion`)
    );
    element.classList.toggle('hidden', totalMinutes === null);
    const result = element.querySelector('[data-total-ischemic-result]');
    if (result) result.innerHTML = totalMinutes === null ? '' : formatTransplantDurationDisplay(totalMinutes);
  });
  const preview = document.getElementById('transplant-summary-preview');
  if (preview) preview.value = buildTransplantSummary(transplantState.activeType);
}

function renderTransplantCalculator() {
  const root = document.getElementById('transplant-calculator');
  if (!root) return;
  root.innerHTML = transplantState.activeType === 'lung' ? renderLungTransplant() : renderHeartTransplant();
  document.querySelectorAll('.transplant-type-btn').forEach(button => {
    const active = button.id === `transplant-type-${transplantState.activeType}`;
    button.setAttribute('aria-selected', String(active));
    button.classList.toggle('bg-accent-600', active);
    button.classList.toggle('text-white', active);
    button.classList.toggle('shadow-sm', active);
    button.classList.toggle('font-bold', active);
    button.classList.toggle('text-slate-600', !active);
    button.classList.toggle('dark:text-slate-200', !active);
  });
}

async function copyTransplantSummary(isTrustedInteraction = false) {
  const preview = document.getElementById('transplant-summary-preview');
  const status = document.getElementById('transplant-summary-status');
  if (!preview || !status) return;
  if (hasInvalidTransplantClock(transplantState.activeType)) {
    status.textContent = 'Fix invalid time fields before copying.';
    return;
  }
  const copied = await copyTextWithFallback(preview.value, () => {
      preview.focus();
      preview.select();
      const fallbackSucceeded = Boolean(document.execCommand && document.execCommand('copy'));
      preview.setSelectionRange(0, 0);
      return fallbackSucceeded;
  });
  if (copied) {
    status.textContent = 'Summary copied.';
    window.perfusionCalculatorAnalytics?.copy('timecalc', 'transplant', isTrustedInteraction);
  } else {
    status.textContent = 'Unable to copy. Select the summary and copy it manually.';
  }
}

function initTransplantCalculator() {
  const root = document.getElementById('time-transplant-content');
  if (!root) return;
  document.getElementById('transplant-type-lung')?.addEventListener('click', () => { transplantState.activeType = 'lung'; renderTransplantCalculator(); saveTimeLiveState(); });
  document.getElementById('transplant-type-heart')?.addEventListener('click', () => { transplantState.activeType = 'heart'; renderTransplantCalculator(); saveTimeLiveState(); });
  root.addEventListener('input', event => {
    const path = event.target.dataset?.transplantPath;
    if (!path) return;
    const digits = event.target.value.replace(/\D/g, '').slice(0, 4);
    let nextValue = event.target.value;
    if (!event.target.value.includes(':')) nextValue = digits.length === 4 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
    event.target.value = nextValue;
    setTransplantPath(path, nextValue);
    const invalid = Boolean(nextValue) && parseClockMinutes(nextValue) === null && digits.length >= 4;
    event.target.setAttribute('aria-invalid', String(invalid));
    event.target.classList.toggle('border-rose-400', invalid);
    event.target.classList.toggle('ring-1', invalid);
    event.target.classList.toggle('ring-rose-400', invalid);
    document.querySelector(`[data-transplant-error="${path}"]`)?.classList.toggle('hidden', !invalid);
    updateTransplantDerivedDisplays();
    saveTimeLiveState();
  });
  root.addEventListener('focusout', event => {
    const path = event.target.dataset?.transplantPath;
    if (!path || !event.target.value) return;
    const normalized = normalizeClockInput(event.target.value);
    if (normalized !== null) {
      event.target.value = normalized;
      setTransplantPath(path, normalized);
      event.target.setAttribute('aria-invalid', 'false');
      document.querySelector(`[data-transplant-error="${path}"]`)?.classList.add('hidden');
      updateTransplantDerivedDisplays();
      saveTimeLiveState();
    } else {
      event.target.setAttribute('aria-invalid', 'true');
      event.target.classList.add('border-rose-400', 'ring-1', 'ring-rose-400');
      document.querySelector(`[data-transplant-error="${path}"]`)?.classList.remove('hidden');
    }
  });
  root.addEventListener('change', event => {
    const setting = event.target.dataset?.transplantSetting;
    if (!setting) return;
    transplantState.lung[setting] = event.target.value;
    renderTransplantCalculator();
    saveTimeLiveState();
  });
  root.addEventListener('click', event => {
    const nowButton = event.target.closest('[data-transplant-now]');
    if (nowButton) {
      const now = new Date();
      setTransplantPath(nowButton.dataset.transplantNow, `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
      renderTransplantCalculator();
      saveTimeLiveState();
      return;
    }
    if (event.target.closest('#transplant-summary-copy')) copyTransplantSummary(event.isTrusted);
  });
  renderTransplantCalculator();
}

if (typeof window !== 'undefined') {
  window.calculateElapsedMinutes = calculateElapsedMinutes;
  window.normalizeClockInput = normalizeClockInput;
  window.buildTransplantSummary = buildTransplantSummary;
  window.formatDuration = formatDuration;
  window.formatTransplantDuration = formatTransplantDuration;
  window.createDefaultTransplantState = createDefaultTransplantState;
  window.normalizeStoredTransplantState = normalizeStoredTransplantState;
}

// -----------------------------
// Contact actions
// -----------------------------
function setupContactActions() {
  const email = 'admin@perfusiontools.com';
  const copyBtn = el('contact-copy');
  const toast = el('contact-toast');
  const emailText = el('contact-email');

  if (emailText) {
    emailText.textContent = email;
    emailText.setAttribute('href', `mailto:${email}`);
  }

  const showToast = (message) => {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('opacity-0', 'translate-y-2', 'pointer-events-none', 'hidden');
    setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-2', 'pointer-events-none');
      setTimeout(() => toast.classList.add('hidden'), 250);
    }, 2000);
  };

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(email);
        } else {
          const ta = document.createElement('textarea');
          ta.value = email;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        showToast('Copied!');
      } catch (err) {
        showToast('Copy failed');
      }
    });
  }
}

// -----------------------------
// Bundled quick-reference data (inlined to keep single runtime script)
// -----------------------------
/**
 * @typedef {Object} QuickReferenceReference
 * @property {string} label
 * @property {string=} url
 */

/**
 * @typedef {Object} QuickReferenceCard
 * @property {string} id
 * @property {string} title
 * @property {string} value
 * @property {string} unit
 * @property {string=} notes
 * @property {string=} info
 * @property {string=} copyText
 * @property {{label: string, url?: string}[]=} references
 * @property {string=} lastReviewed
 * @property {{min: number, max: number}=} range
 */

/**
 * @typedef {Object} QuickReferenceTab
 * @property {string} id
 * @property {string} label
 * @property {QuickReferenceCard[]} cards
 * @property {{adult?: QuickReferenceCard[], pediatric?: QuickReferenceCard[]}=} profiles
 * @property {{durations: number[], defaultDuration: number, endpointText: string}=} calculator
 * @property {{title: string, subtitle: string, guidance: string}=} intro
 * @property {{label: string, value: string, unit?: string}=} tableColumns
 * @property {{label: string, rangeLabel: string, unitLabel: string, range: {min: number, max: number}}=} miniCalculator
 * @property {{id: string, label: string, pediatric: string, adult: string, notes?: string, highlight?: string}[]=} tableRows
 * @property {string=} checklist
 * @property {string=} durationColumnLabel
 * @property {string[]=} footnotes
 */

/** @type {{tabs: QuickReferenceTab[]}} */
window.quickReferenceData = {
  tabs: [
    {
      id: 'acp',
      label: 'ACP',
      profiles: {
        adult: [
          {
            id: 'acp-adult-flow',
            title: 'Flow rate',
            value: '8–12',
            unit: 'mL/kg/min',
            info: 'Both underperfusion and overperfusion impaired neurologic function in experimental studies; titrate with monitoring.',
            lastReviewed: '2026-11-27',
            range: { min: 8, max: 12 }
          },
          {
            id: 'acp-adult-pressure',
            title: 'Perfusion pressure',
            value: '40–60',
            unit: 'mmHg',
            info: 'Right radial artery pressure reference.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-adult-temp',
            title: 'Perfusate temp',
            value: '23–28',
            unit: '°C',
            notes: 'Moderate hypothermia',
            info: 'Circulatory arrest at moderate hypothermia (20.1–28°C) with ACP should be considered for arch reconstruction (EACTS 2024, Class IIa, Level B).',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-adult-ph',
            title: 'pH management',
            value: 'Alpha-stat',
            unit: '',
            info: 'Favored over pH-stat in adults under high-moderate hypothermia (EACTS 2024, Class IIa, Level B); reported to preserve cerebral autoregulation.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-adult-duration',
            title: 'Duration',
            value: 'Up to ~80',
            unit: 'min (observed)',
            notes: 'Elective observational data; not a safety limit',
            info: 'In 2,008 elective arch cases with ACP, circulatory arrest up to at least 80 min was not associated with a significant increase in mortality or permanent stroke. No universal safe limit is established. If >40–50 min is expected, consider bilateral ACP.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-adult-monitoring',
            title: 'Monitoring',
            value: 'NIRS (rSO₂), EEG',
            unit: '',
            info: 'Confirm left-right balance with bilateral NIRS.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-adult-hct',
            title: 'Hct',
            value: '25–30',
            unit: '%',
            lastReviewed: '2026-11-27'
          }
        ],
        pediatric: [
          {
            id: 'acp-peds-flow',
            title: 'Flow rate',
            value: '40–80',
            unit: 'mL/kg/min',
            notes: 'Reference 50–64',
            info: 'Mean 46 ± 6 mL/kg/min at ~25°C in children <5 y (72% neonates); 56.6 ± 10.6 mL/kg/min at 18°C in neonates. <30 mL/kg/min is inadequate for many patients.',
            lastReviewed: '2026-11-27',
            range: { min: 40, max: 80 }
          },
          {
            id: 'acp-peds-pressure',
            title: 'Perfusion pressure',
            value: 'Titrate',
            unit: '',
            notes: 'Often 20–25 mmHg reported',
            info: 'Higher MAP targets are used in some centers; adjust per protocol/monitoring site.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-peds-temp',
            title: 'Perfusate temp',
            value: '18–25',
            unit: '°C',
            info: 'Reported ACP temperatures range from 18°C to ~25°C. One cohort at ~25°C reported preserved cerebral oxygenation; deep hypothermia with ACP has been typical in North American practice.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-peds-ph',
            title: 'pH management',
            value: 'pH-stat',
            unit: '',
            info: 'Should be considered for neonates and infants undergoing hypothermia during CPB (AmSECT pediatric Guideline 9.1).',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-peds-duration',
            title: 'Duration',
            value: 'No fixed limit',
            unit: '',
            notes: 'Observed: median 48 (10–123) at ~25°C; 71 ± 28 at 18°C',
            info: 'No universal safe ACP duration is established. Observed times vary with protocol and temperature.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-peds-monitoring',
            title: 'Monitoring',
            value: 'NIRS, EEG',
            unit: '',
            notes: 'TCD optional',
            info: 'Use baseline/trend changes and bilateral symmetry rather than absolute values.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'acp-peds-hct',
            title: 'Hct',
            value: '30–35',
            unit: '%',
            info: 'Neonatal/infant arch ACP + hypothermia commonly uses Hct 30–35% (adjust per protocol/NIRS/EEG).',
            lastReviewed: '2026-11-27'
          }
        ]
      }
    },
    {
      id: 'rcp',
      label: 'RCP',
      cards: [
        {
          id: 'rcp-svc-pressure',
          title: 'SVC pressure',
          value: '~20–25',
          unit: 'mmHg',
          notes: 'Maintenance reference',
          info: 'Pressure-regulated RCP; adjust to measurement site and neuromonitoring. Excess pressure increases brain edema risk.',
          lastReviewed: '2026-11-27'
        },
          {
            id: 'rcp-flow',
            title: 'Flow rate',
            value: '300–500',
            unit: 'mL/min',
            notes: 'Pressure-driven (SVC ~20–25)',
            info: 'Flow is titrated to pressure; 300–500 mL/min is commonly cited.',
            lastReviewed: '2026-11-27'
          },
          {
            id: 'rcp-monitoring',
            title: 'Monitoring',
            value: 'NIRS, EEG',
            unit: '',
            notes: 'TCD optional',
            info: 'Use baseline/trend changes and bilateral symmetry rather than absolute values.',
            lastReviewed: '2026-11-27'
          }
      ]
    },
    {
      id: 'tca',
      label: 'HCA',
      headerTitle: 'HCA by Temperature',
      durationColumnLabel: 'Model-estimated arrest time without cerebral perfusion',
      footnotes: [
        'Historical cerebral-metabolism model estimates (McCullough 1999), not clinically validated safe limits. Values in minutes. Published model points: 30°C ≈9, 25°C ≈14, 20°C ≈21, 15°C ≈31, 10°C ≈45. *Calculated here with the same model assumptions (5 min tolerated at 37°C; cerebral Q10 2.3): time = 5 × 2.3^((37 − T)/10), rounded to whole minutes. Temperature categories follow EACTS 2024 Table 3 (core rectal/bladder temperature); the 2013 consensus uses nasopharyngeal temperature.',
        'Hypothermia-only arrest estimates do not directly apply when ACP is used. Assess cerebral protection using perfusion adequacy and neuromonitoring. If lower-body perfusion is interrupted, consider lower-body ischemic time separately. Temperature alone does not define a universal safe duration.'
      ],
      tableRows: [
        {
          id: 'hca-28-30',
          temperature: '28–30<br>(Mild)',
          duration: '~9 (30°C) to ~11* (28°C)',
          notes: '—'
        },
        {
          id: 'hca-24-28',
          temperature: '24–28<br>(High-moderate)',
          duration: '~11* (28°C), ~14 (25°C), ~15* (24°C)',
          notes: '—'
        },
        {
          id: 'hca-20-24',
          temperature: '20–24<br>(Low-moderate)',
          duration: '~15* (24°C) to ~21 (20°C)',
          notes: '—'
        },
        {
          id: 'hca-18-20',
          temperature: '18–20 (Deep)',
          duration: '~21 (20°C) to ~24* (18°C)',
          notes: 'Guideline text: isolated deep HCA should not exceed 30–40 min (EACTS 2024)'
        },
        {
          id: 'hca-<18',
          temperature: '<18<br>(Deep; profound ≤14)',
          duration: '~24* (18°C), ~31 (15°C), ~45 (10°C)',
          notes: '—'
        }
      ]
    },
    {
      id: 'muf',
      label: 'MUF',
      intro: {
        title: 'MUF (Modified Ultrafiltration)',
        subtitle: 'Post-CPB hemoconcentration & fluid removal',
        guidance: '(Pediatric: consider unless contraindicated / Adult: high-risk or anaemic patients)'
      },
      tableColumns: {
        label: 'Parameter',
        pediatric: 'Pediatric (Consider unless contraindicated)',
        adult: 'Adult (High-risk or anaemic)',
        notes: 'Notes'
      },
      miniCalculator: {
        label: 'Pediatric MUF flow range',
        rangeLabel: 'Flow range',
        unitLabel: 'mL/min',
        range: { min: 10, max: 20 }
      },
      tableRows: [
        {
          id: 'muf-flow-rate',
          label: 'Blood flow through filter',
          pediatric: '10–20 mL/kg/min',
          adult: '150–300 mL/min (study protocol)',
          notes: 'Start slow, titrate to hemodynamics',
          highlight: 'pediatric'
        },
        {
          id: 'muf-duration',
          label: 'Duration',
          pediatric: '10–20 min or until goal',
          adult: '10–15 min',
          notes: 'Until target Hct or volume removed',
          highlight: 'pediatric'
        },
        {
          id: 'muf-target-hct',
          label: 'Target Hct',
          pediatric: '~35% (reported target)',
          adult: 'No established endpoint',
          notes: 'Or minimize transfusion/bleeding',
          highlight: 'pediatric'
        },
        {
          id: 'muf-circuit',
          label: 'Circuit',
          pediatric: 'A-V or V-V MUF',
          adult: 'A-V (cited studies)',
          notes: 'Heat exchanger in the MUF circuit is a listed safety measure',
          highlight: 'pediatric'
        },
        {
          id: 'muf-pressure',
          label: 'Pressure',
          pediatric: 'Arterial line always positive',
          adult: 'Arterial line always positive',
          notes: 'Negative pressure → air embolism risk!',
          highlight: 'pediatric'
        }
      ],
      checklist: 'Pre-MUF checklist: Unslave pump, warm exchanger, confirm air-free circuit, maintain positive arterial pressure.',
      cards: []
    },
    {
      id: 'temp',
      label: 'Temp',
      cards: [
        {
          id: 'temp-outlet-max',
          title: 'Arterial outlet max',
          value: '37',
          unit: '°C',
          notes: 'Do not exceed (avoid hyperthermia)',
          info: 'EACTS 2024: limit the oxygenator arterial outlet temperature to a maximum of 37°C (Class I, Level A). STS/SCA/AmSECT 2015: keep it below 37°C (Class I, Level C).',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-cooling-gradient',
          title: 'Cooling gradient',
          value: '≤10',
          unit: '°C',
          notes: 'Arterial outlet vs venous inflow',
          info: 'Do not exceed 10°C during cooling, to avoid generating gaseous emboli (STS/SCA/AmSECT 2015, Class I, Level C).',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-rewarm-gradient-warm',
          title: 'Rewarming gradient, outlet ≥30°C',
          value: '≤4',
          unit: '°C',
          notes: 'Arterial outlet vs venous inflow',
          info: 'Reasonable once the arterial outlet is ≥30°C (Class IIa, Level B). Never exceed 10°C during rewarming (Class I, Level C).',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-rewarm-gradient-cold',
          title: 'Rewarming gradient, outlet <30°C',
          value: '≤10',
          unit: '°C',
          notes: 'Arterial outlet vs venous inflow',
          info: 'A maximal 10°C gradient is reasonable while the arterial outlet is <30°C (Class IIa, Level C). 10°C is the upper limit throughout rewarming (Class I, Level C).',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-rewarm-rate',
          title: 'Rewarming rate',
          value: '≤0.5',
          unit: '°C/min',
          notes: 'When arterial outlet ≥30°C',
          info: 'STS/SCA/AmSECT 2015, Class IIa, Level B. EACTS 2024 notes that slower rewarming was associated with less postoperative cognitive dysfunction in four RCTs, without giving a numeric rate.',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-sites',
          title: 'Measurement sites',
          value: 'Outlet + NP/PA',
          unit: '',
          notes: 'Measure at several sites',
          info: 'Arterial outlet temperature is the cerebral surrogate during CPB and underestimates cerebral perfusate temperature during rewarming (Class I, Level C). NP or PA temperature is reasonable for weaning and just after CPB (Class IIa, Level C). EACTS 2024: continuous arterial outlet monitoring and simultaneous multi-site measurement (Class I, Level C).',
          lastReviewed: '2026-12-01'
        },
        {
          id: 'temp-weaning',
          title: 'Weaning temperature',
          value: 'No set target',
          unit: '',
          notes: 'Published evidence inconsistent',
          info: 'No optimal temperature for separation from CPB is recommended (STS/SCA/AmSECT 2015).',
          lastReviewed: '2026-12-01'
        }
      ],
      siteComparison: {
        title: 'Monitoring sites compared',
        intro: 'Each site compared with jugular bulb (brain) temperature during adult CPB. Body sites read warmer than the brain during cooling and cooler during rewarming; individual variation is large.',
        rows: [
          { site: 'Oxygenator arterial outlet', reading: 'Closest to brain temperature (smallest average discrepancy). Jugular bulb temperature matched it after about 3 min of cooling and about 17 min of rewarming.', refs: [25] },
          { site: 'Pulmonary artery', reading: 'Tracked brain temperature closely in deep hypothermic CPB (mean difference 0.3–0.5°C), but was unreliable during and for several minutes after cold cardioplegia.', refs: [26] },
          { site: 'Nasopharynx', reading: '1.6 ± 1.2°C below brain temperature about 15 min into rewarming; about 0.5°C below at the end of rewarming.', refs: [25] },
          { site: 'Esophagus', reading: '1.3 ± 1.2°C below brain temperature about 15 min into rewarming; about 0.5°C below at the end of rewarming. Against CPB venous blood: mean difference 0.36°C, limits of agreement ±2.46°C.', refs: [25, 27] },
          { site: 'Bladder', reading: 'Lags most: 3.0 ± 1.1°C above brain temperature early in cooling, 2.8–3.2°C below during rewarming, and still about 1.5–2.5°C below near the end.', refs: [25] },
          { site: 'Rectum', reading: '3.9 ± 0.9°C above brain temperature early in cooling, 2.2–3.0°C below during rewarming, and about 1.5–2.5°C below near the end.', refs: [25] }
        ],
        footnote: 'If bladder or rectal temperature is brought to 37°C, brain temperature is likely to be 2–4°C higher. Nasopharynx, esophagus, bladder and rectum data: adult CABG at about 30°C. Pulmonary artery data: deep hypothermic aortic surgery.'
      },
      tips: {
        title: 'Practical tips',
        subtitle: 'Bedside interpretation of the sources above, not guideline values.',
        items: [
          { text: 'The ≤4°C and ≤10°C gradient limits are defined between the oxygenator arterial outlet and venous inflow blood. A patient-site temperature is a stand-in, not the same measurement.', refs: [2] },
          { text: 'If venous inflow is not measured and you use a patient site (for example, the esophagus), keep the arterial outlet-to-patient gradient about 2–3°C tighter than the guideline limit. Esophageal and CPB venous blood temperature agreed on average but differed by up to about ±2.5°C in individual patients.', refs: [27] },
          { text: 'A slow-rewarming trial kept the nasopharyngeal-to-perfusate difference at ≤2°C (vs 4–6°C conventionally) and found better cognitive scores at 6 weeks.', refs: [28] },
          { text: 'The 37°C arterial outlet cap and the ≤0.5°C/min rewarming rate do not depend on venous inflow temperature and still apply.', refs: [1, 2] },
          { text: 'Do not use bladder or rectal temperature reaching 37°C as the rewarming endpoint; the brain is likely already 2–4°C warmer.', refs: [25] },
          { text: 'Pulmonary artery temperature was unreliable during and for several minutes after cold cardioplegia. Read other sites close to the heart, such as the esophagus, with the same caution.', refs: [26] },
          { text: 'Check whether your oxygenator has a venous inlet temperature port (see its instructions for use).', refs: [] }
        ]
      }
    }
  ]
};


// -----------------------------
// Quick Reference (tabs + cards)
// -----------------------------
let quickReferenceInitialized = false;

function getQuickReferenceData() {
  return window.quickReferenceData || { tabs: [] };
}

function getLatestReviewedDate(tabs) {
  const dates = [];
  tabs.forEach(tab => {
    (tab.cards || []).forEach(card => {
      if (card.lastReviewed) dates.push(card.lastReviewed);
    });
  });
  if (!dates.length) return '—';
  return dates.sort().slice(-1)[0];
}

function createQuickReferenceCard(card) {
  const cardEl = document.createElement('div');
  cardEl.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/70 p-4 shadow-sm flex flex-col gap-2';

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2';

  const title = document.createElement('div');
  title.className = 'text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400';
  title.textContent = card.title;

  header.appendChild(title);

  if (card.info) {
    const infoWrap = document.createElement('div');
    infoWrap.className = 'relative';

    const infoButton = document.createElement('button');
    infoButton.type = 'button';
    infoButton.className = 'quick-ref-info-button w-6 h-6 rounded-full border border-slate-200 dark:border-primary-700 text-xs font-semibold text-slate-500 dark:text-slate-300 hover:text-accent-600 hover:border-accent-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-primary-900';
    infoButton.textContent = 'ⓘ';
    infoButton.setAttribute('aria-label', `More info for ${card.title}`);

    const infoPanel = document.createElement('div');
    infoPanel.className = 'hidden absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900 shadow-lg p-3 text-xs text-slate-600 dark:text-slate-300';
    infoPanel.textContent = card.info;

    infoButton.addEventListener('click', () => {
      const isHidden = infoPanel.classList.contains('hidden');
      document.querySelectorAll('.quick-ref-info-panel').forEach(panel => {
        panel.classList.add('hidden');
      });
      if (isHidden) {
        infoPanel.classList.remove('hidden');
      }
    });

    infoPanel.classList.add('quick-ref-info-panel');
    infoWrap.appendChild(infoButton);
    infoWrap.appendChild(infoPanel);
    header.appendChild(infoWrap);
  }

  const value = document.createElement('div');
  value.className = 'text-2xl font-bold text-primary-900 dark:text-white flex flex-wrap items-baseline gap-2';
  value.innerHTML = `<span>${card.value}</span>${card.unit ? `<span class=\"text-sm font-semibold text-slate-500 dark:text-slate-400\">${card.unit}</span>` : ''}`;

  const notes = document.createElement('div');
  notes.className = 'text-xs text-slate-500 dark:text-slate-400';
  notes.textContent = card.notes || '';

  cardEl.appendChild(header);
  cardEl.appendChild(value);
  if (card.notes) cardEl.appendChild(notes);

  return cardEl;
}

function createAcpFlowCalculator(flowRange) {
  const container = document.createElement('div');
  container.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-slate-50 dark:bg-primary-900/60 p-4 space-y-3';
  container.innerHTML = `
    <div class="flex flex-col md:flex-row md:items-end gap-3">
      <div class="flex-1 space-y-1">
        <label for="quick-reference-weight" class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Weight (kg)</label>
        <input id="quick-reference-weight" type="number" min="0" step="0.1" placeholder="Enter weight" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none dark:text-white" />
      </div>
      <div class="flex-1 space-y-1">
        <div class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">ACP Flow Range</div>
        <div id="quick-reference-flow-ml" class="text-lg font-semibold text-primary-900 dark:text-white">—</div>
        <div id="quick-reference-flow-l" class="text-xs text-slate-500 dark:text-slate-400">—</div>
      </div>
    </div>
    <p class="text-[11px] text-slate-500 dark:text-slate-400">Computed from the ACP flow range in the reference cards.</p>
  `;

  const weightInput = container.querySelector('#quick-reference-weight');
  const flowMl = container.querySelector('#quick-reference-flow-ml');
  const flowL = container.querySelector('#quick-reference-flow-l');

  const updateFlow = () => {
    const weight = parseFloat(weightInput.value);
    if (!flowRange || !(weight > 0)) {
      flowMl.textContent = '—';
      flowL.textContent = '—';
      return;
    }
    // ACP flow calculation: (mL/kg/min) × kg = mL/min; divide by 1000 for L/min.
    const minMl = flowRange.min * weight;
    const maxMl = flowRange.max * weight;
    const minL = minMl / 1000;
    const maxL = maxMl / 1000;
    flowMl.textContent = `${Math.round(minMl)}–${Math.round(maxMl)} mL/min`;
    flowL.textContent = `${minL.toFixed(2)}–${maxL.toFixed(2)} L/min`;
  };

  weightInput.addEventListener('input', updateFlow);
  updateFlow();

  return container;
}

function renderMufTab(panel, tab) {
  panel.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'flex flex-wrap items-center justify-between gap-3';

  const titleBlock = document.createElement('div');
  titleBlock.className = 'space-y-1';
  const title = document.createElement('p');
  title.className = 'text-sm font-semibold text-primary-900 dark:text-white';
  title.textContent = tab.intro?.title || 'MUF (Modified Ultrafiltration)';

  const subtitle = document.createElement('p');
  subtitle.className = 'text-xs text-slate-500 dark:text-slate-400';
  subtitle.textContent = tab.intro?.subtitle || '';

  const guidance = document.createElement('p');
  guidance.className = 'text-xs text-slate-500 dark:text-slate-400';
  guidance.textContent = tab.intro?.guidance || '';

  titleBlock.appendChild(title);
  if (subtitle.textContent) titleBlock.appendChild(subtitle);
  if (guidance.textContent) titleBlock.appendChild(guidance);

  header.appendChild(titleBlock);

  if (tab.checklist) {
    const infoWrap = document.createElement('div');
    infoWrap.className = 'relative';
    const infoButton = document.createElement('button');
    infoButton.type = 'button';
    infoButton.className = 'quick-ref-info-button w-7 h-7 rounded-full border border-slate-200 dark:border-primary-700 text-xs font-semibold text-slate-500 dark:text-slate-300 hover:text-accent-600 hover:border-accent-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-primary-900';
    infoButton.textContent = 'ⓘ';
    infoButton.setAttribute('aria-label', 'Pre-MUF checklist');

    const infoPanel = document.createElement('div');
    infoPanel.className = 'hidden absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900 shadow-lg p-3 text-xs text-slate-600 dark:text-slate-300';
    infoPanel.textContent = tab.checklist;
    infoPanel.classList.add('quick-ref-info-panel');

    infoButton.addEventListener('click', () => {
      const isHidden = infoPanel.classList.contains('hidden');
      document.querySelectorAll('.quick-ref-info-panel').forEach(panelEl => {
        panelEl.classList.add('hidden');
      });
      if (isHidden) {
        infoPanel.classList.remove('hidden');
      }
    });

    infoWrap.appendChild(infoButton);
    infoWrap.appendChild(infoPanel);
    header.appendChild(infoWrap);
  }

  panel.appendChild(header);

  if (tab.miniCalculator && tab.miniCalculator.range) {
    const miniCalc = document.createElement('div');
    miniCalc.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-slate-50 dark:bg-primary-900/60 p-4';
    miniCalc.innerHTML = `
      <div class="grid gap-3 md:grid-cols-[1fr_2fr] items-end">
        <div class="space-y-1">
          <label for="muf-mini-weight" class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Weight (kg)</label>
          <input id="muf-mini-weight" type="number" min="0" step="0.1" placeholder="Enter weight" class="w-full rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none dark:text-white" />
        </div>
        <div class="space-y-1">
          <div class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">${tab.miniCalculator.label || 'Pediatric MUF flow range'}</div>
          <div id="muf-mini-flow" class="text-lg font-semibold text-primary-900 dark:text-white">—</div>
          <div class="text-xs text-slate-500 dark:text-slate-400">${tab.miniCalculator.rangeLabel || 'Flow range'} (${tab.miniCalculator.unitLabel || 'mL/min'})</div>
        </div>
      </div>
    `;

    const miniWeightInput = miniCalc.querySelector('#muf-mini-weight');
    const miniFlowOutput = miniCalc.querySelector('#muf-mini-flow');

    const updateMiniFlow = () => {
      const weight = parseFloat(miniWeightInput.value);
      if (!(weight > 0)) {
        miniFlowOutput.textContent = '—';
        return;
      }
      // Pediatric MUF flow range: (mL/kg/min) × kg = mL/min.
      const minFlow = tab.miniCalculator.range.min * weight;
      const maxFlow = tab.miniCalculator.range.max * weight;
      miniFlowOutput.textContent = `${Math.round(minFlow)}–${Math.round(maxFlow)} ${tab.miniCalculator.unitLabel || 'mL/min'}`;
    };

    miniWeightInput.addEventListener('input', updateMiniFlow);
    updateMiniFlow();

    panel.appendChild(miniCalc);
  }

  const tableWrap = document.createElement('div');
  tableWrap.className = 'overflow-x-auto';

  const table = document.createElement('table');
  table.className = 'min-w-[720px] w-full text-xs border border-slate-200 dark:border-primary-800 rounded-xl overflow-hidden';

  const columnLabels = tab.tableColumns || {};
  table.innerHTML = `
    <thead class="bg-slate-50 dark:bg-primary-900/70 text-slate-600 dark:text-slate-300">
      <tr>
        <th class="text-left px-3 py-2">${columnLabels.label || 'Parameter'}</th>
        <th class="text-left px-3 py-2">${columnLabels.pediatric || 'Pediatric'}</th>
        <th class="text-left px-3 py-2">${columnLabels.adult || 'Adult'}</th>
        <th class="text-left px-3 py-2">${columnLabels.notes || 'Notes'}</th>
      </tr>
    </thead>
  `;

  const tbody = document.createElement('tbody');
  (tab.tableRows || []).forEach(row => {
    const tr = document.createElement('tr');
    tr.className = 'border-t border-slate-100 dark:border-primary-800 hover:bg-slate-50/70 dark:hover:bg-primary-900/60';
    tr.innerHTML = `
      <td class="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">${row.label}</td>
      <td class="px-3 py-2 text-slate-700 dark:text-slate-200">${row.pediatric}</td>
      <td class="px-3 py-2 text-slate-700 dark:text-slate-200">${row.adult}</td>
      <td class="px-3 py-2 text-slate-600 dark:text-slate-300">${row.notes || ''}</td>
    `;
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  tableWrap.appendChild(table);
  panel.appendChild(tableWrap);

}

function createAcpProfileToggle(activeProfile, onChange) {
  const toggle = document.createElement('div');
  toggle.className = 'flex flex-wrap gap-2';

  const profiles = [
    { id: 'adult', label: 'Adult' },
    { id: 'pediatric', label: 'Pediatric' }
  ];

  profiles.forEach(profile => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.profile = profile.id;
    button.className = 'px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-primary-900';
    const isActive = profile.id === activeProfile;
    if (isActive) {
      button.classList.add('bg-primary-900', 'text-white', 'border-primary-900', 'dark:bg-accent-500', 'dark:text-slate-900', 'dark:border-accent-500');
    } else {
      button.classList.add('bg-white', 'text-slate-600', 'border-slate-200', 'dark:bg-primary-900', 'dark:text-slate-300', 'dark:border-primary-700');
    }
    button.textContent = profile.label;
    button.addEventListener('click', () => onChange(profile.id));
    toggle.appendChild(button);
  });

  return toggle;
}

function renderAcpProfile(panel, cards, activeProfile, onChangeProfile) {
  panel.innerHTML = '';
  const flowCard = cards.find(card => card.range);
  const flowRange = flowCard && flowCard.range ? flowCard.range : null;
  panel.appendChild(createAcpFlowCalculator(flowRange));

  const profileToggle = createAcpProfileToggle(activeProfile, onChangeProfile);
  panel.appendChild(profileToggle);

  const grid = document.createElement('div');
  grid.className = 'grid gap-4 md:grid-cols-2';
  cards.forEach(card => {
    grid.appendChild(createQuickReferenceCard(card));
  });
  panel.appendChild(grid);
}

function appendQuickReferenceRefs(parent, refs) {
  (refs || []).forEach(number => {
    parent.appendChild(document.createTextNode(' '));
    const link = document.createElement('a');
    link.href = `#qr-ref-${number}`;
    link.className = 'text-accent-600 dark:text-accent-400 underline';
    link.textContent = `[${number}]`;
    parent.appendChild(link);
  });
}

// Optional extra sections of a card-based topic: a site comparison table and practical tips.
function renderQuickReferenceSiteComparison(panel, comparison) {
  const section = document.createElement('section');
  section.className = 'space-y-2';
  const title = document.createElement('h4');
  title.className = 'text-sm font-semibold text-primary-900 dark:text-white';
  title.textContent = comparison.title;
  section.appendChild(title);
  if (comparison.intro) {
    const intro = document.createElement('p');
    intro.className = 'text-xs text-slate-600 dark:text-slate-300';
    intro.textContent = comparison.intro;
    section.appendChild(intro);
  }
  const tableWrap = document.createElement('div');
  tableWrap.className = 'overflow-x-auto';
  const table = document.createElement('table');
  table.className = 'w-full text-xs border border-slate-200 dark:border-primary-800 rounded-xl overflow-hidden';
  const thead = document.createElement('thead');
  thead.className = 'bg-slate-50 dark:bg-primary-900/70 text-slate-600 dark:text-slate-300';
  const headRow = document.createElement('tr');
  ['Site', 'Reading compared with brain temperature'].forEach(label => {
    const th = document.createElement('th');
    th.className = 'text-left px-3 py-2';
    th.scope = 'col';
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  (comparison.rows || []).forEach(row => {
    const tr = document.createElement('tr');
    tr.className = 'border-t border-slate-100 dark:border-primary-800 align-top';
    const siteCell = document.createElement('th');
    siteCell.scope = 'row';
    siteCell.className = 'w-1/3 px-3 py-2 text-left font-semibold text-slate-700 dark:text-slate-200';
    siteCell.textContent = row.site;
    const readingCell = document.createElement('td');
    readingCell.className = 'px-3 py-2 text-slate-700 dark:text-slate-200';
    readingCell.textContent = row.reading;
    appendQuickReferenceRefs(readingCell, row.refs);
    tr.append(siteCell, readingCell);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  tableWrap.appendChild(table);
  section.appendChild(tableWrap);
  if (comparison.footnote) {
    const footnote = document.createElement('p');
    footnote.className = 'text-xs text-slate-500 dark:text-slate-400';
    footnote.textContent = comparison.footnote;
    appendQuickReferenceRefs(footnote, [25, 26]);
    section.appendChild(footnote);
  }
  panel.appendChild(section);
}

function renderQuickReferenceTips(panel, tips) {
  const section = document.createElement('section');
  section.className = 'rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-2 dark:border-amber-500/30 dark:bg-amber-500/10';
  const title = document.createElement('h4');
  title.className = 'text-sm font-semibold text-primary-900 dark:text-white';
  title.textContent = tips.title;
  section.appendChild(title);
  if (tips.subtitle) {
    const subtitle = document.createElement('p');
    subtitle.className = 'text-xs text-slate-600 dark:text-slate-300';
    subtitle.textContent = tips.subtitle;
    section.appendChild(subtitle);
  }
  const list = document.createElement('ul');
  list.className = 'list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-200';
  (tips.items || []).forEach(item => {
    const li = document.createElement('li');
    li.textContent = item.text;
    appendQuickReferenceRefs(li, item.refs);
    list.appendChild(li);
  });
  section.appendChild(list);
  panel.appendChild(section);
}

function renderHcaTable(panel, tab) {
  panel.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'text-sm font-semibold text-primary-900 dark:text-white';
  header.textContent = tab.headerTitle || 'HCA by Temperature';
  panel.appendChild(header);

  const tableWrap = document.createElement('div');
  tableWrap.className = 'overflow-x-auto';

  const table = document.createElement('table');
  table.className = 'min-w-[640px] w-full text-xs border border-slate-200 dark:border-primary-800 rounded-xl overflow-hidden';
  table.innerHTML = `
    <thead class="bg-slate-50 dark:bg-primary-900/70 text-slate-600 dark:text-slate-300">
      <tr>
        <th class="text-left px-3 py-2">Temperature (°C)</th>
        <th class="text-left px-3 py-2">${tab.durationColumnLabel || 'Safe Duration (min)'}</th>
        <th class="text-left px-3 py-2">Notes</th>
      </tr>
    </thead>
  `;

  const tbody = document.createElement('tbody');
  (tab.tableRows || []).forEach(row => {
    const tr = document.createElement('tr');
    tr.className = 'border-t border-slate-100 dark:border-primary-800 hover:bg-slate-50/70 dark:hover:bg-primary-900/60';
    if (row.tooltip) tr.title = row.tooltip;

    tr.innerHTML = `
      <td class="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">${row.temperature}</td>
      <td class="px-3 py-2 text-slate-700 dark:text-slate-200">${row.duration}</td>
      <td class="px-3 py-2 text-slate-600 dark:text-slate-300">${row.notes}</td>
    `;
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  tableWrap.appendChild(table);
  panel.appendChild(tableWrap);

  (tab.footnotes || []).forEach(text => {
    const footnote = document.createElement('p');
    footnote.className = 'text-xs text-slate-500 dark:text-slate-400';
    footnote.textContent = text;
    panel.appendChild(footnote);
  });

  return;
}

function normalizePressureDropFilterLabel(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function getPressureDropGroupLabel(category) {
  const normalized = normalizePressureDropKey(category);
  if (normalized.includes('aortic root')) return 'Aortic root / cardioplegia';
  if (normalized.includes('cardioplegia')) return 'Cardioplegia cannula';
  if (normalized.includes('vent')) return 'Vent cannula';
  if (normalized.includes('arterial')) return 'Arterial cannula';
  if (normalized.includes('venous')) return 'Venous cannula';
  if (normalized.includes('aortic')) return 'Aortic cannula';
  return String(category || '').trim().replace(/\s+/g, ' ') || 'Specialty cannula';
}

function getPressureDropCategoryFilterValue(category) {
  return normalizePressureDropFilterLabel(getPressureDropGroupLabel(category));
}

function getPressureDropSourceNode(entry, compact = false, options = {}) {
  const sourceWrap = document.createElement('div');
  sourceWrap.className = compact
    ? 'rounded-lg border border-slate-200 dark:border-primary-800 bg-slate-50/80 dark:bg-primary-900/50 p-3 space-y-2 text-xs'
    : 'min-w-[14rem] space-y-2';
  const label = document.createElement('div');
  label.className = 'font-medium text-slate-700 dark:text-slate-200';
  label.textContent = entry.sourceLabel || 'Manufacturer reference';
  sourceWrap.appendChild(label);

  const sourceUrl = String(entry.sourceUrl || '').trim();
  const hasPublicSourceUrl = /^https?:\/\//i.test(sourceUrl);
  if (sourceUrl && hasPublicSourceUrl) {
    const link = document.createElement('a');
    link.href = getPressureDropSourceHref(entry);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = compact
      ? 'inline-flex w-fit items-center rounded-full border border-accent-500/30 bg-white dark:bg-primary-800 px-2.5 py-1 font-semibold text-accent-600 dark:text-accent-400 hover:border-accent-500/60 hover:text-accent-700 dark:hover:text-accent-300 transition-colors'
      : 'inline-flex text-accent-600 dark:text-accent-400 hover:underline break-all';
    const provenance = getPressureDropSourceProvenance(entry);
    const isPdf = /\.pdf(?:[?#].*)?$/i.test(sourceUrl);
    if (provenance.kind === 'external_host') {
      link.textContent = isPdf ? 'Open PDF (external host)' : 'Open source (external host)';
    } else {
      link.textContent = isPdf ? 'Open manufacturer PDF' : 'Open source';
    }
    sourceWrap.appendChild(link);
    const sourcePage = Number(entry.sourcePage);
    if (isPdf && Number.isInteger(sourcePage) && sourcePage > 0) {
      const pageNote = document.createElement('div');
      pageNote.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      pageNote.textContent = `Chart on page ${sourcePage} of the PDF.`;
      sourceWrap.appendChild(pageNote);
    }
    if (provenance.kind === 'external_host') {
      const hostNote = document.createElement('div');
      hostNote.className = 'text-[11px] leading-relaxed text-amber-700 dark:text-amber-300';
      hostNote.textContent = `Hosted on ${provenance.host}, not on a manufacturer domain. Verify against the manufacturer's current document.`;
      sourceWrap.appendChild(hostNote);
    }
  } else if (sourceUrl) {
    const source = document.createElement('div');
    source.className = 'text-slate-500 dark:text-slate-400 break-words';
    source.textContent = sourceUrl;
    sourceWrap.appendChild(source);
  }

  // sourceAvailability "withdrawn": the manufacturer no longer publishes the page/chart the curve was digitized
  // from, but the product is still sold somewhere. Say so instead of implying a link is merely pending.
  const isSourceWithdrawn = entry.sourceAvailability === 'withdrawn';
  if (!hasPublicSourceUrl && isSourceWithdrawn) {
    const withdrawn = document.createElement('div');
    withdrawn.className = 'text-[11px] leading-relaxed text-amber-700 dark:text-amber-300';
    withdrawn.textContent = 'No longer publicly available from the manufacturer. The curve was digitized earlier from the manufacturer\'s published chart; check the current IFU or ask the manufacturer.';
    sourceWrap.appendChild(withdrawn);
  } else if (!hasPublicSourceUrl && options.showMissingPublicLinkNote) {
    const helper = document.createElement('div');
    helper.className = 'text-[11px] leading-relaxed text-slate-400 dark:text-slate-500';
    helper.textContent = 'Manufacturer source label is recorded; public PDF link has not been added yet.';
    sourceWrap.appendChild(helper);
  }

  if (entry.testMedium) {
    const medium = document.createElement('div');
    medium.className = 'text-slate-500 dark:text-slate-400';
    medium.textContent = `Test medium: ${entry.testMedium}`;
    sourceWrap.appendChild(medium);
  }
  return sourceWrap;
}

function createPressureDropPointsDetails(entry) {
  const validPoints = getValidPressureDropPoints(entry.points);
  const details = document.createElement('details');
  details.className = 'group rounded-lg border border-slate-200 dark:border-primary-700 bg-white/70 dark:bg-primary-900/40 px-3 py-2';

  const summary = document.createElement('summary');
  summary.className = 'cursor-pointer text-xs font-semibold text-accent-700 dark:text-accent-300';
  summary.textContent = validPoints.length ? `${validPoints.length} chart points` : 'Metadata only';
  details.appendChild(summary);

  const content = document.createElement('div');
  content.className = 'mt-2 space-y-2 text-xs text-slate-600 dark:text-slate-300';
  if (validPoints.length) {
    const pointList = document.createElement('div');
    pointList.className = 'flex flex-wrap gap-1.5';
    validPoints.forEach(point => {
      const chip = document.createElement('span');
      chip.className = 'rounded-full border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-800 px-2 py-1 tabular-nums';
      chip.textContent = `${formatPressureDropFlowValue(point.flow)} L/min → ${point.pressureDrop} mmHg`;
      pointList.appendChild(chip);
    });
    content.appendChild(pointList);
  } else {
    const empty = document.createElement('p');
    empty.textContent = 'No digitized pressure-drop curve points are available for this row.';
    content.appendChild(empty);
  }

  const note = document.createElement('p');
  note.className = 'leading-relaxed';
  note.textContent = entry.digitizationNote || 'Manufacturer pressure-drop reference data.';
  content.appendChild(note);
  details.appendChild(content);
  return details;
}

function getPressureDropFlowRange(entry) {
  const series = getPressureDropSeries(entry);
  if (series.length > 1) {
    return series.map(item => `${item.label}: ${getPressureDropRangeText(getValidPressureDropPoints(item.points), '')}`).join('; ');
  }
  return getPressureDropRangeText(getValidPressureDropPoints(entry.points), entry.referenceFlowRangeLabel || '');
}

function getPressureDropMetadataItems(entry) {
  return [
    entry.outerDiameterFr && entry.outerDiameterMm ? `${entry.outerDiameterFr} Fr / ${entry.outerDiameterMm.toFixed(1)} mm OD` : '',
    entry.connectionSite ? `Connection: ${entry.connectionSite}` : '',
    entry.connectorSize ? `Connector: ${entry.connectorSize}` : '',
    entry.cannulaOrderCode ? `${entry.cannulaOrderCodeLabel || 'Order code'}: ${entry.cannulaOrderCode}` : '',
    entry.cannulaKitOrderCode ? `Kit: ${entry.cannulaKitOrderCode}` : ''
  ].filter(Boolean);
}


function getCannulaPressureDropReferenceEntries(items = []) {
  return items
    .filter(entry => entry && entry.manufacturer && entry.model && !entry.manufacturer.toLowerCase().includes('example placeholder'))
    .sort((a, b) => `${a.manufacturer} ${a.category || ''} ${a.model} ${a.size || ''} ${a.connectionSite || ''}`.localeCompare(`${b.manufacturer} ${b.category || ''} ${b.model} ${b.size || ''} ${b.connectionSite || ''}`));
}


function getPressureDropDisplayEntries(entries = []) {
  // DLP Pediatric One-piece has one manufacturer pressure-flow curve per Fr,
  // although connector/vent choices are cataloged as separate order codes.
  // Keep every SKU in source data and collapse only verified identical curves
  // in interactive display workflows, never unrelated pediatric products.
  const groups = new Map();
  entries.forEach(entry => {
    if (entry.manufacturer !== 'Medtronic' ||
        entry.model !== 'DLP Pediatric One-piece Arterial Cannula' ||
        entry.category !== 'arterial' || !/^\d+ Fr$/.test(entry.size || '') ||
        entry.sharedConnectorVariants) return;
    const key = entry.size;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  });

  const representatives = new Map();
  const hiddenVariants = new Set();
  groups.forEach(group => {
    if (group.length < 2) return;
    const reference = group[0];
    const exactPoints = JSON.stringify(reference.points);
    if (!Array.isArray(reference.points) || !reference.points.length ||
        group.some(entry => !entry.cannulaOrderCode || !entry.connectorSize ||
          entry.sourceUrl !== reference.sourceUrl ||
          entry.sourceLabel !== reference.sourceLabel ||
          entry.testMedium !== reference.testMedium ||
          entry.referenceFlowRangeLabel !== reference.referenceFlowRangeLabel ||
          JSON.stringify(entry.points) !== exactPoints) ||
        new Set(group.map(entry => entry.cannulaOrderCode)).size !== group.length) return;

    const variants = group.map(entry => ({
      code: entry.cannulaOrderCode,
      connector: entry.connectorSize
    })).sort((left, right) => left.code.localeCompare(right.code, undefined, { numeric: true }));
    representatives.set(reference, {
      ...reference,
      cannulaOrderCode: variants.map(variant => variant.code).join(' / '),
      connectorSize: '',
      sharedConnectorVariants: variants,
      notes: 'One manufacturer-published ' + reference.size +
        ' pressure-flow curve (water) is shared by these connector/order-code variants. ' +
        'This does not establish connector-specific pressure-loss measurements or an anatomical cannulation site.'
    });
    group.slice(1).forEach(entry => hiddenVariants.add(entry));
  });
  return entries.filter(entry => !hiddenVariants.has(entry))
    .map(entry => representatives.get(entry) || entry);
}

function getPressureDropOrderCodeText(entry) {
  return [
    entry.cannulaOrderCode ? `${entry.cannulaOrderCodeLabel || 'Order code'}: ${entry.cannulaOrderCode}` : '',
    entry.cannulaKitOrderCode ? `Kit: ${entry.cannulaKitOrderCode}` : ''
  ].filter(Boolean).join('; ') || '—';
}

function getPressureDropEntrySearchText(entry) {
  return [
    entry.manufacturer,
    entry.model,
    entry.category,
    entry.size,
    entry.connectionSite,
    entry.connectorSize,
    entry.cannulaOrderCode,
    ...(entry.sharedConnectorVariants || []).flatMap(variant => [variant.code, variant.connector]),
    entry.cannulaKitOrderCode,
    entry.sourceLabel,
    entry.sourceUrl,
    entry.notes,
    entry.digitizationNote,
    entry.dataStatus
  ].filter(Boolean).join(' ').toLowerCase();
}

function getUniquePressureDropValues(entries, getter) {
  return Array.from(new Set(entries.map(getter).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
}

function setPressureDropSelectOptions(selectNode, values, placeholder) {
  if (!selectNode) return;
  const currentValue = selectNode.value;
  selectNode.innerHTML = '';
  const placeholderOption = document.createElement('option');
  placeholderOption.value = '';
  placeholderOption.textContent = placeholder;
  selectNode.appendChild(placeholderOption);
  values.forEach(value => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    selectNode.appendChild(option);
  });
  selectNode.value = values.includes(currentValue) ? currentValue : '';
}

function filterPressureDropEntries(entries, filters) {
  const normalizedQuery = normalizePressureDropKey(filters.search);
  return entries.filter(entry => {
    if (filters.manufacturer && entry.manufacturer !== filters.manufacturer) return false;
    if (filters.category && getPressureDropCategoryFilterValue(entry.category) !== filters.category) return false;
    if (filters.model && entry.model !== filters.model) return false;
    if (filters.size && entry.size !== filters.size) return false;
    if (filters.connectionSite && (entry.connectionSite || '') !== filters.connectionSite) return false;
    if (normalizedQuery && !getPressureDropEntrySearchText(entry).includes(normalizedQuery)) return false;
    return true;
  });
}

function createPressureDropPageTable(entries) {
  const tableWrap = document.createElement('div');
  tableWrap.className = 'hidden lg:block overflow-x-auto rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/30';

  const table = document.createElement('table');
  table.className = 'min-w-[1180px] w-full text-xs';
  table.innerHTML = `
    <thead class="bg-slate-50 dark:bg-primary-900/80 text-slate-600 dark:text-slate-300">
      <tr>
        <th class="px-3 py-2 text-left font-semibold">Manufacturer</th>
        <th class="px-3 py-2 text-left font-semibold">Model</th>
        <th class="px-3 py-2 text-left font-semibold">Type</th>
        <th class="px-3 py-2 text-left font-semibold">Size</th>
        <th class="px-3 py-2 text-left font-semibold">Connection / connector</th>
        <th class="px-3 py-2 text-left font-semibold">Order code</th>
        <th class="px-3 py-2 text-left font-semibold">Flow range</th>
        <th class="px-3 py-2 text-left font-semibold">Pressure drop points</th>
        <th class="px-3 py-2 text-left font-semibold">Data status</th>
        <th class="px-3 py-2 text-left font-semibold">Source / note</th>
      </tr>
    </thead>
  `;
  const tbody = document.createElement('tbody');

  entries.forEach(entry => {
    const tr = document.createElement('tr');
    tr.className = 'border-t border-slate-100 dark:border-primary-800 align-top hover:bg-slate-50/70 dark:hover:bg-primary-900/60';

    [entry.manufacturer, entry.model, entry.category || '—', entry.size || '—'].forEach(value => {
      const td = document.createElement('td');
      td.className = 'px-3 py-3 text-slate-700 dark:text-slate-200';
      td.textContent = value;
      tr.appendChild(td);
    });

    const connectionTd = document.createElement('td');
    connectionTd.className = 'px-3 py-3 text-slate-600 dark:text-slate-300 space-y-1';
    const connectionValue = document.createElement('div');
    connectionValue.textContent = entry.connectionSite || '—';
    connectionTd.appendChild(connectionValue);
    if (entry.connectorSize) {
      const connectorValue = document.createElement('div');
      connectorValue.className = 'text-slate-500 dark:text-slate-400';
      connectorValue.textContent = `Connector: ${entry.connectorSize}`;
      connectionTd.appendChild(connectorValue);
    }
    tr.appendChild(connectionTd);

    const orderTd = document.createElement('td');
    orderTd.className = 'px-3 py-3 text-slate-600 dark:text-slate-300';
    orderTd.textContent = getPressureDropOrderCodeText(entry);
    tr.appendChild(orderTd);

    const flowTd = document.createElement('td');
    flowTd.className = 'px-3 py-3 text-slate-700 dark:text-slate-200';
    flowTd.textContent = `${getPressureDropFlowRange(entry)}${entry.testMedium ? ` (${entry.testMedium})` : ''}`;
    tr.appendChild(flowTd);

    const pointsTd = document.createElement('td');
    pointsTd.className = 'px-3 py-3 min-w-[18rem]';
    pointsTd.appendChild(createPressureDropPointsDetails(entry));
    tr.appendChild(pointsTd);

    const statusTd = document.createElement('td');
    statusTd.className = 'px-3 py-3 text-slate-600 dark:text-slate-300';
    statusTd.textContent = formatPressureDropDataStatus(entry.dataStatus);
    tr.appendChild(statusTd);

    const sourceTd = document.createElement('td');
    sourceTd.className = 'px-3 py-3 text-slate-600 dark:text-slate-300 space-y-2';
    sourceTd.appendChild(getPressureDropSourceNode(entry, true));
    const digitizationNote = document.createElement('p');
    digitizationNote.className = 'text-slate-500 dark:text-slate-400 leading-relaxed';
    digitizationNote.textContent = entry.digitizationNote || 'Manufacturer pressure-drop reference data.';
    sourceTd.appendChild(digitizationNote);
    if (entry.notes) {
      const notes = document.createElement('p');
      notes.className = 'text-slate-500 dark:text-slate-400 leading-relaxed';
      notes.textContent = entry.notes;
      sourceTd.appendChild(notes);
    }
    tr.appendChild(sourceTd);

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  tableWrap.appendChild(table);
  return tableWrap;
}


function createPressureDropPageCards(entries) {
  const list = document.createElement('div');
  list.className = 'grid gap-3 lg:hidden';
  entries.forEach(entry => {
    const card = document.createElement('article');
    card.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/30 p-4 space-y-3';

    const title = document.createElement('div');
    title.innerHTML = `<p class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">${entry.manufacturer || 'Unknown manufacturer'}</p><h3 class="text-sm font-semibold text-primary-900 dark:text-white">${entry.model || 'Unknown model'} · ${entry.size || 'Unknown size'}</h3><p class="text-xs text-slate-500 dark:text-slate-400">${getPressureDropGroupLabel(entry.category)}${entry.connectionSite ? ` · ${entry.connectionSite}` : ''}</p>`;
    card.appendChild(title);

    const facts = document.createElement('dl');
    facts.className = 'grid grid-cols-2 gap-2 text-xs';
    [
      ['Connection', entry.connectionSite || '—'],
      ['Connector size', entry.connectorSize || '—'],
      ['Order code', getPressureDropOrderCodeText(entry)],
      ['Flow range', getPressureDropFlowRange(entry)],
      ['Test medium', entry.testMedium || '—'],
      ['Data status', formatPressureDropDataStatus(entry.dataStatus)]
    ].forEach(([label, value]) => {
      const item = document.createElement('div');
      item.className = 'rounded-lg bg-slate-50 dark:bg-primary-800/60 p-2';
      const dt = document.createElement('dt');
      dt.className = 'text-slate-500 dark:text-slate-400';
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.className = 'mt-1 font-medium text-slate-700 dark:text-slate-200 break-words';
      dd.textContent = value;
      item.append(dt, dd);
      facts.appendChild(item);
    });
    card.appendChild(facts);

    card.appendChild(createPressureDropPointsDetails(entry));
    card.appendChild(getPressureDropSourceNode(entry, true));

    const note = document.createElement('p');
    note.className = 'text-xs text-slate-500 dark:text-slate-400 leading-relaxed';
    note.textContent = entry.digitizationNote || 'Manufacturer pressure-drop reference data.';
    card.appendChild(note);
    if (entry.notes) {
      const notes = document.createElement('p');
      notes.className = 'text-xs text-slate-500 dark:text-slate-400 leading-relaxed';
      notes.textContent = entry.notes;
      card.appendChild(notes);
    }

    list.appendChild(card);
  });
  return list;
}

function setPressureDropSelectOptionPairs(selectNode, optionPairs, placeholder) {
  if (!selectNode) return;
  const currentValue = selectNode.value;
  selectNode.innerHTML = '';
  const placeholderOption = document.createElement('option');
  placeholderOption.value = '';
  placeholderOption.textContent = placeholder;
  selectNode.appendChild(placeholderOption);
  optionPairs.forEach(option => {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    if (option.searchText) node.dataset.searchText = option.searchText;
    selectNode.appendChild(node);
  });
  selectNode.value = optionPairs.some(option => option.value === currentValue) ? currentValue : '';
  selectNode.disabled = optionPairs.length === 0;
}


function createPressureDropSearchableSelect(selectNode, placeholder, onChange) {
  if (!selectNode || selectNode.dataset.searchableCombobox === 'ready') return null;
  selectNode.dataset.searchableCombobox = 'ready';
  selectNode.classList.add('hidden');
  selectNode.setAttribute('aria-hidden', 'true');
  selectNode.tabIndex = -1;

  const wrapper = document.createElement('div');
  wrapper.className = 'pressure-drop-combobox relative min-w-0 w-full';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'flex min-w-0 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-left text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none dark:text-white disabled:opacity-60';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', placeholder);
  const label = document.createElement('span');
  label.className = 'min-w-0 flex-1 break-words line-clamp-2';
  const icon = document.createElement('span');
  icon.className = 'flex-shrink-0 text-slate-400 dark:text-slate-500';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '▾';
  button.append(label, icon);

  const panel = document.createElement('div');
  panel.className = 'pressure-drop-combobox-panel absolute z-30 hidden rounded-xl border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-900 shadow-xl p-2';
  panel.style.width = '100%';
  panel.style.maxHeight = '320px';
  panel.style.overflow = 'hidden';

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'mb-2 w-full rounded-lg border border-slate-200 dark:border-primary-700 bg-slate-50 dark:bg-primary-950 px-3 py-2 text-sm text-primary-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none';
  search.placeholder = 'Search cannula model';
  search.setAttribute('aria-label', 'Search cannula model');

  const list = document.createElement('div');
  list.className = 'max-h-[260px] overflow-y-auto overflow-x-hidden pr-1';
  list.setAttribute('role', 'listbox');
  list.id = `${selectNode.id}-options`;
  search.setAttribute('aria-controls', list.id);
  panel.append(search, list);
  wrapper.append(button, panel);
  selectNode.insertAdjacentElement('afterend', wrapper);

  let options = [];
  let visibleOptions = [];
  let highlightedIndex = -1;

  const close = () => {
    panel.classList.add('hidden');
    button.setAttribute('aria-expanded', 'false');
    highlightedIndex = -1;
  };
  const updatePanelPosition = () => {
    if (panel.classList.contains('hidden')) return;
    const rect = wrapper.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportTop = viewport?.offsetTop || 0;
    const viewportHeight = viewport?.height || window.innerHeight || document.documentElement.clientHeight || 0;
    const viewportBottom = viewportTop + viewportHeight;
    const below = viewportBottom - rect.bottom - 8;
    const above = rect.top - viewportTop - 8;
    const openAbove = below < 160 && above > below;
    const availableHeight = Math.max(56, Math.min(320, openAbove ? above : below));
    panel.style.maxHeight = `${availableHeight}px`;
    list.style.maxHeight = `${Math.max(56, availableHeight - 60)}px`;
    // The panel is absolute inside the wrapper at every width. Viewport rects
    // only choose its direction; they are never assigned as local CSS offsets.
    panel.style.top = openAbove ? 'auto' : '100%';
    panel.style.bottom = openAbove ? '100%' : 'auto';
    panel.style.left = '0';
    panel.style.right = 'auto';
    panel.style.marginTop = openAbove ? '0' : '4px';
    panel.style.marginBottom = openAbove ? '4px' : '0';
  };
  const selectValue = (value) => {
    selectNode.value = value;
    selectNode.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof onChange === 'function') onChange(value);
    close();
    button.focus({ preventScroll: true });
  };
  const renderOptions = () => {
    const query = search.value.trim().toLowerCase();
    visibleOptions = options.filter(option => !query || option.searchText.toLowerCase().includes(query));
    list.innerHTML = '';
    visibleOptions.forEach((option, index) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `block w-full min-w-0 break-words whitespace-normal rounded-lg px-3 py-2 text-left text-sm ${option.value === selectNode.value ? 'bg-accent-500/10 text-accent-700 dark:text-accent-300' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-primary-800'}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', option.value === selectNode.value ? 'true' : 'false');
      item.title = option.label;
      item.textContent = option.label;
      item.addEventListener('mousedown', event => event.preventDefault());
      item.addEventListener('click', () => selectValue(option.value));
      list.appendChild(item);
      if (option.value === selectNode.value) highlightedIndex = index;
    });
    if (!visibleOptions.length) {
      const empty = document.createElement('div');
      empty.className = 'px-3 py-2 text-sm text-slate-500 dark:text-slate-400';
      empty.textContent = 'No matching cannula models';
      list.appendChild(empty);
    }
  };
  const highlight = (nextIndex) => {
    if (!visibleOptions.length) return;
    highlightedIndex = (nextIndex + visibleOptions.length) % visibleOptions.length;
    Array.from(list.querySelectorAll('[role="option"]')).forEach((item, index) => {
      item.classList.toggle('bg-accent-500/20', index === highlightedIndex);
      if (index === highlightedIndex) {
        const itemTop = item.offsetTop - list.offsetTop;
        if (itemTop < list.scrollTop) list.scrollTop = itemTop;
        else if (itemTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTop = itemTop + item.offsetHeight - list.clientHeight;
        }
      }
    });
  };
  const open = (focusSearch = false) => {
    if (selectNode.disabled) return;
    search.value = '';
    renderOptions();
    panel.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    updatePanelPosition();
    // Touch opening must not summon the keyboard and scroll the document.
    if (focusSearch) search.focus({ preventScroll: true });
  };
  const refresh = () => {
    options = Array.from(selectNode.options).map(option => ({ value: option.value,
      label: option.textContent || option.value,
      searchText: option.dataset.searchText || `${option.textContent || ''} ${option.value}` }));
    const selected = options.find(option => option.value === selectNode.value);
    label.textContent = selected?.label || placeholder;
    label.title = selected?.label || placeholder;
    button.setAttribute('aria-label', `${placeholder}: ${selected?.label || placeholder}`);
    button.disabled = selectNode.disabled;
    renderOptions();
  };

  button.addEventListener('click', () => panel.classList.contains('hidden') ? open(false) : close());
  search.addEventListener('input', () => { highlightedIndex = -1; renderOptions(); });
  search.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); highlight(highlightedIndex + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); highlight(highlightedIndex - 1); }
    else if (event.key === 'Enter') { event.preventDefault(); if (visibleOptions[highlightedIndex]) selectValue(visibleOptions[highlightedIndex].value); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); button.focus({ preventScroll: true }); }
  });
  button.addEventListener('keydown', event => {
    if (['ArrowDown', 'Enter', ' '].includes(event.key)) { event.preventDefault(); open(true); }
    else if (event.key === 'Escape') close();
  });
  document.addEventListener('mousedown', event => { if (!wrapper.contains(event.target)) close(); });
  window.addEventListener('resize', updatePanelPosition);
  window.addEventListener('scroll', updatePanelPosition, { passive: true });
  window.visualViewport?.addEventListener('resize', updatePanelPosition);
  window.visualViewport?.addEventListener('scroll', updatePanelPosition);

  refresh();
  return { refresh, close, open, panel, button, search, list };
}

function syncPressureDropConnectionControl(selectNode, wrapNode, optionPairs, shouldShow) {
  setPressureDropSelectOptionPairs(selectNode, optionPairs, 'Any connection site');
  if (!selectNode) return;

  if (!shouldShow) {
    selectNode.value = optionPairs.length === 1 ? optionPairs[0].value : '';
  }

  if (wrapNode) {
    wrapNode.classList.toggle('hidden', !shouldShow);
    wrapNode.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
  }
}

function getPressureDropConnectionOptionValue(entry) {
  const connectionSite = entry.connectionSite || '__not_specified__';
  const connectorSize = entry.connectorSize || '';
  const cannulaOrderCode = entry.cannulaOrderCode || '';
  return `${connectionSite}||${connectorSize}||${cannulaOrderCode}`;
}

function getPressureDropConnectionOptionLabel(value) {
  const [connectionSite = '__not_specified__', connectorSize = '', cannulaOrderCode = ''] = String(value || '').split('||');
  const parts = [connectionSite === '__not_specified__' ? 'Not specified' : connectionSite, connectorSize, cannulaOrderCode].filter(Boolean);
  return parts.join(' — ');
}

function getUniquePressureDropOptionPairs(entries, getter, labeler = value => value) {
  return Array.from(new Set(entries.map(getter).filter(Boolean)))
    .sort((a, b) => String(labeler(a)).localeCompare(String(labeler(b)), undefined, { numeric: true }))
    .map(value => ({ value, label: labeler(value) }));
}

function getUniquePressureDropCategoryOptionPairs(entries) {
  const optionMap = new Map();
  entries.forEach(entry => {
    const label = getPressureDropGroupLabel(entry.category);
    const key = normalizePressureDropFilterLabel(label);
    if (!key || optionMap.has(key)) return;
    optionMap.set(key, { value: key, label });
  });
  return Array.from(optionMap.values())
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

function getPressureDropLookupMatches(entries, filters = {}) {
  return entries.filter(entry => {
    if (filters.manufacturer && entry.manufacturer !== filters.manufacturer) return false;
    if (filters.model && entry.model !== filters.model) return false;
    if (filters.category && getPressureDropCategoryFilterValue(entry.category) !== filters.category) return false;
    if (filters.size && entry.size !== filters.size) return false;
    if (filters.connectionSite && getPressureDropConnectionOptionValue(entry) !== filters.connectionSite) return false;
    return true;
  });
}

function getPressureDropLookupSelection(controls) {
  return {
    manufacturer: controls.manufacturerSelect?.value || '',
    model: controls.modelSelect?.value || '',
    category: controls.categorySelect?.value || '',
    size: controls.sizeSelect?.value || '',
    connectionSite: controls.connectionSelect?.value || ''
  };
}

function parsePressureDropFlowInput(value) {
  const normalizedValue = String(value || '').trim().replace(',', '.');
  if (!normalizedValue || normalizedValue === '.') return NaN;
  const parsedValue = Number.parseFloat(normalizedValue);
  return Number.isFinite(parsedValue) ? parsedValue : NaN;
}

function createPressureDropLookupPrompt(candidates, totalCount) {
  const prompt = document.createElement('div');
  prompt.className = 'rounded-xl border border-dashed border-slate-300 dark:border-primary-700 bg-slate-50/80 dark:bg-primary-900/40 p-5 text-sm text-slate-600 dark:text-slate-300 space-y-2';
  const title = document.createElement('h3');
  title.className = 'text-base font-semibold text-primary-900 dark:text-white';
  title.textContent = 'Select a manufacturer and cannula to view the pressure-flow curve.';
  const body = document.createElement('p');
  body.textContent = candidates.length && candidates.length < totalCount
    ? `${candidates.length} matching references remain. Continue narrowing by model, type, size, or connection site.`
    : 'Start with manufacturer, then choose a model, category, size, and optional connection site.';
  prompt.append(title, body);
  return prompt;
}

function createPressureDropCandidateList(candidates, onSelect) {
  const wrap = document.createElement('div');
  wrap.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/30 p-4 space-y-3';
  const title = document.createElement('div');
  title.innerHTML = `<h3 class="text-sm font-semibold text-primary-900 dark:text-white">Available matching cannulae</h3><p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Click any row to fill the remaining lookup controls.</p>`;
  wrap.appendChild(title);
  const list = document.createElement('div');
  list.className = 'grid gap-2';
  candidates.slice(0, 12).forEach(entry => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-left rounded-lg border border-slate-200 dark:border-primary-800 bg-slate-50 dark:bg-primary-800/50 p-3 hover:border-accent-500/50 transition-colors';
    button.innerHTML = `<p class="text-sm font-semibold text-primary-900 dark:text-white">${entry.manufacturer} · ${entry.model}</p><p class="mt-1 text-xs text-slate-500 dark:text-slate-400">${getPressureDropGroupLabel(entry.category)} · ${entry.size || 'Unknown size'}${entry.connectionSite ? ` · ${entry.connectionSite}` : ''} · ${getPressureDropFlowRange(entry)}${entry.sharedConnectorVariants?.length ? ` · Shared Fr-level curve · ${entry.sharedConnectorVariants.length} connector variants` : ''}${getPressureDropSeries(entry).length > 1 ? ' · Dual lumen · Infusion + Drainage' : ''}</p>`;
    button.addEventListener('click', () => onSelect(entry));
    list.appendChild(button);
  });
  wrap.appendChild(list);
  if (candidates.length > 12) {
    const more = document.createElement('p');
    more.className = 'text-xs text-slate-500 dark:text-slate-400';
    more.textContent = `Showing 12 of ${candidates.length} matches. Use the controls above to narrow further.`;
    wrap.appendChild(more);
  }
  return wrap;
}

function getPressureDropResultStateText(result) {
  // Every dataset is digitized from a published chart, so a matching point is a digitized coordinate, not a measured table value.
  if (result?.state === 'exact') return 'Digitized manufacturer chart point (no interpolation).';
  if (result?.state === 'interpolated') return 'Adjacent-point linear interpolation.';
  if (result?.state === 'endpoint_adjusted') return '≈ Limited estimate from final two curve points (≤0.05 L/min; verified chart boundary).';
  if (result?.state === 'out_of_range') return 'Out of source range. No extrapolation.';
  if (result?.state === 'no_points') return 'No source curve data available for this series.';
  return 'Enter a valid target flow. No calculation performed.';
}

function getPressureDropResultValueText(result) {
  if (result?.state === 'endpoint_adjusted') return `≈ ${formatSignedPressureDrop(result.value)} mmHg`;
  if (result?.state === 'exact' || result?.state === 'interpolated') return `${formatSignedPressureDrop(result.value)} mmHg`;
  if (result?.state === 'out_of_range') return 'Out of source range';
  if (result?.state === 'no_points') return 'No source data';
  return 'Enter flow';
}

function createPressureDropEstimateCard(entry, flowInputValue, flowValue, interpolationResults, onFlowInput) {
  const card = document.createElement('div');
  const series = getPressureDropSeries(entry);
  const hasOutOfRange = interpolationResults.some(result => result.state === 'out_of_range');
  card.className = `rounded-xl border ${hasOutOfRange ? 'border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10' : 'border-accent-500/25 bg-accent-500/10 dark:bg-accent-500/15'} p-4 space-y-3`;
  const title = document.createElement('p');
  title.className = 'text-xs uppercase tracking-wider text-accent-700 dark:text-accent-300';
  title.textContent = series.length > 1 ? 'Independent lumen pressures' : 'Estimated pressure drop';
  const results = document.createElement('div');
  results.className = 'space-y-2';
  series.forEach((item, index) => {
    const result = interpolationResults[index] || { state: 'invalid', value: null };
    const row = document.createElement('div');
    row.className = 'rounded-lg bg-white/70 dark:bg-primary-900/50 p-2';
    const valueText = getPressureDropResultValueText(result);
    row.innerHTML = `<p class="text-xs font-semibold text-slate-600 dark:text-slate-300">${item.label}${item.semanticType === 'infusion' ? ' ΔP' : (item.semanticType === 'drainage' ? ' pressure' : '')}</p><p class="text-xl font-bold text-primary-900 dark:text-white" aria-label="${item.label}: ${valueText}. ${getPressureDropResultStateText(result)}">${valueText}</p><p class="text-xs font-medium text-slate-600 dark:text-slate-300">${getPressureDropResultStateText(result)}</p><p class="text-xs text-slate-500 dark:text-slate-400">${result.state === 'out_of_range' ? `Available range: ${formatPressureDropFlowValue(result.minFlow)}–${formatPressureDropFlowValue(result.maxFlow)} L/min.` : `Range: ${getPressureDropRangeText(getValidPressureDropPoints(item.points), '')}`}</p>`;
    results.appendChild(row);
  });
  const inputWrap = document.createElement('label'); inputWrap.className = 'block space-y-1';
  const inputLabel = document.createElement('span'); inputLabel.className = 'text-xs tracking-wider text-slate-500 dark:text-slate-400'; inputLabel.textContent = 'Flow rate (L/min)';
  const input = document.createElement('input'); input.id = 'pressure-drop-result-flow'; input.type = 'text'; input.inputMode = 'decimal'; input.pattern = '[0-9]*[.,]?[0-9]*'; input.placeholder = 'Enter flow rate'; input.value = flowInputValue || ''; input.className = 'w-full rounded-lg border border-slate-200 dark:border-primary-700 bg-white dark:bg-primary-800 px-3 py-2 text-sm focus:ring-2 focus:ring-accent-500 focus:border-accent-500 outline-none dark:text-white'; input.addEventListener('input', () => onFlowInput(input.value));
  inputWrap.append(inputLabel, input);
  card.append(title, results, inputWrap);
  if (series.some(item => item.semanticType === 'drainage')) { const note = document.createElement('p'); note.className = 'text-xs leading-relaxed text-slate-600 dark:text-slate-300'; note.textContent = 'Drainage values preserve the signed source curve; near the zero-pressure axis, digitized points may slightly cross 0 mmHg.'; card.appendChild(note); }
  return card;
}

// Single-series rendering remains: drawPressureDropChart(svg, entry.points, hasEstimate ? flowValue : NaN, hasEstimate ? interpolationResult.value : NaN, { curveMode: 'linear' });
function createPressureDropRawPointsToggle(checked, onChange, id) {
  const label = document.createElement('label');
  label.className = 'inline-flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300';
  const input = document.createElement('input');
  input.id = id;
  input.type = 'checkbox';
  input.checked = checked;
  input.className = 'h-4 w-4 rounded border-slate-300 text-accent-600 focus:ring-accent-500 dark:border-primary-600 dark:bg-primary-800';
  input.addEventListener('change', () => onChange(input.checked));
  const text = document.createElement('span');
  text.textContent = 'Show raw digitized points';
  label.append(input, text);
  return label;
}

function createPressureDropChartPanel(entry, flowValue, interpolationResults, showRawPoints, onRawPointsChange) {
  const panel = document.createElement('article'); panel.className = 'self-start h-fit rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/30 p-4 space-y-3';
  const series = getPressureDropSeries(entry);
  const chartSeries = series.map(item => ({ ...item, colorIndex: 0, endpointMaxFlow: getPressureDropVerifiedEndpointFlow(entry, item.points) }));
  const header = document.createElement('div'); header.innerHTML = `<h3 class="text-sm font-semibold text-primary-900 dark:text-white">Pressure-flow curve</h3><p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Digitized manufacturer points are connected with straight line segments.</p>`;
  const svgWrap = document.createElement('div'); svgWrap.className = 'flex w-full items-center justify-center overflow-hidden rounded-lg bg-slate-50/60 dark:bg-primary-900/40 px-1 py-1 sm:px-2';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 420 200'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${entry.manufacturer} ${entry.model} ${entry.size || ''} pressure-flow curves. ${series.map((item, index) => `${item.label}: ${getPressureDropResultStateText(interpolationResults[index])}`).join(' ')}`); svg.classList.add('block', 'w-full', 'h-auto', 'text-slate-500', 'dark:text-slate-300');
  const estimates = interpolationResults;
  drawPressureDropSeriesChart(svg, chartSeries, flowValue, estimates, { curveMode: 'linear', showRawPoints });
  svgWrap.appendChild(svg); panel.append(header, svgWrap); return panel;
}

function createPressureDropSelectedSummary(entry) {
  const card = document.createElement('article');
  card.className = 'self-start rounded-xl border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/30 p-3 sm:p-4 space-y-3';
  const title = document.createElement('div');
  title.innerHTML = `<p class="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">Selected cannula</p><h3 class="text-base font-semibold text-primary-900 dark:text-white">${entry.manufacturer} · ${entry.model}</h3><p class="mt-1 text-xs text-slate-500 dark:text-slate-400">${getPressureDropGroupLabel(entry.category)} · ${entry.size || 'Unknown size'}</p>`;
  card.appendChild(title);

  const facts = document.createElement('dl');
  facts.className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 text-xs';
  const orderCodeText = getPressureDropOrderCodeText(entry);
  const dataStatusText = formatPressureDropDataStatus(entry.dataStatus);
  const flowRangeText = getPressureDropFlowRange(entry);
  [
    entry.outerDiameterMm ? ['Outer diameter', `${entry.outerDiameterMm} mm`] : null,
    entry.insertableLength ? ['Insertable length', entry.insertableLength] : null,
    entry.connectorSize ? ['Connector size', entry.connectorSize] : null,
    entry.sharedConnectorVariants?.length ? ['Curve reference', 'Shared Fr-level manufacturer curve (not connector-specific)'] : null,
    entry.sharedConnectorVariants?.length ? ['Connector variants', entry.sharedConnectorVariants.map(variant => `${variant.code}: ${variant.connector}`).join('; ')] : null,
    entry.connectionSite ? ['Connection site', entry.connectionSite] : null,
    orderCodeText && orderCodeText !== '—' ? [entry.sharedConnectorVariants ? 'Order codes' : 'Order code', orderCodeText] : null,
    entry.sapCode ? ['SAP code', entry.sapCode] : null,
    entry.testMedium ? ['Test medium', entry.testMedium] : null,
    dataStatusText && dataStatusText !== '—' ? ['Data status', dataStatusText] : null,
    getPressureDropSeries(entry).length > 1 ? ['Flow ranges', getPressureDropSeries(entry).map(series => `${series.label}: ${getPressureDropRangeText(getValidPressureDropPoints(series.points), '')}`).join('; ')] : (flowRangeText && flowRangeText !== '—' ? ['Flow range', flowRangeText] : null)
  ].filter(Boolean).forEach(([label, value]) => {
    const item = document.createElement('div');
    item.className = 'rounded-lg bg-slate-50 dark:bg-primary-800/60 p-2';
    const dt = document.createElement('dt');
    dt.className = 'text-slate-500 dark:text-slate-400';
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.className = 'mt-1 font-medium text-slate-700 dark:text-slate-200 break-words';
    dd.textContent = value;
    item.append(dt, dd);
    facts.appendChild(item);
  });
  card.appendChild(facts);
  card.appendChild(getPressureDropSourceNode(entry, true, { showMissingPublicLinkNote: true }));

  const details = document.createElement('details');
  details.className = 'rounded-lg border border-slate-200 dark:border-primary-800 bg-slate-50 dark:bg-primary-900/50 p-3 text-xs text-slate-600 dark:text-slate-300';
  const summary = document.createElement('summary');
  summary.className = 'cursor-pointer font-semibold text-accent-700 dark:text-accent-300';
  summary.textContent = 'Digitization note and limitations';
  const note = document.createElement('p');
  note.className = 'mt-2 leading-relaxed';
  note.textContent = entry.digitizationNote || 'Manufacturer pressure-drop reference data.';
  details.append(summary, note);
  if (entry.notes) {
    const notes = document.createElement('p');
    notes.className = 'mt-2 leading-relaxed';
    notes.textContent = entry.notes;
    details.appendChild(notes);
  }
  card.appendChild(details);
  return card;
}

function createPressureDropLookupResult(entry, flowInputValue, flowValue, onFlowInput, showRawPoints, onRawPointsChange) {
  const interpolationResults = getPressureDropSeries(entry).map(series => interpolatePressureDropForEntry(entry, series.points, flowValue));
  const wrap = document.createElement('div'); wrap.className = 'space-y-4';
  wrap.appendChild(createPressureDropEstimateCard(entry, flowInputValue, flowValue, interpolationResults, onFlowInput));
  wrap.appendChild(createPressureDropChartPanel(entry, flowValue, interpolationResults, showRawPoints, onRawPointsChange));
  wrap.appendChild(createPressureDropSelectedSummary(entry)); return wrap;
}

function createPressureDropAvailableDatasetsDetails(entries, onSelect) {
  const details = document.createElement('details');
  details.className = 'rounded-xl border border-slate-200 dark:border-primary-800 bg-slate-50/60 dark:bg-primary-900/40 p-4';
  const summary = document.createElement('summary');
  summary.className = 'cursor-pointer text-sm font-semibold text-primary-900 dark:text-white';
  summary.textContent = `Available datasets (${entries.length})`;
  const note = document.createElement('p');
  note.className = 'mt-2 text-xs text-slate-500 dark:text-slate-400';
  note.textContent = 'Compact index of available manufacturer datasets. Click any item to load it in the lookup.';

  const list = document.createElement('div');
  list.className = 'mt-3 max-h-96 overflow-y-auto pr-1 grid gap-2';
  entries.forEach(entry => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'w-full text-left rounded-lg border border-slate-200 dark:border-primary-800 bg-white dark:bg-primary-900/70 p-3 hover:border-accent-500/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 transition-colors';
    const connectionText = entry.connectionSite ? ` · ${entry.connectionSite}` : '';
    const sourceText = entry.sourceLabel ? ` · ${entry.sourceLabel}` : '';
    button.innerHTML = `<span class="block text-sm font-semibold text-primary-900 dark:text-white">${entry.manufacturer || 'Unknown manufacturer'} · ${entry.model || 'Unknown model'}</span><span class="mt-1 block text-xs text-slate-500 dark:text-slate-400">${getPressureDropGroupLabel(entry.category)} · ${entry.size || 'Unknown size'}${connectionText} · ${getPressureDropFlowRange(entry)}${entry.sharedConnectorVariants?.length ? ` · Shared Fr-level curve (${entry.sharedConnectorVariants.length} connector variants)` : ''}${sourceText}</span>`;
    button.addEventListener('click', () => onSelect(entry));
    list.appendChild(button);
  });

  details.append(summary, note, list);
  return details;
}

function shouldApplyPressureDropHighWarning(entry) {
  const noteText = normalizePressureDropFilterLabel([
    entry?.notes,
    entry?.note,
    entry?.dataNote,
    entry?.digitizationNote,
    entry?.sourceNote,
    entry?.validationNote
  ].filter(Boolean).join(' '));
  if (noteText.includes('100 mmhg') && (noteText.includes('not apply') || noteText.includes('do not apply'))) return false;
  return getPressureDropCategoryFilterValue(entry?.category) === 'arterial cannula';
}

// Legacy single-series comparisons use interpolatePressureDrop(entry.points, flowValue) through the normalized first series.
function getPressureDropComparisonResult(entry, flowValue) {
  const seriesResults = getPressureDropSeries(entry).map(series => {
    const validPoints = getValidPressureDropPoints(series.points);
    const interpolationResult = interpolatePressureDropForEntry(entry, series.points, flowValue);
    const valueText = getPressureDropResultValueText(interpolationResult);
    return {
      series,
      interpolationResult,
      valueText,
      rangeText: getPressureDropRangeText(validPoints, ''),
      statusText: getPressureDropResultStateText(interpolationResult)
    };
  });
  const isOutOfRange = seriesResults.some(item => item.interpolationResult.state === 'out_of_range');
  const validResults = seriesResults.filter(item => hasValidPressureDropEstimate([item.interpolationResult]));
  const isHighPressure = validResults.some(item => shouldApplyPressureDropHighWarning(entry) && item.interpolationResult.value > 100);
  return {
    seriesResults,
    valueText: seriesResults.map(item => `${item.series.label}: ${item.valueText}`).join('\n'),
    rangeText: seriesResults.map(item => `${item.series.label}: ${item.rangeText}`).join('\n'),
    warningText: `${seriesResults.map(item => `${item.series.label}: ${item.statusText}`).join(' ')}${isHighPressure ? ' High pressure drop warning (>100 mmHg).' : ''}`,
    isHighPressure, isOutOfRange
  };
}

function hasValidPressureDropEstimate(interpolationResults) {
  return interpolationResults.some(result => result?.state === 'exact' || result?.state === 'interpolated' || result?.state === 'endpoint_adjusted');
}

function isPressureDropAnalyticsReady(activeView, singleView, targetView) {
  const view = activeView === 'target' ? targetView : singleView;
  return isElementVisible(view) && view?.dataset.analyticsReady === 'true';
}

// These exact catalog families have manufacturer-documented central venous
// drainage indications. The mapping describes access in the comparison UI;
// the source records, pressures and product identities remain unchanged.
// LivaNova: https://www.livanova.com/cannulae/en-us/adult/venous-return-cannulae/single-stage/right-angle-lighthouse-tip-wire-reinforced-tubing/rv-41026
// https://www.livanova.com/cannulae/en-us/adult/venous-return-cannulae/dual-stage/wire-reinforced-tubing/rds-61137
// https://www.livanova.com/cannulae/en-us/adult/venous-return-cannulae/triple-stage/rts-11029
// Medtronic's family-level indication (including straight, right-angle and
// malleable DLP single-stage forms): https://www.accessdata.fda.gov/cdrh_docs/pdf12/K120988.pdf
// Perfusionist-confirmed operational classification: these conventional
// single-stage bullet-tip cannulas are used for central CPB venous drainage.
// Explicit femoral or jugular metadata still takes precedence below.
const PRESSURE_DROP_CENTRAL_VENOUS_SKUS = new Set([
  'V122-24', 'V122-28', 'V122-32', 'V122-34', 'V122-36',
  'V900-01', 'V900-02', 'V152-32', 'V152-36'
]);
// Exact SKU-level peripheral access mapping. These display classifications do
// not alter pressure-flow data or product approval.
const PRESSURE_DROP_FEMORAL_VENOUS_SKUS = new Set([
  'PVS 1938', 'PVS 2138', 'PVS 2338', 'PVS 2538'
]);
const PRESSURE_DROP_CENTRAL_VENOUS_MODELS = {
  LivaNova: new Set([
    'Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing',
    'Dual Stage Venous Return Cannulae — Wire-reinforced Tubing',
    'Triple Stage Venous Return — Wire-reinforced Tubing'
  ]),
  Medtronic: new Set([
    'DLP Single Stage Venous Cannulae',
    'DLP Malleable Single Stage Venous Cannulae',
    'DLP Right Angle Single Stage Venous Cannulae',
    'DLP Single Stage Venous Cannulae with Right Angle Metal Tip'
  ])
};
// Standard comparison classification uses exact catalog metadata and vetted
// model mappings, not broad arterial/venous substrings or tip-shape guesses.
function classifyPressureDropComparisonEntry(entry) {
  const category = normalizePressureDropFilterLabel(entry.category);
  const site = normalizePressureDropFilterLabel(entry.connectionSite);
  const model = normalizePressureDropFilterLabel(entry.model);
  const isAvalon = entry.manufacturer === 'Getinge / Maquet' && model === 'avalon elite bi-caval dual-lumen catheter';
  const specialtyCategories = new Set(['aortic root / cardioplegia', 'cardioplegia', 'vent']);
  const specialtySites = new Set(['aortic root', 'coronary ostia perfusion', 'retrograde cardioplegia / coronary sinus']);
  if (specialtyCategories.has(category) || specialtySites.has(site)) {
    const configuration = site === 'coronary ostia perfusion' ? 'Coronary ostial perfusion'
      : site === 'retrograde cardioplegia / coronary sinus' ? 'Retrograde cardioplegia'
        : category === 'vent' ? 'Vent' : 'Antegrade cardioplegia';
    return { eligible: false, category: 'specialty', location: 'other', configuration };
  }
  const arterialCategories = new Set(['arterial', 'adult arterial', 'femoral arterial']);
  const venousCategories = new Set(['venous', 'adult venous', 'femoral venous', 'femoral bi-caval venous', 'jugular venous']);
  const type = arterialCategories.has(category) ? 'arterial' : venousCategories.has(category) ? 'venous' : 'unknown';
  if (type === 'unknown') return { eligible: false, category: type, location: 'other' };
  const anatomicalSites = {
    'femoral arterial': { category: 'arterial', location: 'femoral' },
    'femoral venous': { category: 'venous', location: 'femoral' },
    'aortic arch': { category: 'arterial', location: 'central' },
    'aorta': { category: 'arterial', location: 'central' },
    'right atrial': { category: 'venous', location: 'central' },
    'right atrium': { category: 'venous', location: 'central' },
    'jugular venous': { category: 'venous', location: 'jugular' }
  };
  const explicitSite = anatomicalSites[site];
  if (explicitSite && explicitSite.category !== type) {
    return { eligible: false, category: 'unknown', location: 'other' };
  }
  // Specific anatomy recorded in category is usable when connectionSite is absent
  // or non-anatomical. Bi-caval alone is a design, not an insertion site.
  const categoryLocations = {
    'femoral arterial': 'femoral', 'femoral venous': 'femoral',
    'femoral bi-caval venous': 'femoral', 'jugular venous': 'jugular'
  };
  // Medtronic documents ascending-aorta perfusion for these exact families:
  // https://www.medtronic.com/se-sv/healthcare-professionals/products/cardiovascular/cannulae/adult-extracorporeal-circuit/indications-safety-warnings.html
  // https://www.medtronic.com/en-us/healthcare-professionals/products/cardiovascular/cannulae/arterial-cannulae/select-3d-ii-arterial-cannula.html
  // EOPA (without 3D) and Select Angled Tip retain an unspecified site.
  const centralArterialFamilies = new Set(['EOPA 3D Arterial Cannulae', 'Select 3D II Arterial Cannulae']);
  const documentedCentral = entry.manufacturer === 'Medtronic' && type === 'arterial' &&
    centralArterialFamilies.has(entry.model) && !site;
  const documentedCentralVenous = type === 'venous' &&
    (PRESSURE_DROP_CENTRAL_VENOUS_MODELS[entry.manufacturer]?.has(entry.model) ||
      (entry.manufacturer === 'LivaNova' && PRESSURE_DROP_CENTRAL_VENOUS_SKUS.has(entry.cannulaOrderCode)));
  // Getinge HLS PVS 38 cm is the short peripheral/femoral venous family;
  // match exact submitted order codes, not all similarly named HLS devices.
  const documentedFemoralVenous = type === 'venous' && entry.manufacturer === 'Getinge / Maquet' &&
    entry.model === 'HLS Venous Cannula' && PRESSURE_DROP_FEMORAL_VENOUS_SKUS.has(entry.cannulaOrderCode);
  const location = explicitSite?.location || categoryLocations[category] ||
    (documentedFemoralVenous ? 'femoral' : (documentedCentral || documentedCentralVenous ? 'central' : 'other'));
  return { eligible: true, category: type, location,
    configuration: isAvalon ? 'Dual-lumen VV ECMO' : type === 'arterial' ? 'Standard arterial perfusion' : 'Standard venous drainage' };
}

function getPressureDropTargetFlowSeries(entry) {
  const series = getPressureDropSeries(entry);
  const classification = classifyPressureDropComparisonEntry(entry);
  if (classification.configuration !== 'Dual-lumen VV ECMO') return series.length === 1 ? series[0] : null;
  // Getinge documents jugular access, separate bicaval drainage and RA return:
  // https://www.getinge.com/anz/products/avalon-elite-catheter/
  // Require explicit, matching series metadata; never infer lumen by position/sign.
  const drainage = series.filter(item => item.id === 'drainage' && item.semanticType === 'drainage' && item.label === 'Drainage');
  const infusion = series.filter(item => item.id === 'infusion' && item.semanticType === 'infusion' && item.label === 'Infusion');
  return drainage.length === 1 && infusion.length === 1 && series.length === 2 ? drainage[0] : null;
}

function getPressureDropTargetFlowModelLabel(model) {
  const shortNames = {
    'Avalon Elite Bi-Caval Dual-Lumen Catheter': 'Avalon Elite · Dual-lumen ECMO',
    'EOPA 3D Arterial Cannulae': 'EOPA 3D',
    'EOPA Arterial Cannulae': 'EOPA',
    'Select 3D II Arterial Cannulae': 'Select 3D II',
    'Select Series Angled Tip Arterial Cannulae': 'Select Series · Angled Tip',
    'Optiflow Aortic Arch Cannulae — Curved Tip, Wire-reinforced Tubing': 'Optiflow Aortic Arch · Curved Tip',
    'Optiflow Aortic Arch Cannulae — Straight Tip, Wire-reinforced Tubing': 'Optiflow Aortic Arch · Straight Tip',
    'Aortic Arch Cannulae — Curved Tip with Suture Flange, Wire-reinforced Tubing': 'Aortic Arch · Curved Tip',
    'Aortic Arch Cannulae — Straight Tip with Suture Collar, Wire-reinforced Tubing': 'Aortic Arch · Straight Tip'
  };
  return shortNames[model] || model.replace(/ — (?:[^—]*, )?Wire-reinforced Tubing$/i, '');
}

function getPressureDropTargetFlowDisplayName(entry) {
  return getPressureDropTargetFlowModelLabel(entry.model).replace('Avalon Elite · Dual-lumen ECMO', 'Avalon Elite');
}

function getPressureDropTargetFlowModelOptions(entries) {
  const models = [...new Set(entries.map(entry => entry.model).filter(Boolean))];
  const names = models.map(getPressureDropTargetFlowModelLabel);
  return models.map((model, index) => ({ value: model,
    label: names.indexOf(names[index]) === names.lastIndexOf(names[index]) ? names[index] : model,
    searchText: `${[...new Set(entries.filter(entry => entry.model === model).map(entry => entry.manufacturer))].join(' ')} ${model} ${names[index]}`
  })).sort((left, right) => left.label.localeCompare(right.label, undefined, { numeric: true }));
}

function getPressureDropTargetFlowKey(entry) {
  // Independent of row position, lookupId, filtering and sorting; includes catalog
  // codes/connector variants so equal Fr labels cannot select another product.
  return JSON.stringify([entry.manufacturer, entry.category, entry.model, getPressureDropSizeOptionValue(entry)]);
}

function getPressureDropTargetFlowIdentity(entry, catalogEntries) {
  const size = getPressureDropComparisonSizeLabel(entry);
  const hasSameSizeVariant = catalogEntries.some(other => other !== entry &&
    other.manufacturer === entry.manufacturer && other.model === entry.model && other.size === entry.size);
  if (!hasSameSizeVariant) return size;
  const variant = [entry.cannulaOrderCode, entry.connectorSize || entry.connectionSite].filter(Boolean).join(' · ');
  return variant ? `${size} · ${variant}` : size;
}

function getPressureDropComparisonSizeLabel(entry) {
  const size = entry.size || 'Unknown size';
  const frenchSize = getPressureDropComparisonFr(entry);
  return Number.isFinite(frenchSize) && !/\bFr\b/i.test(size) ? `${size} · ${frenchSize} Fr` : size;
}

function appendPressureDropSizeLabel(node, identity) {
  const [size, ...details] = String(identity).split(' · ');
  const parts = size.split(/\s*\/\s*(?=\d+(?:\.\d+)?\s*(?:Fr|mm)\b)/i);
  if (parts.length === 1) { node.textContent = identity; return; }
  parts.forEach((part, index) => {
    if (index) node.appendChild(document.createTextNode(' / '));
    const segment = document.createElement('span');
    segment.className = 'inline-block whitespace-nowrap';
    segment.textContent = part;
    node.appendChild(segment);
  });
  if (details.length) node.appendChild(document.createTextNode(` · ${details.join(' · ')}`));
}

function searchPressureDropCatalog(entries, query) {
  const frenchSizes = [];
  const textQuery = String(query).trim().toLowerCase().replace(/(^|[^\w.])(\d+(?:\.\d+)?)\s*fr\b/g,
    (match, prefix, size) => {
      frenchSizes.push(Number(size));
      return prefix;
    });
  const terms = textQuery.split(/\s+/).filter(Boolean);
  if (!terms.length && !frenchSizes.length) return [];
  return entries.filter(entry => {
    // Match documented nominal Fr exactly, not numeric text in lengths or order codes.
    if (frenchSizes.some(size => getPressureDropComparisonFr(entry) !== size)) return false;
    if (!terms.length) return true;
    const classification = classifyPressureDropComparisonEntry(entry);
    const variantTerms = (entry.sharedConnectorVariants || []).flatMap(variant => [variant.code, variant.connector]);
    const searchable = [entry.manufacturer, entry.model, getPressureDropTargetFlowModelLabel(entry.model || ''),
      entry.size, entry.cannulaOrderCode, entry.connectorSize, ...variantTerms, entry.connectionSite,
      Number.isFinite(getPressureDropComparisonFr(entry)) ? `${getPressureDropComparisonFr(entry)} Fr` : '',
      classification.configuration, getPressureDropProductFamily(entry)].filter(Boolean).join(' ').toLowerCase();
    return terms.every(term => searchable.includes(term));
  });
}

function getPressureDropTargetFlowMatches(entries, filters) {
  return entries.filter(entry => {
    const classification = classifyPressureDropComparisonEntry(entry);
    return classification.eligible && (!filters.category || classification.category === filters.category) &&
      (!filters.location || classification.location === filters.location) &&
      (!filters.manufacturer || entry.manufacturer === filters.manufacturer) &&
      (!filters.model || entry.model === filters.model);
  });
}

function parsePressureDropTargetFlow(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  // Keep decimal/comma entry conventions without accepting parseFloat's partial
  // numbers (e.g. "4.5junk"). Positive finite flows have no imposed maximum.
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
  const flow = parsePressureDropFlowInput(text);
  return flow > 0 ? flow : NaN;
}

// Manufacturer-stated maximum flow is NOT the endpoint of the digitized
// hydraulic curve. Verify limits per SKU; never infer an entire model family.
// Repository Optiflow rows combine connector variants, so these limits are
// explicitly identified as verified for SKU C ONLY (other variants unknown).
const PRESSURE_DROP_VERIFIED_FLOW_LIMITS = [
  {
    manufacturer: 'LivaNova', model: 'Optiflow Aortic Arch Cannulae — Straight Tip, Wire-reinforced Tubing',
    size: '24 Fr', verifiedSku: 'A292-80C', maxFlowLMin: 8,
    source: 'https://www.livanova.com/cannulae/en-us/adult/arterial-cannulae/optiflow-arterial/straight-tip-wire-reinforced-tubing/a292-80c'
  },
  {
    manufacturer: 'LivaNova', model: 'Optiflow Aortic Arch Cannulae — Curved Tip, Wire-reinforced Tubing',
    size: '24 Fr', verifiedSku: 'A282-80C', maxFlowLMin: 8,
    source: 'https://www.livanova.com/cannulae/en-us/adult/arterial-cannulae/optiflow-arterial/curved-tip-wire-reinforced-tubing/a282-80c'
  }
];

function getPressureDropManufacturerFlowLimit(entry, flow) {
  const verified = PRESSURE_DROP_VERIFIED_FLOW_LIMITS.find(item =>
    entry.manufacturer === item.manufacturer && entry.model === item.model &&
    entry.size === item.size && String(entry.cannulaOrderCode || '').includes(item.verifiedSku));
  if (!verified) return null;
  const skuCodes = String(entry.cannulaOrderCode || '').match(/A\d{3}-\d{2}[A-Z]/g) || [];
  return {
    ...verified,
    partialSkuCoverage: new Set(skuCodes).size > 1,
    aboveVerifiedLimit: Number.isFinite(flow) && flow > verified.maxFlowLMin
  };
}

function getPressureDropManufacturerLimitLabel(limit) {
  if (!limit?.aboveVerifiedLimit) return '';
  return `Above verified SKU max (${limit.maxFlowLMin.toFixed(1)} L/min; ${limit.verifiedSku}${limit.partialSkuCoverage ? ' only; other variants unverified' : ''})`;
}

function getPressureDropTargetFlowResult(entry, flow) {
  const series = getPressureDropTargetFlowSeries(entry);
  if (!series) return { series: null, interpolationResult: { state: 'unavailable', value: null },
    inRange: false, magnitude: null, isHighPressure: false, rangeText: '—',
    warningText: 'Drainage series cannot be identified unambiguously.',
    unavailableReason: 'Drainage series not identified' };
  const comparison = getPressureDropComparisonResult({ ...entry, pressureSeries: [series], points: series.points }, flow);
  const result = comparison.seriesResults[0];
  const inRange = hasValidPressureDropEstimate([result.interpolationResult]);
  const manufacturerLimit = getPressureDropManufacturerFlowLimit(entry, flow);
  return { ...result, inRange, magnitude: inRange ? Math.abs(result.interpolationResult.value) : null,
    isHighPressure: comparison.isHighPressure, warningText: comparison.warningText,
    manufacturerLimit, aboveVerifiedManufacturerMax: Boolean(manufacturerLimit?.aboveVerifiedLimit),
    lumenLabel: series.id === 'drainage' ? 'Drainage ΔP' : '' };
}

function getPressureDropComparisonFr(entry) {
  if (Number.isFinite(entry.outerDiameterFr)) return entry.outerDiameterFr;
  const sizeMatch = String(entry.size || '').match(/(\d+(?:\.\d+)?)\s*Fr\b/i);
  if (sizeMatch) return Number(sizeMatch[1]);
  // Older HLS PVL rows store only a catalog code; its Fr is explicitly in notes.
  const notesMatch = String(entry.notes || '').match(/(\d+(?:\.\d+)?)\s*Fr\b/i);
  return notesMatch ? Number(notesMatch[1]) : Infinity;
}

function getPressureDropTargetFlowRows(entries, filters, flow, sort = 'pressure') {
  return getPressureDropTargetFlowMatches(entries, filters).map(entry => ({
    entry, key: getPressureDropTargetFlowKey(entry), identity: getPressureDropTargetFlowIdentity(entry, entries),
    result: getPressureDropTargetFlowResult(entry, flow)
  })).sort((left, right) => {
    if (sort === 'catalog') {
      const rank = entry => /\bHLS\b/i.test(entry.model) ? 2 : entry.manufacturer === 'Medtronic' ? 0 : 1;
      const groupDifference = rank(left.entry) - rank(right.entry);
      if (groupDifference) return groupDifference;
    }
    if (sort === 'pressure' && left.result.inRange !== right.result.inRange) return left.result.inRange ? -1 : 1;
    // A verified above-limit curve estimate must not be an unqualified
    // lower-ΔP recommendation, even though interpolation remains available.
    if (sort === 'pressure' && left.result.inRange &&
        left.result.aboveVerifiedManufacturerMax !== right.result.aboveVerifiedManufacturerMax) {
      return left.result.aboveVerifiedManufacturerMax ? 1 : -1;
    }
    let difference = 0;
    if (sort === 'pressure' && left.result.inRange) difference = left.result.magnitude - right.result.magnitude;
    if (sort === 'size') {
      const leftFr = getPressureDropComparisonFr(left.entry), rightFr = getPressureDropComparisonFr(right.entry);
      difference = leftFr === rightFr ? 0 : leftFr < rightFr ? -1 : 1;
    }
    if (sort === 'manufacturer') difference = left.entry.manufacturer.localeCompare(right.entry.manufacturer);
    if (sort === 'model') difference = left.entry.model.localeCompare(right.entry.model);
    return difference || left.key.localeCompare(right.key, undefined, { numeric: true });
  });
}

function updatePressureDropTargetFlowSelection(selectedKeys, key, checked, eligibleKeys) {
  const retained = selectedKeys.filter(selectedKey => eligibleKeys.has(selectedKey));
  if (!checked) return retained.filter(selectedKey => selectedKey !== key);
  if (!eligibleKeys.has(key) || retained.includes(key) || retained.length >= PRESSURE_DROP_PRODUCT_COLORS.length) return retained;
  return [...retained, key];
}

function getPressureDropTargetFlowValueText(result) {
  if (result.inRange) return `${result.interpolationResult.state === 'endpoint_adjusted' ? '≈ ' : ''}${result.magnitude.toFixed(1)} mmHg`;
  if (result.unavailableReason) return 'Not comparable';
  if (result.interpolationResult.state === 'out_of_range') return 'Out of source range';
  if (result.interpolationResult.state === 'no_points') return 'No digitized curve';
  return 'Enter a positive target flow';
}

function getPressureDropTargetFlowStatusText(result) {
  if (result.unavailableReason) return 'Not comparable';
  if (result.inRange) return result.interpolationResult.state === 'endpoint_adjusted' ? '≈ Endpoint-adjusted' : (result.interpolationResult.state === 'exact' ? 'Digitized point' : 'Interpolated');
  if (result.interpolationResult.state === 'out_of_range') return 'Out of range';
  if (result.interpolationResult.state === 'no_points') return 'No curve';
  return 'Enter flow';
}

function getPressureDropExploredFlow(clientX, rect, dataset) {
  const left = Number(dataset.plotLeft), right = Number(dataset.plotRight);
  const min = Number(dataset.minFlow), max = Number(dataset.maxFlow);
  if (!(rect.width > 0) || !(right > left) || !(max > min)) return min;
  const x = ((clientX - rect.left) / rect.width) * 420;
  const fraction = Math.max(0, Math.min(1, (x - left) / (right - left)));
  const rawFlow = min + fraction * (max - min);
  return Math.max(min, Math.min(max, Math.round((rawFlow + Number.EPSILON) * 10) / 10));
}

function attachPressureDropChartExplorer(panel, svg, series, committedFlow, onCommitFlow, controls, exploredCells, flowCells = [], limitCells = []) {
  if (!series.length || !Number.isFinite(Number(svg.dataset.minFlow))) return;
  const minimum = Number(svg.dataset.minFlow), maximum = Number(svg.dataset.maxFlow);
  const left = Number(svg.dataset.plotLeft), right = Number(svg.dataset.plotRight);
  const top = Number(svg.dataset.plotTop), bottom = Number(svg.dataset.plotBottom);
  const minDrop = Number(svg.dataset.minDrop), pressureRange = Number(svg.dataset.pressureRange);
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  overlay.setAttribute('aria-hidden', 'true');
  const guide = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  guide.setAttribute('stroke', 'currentColor'); guide.setAttribute('stroke-dasharray', '3 3');
  guide.setAttribute('stroke-width', '1.5'); guide.setAttribute('y1', top); guide.setAttribute('y2', bottom);
  overlay.appendChild(guide);
  const markers = series.map((item, index) => {
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    marker.setAttribute('r', '4'); marker.setAttribute('fill', PRESSURE_DROP_PRODUCT_COLORS[item.colorIndex ?? index]);
    marker.setAttribute('stroke', 'white'); marker.setAttribute('stroke-width', '1.5');
    overlay.appendChild(marker); return marker;
  });
  svg.appendChild(overlay);
  controls.className = 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600 dark:text-slate-300';
  const readout = document.createElement('p');
  readout.className = 'min-w-0 flex-1 font-semibold tabular-nums text-primary-900 dark:text-white';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.step = '0.1';
  slider.min = String(Math.max(0.1, Math.ceil((minimum - 1e-10) * 10) / 10));
  slider.max = String(Math.floor((maximum + 1e-10) * 10) / 10);
  slider.className = 'pressure-drop-flow-slider order-last w-full accent-accent-600';
  slider.setAttribute('aria-label', 'Explore flow in 0.1 L/min steps');
  const commit = document.createElement('button');
  commit.type = 'button';
  commit.className = 'shrink-0 rounded-lg border border-slate-300 dark:border-primary-600 px-2 py-1 text-accent-700 dark:text-accent-300';
  commit.textContent = 'Use as target flow';
  controls.append(readout, commit);
  const canExploreOnSlider = Number(slider.min) <= Number(slider.max);
  if (canExploreOnSlider) controls.appendChild(slider);
  let exploredFlow = null;
  let pinnedFlow = false;
  let touchDragging = false;
  let touchStartedPinned = false;
  let flowBeforeTouch = null;
  let touchStartX = 0;
  let touchMoved = false;
  const update = flow => {
    exploredFlow = flow;
    const x = left + ((flow - minimum) / Math.max(maximum - minimum, 0.0001)) * (right - left);
    guide.setAttribute('x1', x); guide.setAttribute('x2', x);
    readout.textContent = `Flow ${flow.toFixed(2)} L/min · ${pinnedFlow ? 'Pinned' : 'Exploring'}`;
    readout.title = `Target: ${Number.isFinite(committedFlow) ? `${committedFlow} L/min` : 'not set'}`;
    series.forEach((item, index) => {
      const result = interpolatePressureDropForEntry(item.entry, item.points, flow);
      const valid = hasValidPressureDropEstimate([result]);
      markers[index].style.display = valid ? '' : 'none';
      if (valid) {
        const y = bottom - ((result.value - minDrop) / pressureRange) * (bottom - top);
        markers[index].setAttribute('cx', x); markers[index].setAttribute('cy', y);
      }
      const cell = exploredCells[index];
      if (cell) {
        const limit = getPressureDropManufacturerFlowLimit(item.entry, flow);
        const limitText = getPressureDropManufacturerLimitLabel(limit);
        const endpointEstimate = valid && result.state === 'endpoint_adjusted';
        const endpointNote = endpointEstimate ? ' · Estimated at verified chart endpoint (≤0.05 L/min beyond digitized points)' : '';
        cell.textContent = valid ? `${endpointEstimate ? '≈ ' : ''}${Math.abs(result.value).toFixed(1)}` : (result.state === 'no_points' ? 'No curve' : 'Out of range');
        cell.setAttribute('aria-label', `Explore: ${cell.textContent}${valid ? ' mmHg' : ''}${endpointNote}${limitText ? ` · ${limitText}` : ''}`);
        if (flowCells[index]) flowCells[index].textContent = flow.toFixed(2);
        if (limitCells[index]) {
          limitCells[index].textContent = limitText;
          limitCells[index].classList.toggle('text-amber-700', Boolean(limitText));
          limitCells[index].classList.toggle('dark:text-amber-300', Boolean(limitText));
          limitCells[index].classList.toggle('hidden', !limitText);
        }
        const isHighPressure = valid && shouldApplyPressureDropHighWarning(item.entry) && Math.abs(result.value) > 100;
        cell.classList.toggle('font-semibold', valid);
        cell.classList.toggle('whitespace-nowrap', valid);
        cell.title = valid ? `${endpointEstimate ? '≈ Estimated endpoint pressure' : 'Signed pressure'}: ${formatSignedPressureDrop(result.value)} mmHg${endpointNote}${isHighPressure ? '; High pressure drop warning (>100 mmHg).' : ''}${limitText ? `; ${limitText}. Source: ${limit.source}` : ''}` : 'Outside the digitized source range; no extrapolation.';
        cell.classList.toggle('text-amber-700', Boolean(limitText) || isHighPressure);
        cell.classList.toggle('dark:text-amber-300', Boolean(limitText) || isHighPressure);
      }
    });
    if (canExploreOnSlider) slider.value = String(Math.max(Number(slider.min), Math.min(Number(slider.max), flow)));
    commit.disabled = !Number.isFinite(flow) || flow <= 0 || !canExploreOnSlider ||
      Math.abs(flow * 10 - Math.round(flow * 10)) > 1e-8 ||
      !series.some(item => hasValidPressureDropEstimate([interpolatePressureDropForEntry(item.entry, item.points, flow)]));
    commit.setAttribute('aria-disabled', String(commit.disabled));
  };
  svg.style.touchAction = 'pan-y';
  const flowAtPointer = event => getPressureDropExploredFlow(event.clientX, svg.getBoundingClientRect(), svg.dataset);
  // Click or tap toggles pinning. A touch drag pins its final flow, while
  // unpinning restores hover exploration without committing a target.
  svg.addEventListener('pointermove', event => {
    if (touchDragging && Math.abs(event.clientX - touchStartX) > 4) touchMoved = true;
    if (!pinnedFlow || touchDragging) update(flowAtPointer(event));
  });
  svg.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    touchDragging = event.pointerType === 'touch';
    if (touchDragging) {
      touchStartedPinned = pinnedFlow;
      flowBeforeTouch = exploredFlow;
      touchStartX = event.clientX;
      touchMoved = false;
      pinnedFlow = false;
    } else {
      pinnedFlow = !pinnedFlow;
    }
    update(flowAtPointer(event));
  });
  svg.addEventListener('pointerup', event => {
    if (touchDragging) {
      touchDragging = false;
      const dragged = touchMoved || Math.abs(event.clientX - touchStartX) > 4;
      pinnedFlow = dragged || !touchStartedPinned;
      update(flowAtPointer(event));
    }
  });
  svg.addEventListener('pointercancel', () => {
    if (touchDragging) {
      touchDragging = false;
      pinnedFlow = touchStartedPinned;
      update(flowBeforeTouch);
    }
  });
  // Slider remains the accessible 0.1 L/min control and pins its selection.
  slider.addEventListener('input', () => {
    pinnedFlow = true;
    update(Number(slider.value));
  });
  commit.addEventListener('click', event => {
    if (!commit.disabled && exploredFlow !== null) onCommitFlow?.(exploredFlow, event.isTrusted === true);
  });
  const initialFlow = Number.isFinite(committedFlow) && committedFlow > 0
    ? Math.max(Number(slider.min), Math.min(Number(slider.max), Math.round(committedFlow * 10) / 10))
    : Number(slider.min);
  update(canExploreOnSlider ? initialFlow : minimum);
}

// The comparison legend shows model and size; catalog details retain SKU and length.
function getPressureDropChartFrLabel(entry) {
  const size = String(entry.size || '');
  const multiStage = size.match(/\b\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)+\s*Fr\b/i);
  if (multiStage) return multiStage[0].replace(/\s*\/\s*/g, '/').replace(/\s*Fr\b/i, ' Fr');
  const sizedParts = [...size.matchAll(/\b(\d+(?:\.\d+)?)\s*Fr\b/gi)];
  if (sizedParts.length > 1) return `${sizedParts.map(part => part[1]).join('/')} Fr`;
  if (sizedParts.length === 1) return `${sizedParts[0][1]} Fr`;
  const nominalFr = getPressureDropComparisonFr(entry);
  return Number.isFinite(nominalFr) ? `${nominalFr} Fr` : '—';
}

// Where a dataset's public source link points. Display only: the curve data itself is unchanged.
// "manufacturer" = a manufacturer domain; "external_host" = any other host (e.g. a distributor or a CDN,
// which may or may not be operated by the manufacturer); "none" = no public link recorded yet.
function getPressureDropSourceProvenance(entry) {
  const manufacturerHosts = ['medtronic.com', 'livanova.com', 'getinge.com'];
  const sourceUrl = String(entry?.sourceUrl || '').trim();
  if (!/^https?:\/\//i.test(sourceUrl)) return { kind: 'none', host: '' };
  // Parse the host with a pattern (no URL API) so the same code runs in browsers and test sandboxes.
  const hostMatch = sourceUrl.match(/^https?:\/\/(?:[^@/?#]*@)?([^/?#:]+)/i);
  const host = hostMatch ? hostMatch[1].toLowerCase() : '';
  if (!host) return { kind: 'none', host: '' };
  const isManufacturerHost = manufacturerHosts.some(domain => host === domain || host.endsWith(`.${domain}`));
  return { kind: isManufacturerHost ? 'manufacturer' : 'external_host', host };
}

// Link to the chart page inside a source PDF when the dataset records it (sourcePage = PDF page number).
// Returns '' when there is no public http(s) link.
function getPressureDropSourceHref(entry) {
  const sourceUrl = String(entry?.sourceUrl || '').trim();
  if (!/^https?:\/\//i.test(sourceUrl)) return '';
  const page = Number(entry?.sourcePage);
  const isPdf = /\.pdf(?:[?#].*)?$/i.test(sourceUrl);
  if (!isPdf || !Number.isInteger(page) || page < 1 || sourceUrl.includes('#')) return sourceUrl;
  return `${sourceUrl}#page=${page}`;
}

// Groups free-text test media so curves tested in different media can be flagged when compared.
// Any mention of water/H2O counts as water; everything else (including blank) is "not specified".
function getPressureDropTestMediumCategory(testMedium) {
  return /water|h\s*2\s*o/i.test(String(testMedium || '')) ? 'water' : 'unspecified';
}

function getPressureDropMixedMediumWarning(entries) {
  const counts = { water: 0, unspecified: 0 };
  (entries || []).forEach(entry => { counts[getPressureDropTestMediumCategory(entry?.testMedium)] += 1; });
  if (!counts.water || !counts.unspecified) return '';
  return `Test media differ: ${counts.water} curve${counts.water === 1 ? '' : 's'} tested in water, ${counts.unspecified} with the medium not specified by the source. Compare with caution.`;
}

function createPressureDropTargetReference(entries, flow, catalogEntries = entries) {
  const targetFlow = Number.isFinite(flow) && flow > 0 ? flow : NaN;
  const section = document.createElement('section');
  section.className = 'min-w-0 space-y-2';
  section.setAttribute('aria-label', 'Selected cannulas at target flow');
  const scroll = document.createElement('div');
  scroll.className = 'min-w-0 overflow-x-auto rounded-lg border border-slate-200 dark:border-primary-700';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Target-flow reference table; scroll horizontally for test conditions and sources');
  const table = document.createElement('table');
  table.className = 'w-full min-w-[32rem] text-left text-xs text-slate-600 dark:text-slate-300';
  const caption = document.createElement('caption');
  caption.className = 'px-3 py-2 text-left text-sm font-semibold text-primary-900 dark:text-white';
  caption.textContent = Number.isFinite(flow) && flow > 0
    ? `At target flow: ${formatPressureDropFlowValue(flow)} L/min`
    : 'At target flow: enter a positive flow';
  const head = document.createElement('thead');
  const header = document.createElement('tr');
  ['Cannula · flow path', '|ΔP| (mmHg)', 'Test medium · source'].forEach(label => {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.className = 'border-t border-slate-200 dark:border-primary-700 px-3 py-2 align-top font-semibold';
    cell.textContent = label;
    header.appendChild(cell);
  });
  head.appendChild(header);
  const body = document.createElement('tbody');
  entries.forEach(entry => {
    const classification = classifyPressureDropComparisonEntry(entry);
    const target = getPressureDropTargetFlowResult(entry, targetFlow);
    // Avalon needs both explicitly identified lumens. Do not infer paths from
    // series order or pressure sign, or treat drainage as a return estimate.
    const results = target.series ? getPressureDropComparisonResult(entry, targetFlow).seriesResults : [];
    const paths = classification.configuration === 'Dual-lumen VV ECMO'
      ? ['drainage', 'infusion'].map(id => results.find(result => result.series.id === id)).filter(Boolean)
      : results;
    const row = document.createElement('tr');
    const identity = document.createElement('th');
    identity.scope = 'row';
    identity.className = 'border-t border-slate-200 dark:border-primary-700 px-3 py-2 align-top font-normal';
    const name = document.createElement('p');
    name.className = 'font-semibold text-primary-900 dark:text-white';
    name.textContent = `${getPressureDropTargetFlowDisplayName(entry)} · ${getPressureDropTargetFlowIdentity(entry, catalogEntries)}`;
    const manufacturer = document.createElement('p');
    manufacturer.textContent = entry.manufacturer;
    const pathLabel = result => classification.configuration === 'Dual-lumen VV ECMO'
      ? (result.series.id === 'drainage' ? 'Drainage' : 'Return (Infusion)')
      : (classification.category === 'venous' ? 'Drainage' : 'Arterial return');
    const pathNames = document.createElement('p');
    pathNames.className = 'mt-1';
    pathNames.textContent = paths.length ? paths.map(pathLabel).join(' / ') : 'Flow path not identified';
    identity.append(name, manufacturer, pathNames);
    const values = document.createElement('td');
    values.className = 'border-t border-slate-200 dark:border-primary-700 px-3 py-2 align-top';
    paths.forEach(result => {
      const line = document.createElement('p');
      line.className = 'mb-1';
      const valid = hasValidPressureDropEstimate([result.interpolationResult]);
      const value = document.createElement('span');
      value.className = 'font-semibold tabular-nums text-primary-900 dark:text-white';
      value.textContent = `${pathLabel(result)}: ${getPressureDropTargetFlowValueText({
        ...result, inRange: valid, magnitude: valid ? Math.abs(result.interpolationResult.value) : null
      })}`;
      if (valid) value.title = `Signed source ΔP: ${formatSignedPressureDrop(result.interpolationResult.value)} mmHg`;
      const status = document.createElement('span');
      status.className = 'block text-[11px]';
      status.textContent = result.statusText;
      const range = document.createElement('span');
      range.className = 'block text-[11px]';
      range.textContent = `Source curve: ${result.rangeText}`;
      line.append(value, status, range);
      values.appendChild(line);
    });
    if (!paths.length) values.textContent = target.unavailableReason || 'Not comparable';
    const warning = getPressureDropManufacturerLimitLabel(target.manufacturerLimit) ||
      (target.isHighPressure && target.inRange ? target.warningText : '');
    if (warning) {
      const caution = document.createElement('p');
      caution.className = 'text-amber-700 dark:text-amber-300';
      caution.textContent = warning;
      values.appendChild(caution);
    }
    const sourceCell = document.createElement('td');
    sourceCell.className = 'max-w-[18rem] border-t border-slate-200 dark:border-primary-700 px-3 py-2 align-top';
    const source = getPressureDropSourceNode({ ...entry, testMedium: entry.testMedium || 'Not specified' }, false,
      { showMissingPublicLinkNote: true });
    source.className = 'min-w-0 space-y-1 break-words';
    sourceCell.appendChild(source);
    row.append(identity, values, sourceCell);
    body.appendChild(row);
  });
  table.append(caption, head, body);
  scroll.appendChild(table);
  const mixedMediumWarning = getPressureDropMixedMediumWarning(entries);
  const mediumWarning = document.createElement('p');
  if (mixedMediumWarning) {
    mediumWarning.className = 'text-xs font-medium text-amber-700 dark:text-amber-300';
    mediumWarning.textContent = mixedMediumWarning;
  }
  const limits = document.createElement('p');
  limits.className = 'text-xs text-slate-500 dark:text-slate-400';
  limits.textContent = 'Manufacturer curve |ΔP| magnitudes, not measured circuit pressures or a clinical suitability rating. Test conditions may differ. Source curve ranges describe digitized data coverage, not manufacturer maximum flow ratings. No extrapolation beyond the available curve.';
  if (entries.some(entry => classifyPressureDropComparisonEntry(entry).configuration === 'Dual-lumen VV ECMO')) {
    limits.textContent += ' Avalon drainage and return are separate lumen estimates at the same flow; they are not added. The chart below shows drainage for Avalon.';
  }
  const link = document.createElement('a');
  link.href = '/circuit-pressure/#cp-cannula-reference';
  link.className = 'inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline dark:text-accent-300';
  link.textContent = 'How does this ΔP relate to measured circuit pressure? →';
  if (mixedMediumWarning) section.append(scroll, mediumWarning, limits, link);
  else section.append(scroll, limits, link);
  return section;
}

function createPressureDropTargetFlowChart(entries, flow, showRawPoints, onRawPointsChange, onRemove, catalogEntries = entries, onCommitFlow, onReset) {
  const panel = document.createElement('article');
  panel.className = 'min-w-0 rounded-xl border border-slate-200 dark:border-primary-800 p-3 sm:p-4 space-y-3';
  const heading = document.createElement('h3');
  heading.className = 'text-sm font-semibold text-primary-900 dark:text-white';
  heading.textContent = 'Selected pressure-flow curves';
  const header = document.createElement('div');
  header.className = 'flex min-w-0 items-center justify-between gap-3';
  header.appendChild(heading);
  if (onReset) {
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset';
    reset.className = 'inline-flex min-h-11 sm:min-h-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-primary-600 px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
    reset.setAttribute('aria-label', 'Reset selected cannulas');
    reset.addEventListener('click', onReset);
    header.appendChild(reset);
  }
  panel.appendChild(header);
  const series = [], estimates = [], exploredCells = [], flowCells = [], limitCells = [];
  const legend = document.createElement('ol');
  const resultTable = document.createElement('div');
  resultTable.setAttribute('role', 'table');
  resultTable.setAttribute('aria-label', 'Pressure at explored flow');
  resultTable.className = 'rounded-lg border border-slate-200 dark:border-primary-700 px-2 sm:px-3';
  // Fixed numeric columns and compact Fr labels avoid mobile wrapping.
  const rowColumns = 'grid min-w-0 grid-cols-[minmax(0,1fr)_2.5rem_4rem] sm:grid-cols-[minmax(0,1fr)_3rem_5rem] items-center gap-x-2';
  const tableHead = document.createElement('div');
  tableHead.className = rowColumns + ' border-b border-slate-200 dark:border-primary-700 py-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400';
  tableHead.setAttribute('role', 'row');
  [['Model · size', 'text-left'], ['Flow', 'text-right'], ['ΔP', 'text-right']].forEach(([label, alignment]) => {
    const cell = document.createElement('span');
    cell.setAttribute('role', 'columnheader');
    cell.className = alignment;
    cell.textContent = label;
    if (label === 'Flow') cell.title = 'Flow [L/min]';
    if (label === 'ΔP') cell.title = 'Pressure drop magnitude [mmHg]';
    tableHead.appendChild(cell);
  });
  legend.setAttribute('role', 'rowgroup');
  legend.className = 'divide-y divide-slate-200 dark:divide-primary-800 text-xs text-slate-600 dark:text-slate-300';
  resultTable.append(tableHead, legend);
  entries.forEach((entry, index) => {
    const result = getPressureDropTargetFlowResult(entry, flow);
    const key = getPressureDropTargetFlowKey(entry);
    const identity = getPressureDropTargetFlowIdentity(entry, catalogEntries);
    if (result.series) {
      series.push({ ...result.series, entry, id: encodeURIComponent(key), colorIndex: index,
        displayLabel: `${index + 1} · ${entry.manufacturer} · ${entry.model} · ${identity}${result.lumenLabel ? ' · Drainage' : ''}`,
        exploreLabel: `${index + 1}. ${entry.manufacturer} · ${getPressureDropTargetFlowDisplayName(entry)} · ${identity}${result.lumenLabel ? ' · Drainage' : ''}`,
        endpointMaxFlow: getPressureDropVerifiedEndpointFlow(entry, result.series.points) });
      estimates.push(result.interpolationResult);
    }
    const item = document.createElement('li');
    item.className = rowColumns + ' py-2';
    item.setAttribute('role', 'row');
    item.dataset.productKey = key;
    const swatch = document.createElement('span');
    swatch.className = 'h-2 w-2 shrink-0 rounded-full';
    swatch.style.backgroundColor = PRESSURE_DROP_PRODUCT_COLORS[index];
    swatch.setAttribute('aria-hidden', 'true');
    const frLabel = document.createElement('span');
    frLabel.className = 'shrink-0 whitespace-nowrap font-medium text-slate-700 dark:text-slate-200';
    frLabel.textContent = getPressureDropChartFrLabel(entry);
    const modelLabel = document.createElement('span');
    modelLabel.className = 'cannula-comparison-model block min-w-0 break-words leading-snug font-medium';
    modelLabel.textContent = getPressureDropTargetFlowDisplayName(entry);
    modelLabel.title = `${entry.manufacturer} · ${entry.model}`;
    frLabel.title = `${entry.manufacturer} · ${entry.model} · ${identity}${result.lumenLabel ? ' · Drainage' : ''}`;
    const value = document.createElement('span');
    value.className = `basis-full min-w-0 tabular-nums font-semibold ${result.isHighPressure && result.inRange ? 'text-amber-700 dark:text-amber-300' : 'text-primary-900 dark:text-white'}`;
    value.textContent = result.inRange ? `Target: ${result.lumenLabel ? 'Drainage ' : ''}${result.interpolationResult.state === 'endpoint_adjusted' ? '≈ ' : ''}${result.magnitude.toFixed(1)} mmHg`
      : `Target: ${result.unavailableReason || getPressureDropTargetFlowValueText(result)}`;
    if (result.inRange) value.title = `Signed pressure: ${formatSignedPressureDrop(result.interpolationResult.value)} mmHg`;
    if (result.isHighPressure && result.inRange) value.setAttribute('aria-label', `${value.textContent}. ${result.warningText}`);
    const limitLabel = getPressureDropManufacturerLimitLabel(result.manufacturerLimit);
    if (limitLabel) {
      value.className += ' text-amber-700 dark:text-amber-300';
      value.title = `${value.title ? value.title + ' · ' : ''}${limitLabel}. Source: ${result.manufacturerLimit.source}`;
    }
    const explored = document.createElement('span');
    explored.className = 'min-w-0 text-right text-xs tabular-nums text-accent-700 dark:text-accent-300';
    explored.setAttribute('role', 'cell');
    explored.textContent = result.interpolationResult.state === 'no_points' ? 'No curve' : '—';
    const flowCell = document.createElement('span');
    flowCell.className = 'text-right tabular-nums text-slate-500 dark:text-slate-400';
    flowCell.setAttribute('role', 'cell');
    flowCell.textContent = '—';
    if (result.series) { exploredCells.push(explored); flowCells.push(flowCell); }
    else explored.textContent = result.unavailableReason || 'No curve';
    const status = document.createElement('span');
    status.className = 'shrink-0 rounded-full bg-slate-100 dark:bg-primary-800 px-2 py-0.5 text-[11px]';
    status.textContent = limitLabel ? 'Above verified SKU max' : getPressureDropTargetFlowStatusText(result);
    if (limitLabel) { status.title = limitLabel; status.className += ' text-amber-700 dark:text-amber-300'; }
    const sourceHref = getPressureDropSourceHref(entry);
    const source = sourceHref ? document.createElement('a') : null;
    if (source) {
      source.href = sourceHref; source.target = '_blank'; source.rel = 'noopener noreferrer';
      source.className = 'shrink-0 text-accent-700 dark:text-accent-300 underline';
      source.textContent = '↗';
      source.setAttribute('aria-label', `Open catalog source for ${entry.manufacturer} ${entry.model} ${identity}`);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'inline-flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full text-lg text-slate-500 dark:text-slate-300 hover:text-rose-600 focus:ring-2 focus:ring-accent-500';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${entry.manufacturer} ${entry.model} ${identity} from chart`);
    remove.addEventListener('click', () => onRemove(key));
    const identityGroup = document.createElement('div');
    identityGroup.className = 'flex min-w-0 items-center gap-2';
    identityGroup.setAttribute('role', 'cell');
    const labelGroup = document.createElement('div');
    labelGroup.className = 'min-w-0 flex-1';
    const labelRow = document.createElement('div');
    labelRow.className = 'flex min-w-0 items-center gap-1';
    labelRow.appendChild(frLabel);
    if (source) labelRow.appendChild(source);
    labelRow.appendChild(remove);
    const limitNote = document.createElement('span');
    limitNote.className = `block min-w-0 whitespace-normal break-words text-[11px]${limitLabel ? ' text-amber-700 dark:text-amber-300' : ' hidden'}`;
    limitNote.textContent = limitLabel;
    if (result.series) limitCells.push(limitNote);
    labelGroup.append(modelLabel, labelRow, limitNote);
    identityGroup.append(swatch, labelGroup);
    identityGroup.title = `${entry.manufacturer} · ${entry.model} · ${identity} · ${value.textContent} · ${status.textContent}${limitLabel ? ` · ${limitLabel}` : ''}`;
    item.append(identityGroup, flowCell, explored);
    legend.appendChild(item);
  });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 420 200');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Selected manufacturer pressure-flow curves. Product identities and target estimates are listed below.');
  svg.classList.add('block', 'w-full', 'h-auto', 'text-slate-500', 'dark:text-slate-300');
  // Model and size remain visible; catalog metadata stays in details and tooltips.
  drawPressureDropSeriesChart(svg, series, flow, estimates, { curveMode: 'linear', showLegend: false, showTargetFlowLine: true });
  const exploreControls = document.createElement('div');
  panel.append(svg, exploreControls, resultTable);
  attachPressureDropChartExplorer(panel, svg, series, flow, onCommitFlow, exploreControls, exploredCells, flowCells, limitCells);
  const note = document.createElement('p');
  note.className = 'text-xs text-slate-500 dark:text-slate-400';
  note.textContent = 'Hover or touch-drag: 0.1 L/min steps · Click or tap to pin/unpin · ΔP: mmHg (linear interpolation between source points). ≈ indicates a ≤0.05 L/min endpoint estimate, only to a verified chart boundary. Raw source points are unchanged.';
  if (!estimates.some(estimate => hasValidPressureDropEstimate([estimate]))) {
    note.textContent += ' No selected curve has an in-range estimate at this target flow.';
  }
  const points = series.flatMap(item => getValidPressureDropPoints(item.points));
  if (Number.isFinite(flow) && points.length && (flow < Math.min(...points.map(point => point.flow)) || flow > Math.max(...points.map(point => point.flow)))) {
    note.textContent += ' Target flow is outside the plotted source ranges; the reference line is outside the chart.';
  }
  panel.appendChild(note);
  return panel;
}

function createPressureDropTargetFlowTable(rows, selectedKeys, onSelect) {
  const table = document.createElement('table');
  table.className = 'block w-full text-xs text-slate-600 dark:text-slate-300';
  const caption = document.createElement('caption');
  caption.className = 'sr-only';
  caption.textContent = 'Manufacturer cannula pressure-drop reference. Lower pressure drop alone does not establish clinical suitability.';
  table.appendChild(caption);
  const head = document.createElement('thead');
  head.className = 'sr-only';
  head.innerHTML = '<tr><th>Cannula pressure-drop comparison</th></tr>';
  table.appendChild(head);
  const body = document.createElement('tbody');
  body.className = 'block w-full space-y-2';

  rows.forEach(({ entry, key, identity, result }) => {
    // Arterial rows are red and venous (drainage) rows blue, as on the circuit diagrams.
    const rowCategory = classifyPressureDropComparisonEntry(entry).category;
    const categoryStyle = rowCategory === 'arterial'
      ? { row: 'border-l-4 border-l-red-500 bg-red-50/60 dark:bg-red-500/10', meta: 'font-semibold text-red-700 dark:text-red-300', name: 'text-red-800 dark:text-red-200', label: 'Arterial' }
      : rowCategory === 'venous'
        ? { row: 'border-l-4 border-l-blue-600 bg-blue-50/60 dark:bg-blue-500/10', meta: 'font-semibold text-blue-700 dark:text-blue-300', name: 'text-blue-800 dark:text-blue-200', label: 'Venous' }
        : null;
    const row = document.createElement('tr');
    row.className = `block w-full rounded-lg border border-slate-200 dark:border-primary-800${categoryStyle ? ` ${categoryStyle.row}` : ''}`;
    const cell = document.createElement('td');
    cell.className = 'block w-full min-w-0 px-3 py-1.5';
    const summaryGrid = document.createElement('div');
    summaryGrid.className = 'grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1 lg:grid-cols-[auto_minmax(0,1fr)_auto]';
    row.dataset.productKey = key;

    const selectCell = document.createElement('div');
    selectCell.className = 'col-start-1 row-start-1 row-span-2 lg:row-span-1';
    const label = document.createElement('label');
    label.className = 'inline-flex min-h-11 min-w-11 md:min-h-9 md:min-w-9 items-start pt-1 cursor-pointer md:items-center md:pt-0';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.productKey = key;
    checkbox.checked = selectedKeys.includes(key);
    checkbox.disabled = !checkbox.checked && selectedKeys.length >= PRESSURE_DROP_PRODUCT_COLORS.length;
    checkbox.className = 'h-4 w-4 accent-sky-600 focus:ring-2 focus:ring-accent-500';
    checkbox.setAttribute('aria-label', `Select ${entry.manufacturer} ${entry.model} ${identity} for chart comparison`);
    checkbox.addEventListener('change', () => onSelect(key, checkbox.checked));
    const labelText = document.createElement('span');
    labelText.className = 'sr-only';
    labelText.textContent = 'Compare curve';
    label.append(checkbox, labelText);
    selectCell.appendChild(label);
    summaryGrid.appendChild(selectCell);

    const configuration = classifyPressureDropComparisonEntry(entry).configuration;
    const identityCell = document.createElement('div');
    identityCell.className = 'col-start-2 row-start-1 min-w-0';
    const meta = document.createElement('div');
    meta.className = 'text-xs text-slate-500 dark:text-slate-400';
    const sizeText = document.createElement('span');
    const displaySize = getPressureDropComparisonSizeLabel(entry);
    appendPressureDropSizeLabel(sizeText, displaySize);
    meta.append(document.createTextNode(`${entry.manufacturer} · `), sizeText);
    if (categoryStyle) {
      const categoryLabel = document.createElement('span');
      categoryLabel.className = categoryStyle.meta;
      categoryLabel.textContent = categoryStyle.label;
      meta.append(document.createTextNode(' · '), categoryLabel);
    }
    const name = document.createElement('p');
    name.className = `mt-0.5 break-words text-sm font-semibold ${categoryStyle ? categoryStyle.name : 'text-primary-900 dark:text-white'}`;
    name.textContent = getPressureDropTargetFlowDisplayName(entry);
    name.title = entry.model;
    identityCell.append(meta, name);
    if (entry.sharedConnectorVariants?.length) {
      const shared = document.createElement('p');
      shared.className = 'mt-1 text-[11px] text-slate-500 dark:text-slate-400';
      shared.textContent = `Shared ${entry.size} curve · ${entry.sharedConnectorVariants.length} connector variants`;
      identityCell.appendChild(shared);
    }
    if (configuration === 'Dual-lumen VV ECMO') {
      const config = document.createElement('span');
      config.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      config.textContent = 'Dual-lumen VV ECMO · Drainage';
      identityCell.appendChild(config);
    }
    summaryGrid.appendChild(identityCell);

    const valueText = getPressureDropTargetFlowValueText(result);
    const limitLabel = getPressureDropManufacturerLimitLabel(result.manufacturerLimit);
    // The shared summary prompts for an unset target flow; avoid repeating it in every card.
    if (valueText !== 'Enter a positive target flow') {
      const valueCell = document.createElement('div');
      valueCell.className = 'col-start-2 row-start-2 min-w-0 text-left lg:col-start-3 lg:row-start-1 lg:min-w-[78px] lg:text-right';
      const value = document.createElement('div');
      value.className = `tabular-nums text-sm font-bold ${result.isHighPressure && result.inRange ? 'text-amber-700 dark:text-amber-300' : 'text-primary-900 dark:text-white'}`;
      value.textContent = valueText;
      if (result.inRange) value.title = `Signed pressure: ${formatSignedPressureDrop(result.interpolationResult.value)} mmHg`;
      if (result.isHighPressure && result.inRange) {
        value.setAttribute('aria-label', `${value.textContent}. ${result.warningText}`);
      }
      if (result.lumenLabel) value.setAttribute('aria-label', `${result.lumenLabel}: ${value.textContent}`);
      if (limitLabel || (result.isHighPressure && result.inRange)) {
        const flag = document.createElement('span');
        flag.className = 'mt-1 inline-block text-[11px] font-semibold text-amber-700 dark:text-amber-300';
        flag.textContent = limitLabel ? '⚠ Flow caution' : '⚠ High ΔP';
        flag.title = limitLabel || result.warningText;
        flag.setAttribute('aria-label', limitLabel || result.warningText);
        valueCell.appendChild(value);
        valueCell.appendChild(flag);
      } else valueCell.appendChild(value);
      summaryGrid.appendChild(valueCell);
    }

    const detailsCell = document.createElement('div');
    detailsCell.className = 'min-w-0 pl-[3.25rem] md:pl-11';
    const details = document.createElement('details');
    details.className = 'min-w-0 text-xs';
    const summary = document.createElement('summary');
    summary.className = 'cursor-pointer text-accent-700 dark:text-accent-300';
    summary.textContent = 'Details';
    const detailBody = document.createElement('div');
    detailBody.className = 'mt-2 space-y-2 break-words text-slate-600 dark:text-slate-300';
    const status = document.createElement('p');
    const statusText = result.inRange
      ? (result.interpolationResult.state === 'endpoint_adjusted' ? '≈ Estimated at verified chart endpoint (≤0.05 L/min)' : (result.interpolationResult.state === 'exact' ? 'Digitized chart point' : 'Interpolated'))
      : (result.interpolationResult.state === 'out_of_range' ? 'Out of range' : getPressureDropTargetFlowValueText(result));
    status.textContent = `Source range: ${result.rangeText || '—'} · ${statusText}`;
    detailBody.appendChild(status);
    if (result.unavailableReason) {
      const reason = document.createElement('p');
      reason.textContent = result.unavailableReason;
      detailBody.appendChild(reason);
    }
    if (result.inRange && result.interpolationResult.value < 0) {
      const signed = document.createElement('p');
      signed.textContent = `Signed drainage pressure: ${formatSignedPressureDrop(result.interpolationResult.value)} mmHg`;
      detailBody.appendChild(signed);
    }
    if (result.isHighPressure && result.inRange) {
      const caution = document.createElement('p');
      caution.className = 'text-amber-700 dark:text-amber-300';
      caution.textContent = 'High arterial pressure drop (>100 mmHg).';
      detailBody.appendChild(caution);
    }
    if (limitLabel) {
      const caution = document.createElement('p');
      caution.className = 'text-amber-700 dark:text-amber-300';
      caution.textContent = `${limitLabel}. This limit is verified for the specified SKU only; other connector variants are unverified.`;
      detailBody.appendChild(caution);
      const link = document.createElement('a');
      link.href = result.manufacturerLimit.source;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'text-accent-700 dark:text-accent-300 underline';
      link.textContent = 'Manufacturer maximum-flow source ↗';
      detailBody.appendChild(link);
    }
    if (entry.sharedConnectorVariants?.length) {
      const explanation = document.createElement('p');
      explanation.textContent = 'One common manufacturer Fr-level pressure-flow curve; no independent connector-specific pressure-loss data.';
      detailBody.appendChild(explanation);
      entry.sharedConnectorVariants.forEach(variant => {
        const connector = document.createElement('p');
        connector.textContent = `${variant.code} — ${variant.connector}`;
        detailBody.appendChild(connector);
      });
    } else {
      if (entry.cannulaOrderCode) {
        const catalogCode = document.createElement('p');
        catalogCode.textContent = `Order code: ${entry.cannulaOrderCode}`;
        detailBody.appendChild(catalogCode);
      }
      if (entry.connectorSize) {
        const connector = document.createElement('p');
        connector.textContent = `Connector: ${entry.connectorSize}`;
        detailBody.appendChild(connector);
      }
    }
    detailBody.appendChild(getPressureDropSourceNode(entry, true, { showMissingPublicLinkNote: true }));
    details.append(summary, detailBody);
    detailsCell.appendChild(details);
    cell.append(summaryGrid, detailsCell);
    row.appendChild(cell);
    body.appendChild(row);
  });
  table.appendChild(body);
  return table;
}

function initPressureDropTargetFlowComparison(entries, onStatus) {
  const controls = {
    view: el('pressure-drop-target-view'), flow: el('pressure-drop-target-flow'),
    category: el('pressure-drop-target-category'), location: el('pressure-drop-target-location'),
    manufacturer: el('pressure-drop-target-manufacturer'), model: el('pressure-drop-target-model'),
    sort: el('pressure-drop-target-sort'), results: el('pressure-drop-target-results'),
    summary: el('pressure-drop-target-summary'), chart: el('pressure-drop-target-chart'),
    locationNote: el('pressure-drop-target-location-note'),
    search: el('pressure-drop-catalog-search'), matches: el('pressure-drop-catalog-matches')
  };
  if (Object.values(controls).some(control => !control)) return null;
  let selectedKeys = [], showRawPoints = false, activeSearchQuery = '';
  const modelCombobox = createPressureDropSearchableSelect(controls.model, 'Family / model');
  const getFilters = () => ({ category: controls.category.value, location: controls.location.value,
    manufacturer: controls.manufacturer.value, model: controls.model.value });
  const getEligibleKeys = () => {
    const available = activeSearchQuery
      ? searchPressureDropCatalog(entries, activeSearchQuery).filter(entry => {
        const classification = classifyPressureDropComparisonEntry(entry);
        return classification.eligible && (!controls.category.value || classification.category === controls.category.value);
      })
      : getPressureDropTargetFlowMatches(entries, { category: controls.category.value });
    // Search narrows the result list without clearing explicitly selected
    // graph curves from other families or manufacturers.
    return new Set([...(activeSearchQuery ? selectedKeys : []), ...available.map(getPressureDropTargetFlowKey)]);
  };
  const refreshOptions = () => {
    const locations = controls.category.value === 'arterial'
      ? [{ value: 'central', label: 'Central / Aortic' }, { value: 'femoral', label: 'Femoral' }]
      : [{ value: 'femoral', label: 'Femoral' }, { value: 'central', label: controls.category.value ? 'Central (RA / SVC / IVC)' : 'Central / Aortic / RA / SVC / IVC' }, { value: 'jugular', label: 'Jugular' }];
    setPressureDropSelectOptionPairs(controls.location, [...locations, { value: 'other', label: 'Other / Unspecified' }], 'All locations');
    const filters = getFilters();
    const locationEntries = getPressureDropTargetFlowMatches(entries, { category: filters.category, location: filters.location });
    setPressureDropSelectOptionPairs(controls.manufacturer, getUniquePressureDropOptionPairs(locationEntries, entry => entry.manufacturer), 'All manufacturers');
    const manufacturerEntries = getPressureDropTargetFlowMatches(entries, { ...getFilters(), model: '' });
    setPressureDropSelectOptionPairs(controls.model, getPressureDropTargetFlowModelOptions(manufacturerEntries), 'All families / models');
    modelCombobox?.refresh();
  };
  const render = () => {
    const focusedProductKey = document.activeElement?.dataset.productKey;
    const listScrollTop = controls.results.scrollTop;
    const flow = parsePressureDropTargetFlow(controls.flow.value);
    const searchedEntries = activeSearchQuery ? searchPressureDropCatalog(entries, activeSearchQuery) : null;
    const rows = searchedEntries
      ? getPressureDropTargetFlowRows(searchedEntries, { category: controls.category.value }, flow, controls.sort.value)
        .map(row => ({ ...row, identity: getPressureDropTargetFlowIdentity(row.entry, entries) }))
      : getPressureDropTargetFlowRows(entries, getFilters(), flow, controls.sort.value);
    const unspecified = getPressureDropTargetFlowMatches(entries, { category: controls.category.value, location: 'other' })
      .filter(entry => !controls.manufacturer.value || entry.manufacturer === controls.manufacturer.value);
    controls.locationNote.textContent = !activeSearchQuery && controls.location.value && controls.location.value !== 'other' && unspecified.length
      ? `${unspecified.length} ${controls.category.value || 'arterial / venous'} products have no documented insertion site (including ${unspecified.some(entry => /EOPA/i.test(entry.model)) ? 'EOPA' : 'other models'}). Choose Other / Unspecified or All locations to see them.`
      : '';
    const eligibleKeys = getEligibleKeys();
    selectedKeys = selectedKeys.filter(key => eligibleKeys.has(key));
    controls.view.dataset.analyticsReady = String(rows.some(row => row.result.inRange));
    controls.flow.setAttribute('aria-invalid', String(Boolean(controls.flow.value.trim()) && !Number.isFinite(flow)));
    controls.results.innerHTML = '';
    controls.summary.textContent = activeSearchQuery
      ? `Search: "${activeSearchQuery}" · ${controls.category.value === 'arterial' ? 'Arterial' : controls.category.value === 'venous' ? 'Venous' : 'All categories'} · ${rows.length} comparable cannulas${Number.isFinite(flow) ? ` · ${rows.filter(row => row.result.inRange).length} in-range at ${flow} L/min` : ' · Enter a target flow to calculate ΔP.'}`
      : Number.isFinite(flow) ? `Target flow: ${flow} L/min · ${rows.filter(row => row.result.inRange).length} in-range curve estimates · ${rows.length} matching cannulas`
        : 'Enter a target flow to calculate ΔP.';
    const message = document.createElement('p');
    message.className = 'text-sm text-slate-600 dark:text-slate-300';
    if (!rows.length) message.textContent = activeSearchQuery
      ? `No ${controls.category.value} comparison results. Choose a search suggestion to open one product, or change Cannula category.`
      : 'No matching cannulas. Broaden location, manufacturer or family filters.';
    else if (Number.isFinite(flow) && !rows.some(row => row.result.inRange)) message.textContent = 'No in-range estimates at this flow. Source ranges remain visible below; estimates are never extrapolated.';
    if (message.textContent) controls.results.appendChild(message);
    if (rows.length) controls.results.appendChild(createPressureDropTargetFlowTable(rows, selectedKeys, (key, checked) => {
      selectedKeys = updatePressureDropTargetFlowSelection(selectedKeys, key, checked, getEligibleKeys());
      render();
    }));
    if (focusedProductKey) {
      Array.from(controls.results.querySelectorAll('input[type="checkbox"]'))
        .find(input => input.dataset.productKey === focusedProductKey)?.focus({ preventScroll: true });
    }
    controls.results.scrollTop = listScrollTop;
    controls.chart.innerHTML = '';
    const selectedEntries = selectedKeys.map(key => entries.find(entry => getPressureDropTargetFlowKey(entry) === key));
    // The chart comes first so it is visible right below the list; the per-cannula source,
    // test medium and flow-path table is kept behind a collapsed "Details" control.
    const createReferenceDetails = () => {
      const details = document.createElement('details');
      details.className = 'min-w-0 rounded-lg border border-slate-200 dark:border-primary-700 px-3 py-2 text-xs';
      const summary = document.createElement('summary');
      summary.className = 'cursor-pointer font-semibold text-accent-700 dark:text-accent-300';
      summary.textContent = 'Details: source, test medium and flow path of the selected curves';
      const body = createPressureDropTargetReference(selectedEntries, flow, entries);
      body.classList.add('mt-2');
      details.append(summary, body);
      return details;
    };
    if (selectedEntries.length) controls.chart.append(
      createPressureDropTargetFlowChart(selectedEntries, flow, showRawPoints,
      checked => { showRawPoints = checked; render(); }, key => { selectedKeys = selectedKeys.filter(selected => selected !== key); render(); }, entries,
      (explored, trustedClick) => {
        controls.flow.value = explored.toFixed(1);
        // The actual button click supplies trust; a dispatched input alone does
        // not qualify as a trusted analytics interaction.
        if (typeof window !== 'undefined') {
          window.perfusionCalculatorAnalytics?.start('cannula_pressure_drop', undefined, trustedClick);
        }
        controls.flow.dispatchEvent(new Event('input', { bubbles: true }));
        if (controls.view.dataset.analyticsReady === 'true' && typeof window !== 'undefined') {
          window.perfusionCalculatorAnalytics?.complete('cannula_pressure_drop');
        }
      }, () => {
        selectedKeys = [];
        render();
        controls.results.scrollTop = 0;
        controls.results.focus();
      }), createReferenceDetails());
    else {
      const prompt = document.createElement('p');
      prompt.className = 'text-xs text-slate-500 dark:text-slate-400';
      prompt.textContent = 'Select up to four cannulas to overlay their pressure-flow curves.';
      controls.chart.appendChild(prompt);
    }
    if (!controls.view.classList.contains('hidden')) onStatus(`${rows.length} matching cannulas · ${selectedKeys.length}/4 chart selections`);
  };
  const selectSearchEntry = entry => {
    const classification = classifyPressureDropComparisonEntry(entry);
    activeSearchQuery = '';
    controls.search.value = '';
    controls.matches.classList.add('hidden');
    controls.matches.innerHTML = '';
    if (!classification.eligible || !getPressureDropTargetFlowSeries(entry)) return;
    controls.category.value = classification.category;
    refreshOptions();
    controls.location.value = classification.location;
    refreshOptions();
    controls.manufacturer.value = entry.manufacturer;
    refreshOptions();
    controls.model.value = entry.model;
    modelCombobox?.refresh();
    const key = getPressureDropTargetFlowKey(entry);
    selectedKeys = updatePressureDropTargetFlowSelection(selectedKeys, key, true, getEligibleKeys());
    render();
    Array.from(controls.results.querySelectorAll('[data-product-key]')).find(row => row.dataset.productKey === key)
      ?.scrollIntoView?.({ block: 'nearest' });
  };
  const renderSearch = () => {
    const query = controls.search.value.trim();
    controls.matches.innerHTML = '';
    controls.matches.classList.toggle('hidden', !query);
    if (!query) return;
    const matches = searchPressureDropCatalog(entries, query).filter(entry => classifyPressureDropComparisonEntry(entry).eligible);
    matches.forEach(entry => {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.setAttribute('role', 'option');
      choice.className = 'block w-full min-w-0 border-b border-slate-100 dark:border-primary-800 px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-primary-800 focus:bg-slate-100';
      choice.dataset.productKey = getPressureDropTargetFlowKey(entry);
      choice.textContent = `${entry.manufacturer} · ${getPressureDropTargetFlowDisplayName(entry)} · ${getPressureDropTargetFlowIdentity(entry, entries)}`;
      choice.addEventListener('click', () => selectSearchEntry(entry));
      choice.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); controls.search.value = ''; renderSearch(); controls.search.focus({ preventScroll: true }); }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const choices = Array.from(controls.matches.children);
          choices[(choices.indexOf(choice) + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length]?.focus();
        }
      });
      controls.matches.appendChild(choice);
    });
    if (!matches.length) {
      const empty = document.createElement('p'); empty.className = 'p-3 text-xs text-slate-500';
      empty.textContent = 'No matching cannulas'; controls.matches.appendChild(empty);
    }
  };
  controls.search.addEventListener('input', () => {
    if (activeSearchQuery) {
      activeSearchQuery = '';
      render();
    }
    renderSearch();
  });
  controls.search.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      activeSearchQuery = '';
      controls.search.value = '';
      renderSearch();
      render();
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); controls.matches.children[0]?.focus?.(); }
    if (event.key === 'Enter') {
      event.preventDefault();
      activeSearchQuery = controls.search.value.trim();
      const hasActiveCategoryMatch = searchPressureDropCatalog(entries, activeSearchQuery).some(entry => {
        const classification = classifyPressureDropComparisonEntry(entry);
        return classification.eligible && (!controls.category.value || classification.category === controls.category.value);
      });
      if (hasActiveCategoryMatch) {
        controls.matches.classList.add('hidden');
        controls.matches.innerHTML = '';
      } else renderSearch();
      render();
    }
  });
  [controls.category, controls.location, controls.manufacturer, controls.model].forEach(select => select.addEventListener('change', () => {
    if (select === controls.category) controls.location.value = '';
    activeSearchQuery = '';
    controls.search.value = '';
    controls.matches.innerHTML = '';
    controls.matches.classList.add('hidden');
    refreshOptions(); render();
  }));
  controls.flow.addEventListener('input', render);
  controls.sort.addEventListener('change', render);
  refreshOptions();
  render();
  return { refresh: render, selectSearchEntry };
}

async function initCannulaPressureDropPage() {
  const page = el('cannula-pressure-drop-page');
  const root = el('pressure-drop-reference-root');
  if (!page || !root) return;

  const loading = el('pressure-drop-loading');
  const error = el('pressure-drop-error');
  const status = el('pressure-drop-result-status');
  if (!status) return;
  page.dataset.pressureDropView = 'target';
  try {
    const sourceEntries = getCannulaPressureDropReferenceEntries(await loadCannulaPressureDropData());
    const entries = getPressureDropDisplayEntries(sourceEntries);
    initPressureDropTargetFlowComparison(entries, text => { status.textContent = text; });
    loading?.classList.add('hidden');
  } catch (err) {
    console.error('Failed to render cannula pressure drop page', err);
    loading?.classList.add('hidden');
    error?.classList.remove('hidden');
    status.textContent = 'Unable to load cannulas';
  }
}

function getQuickReferenceHashId() {
  return decodeURIComponent((window.location.hash || '').replace(/^#/, ''));
}

function getQuickReferenceHashTabId() {
  const hashId = getQuickReferenceHashId();
  if (!hashId || hashId === 'cannula-pressure-drop') return '';
  const tabs = (getQuickReferenceData().tabs || []);
  return tabs.some(tab => tab.id === hashId) ? hashId : '';
}

function hasQuickReferenceHashTarget() {
  const hashId = getQuickReferenceHashId();
  if (!hashId || hashId === 'cannula-pressure-drop') return false;
  return Boolean(getQuickReferenceHashTabId() || document.getElementById(hashId));
}

function isQuickReferencePagePath() {
  const path = window.location.pathname || '';
  return path.includes('/quick-reference') || path.endsWith('/quick-reference/') || path === '/quick-reference';
}

function shouldPreserveQuickReferenceHashScroll() {
  return isQuickReferencePagePath() && hasQuickReferenceHashTarget();
}

function shouldRedirectLegacyQuickReferencePressureDropHash() {
  return isQuickReferencePagePath() && (window.location.hash || '') === '#cannula-pressure-drop';
}

function initQuickReference() {
  if (shouldRedirectLegacyQuickReferencePressureDropHash()) {
    window.location.replace('/cannula-pressure-drop/');
    return;
  }

  if (quickReferenceInitialized) return;

  const data = getQuickReferenceData();
  const tabs = data.tabs || [];
  const topicIndex = el('quick-reference-index');
  const detail = el('quick-reference-detail');
  const detailTitle = el('quick-reference-detail-title');
  const backButton = el('quick-reference-back');
  const panelContainer = el('quick-reference-panels');
  const lastReviewedEl = el('quick-reference-last-reviewed');

  if (!topicIndex || !detail || !panelContainer || !tabs.length) return;

  panelContainer.innerHTML = '';

  // Topic cards in the index carry the full topic name shown as the detail heading.
  const topicTitles = new Map(Array.from(topicIndex.querySelectorAll('[data-quick-ref-topic]')).map(card => {
    const label = card.querySelector('span');
    const title = label ? label.textContent.replace('→', '').trim() : card.textContent.trim();
    return [card.dataset.quickRefTopic, title];
  }));
  // Set when a card is clicked from the index at the plain /quick-reference/ URL (no hash).
  let openingFromCleanIndex = false;

  // Index view lists every topic; an in-page topic opens its panel in the detail view (hash #<topic id>).
  const showTopic = (tabId, scrollIntoView = false) => {
    const tab = tabs.find(item => item.id === tabId);
    if (!tab) {
      detail.setAttribute('hidden', '');
      topicIndex.removeAttribute('hidden');
      return;
    }
    panelContainer.querySelectorAll('[data-tab-id]').forEach(panel => {
      if (panel.dataset.tabId === tabId) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
    });
    if (detailTitle) detailTitle.textContent = topicTitles.get(tabId) || tab.label;
    topicIndex.setAttribute('hidden', '');
    detail.removeAttribute('hidden');
    if (scrollIntoView) detail.scrollIntoView({ block: 'start', behavior: 'instant' });
  };

  tabs.forEach(tab => {
    const panel = document.createElement('div');
    panel.id = `quick-panel-${tab.id}`;
    panel.dataset.tabId = tab.id;
    panel.className = 'space-y-4';
    panel.setAttribute('hidden', '');

    if (tab.id === 'acp') {
      const profiles = tab.profiles || {};
      let activeProfile = profiles.adult ? 'adult' : 'pediatric';
      const renderProfile = (profileId) => {
        activeProfile = profileId;
        const cards = profiles[profileId] || [];
        renderAcpProfile(panel, cards, activeProfile, renderProfile);
      };
      renderProfile(activeProfile);
      panelContainer.appendChild(panel);
      return;
    }

    if (tab.id === 'muf') {
      renderMufTab(panel, tab);
      panelContainer.appendChild(panel);
      return;
    }

    if (tab.id === 'tca' && tab.tableRows) {
      renderHcaTable(panel, tab);
      panelContainer.appendChild(panel);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'grid gap-4 md:grid-cols-2';
    (tab.cards || []).forEach(card => {
      grid.appendChild(createQuickReferenceCard(card));
    });

    panel.appendChild(grid);
    if (tab.siteComparison) renderQuickReferenceSiteComparison(panel, tab.siteComparison);
    if (tab.tips) renderQuickReferenceTips(panel, tab.tips);
    panelContainer.appendChild(panel);
  });

  topicIndex.addEventListener('click', (event) => {
    const card = event.target.closest('[data-quick-ref-topic]');
    if (card) openingFromCleanIndex = !getQuickReferenceHashId();
  });

  // "All topics" steps back only when the previous history entry is the clean index;
  // after other anchors (e.g. #quick-reference-evidence) it restores the index in place.
  if (backButton) {
    backButton.addEventListener('click', () => {
      const state = history.state;
      if (state && state.quickReferenceFromIndex && getQuickReferenceHashTabId()) {
        history.back();
        return;
      }
      history.replaceState(null, '', window.location.pathname + window.location.search);
      showTopic('');
      topicIndex.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  }

  // Only topic hashes (or no hash) switch views; other anchors such as #quick-reference-evidence keep the current view.
  window.addEventListener('hashchange', () => {
    const hashTab = getQuickReferenceHashTabId();
    if (hashTab) {
      if (openingFromCleanIndex) history.replaceState({ quickReferenceFromIndex: true }, '', window.location.href);
      openingFromCleanIndex = false;
      showTopic(hashTab, true);
    } else if (!getQuickReferenceHashId()) {
      showTopic('');
    }
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('.quick-ref-info-panel')) return;
    if (event.target.closest('.quick-ref-info-button')) return;
    document.querySelectorAll('.quick-ref-info-panel').forEach(panel => {
      panel.classList.add('hidden');
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.quick-ref-info-panel').forEach(panel => {
      panel.classList.add('hidden');
    });
  });

  const hashTab = getQuickReferenceHashTabId();
  if (hashTab) {
    showTopic(hashTab);
    const scrollHashPanelIntoView = () => detail.scrollIntoView({ block: 'start', behavior: 'smooth' });
    requestAnimationFrame(scrollHashPanelIntoView);
    setTimeout(scrollHashPanelIntoView, 80);
  }

  if (lastReviewedEl) lastReviewedEl.textContent = getLatestReviewedDate(tabs);

  quickReferenceInitialized = true;
}



// -----------------------------
// Bundled PHN coefficients + calculator (inlined to keep single runtime script)
// -----------------------------
const PHN_STRUCTURE_ORDER = [
  // Heart valves
  'ANN',
  'MV_AP',
  'MV_LAT',
  'TV_AP',
  'TV_LAT',
  'PV_SAX',
  'PV_LAX',
  // Aorta and aortic arch
  'ROOT',
  'STJ',
  'AAO',
  'ARCH_PROX',
  'ARCH_DIST',
  'ISTH',
  // Coronary arteries
  'LMCA',
  'LAD',
  'RCA',
  // Pulmonary arteries
  'MPA',
  'LPA',
  'RPA',
  // Left ventricular dimensions
  'LVEDD',
  'LVESD',
  'LVPWT',
  'LVST',
  'LVEDL',
  'LVEDL_EPI'
];

const PHN_STRUCTURES = {
  // Existing 6 structures (parameters and clinical behavior preserved)
  ANN: {
    label: 'Aortic annulus',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 1.48,
    sd: 0.14,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Aortic valve annulus measured in parasternal long-axis view at hinge points during peak systole.'
  },
  TV_LAT: {
    label: 'Tricuspid valve (lateral)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 2.36,
    sd: 0.29,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Tricuspid valve lateral diameter measured in apical 4-chamber view at maximal diastolic opening.'
  },
  MV_LAT: {
    label: 'Mitral valve (lateral)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 2.23,
    sd: 0.22,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Mitral valve lateral diameter measured in apical 4-chamber view at maximal diastolic opening.'
  },
  MPA: {
    label: 'Main pulmonary artery',
    group: 'Pulmonary arteries',
    alpha: 0.5,
    mean: 1.82,
    sd: 0.24,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Main pulmonary artery diameter measured midway between pulmonary valve and bifurcation.'
  },
  LPA: {
    label: 'Left pulmonary artery',
    group: 'Pulmonary arteries',
    alpha: 0.5,
    mean: 1.1,
    sd: 0.18,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left pulmonary artery diameter measured proximal to first branching.'
  },
  RPA: {
    label: 'Right pulmonary artery',
    group: 'Pulmonary arteries',
    alpha: 0.5,
    mean: 1.07,
    sd: 0.18,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Right pulmonary artery diameter measured proximal to branching.'
  },

  // 19 New Linear Structures
  // A. Atrioventricular valve linear dimensions
  MV_AP: {
    label: 'Mitral valve (AP)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 2.31,
    sd: 0.24,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Mitral valve anteroposterior diameter measured in parasternal long-axis view at maximal diastolic opening.'
  },
  TV_AP: {
    label: 'Tricuspid valve (AP)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 2.36,
    sd: 0.28,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Tricuspid valve anteroposterior diameter measured in parasternal long-axis view at maximal diastolic opening.'
  },

  // B. Aorta and aortic arch
  ROOT: {
    label: 'Aortic root',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 2.06,
    sd: 0.18,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Aortic root maximal sinuses of Valsalva diameter measured in parasternal long-axis view in mid-systole (inner-edge to inner-edge).'
  },
  STJ: {
    label: 'Sinotubular junction',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 1.69,
    sd: 0.16,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Sinotubular junction diameter measured at transition between sinuses and tubular ascending aorta in mid-systole (inner-edge to inner-edge).'
  },
  AAO: {
    label: 'Ascending aorta',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 1.79,
    sd: 0.18,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Ascending aortic tubular diameter measured distal to STJ from high parasternal or suprasternal view in mid-systole (inner-edge to inner-edge).'
  },
  ARCH_PROX: {
    label: 'Proximal aortic arch',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 1.53,
    sd: 0.23,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Proximal transverse aortic arch diameter measured between innominate and left common carotid artery branches (inner-edge to inner-edge).'
  },
  ARCH_DIST: {
    label: 'Distal aortic arch',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 1.36,
    sd: 0.19,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Distal transverse aortic arch diameter measured between left common carotid and left subclavian artery branches (inner-edge to inner-edge).'
  },
  ISTH: {
    label: 'Aortic isthmus',
    group: 'Aorta and aortic arch',
    alpha: 0.5,
    mean: 1.25,
    sd: 0.18,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Aortic isthmus diameter measured immediately distal to the origin of the left subclavian artery (inner-edge to inner-edge).'
  },

  // C. Coronary arteries (native unit mm)
  LMCA: {
    label: 'Left main coronary artery (LMCA)',
    group: 'Coronary arteries',
    alpha: 0.45,
    mean: 2.95,
    sd: 0.57,
    unit: 'mm',
    displayUnit: 'mm',
    referenceNote: 'Left main coronary artery internal diameter measured in high parasternal short-axis view (native unit: mm).'
  },
  LAD: {
    label: 'Left anterior descending artery (LAD)',
    group: 'Coronary arteries',
    alpha: 0.45,
    mean: 1.9,
    sd: 0.34,
    unit: 'mm',
    displayUnit: 'mm',
    referenceNote: 'Proximal left anterior descending coronary artery internal diameter measured distal to bifurcation (native unit: mm).'
  },
  RCA: {
    label: 'Right coronary artery (RCA)',
    group: 'Coronary arteries',
    alpha: 0.45,
    mean: 2.32,
    sd: 0.55,
    unit: 'mm',
    displayUnit: 'mm',
    referenceNote: 'Proximal right coronary artery internal diameter measured within first centimeter from origin (native unit: mm).'
  },

  // D. Pulmonary valve annulus
  PV_SAX: {
    label: 'Pulmonary valve (short-axis)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 1.91,
    sd: 0.24,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Pulmonary valve annulus diameter measured in parasternal short-axis view at hinge points during peak systole.'
  },
  PV_LAX: {
    label: 'Pulmonary valve (long-axis)',
    group: 'Heart valves',
    alpha: 0.5,
    mean: 2.01,
    sd: 0.28,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Pulmonary valve annulus diameter measured in RV outflow long-axis view at hinge points during peak systole.'
  },

  // E. Left ventricular linear dimensions
  LVEDD: {
    label: 'LV end-diastolic dimension (LVEDD)',
    group: 'Left ventricular dimensions',
    alpha: 0.45,
    mean: 3.89,
    sd: 0.33,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular short-axis end-diastolic internal endocardial diameter at chordal/papillary tips level.'
  },
  LVPWT: {
    label: 'LV posterior wall thickness (LVPWT)',
    group: 'Left ventricular dimensions',
    alpha: 0.4,
    mean: 0.57,
    sd: 0.09,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular end-diastolic posterior wall thickness measured in short-axis view at end-diastole.'
  },
  LVST: {
    label: 'LV septal thickness (LVST)',
    group: 'Left ventricular dimensions',
    alpha: 0.4,
    mean: 0.58,
    sd: 0.09,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular end-diastolic ventricular septal thickness measured in short-axis view at end-diastole.'
  },
  LVEDL: {
    label: 'LV end-diastolic length (endocardial)',
    group: 'Left ventricular dimensions',
    alpha: 0.45,
    mean: 6.31,
    sd: 0.46,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular long-axis end-diastolic endocardial length measured from apical 4-chamber view.'
  },
  LVEDL_EPI: {
    label: 'LV end-diastolic length (epicardial)',
    group: 'Left ventricular dimensions',
    alpha: 0.45,
    mean: 6.87,
    sd: 0.45,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular long-axis end-diastolic epicardial length measured from apical 4-chamber view.'
  },

  // F. Additional PHN 2021 measurement
  LVESD: {
    label: 'LV end-systolic dimension (LVESD)',
    group: 'Left ventricular dimensions',
    alpha: 0.5,
    mean: 2.675,
    sd: 0.352,
    unit: 'cm',
    displayUnit: 'mm',
    referenceNote: 'Left ventricular short-axis end-systolic internal diameter derived from 2021 PHN model (Lopez et al. JASE 2021 Table 3).'
  }
};

const PHN_REGRESSION = {
  ANN: { alpha: 0.5, intercept: -0.016599775, slope: 1.506884773, unit: 'cm' },
  TV_LAT: { alpha: 0.5, intercept: 0.249147894, slope: 2.064415385, unit: 'cm' },
  MV_LAT: { alpha: 0.5, intercept: 0.142783317, slope: 2.058261615, unit: 'cm' },
  MPA: { alpha: 0.5, intercept: 0.117718176, slope: 1.682071763, unit: 'cm' },
  LPA: { alpha: 0.5, intercept: 0.001348966, slope: 1.109745289, unit: 'cm' },
  RPA: { alpha: 0.5, intercept: -0.008988176, slope: 1.0887785, unit: 'cm' },
  MV_AP: { alpha: 0.5, intercept: 0.082924814, slope: 2.208397289, unit: 'cm' },
  TV_AP: { alpha: 0.5, intercept: -0.060825454, slope: 2.431341306, unit: 'cm' },
  ROOT: { alpha: 0.5, intercept: 0.025841881, slope: 2.034421612, unit: 'cm' },
  STJ: { alpha: 0.5, intercept: -0.010501014, slope: 1.706720717, unit: 'cm' },
  AAO: { alpha: 0.5, intercept: 0.037633274, slope: 1.742197392, unit: 'cm' },
  ARCH_PROX: { alpha: 0.5, intercept: -0.164254288, slope: 1.729068410, unit: 'cm' },
  ARCH_DIST: { alpha: 0.5, intercept: -0.064930281, slope: 1.436019255, unit: 'cm' },
  ISTH: { alpha: 0.5, intercept: 0.060606576, slope: 1.182100289, unit: 'cm' },
  LMCA: { alpha: 0.45, intercept: 0.110674881, slope: 2.820117190, unit: 'mm' },
  LAD: { alpha: 0.45, intercept: 0.052951441, slope: 1.839996768, unit: 'mm' },
  RCA: { alpha: 0.45, intercept: 0.012047694, slope: 2.301336377, unit: 'mm' },
  PV_SAX: { alpha: 0.5, intercept: 0.009528205, slope: 1.907058780, unit: 'cm' },
  PV_LAX: { alpha: 0.5, intercept: -0.220768333, slope: 2.286834232, unit: 'cm' },
  LVEDD: { alpha: 0.45, intercept: 0.045047560, slope: 3.843553561, unit: 'cm' },
  LVPWT: { alpha: 0.4, intercept: -0.006805387, slope: 0.572766918, unit: 'cm' },
  LVST: { alpha: 0.4, intercept: 0.008416262, slope: 0.566410942, unit: 'cm' },
  LVEDL: { alpha: 0.45, intercept: -0.079863429, slope: 6.410199218, unit: 'cm' },
  LVEDL_EPI: { alpha: 0.45, intercept: -0.067593474, slope: 6.950057220, unit: 'cm' },
  LVESD: null
};

const PHN_BSA_LIMITS = {
  min: 0.15,
  max: 2.5,
  extrapolationFlag: 2.0
};

const PEDIATRIC_STRUCTURE_ORDER = [
  'RVDD',
  'IVSD',
  'IVSS',
  'LVIDD',
  'LVIDS',
  'LVPWD',
  'LVPWS',
  'AOV_ANN',
  'SOV',
  'STJ',
  'TRANSVERSE_ARCH',
  'AORTIC_ISTHMUS',
  'DISTAL_ARCH',
  'AORTA_DIAPHRAGM',
  'PV_ANN',
  'MPA',
  'RPA',
  'LPA',
  'MV_ANN',
  'TV_ANN',
  'LA'
];

const PEDIATRIC_STRUCTURES = {
  RVDD: { label: 'RVDd', phnKey: null, pettersenKey: 'RVDD' },
  IVSD: { label: 'IVSd', phnKey: 'LVST', pettersenKey: 'IVSD' },
  IVSS: { label: 'IVSs', phnKey: null, pettersenKey: 'IVSS' },
  LVIDD: { label: 'LVIDd', phnKey: 'LVEDD', pettersenKey: 'LVIDD' },
  LVIDS: { label: 'LVIDs', phnKey: 'LVESD', pettersenKey: 'LVIDS' },
  LVPWD: { label: 'LVPWd', phnKey: 'LVPWT', pettersenKey: 'LVPWD' },
  LVPWS: { label: 'LVPWs', phnKey: null, pettersenKey: 'LVPWS' },
  AOV_ANN: { label: 'Aortic valve annulus', phnKey: 'ANN', pettersenKey: 'AOV_ANN' },
  SOV: { label: 'Sinuses of Valsalva', phnKey: 'ROOT', pettersenKey: 'SOV' },
  STJ: { label: 'Sinotubular junction', phnKey: 'STJ', pettersenKey: 'STJ' },
  TRANSVERSE_ARCH: { label: 'Transverse aortic arch', phnKey: null, pettersenKey: 'TRANSVERSE_ARCH' },
  AORTIC_ISTHMUS: { label: 'Aortic isthmus', phnKey: 'ISTH', pettersenKey: 'AORTIC_ISTHMUS' },
  DISTAL_ARCH: { label: 'Distal aortic arch', phnKey: 'ARCH_DIST', pettersenKey: 'DISTAL_ARCH' },
  AORTA_DIAPHRAGM: { label: 'Aorta at diaphragm', phnKey: null, pettersenKey: 'AORTA_DIAPHRAGM' },
  PV_ANN: { label: 'Pulmonary valve annulus', phnKey: null, pettersenKey: 'PV_ANN' },
  MPA: { label: 'Main pulmonary artery', phnKey: 'MPA', pettersenKey: 'MPA' },
  RPA: { label: 'Right pulmonary artery', phnKey: 'RPA', pettersenKey: 'RPA' },
  LPA: { label: 'Left pulmonary artery', phnKey: 'LPA', pettersenKey: 'LPA' },
  MV_ANN: { label: 'Mitral valve annulus', phnKey: 'MV_LAT', pettersenKey: 'MV_ANN' },
  TV_ANN: { label: 'Tricuspid valve annulus', phnKey: 'TV_LAT', pettersenKey: 'TV_ANN' },
  LA: { label: 'Left atrium', phnKey: null, pettersenKey: 'LA' }
};

// Detroit / Pettersen 2008 Table 2 coefficients for ln(measurement_cm) vs. BSA.
const PETTERSEN_STRUCTURES = {
  RVDD: { label: 'RVDd', b0: -0.317, b1: 1.850, b2: -1.274, b3: 0.335, mse: 0.058 },
  IVSD: { label: 'IVSd', b0: -1.242, b1: 1.272, b2: -0.762, b3: 0.208, mse: 0.046 },
  IVSS: { label: 'IVSs', b0: -1.048, b1: 1.751, b2: -1.177, b3: 0.318, mse: 0.034 },
  LVIDD: { label: 'LVIDd', b0: 0.105, b1: 2.859, b2: -2.119, b3: 0.552, mse: 0.010 },
  LVIDS: { label: 'LVIDs', b0: -0.371, b1: 2.833, b2: -2.081, b3: 0.538, mse: 0.016 },
  LVPWD: { label: 'LVPWd', b0: -1.586, b1: 1.849, b2: -1.188, b3: 0.313, mse: 0.037 },
  LVPWS: { label: 'LVPWs', b0: -0.947, b1: 1.907, b2: -1.259, b3: 0.330, mse: 0.023 },
  AOV_ANN: { label: 'Aortic valve annulus', b0: -0.874, b1: 2.708, b2: -1.841, b3: 0.452, mse: 0.010 },
  SOV: { label: 'Sinuses of Valsalva', b0: -0.500, b1: 2.537, b2: -1.707, b3: 0.420, mse: 0.012 },
  STJ: { label: 'Sinotubular junction', b0: -0.759, b1: 2.643, b2: -1.797, b3: 0.442, mse: 0.018 },
  TRANSVERSE_ARCH: { label: 'Transverse aortic arch', b0: -0.790, b1: 3.020, b2: -2.484, b3: 0.712, mse: 0.023 },
  AORTIC_ISTHMUS: { label: 'Aortic isthmus', b0: -1.072, b1: 2.539, b2: -1.627, b3: 0.368, mse: 0.027 },
  DISTAL_ARCH: { label: 'Distal aortic arch', b0: -0.976, b1: 2.469, b2: -1.746, b3: 0.445, mse: 0.026 },
  AORTA_DIAPHRAGM: { label: 'Aorta at diaphragm', b0: -0.922, b1: 2.100, b2: -1.411, b3: 0.371, mse: 0.018 },
  PV_ANN: { label: 'Pulmonary valve annulus', b0: -0.761, b1: 2.774, b2: -1.808, b3: 0.436, mse: 0.023 },
  MPA: { label: 'Main pulmonary artery', b0: -0.707, b1: 2.746, b2: -1.807, b3: 0.424, mse: 0.024 },
  RPA: { label: 'Right pulmonary artery', b0: -1.360, b1: 3.394, b2: -2.508, b3: 0.660, mse: 0.027 },
  LPA: { label: 'Left pulmonary artery', b0: -1.348, b1: 2.884, b2: -1.954, b3: 0.466, mse: 0.028 },
  MV_ANN: { label: 'Mitral valve annulus', b0: -0.271, b1: 2.446, b2: -1.700, b3: 0.425, mse: 0.022 },
  TV_ANN: { label: 'Tricuspid valve annulus', b0: -0.164, b1: 2.341, b2: -1.596, b3: 0.387, mse: 0.036 },
  LA: { label: 'Left atrium', b0: -0.208, b1: 2.164, b2: -1.597, b3: 0.429, mse: 0.020 }
};


const PHN_COEFFICIENTS = {
  PHN_STRUCTURE_ORDER,
  PHN_STRUCTURES,
  PHN_REGRESSION,
  PHN_BSA_LIMITS,
  PEDIATRIC_STRUCTURE_ORDER,
  PEDIATRIC_STRUCTURES,
  PETTERSEN_STRUCTURES
};

if (typeof window !== 'undefined') {
  window.PHN_COEFFICIENTS = PHN_COEFFICIENTS;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PHN_COEFFICIENTS;
}


const phnCoeffSource = (typeof window !== 'undefined' && window.PHN_COEFFICIENTS)
  ? window.PHN_COEFFICIENTS
  : require('../data/phnCoefficients.js');

const CM_TO_MM = 10;
const DETROIT_MAX_BSA = 2.0;
const DETROIT_BSA_RANGE_MESSAGE = 'Detroit / Pettersen results are not calculated above BSA 2.0 m². The published curves and commonly used implementation are limited to this range, and extrapolation may produce implausible values.';

function validateZScorePositiveNumber(value, fieldName) {
  if (value == null || value === '') throw new Error(`${fieldName} is required.`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${fieldName} must be a positive number.`);
  return parsed;
}

function cmToMm(valueCm) {
  return valueCm * CM_TO_MM;
}

function clampToDisplayMm(valueMm) {
  return Math.max(0, valueMm);
}

function formatMm(valueMm) {
  return `${valueMm.toFixed(2)} mm`;
}

function calculateHaycockBSA(heightCm, weightKg) {
  const h = validateZScorePositiveNumber(heightCm, 'Height');
  const w = validateZScorePositiveNumber(weightKg, 'Weight');
  return 0.024265 * Math.pow(h, 0.3964) * Math.pow(w, 0.5378);
}

function calculateInverseRange(bsa, coeff) {
  const bsaValue = validateZScorePositiveNumber(bsa, 'BSA');
  const bsaPowAlpha = Math.pow(bsaValue, coeff.alpha);

  // PHN indexed inverse formula: raw(z) = (mean + z*sd) * (BSA^alpha)
  const zNeg2Native = (coeff.mean - 2 * coeff.sd) * bsaPowAlpha;
  const z0Native = coeff.mean * bsaPowAlpha;
  const zPos2Native = (coeff.mean + 2 * coeff.sd) * bsaPowAlpha;

  const isMm = coeff.unit === 'mm';
  const zNeg2Mm = isMm ? zNeg2Native : cmToMm(zNeg2Native);
  const z0Mm = isMm ? z0Native : cmToMm(z0Native);
  const zPos2Mm = isMm ? zPos2Native : cmToMm(zPos2Native);
  const zNeg2Cm = isMm ? zNeg2Native / CM_TO_MM : zNeg2Native;
  const z0Cm = isMm ? z0Native / CM_TO_MM : z0Native;
  const zPos2Cm = isMm ? zPos2Native / CM_TO_MM : zPos2Native;

  return {
    bsaPowAlpha,
    zNeg2Native,
    z0Native,
    zPos2Native,
    zNeg2Cm,
    z0Cm,
    zPos2Cm,
    zNeg2Mm,
    z0Mm,
    zPos2Mm
  };
}

function calculateForwardZScore(measuredCm, bsa, coeff) {
  const measured = validateZScorePositiveNumber(measuredCm, 'Measured value');
  const bsaValue = validateZScorePositiveNumber(bsa, 'BSA');
  const bsaPowAlpha = Math.pow(bsaValue, coeff.alpha);
  // PHN forward z-score formula: z = ((measured_cm / BSA^alpha) - mean) / sd
  return ((measured / bsaPowAlpha) - coeff.mean) / coeff.sd;
}

function calculatePhnTargetMm(bsa, targetZ, coeff) {
  const bsaValue = validateZScorePositiveNumber(bsa, 'BSA');
  const zValue = Number(targetZ);
  if (!Number.isFinite(zValue)) throw new Error('Target Z-score must be a number.');
  const bsaPowAlpha = Math.pow(bsaValue, coeff.alpha);
  // PHN reverse formula: target = (mean + targetZ × sd) × BSA^alpha
  const targetNative = (coeff.mean + zValue * coeff.sd) * bsaPowAlpha;
  const targetMm = coeff.unit === 'mm' ? targetNative : cmToMm(targetNative);
  if (targetNative <= 0 || targetMm <= 0) {
    throw new RangeError('Predicted dimension is non-positive or out of physical range.');
  }
  return targetMm;
}

function calculatePettersenMeanLn(bsa, coeff) {
  const bsaValue = validateZScorePositiveNumber(bsa, 'BSA');
  ['b0', 'b1', 'b2', 'b3', 'mse'].forEach((key) => {
    if (!Number.isFinite(coeff[key])) throw new Error('Coefficient missing');
  });
  return coeff.b0 + coeff.b1 * bsaValue + coeff.b2 * Math.pow(bsaValue, 2) + coeff.b3 * Math.pow(bsaValue, 3);
}

function calculatePettersenZScore(measuredMm, bsa, coeff) {
  const measured = validateZScorePositiveNumber(measuredMm, 'Measured value');
  const meanLn = calculatePettersenMeanLn(bsa, coeff);
  // Detroit/Pettersen 2008 uses ln(measurement in cm) and sqrt(MSE) as the denominator.
  return (Math.log(measured / CM_TO_MM) - meanLn) / Math.sqrt(coeff.mse);
}

function calculatePettersenTargetMm(bsa, targetZ, coeff) {
  const zValue = Number(targetZ);
  if (!Number.isFinite(zValue)) throw new Error('Target Z-score must be a number.');
  const meanLn = calculatePettersenMeanLn(bsa, coeff);
  return cmToMm(Math.exp(meanLn + zValue * Math.sqrt(coeff.mse)));
}

function hasCompletePettersenCoefficients(coeff) {
  return Boolean(coeff) && ['b0', 'b1', 'b2', 'b3', 'mse'].every((key) => Number.isFinite(coeff[key]));
}

function buildZScoreModels() {
  const phnStructures = phnCoeffSource.PHN_STRUCTURE_ORDER.map((key) => {
    const coeff = phnCoeffSource.PHN_STRUCTURES[key];
    return {
      key,
      label: coeff.label,
      group: coeff.group,
      calculationType: 'phn',
      coefficients: coeff
    };
  });

  const detroitStructures = phnCoeffSource.PEDIATRIC_STRUCTURE_ORDER
    .map((key) => {
      const structure = phnCoeffSource.PEDIATRIC_STRUCTURES[key];
      const coeff = structure && structure.pettersenKey ? phnCoeffSource.PETTERSEN_STRUCTURES[structure.pettersenKey] : null;
      if (!hasCompletePettersenCoefficients(coeff)) return null;
      return {
        key,
        label: structure.label,
        calculationType: 'pettersen',
        coefficients: coeff
      };
    })
    .filter(Boolean);

  return {
    phnLopez: {
      label: 'PHN / Lopez',
      unit: 'cm-internal-mm-display',
      structures: phnStructures
    },
    detroitPettersen2008: {
      label: 'Detroit / Pettersen 2008',
      unit: 'cm-internal-mm-display',
      structures: detroitStructures
    }
  };
}

const zScoreModels = buildZScoreModels();

const selectedModelRangeNote = {
  phnLopez: 'PHN / Lopez: Developed from healthy, non-obese pediatric subjects up to 18 years. Use caution when applying to patients outside typical pediatric body size ranges.',
  detroitPettersen2008: 'Detroit / Pettersen 2008: Developed from patients aged 1 day to 18 years. Results are calculated only for BSA ≤2.0 m²; BSA >2.0 m² is shown as out of range to avoid extrapolation.'
};

const MODEL_CONSISTENCY_NOTE = 'Z-scores and expected sizes may differ between models. Use the same model consistently for serial follow-up.';

function isDetroitPettersenOutOfRange(modelKey, bsa) {
  return modelKey === 'detroitPettersen2008' && Number(bsa) > DETROIT_MAX_BSA;
}

function shouldShowDetroitBsaWarning(modelKey, bsa) {
  return isDetroitPettersenOutOfRange(modelKey, bsa);
}

function getEquivalentStructureKey(currentKey, targetModelKey) {
  const targetModel = zScoreModels[targetModelKey];
  const targetStructures = targetModel?.structures || [];
  const firstTargetKey = targetStructures[0]?.key || '';
  if (!currentKey || !targetModel) return firstTargetKey;

  const targetSupports = (key) => targetStructures.some((structure) => structure.key === key);
  if (targetSupports(currentKey)) return currentKey;

  const targetMapKey = targetModelKey === 'phnLopez'
    ? 'phnKey'
    : (targetModelKey === 'detroitPettersen2008' ? 'pettersenKey' : null);
  if (!targetMapKey) return firstTargetKey;

  const pediatricStructures = phnCoeffSource.PEDIATRIC_STRUCTURES || {};
  const mappedStructure = Object.values(pediatricStructures).find((structure) => (
    structure.phnKey === currentKey || structure.pettersenKey === currentKey
  ));
  const mappedTargetKey = mappedStructure?.[targetMapKey];
  return mappedTargetKey && targetSupports(mappedTargetKey) ? mappedTargetKey : firstTargetKey;
}

function calculateModelTargetMm(modelKey, structureKey, bsa, targetZ) {
  if (isDetroitPettersenOutOfRange(modelKey, bsa)) throw new RangeError(DETROIT_BSA_RANGE_MESSAGE);
  const model = zScoreModels[modelKey];
  if (!model) throw new Error('Select a supported reference model.');
  const structure = model.structures.find((item) => item.key === structureKey);
  if (!structure) throw new Error('Select a structure supported by the selected model.');
  if (structure.calculationType === 'phn') return calculatePhnTargetMm(bsa, targetZ, structure.coefficients);
  if (structure.calculationType === 'pettersen') return calculatePettersenTargetMm(bsa, targetZ, structure.coefficients);
  throw new Error('Unsupported calculation type.');
}

function calculateModelExpectedSizes(modelKey, structureKey, bsa, targetZ) {
  const safeModelTargetMm = (z) => {
    try {
      return calculateModelTargetMm(modelKey, structureKey, bsa, z);
    } catch (err) {
      if (err instanceof RangeError && (err.message.includes('non-positive') || err.message.includes('physical range'))) {
        return null;
      }
      throw err;
    }
  };

  const targetMm = safeModelTargetMm(targetZ);
  const zNeg2Mm = safeModelTargetMm(-2);

  return {
    zNeg2Mm,
    zNeg2OutOfRange: zNeg2Mm === null,
    z0Mm: calculateModelTargetMm(modelKey, structureKey, bsa, 0),
    zPos2Mm: calculateModelTargetMm(modelKey, structureKey, bsa, 2),
    targetMm,
    targetOutOfRange: targetMm === null
  };
}

function calculateModelMeasuredZScore(modelKey, structureKey, measuredMm, bsa) {
  if (isDetroitPettersenOutOfRange(modelKey, bsa)) throw new RangeError(DETROIT_BSA_RANGE_MESSAGE);
  const measured = validateZScorePositiveNumber(measuredMm, 'Measured value');
  const model = zScoreModels[modelKey];
  if (!model) throw new Error('Select a supported reference model.');
  const structure = model.structures.find((item) => item.key === structureKey);
  if (!structure) throw new Error('Select a structure supported by the selected model.');
  if (structure.calculationType === 'phn') {
    const measuredNative = structure.coefficients.unit === 'mm'
      ? measured
      : measured / CM_TO_MM;
    return calculateForwardZScore(measuredNative, bsa, structure.coefficients);
  }
  if (structure.calculationType === 'pettersen') return calculatePettersenZScore(measured, bsa, structure.coefficients);
  throw new Error('Unsupported calculation type.');
}

function calculateRegressionReferenceCm(bsa, regressionCoeff) {
  if (!regressionCoeff || !Number.isFinite(regressionCoeff.intercept) || !Number.isFinite(regressionCoeff.slope)) {
    return null;
  }
  const bsaValue = validateZScorePositiveNumber(bsa, 'BSA');
  return regressionCoeff.intercept + regressionCoeff.slope * Math.pow(bsaValue, regressionCoeff.alpha);
}

function getBsaWarnings(bsa) {
  const val = validateZScorePositiveNumber(bsa, 'BSA');
  const limits = phnCoeffSource.PHN_BSA_LIMITS;
  const warnings = [];
  if (val < limits.min || val > limits.max) {
    warnings.push(`BSA ${val.toFixed(2)} m² is outside the reference range (${limits.min.toFixed(2)}–${limits.max.toFixed(2)} m²).`);
  }
  if (val > limits.extrapolationFlag) {
    warnings.push('Caution: PHN pediatric model extrapolation for BSA > 2.0 m².');
  }
  return warnings;
}

function getModelBsaWarnings(modelKey, bsa) {
  if (!modelKey) return [];
  const val = validateZScorePositiveNumber(bsa, 'BSA');
  if (modelKey === 'detroitPettersen2008') {
    return val > DETROIT_MAX_BSA ? [DETROIT_BSA_RANGE_MESSAGE] : [];
  }
  if (modelKey === 'phnLopez') {
    const limits = phnCoeffSource.PHN_BSA_LIMITS;
    const warnings = [];
    if (val < limits.min || val > limits.max) {
      warnings.push(`BSA ${val.toFixed(2)} m² is outside the reference range (${limits.min.toFixed(2)}–${limits.max.toFixed(2)} m²).`);
    }
    if (val > limits.extrapolationFlag) {
      warnings.push('PHN / Lopez was developed from pediatric subjects up to 18 years. Use caution outside pediatric body size ranges.');
    }
    return warnings;
  }
  return [];
}

function createRowsForBsa(bsa) {
  return phnCoeffSource.PHN_STRUCTURE_ORDER.map((key) => {
    const coeff = phnCoeffSource.PHN_STRUCTURES[key];
    const range = calculateInverseRange(bsa, coeff);
    return { key, coeff, range };
  });
}

const api = {
  PHN_STRUCTURE_ORDER: phnCoeffSource.PHN_STRUCTURE_ORDER,
  PHN_STRUCTURES: phnCoeffSource.PHN_STRUCTURES,
  PHN_REGRESSION: phnCoeffSource.PHN_REGRESSION,
  PHN_BSA_LIMITS: phnCoeffSource.PHN_BSA_LIMITS,
  PEDIATRIC_STRUCTURE_ORDER: phnCoeffSource.PEDIATRIC_STRUCTURE_ORDER,
  PEDIATRIC_STRUCTURES: phnCoeffSource.PEDIATRIC_STRUCTURES,
  PETTERSEN_STRUCTURES: phnCoeffSource.PETTERSEN_STRUCTURES,
  zScoreModels,
  selectedModelRangeNote,
  MODEL_CONSISTENCY_NOTE,
  DETROIT_MAX_BSA,
  DETROIT_BSA_RANGE_MESSAGE,
  isDetroitPettersenOutOfRange,
  shouldShowDetroitBsaWarning,
  getEquivalentStructureKey,
  calculateHaycockBSA,
  calculateInverseRange,
  calculateForwardZScore,
  calculatePhnTargetMm,
  calculatePettersenMeanLn,
  calculatePettersenZScore,
  calculatePettersenTargetMm,
  calculateModelTargetMm,
  calculateModelExpectedSizes,
  calculateModelMeasuredZScore,
  calculateRegressionReferenceCm,
  getBsaWarnings,
  getModelBsaWarnings,
  cmToMm,
  clampToDisplayMm,
  formatMm,
  createRowsForBsa
};

if (typeof window !== 'undefined') {
  window.PhnCalculator = api;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}


// -----------------------------
// PHN Pediatric Echo Z-score Calculator
// -----------------------------
let phnCalculatedBsa = null;

function setPhnError(message) {
  const box = el('phn-error');
  if (!box) return;
  if (!message) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = message;
  box.classList.remove('hidden');
}

function formatPhnNumericText(text) {
  if (!text) return '';
  return String(text).replace(/(\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?)/g, '<span class="result-number">$1</span>');
}

function renderPhnWarnings(warnings) {
  const wrap = el('phn-warnings');
  if (!wrap) return;
  wrap.innerHTML = '';
  (warnings || []).forEach((text) => {
    const item = document.createElement('div');
    item.className = 'rounded-lg border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200';
    item.innerHTML = formatPhnNumericText(text);
    wrap.appendChild(item);
  });
}

function renderPhnRows(rows) {
  const resultsEl = el('phn-results');
  if (!resultsEl) return;
  const wrapper = el('phn-results-wrapper');
  if (wrapper) wrapper.classList.remove('hidden');
  resultsEl.innerHTML = '';

  rows.forEach((row) => {
    const isZNeg2OutOfRange = row.range.zNeg2Mm <= 0;
    const zNeg2DisplayText = isZNeg2OutOfRange
      ? 'Out of range'
      : window.PhnCalculator.formatMm(window.PhnCalculator.clampToDisplayMm(row.range.zNeg2Mm)).replace(/\s*mm$/i, '');
    const z0DisplayText = window.PhnCalculator.formatMm(row.range.z0Mm).replace(/\s*mm$/i, '');
    const zPos2DisplayText = window.PhnCalculator.formatMm(row.range.zPos2Mm).replace(/\s*mm$/i, '');

    const zNeg2Html = isZNeg2OutOfRange
      ? '<span class="text-xs text-amber-600 dark:text-amber-400 font-medium">Out of range</span>'
      : `<span class="result-number">${zNeg2DisplayText}</span>
        <span class="result-unit text-sm">mm</span>`;

    const line = document.createElement('div');
    line.className = 'grid grid-cols-4 gap-2 px-3 py-2 text-sm items-center';

    line.innerHTML = `
      <div class="text-primary-900 dark:text-white font-medium text-xs leading-tight">${row.coeff.label}</div>
      <div class="flex items-baseline justify-center gap-1 text-primary-900 dark:text-slate-100">
        ${zNeg2Html}
      </div>
      <div class="flex items-baseline justify-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300">
        <span class="result-number">${z0DisplayText}</span>
        <span class="result-unit text-sm">mm</span>
      </div>
      <div class="flex items-baseline justify-center gap-1 text-primary-900 dark:text-slate-100">
        <span class="result-number">${zPos2DisplayText}</span>
        <span class="result-unit text-sm">mm</span>
      </div>
    `;
    resultsEl.appendChild(line);
  });
}

function updatePhnDebugPanel(bsaValue, rows) {
  const panel = el('phn-debug-panel');
  const output = el('phn-debug-output');
  if (!panel || !output) return;

  const isDevMode = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  panel.classList.toggle('hidden', !isDevMode);
  if (!isDevMode) return;

  const lines = rows.map((row) => {
    const regCoeff = window.PhnCalculator.PHN_REGRESSION ? window.PhnCalculator.PHN_REGRESSION[row.key] : null;
    const regression = regCoeff
      ? window.PhnCalculator.calculateRegressionReferenceCm(bsaValue, regCoeff)
      : null;
    const regUnit = regCoeff ? regCoeff.unit : (row.coeff.unit || 'cm');
    const regressionText = regression !== null && Number.isFinite(regression)
      ? `${regression.toFixed(6)} ${regUnit}`
      : 'N/A (indexed model only)';
    const inverseUnit = row.coeff.unit || 'cm';
    const inverseZ0 = row.range.z0Native != null ? row.range.z0Native : row.range.z0Cm;
    return `${row.coeff.label}
  BSA^alpha: ${row.range.bsaPowAlpha.toFixed(6)}
  inverse z0 (${inverseUnit}): ${inverseZ0.toFixed(6)}
  regression ref: ${regressionText}
`;
  });

  output.textContent = lines.join('\n');
}

function clearPhnReferenceRows() {
  const resultsEl = el('phn-results');
  if (resultsEl) resultsEl.innerHTML = '';

  const wrapper = el('phn-results-wrapper');
  if (wrapper) wrapper.classList.add('hidden');

  const debugOutput = el('phn-debug-output');
  if (debugOutput) debugOutput.textContent = '';
}

function clearPhnOutputs() {
  const displayEl = el('phn-bsa-display');
  if (displayEl) displayEl.textContent = '—';

  renderPhnWarnings([]);
  clearPhnReferenceRows();

  if (typeof clearSelectedModelOutputs === 'function') {
    clearSelectedModelOutputs();
  } else if (typeof clearPhnComparison === 'function') {
    clearPhnComparison();
  }
}

function updatePhnEchoPredictor() {
  const bsaInput = el('phn-bsa-input');
  if (!bsaInput || !window.PhnCalculator) return;

  if (!bsaInput.value || bsaInput.value.trim() === '') {
    setPhnError('');
    clearPhnOutputs();
    return;
  }

  const bsaValue = Number(bsaInput.value);
  if (!Number.isFinite(bsaValue) || bsaValue <= 0) {
    setPhnError('BSA must be a positive number.');
    clearPhnOutputs();
    return;
  }

  setPhnError('');
  el('phn-bsa-display').innerHTML = `<span class="result-number">${bsaValue.toFixed(2)}</span>`;

  const rows = window.PhnCalculator.createRowsForBsa(bsaValue);
  renderPhnRows(rows);
  updatePhnModelComparison();
  const selectedModelKey = getPhnSelectedModel()?.key;
  renderPhnWarnings(window.PhnCalculator.getModelBsaWarnings(selectedModelKey, bsaValue));
  updatePhnDebugPanel(bsaValue, rows);
}

function calculatePhnBsaFromInputs() {
  const heightValue = Number(el('phn-height-cm') ? el('phn-height-cm').value : NaN);
  const weightValue = Number(el('phn-weight-kg') ? el('phn-weight-kg').value : NaN);
  const methodSelect = el('phn-bsa-method');
  const selectedMethod = methodSelect ? methodSelect.value : 'Haycock';
  const display = el('phn-calculated-bsa');

  if (!(heightValue > 0) || !(weightValue > 0)) {
    phnCalculatedBsa = null;
    if (display) display.innerHTML = 'Calculated BSA: <span class="result-number">—</span>';
    return;
  }

  // Uses existing shared BSA formulas in this app (Mosteller, DuBois, Haycock, Boyd).
  const result = computeBSA(heightValue, weightValue, selectedMethod);

  if (!(result > 0) || !Number.isFinite(result)) {
    phnCalculatedBsa = null;
    if (display) display.innerHTML = 'Calculated BSA: <span class="result-number">—</span>';
    setPhnError('Unable to calculate BSA with selected formula.');
    return;
  }

  phnCalculatedBsa = result;
  if (display) display.innerHTML = `Calculated BSA: <span class="result-number">${result.toFixed(4)}</span> m² (${selectedMethod})`;
  setPhnError('');
}

function usePhnCalculatedBsa() {
  const bsaInput = el('phn-bsa-input');
  if (!bsaInput) return;
  if (!Number.isFinite(phnCalculatedBsa) || phnCalculatedBsa <= 0) {
    setPhnError('Calculate BSA first, then apply it.');
    return;
  }

  bsaInput.value = phnCalculatedBsa.toFixed(4);
  updatePhnEchoPredictor();
}

const PHN_DEFAULT_MODEL_KEY = 'phnLopez';
let phnZScoreState = {
  selectedModel: PHN_DEFAULT_MODEL_KEY,
  selectedStructure: null,
  targetZ: 0,
  measuredMm: null,
  bsa: null
};

function getPhnModelKeys() {
  return Object.keys(window.PhnCalculator?.zScoreModels || {});
}

function getPhnSelectedModel() {
  const models = window.PhnCalculator?.zScoreModels || {};
  const modelSelect = el('phn-model-select');
  const selectedModel = modelSelect && models[modelSelect.value] ? modelSelect.value : PHN_DEFAULT_MODEL_KEY;
  return models[selectedModel] ? { key: selectedModel, model: models[selectedModel] } : null;
}

function formatPhnOutOfRangeText() {
  return 'Out of range';
}

function setPhnExpectedOutputs(text) {
  ['phn-expected-neg2', 'phn-expected-zero', 'phn-expected-pos2', 'phn-expected-target'].forEach((id) => setPhnText(id, text));
}

function formatPhnSizeMm(valueMm) {
  if (valueMm == null || !Number.isFinite(valueMm)) return '—';
  if (valueMm <= 0) return formatPhnOutOfRangeText();
  return `${window.PhnCalculator.clampToDisplayMm(valueMm).toFixed(1)} mm`;
}

function setPhnText(id, text) {
  const node = el(id);
  if (node) node.textContent = text;
}

function updatePhnModelRangeNotes(modelKey) {
  if (!window.PhnCalculator) return;
  const rangeNote = window.PhnCalculator.selectedModelRangeNote?.[modelKey] || '';
  setPhnText('phn-model-range-note', rangeNote);
  setPhnText('phn-model-consistency-note', window.PhnCalculator.MODEL_CONSISTENCY_NOTE || 'Z-scores and expected sizes may differ between models. Use the same model consistently for serial follow-up.');
}

function updatePhnBsaRangeWarning(modelKey, bsaValue) {
  const warning = el('phn-model-bsa-warning');
  if (!warning || !window.PhnCalculator) return;
  const showWarning = window.PhnCalculator.shouldShowDetroitBsaWarning(modelKey, bsaValue);
  warning.textContent = window.PhnCalculator.DETROIT_BSA_RANGE_MESSAGE || 'Detroit / Pettersen results are not calculated above BSA 2.0 m².';
  warning.classList.toggle('hidden', !showWarning);
}

function populatePhnModelOptions() {
  const modelSelect = el('phn-model-select');
  if (!modelSelect || !window.PhnCalculator?.zScoreModels) return;
  const currentValue = modelSelect.value || PHN_DEFAULT_MODEL_KEY;
  modelSelect.innerHTML = '';
  getPhnModelKeys().forEach((key) => {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = window.PhnCalculator.zScoreModels[key].label;
    modelSelect.appendChild(option);
  });
  modelSelect.value = window.PhnCalculator.zScoreModels[currentValue] ? currentValue : PHN_DEFAULT_MODEL_KEY;
  refreshMobileSelectionSummary(modelSelect);
}

function populatePhnStructureOptions(preferredKey = '') {
  const structureSelect = el('phn-structure-select');
  const selected = getPhnSelectedModel();
  if (!structureSelect || !selected) return;
  const structures = selected.model.structures || [];
  const currentValue = preferredKey || structureSelect.value || phnZScoreState.selectedStructure;
  structureSelect.innerHTML = '';

  const hasGroups = structures.some((structure) => structure.group);
  if (hasGroups) {
    const groups = {};
    structures.forEach((structure) => {
      const g = structure.group || 'Other';
      if (!groups[g]) groups[g] = [];
      groups[g].push(structure);
    });
    Object.entries(groups).forEach(([groupName, groupStructures]) => {
      const optgroup = document.createElement('optgroup');
      optgroup.label = groupName;
      groupStructures.forEach((structure) => {
        const option = document.createElement('option');
        option.value = structure.key;
        option.textContent = structure.label;
        optgroup.appendChild(option);
      });
      structureSelect.appendChild(optgroup);
    });
  } else {
    structures.forEach((structure) => {
      const option = document.createElement('option');
      option.value = structure.key;
      option.textContent = structure.label;
      structureSelect.appendChild(option);
    });
  }

  const nextStructure = window.PhnCalculator.getEquivalentStructureKey
    ? window.PhnCalculator.getEquivalentStructureKey(currentValue, selected.key)
    : (structures.some((structure) => structure.key === currentValue) ? currentValue : (structures[0] ? structures[0].key : ''));
  structureSelect.value = nextStructure;
  phnZScoreState.selectedStructure = nextStructure;
  refreshMobileSelectionSummary(structureSelect);
}

function updatePhnMeasuredStructureOptions() {
  populatePhnModelOptions();
  populatePhnStructureOptions();
  updatePhnModelRangeNotes(getPhnSelectedModel()?.key || PHN_DEFAULT_MODEL_KEY);
}

function clearSelectedModelOutputs() {
  ['phn-result-model', 'phn-result-structure', 'phn-result-bsa'].forEach((id) => setPhnText(id, '—'));
  setPhnText('phn-structure-definition', '');
  setPhnExpectedOutputs('—');
  setPhnText('phn-target-z-label', '0.0');
  updatePhnBsaRangeWarning(phnZScoreState.selectedModel, null);
  const measuredOutput = el('phn-measured-z');
  if (measuredOutput) measuredOutput.innerHTML = 'Calculated Z-score: <span class="result-number">—</span>';
  setPhnText('phn-measured-help', 'Enter BSA and a measured value to calculate Z-score.');
}

function readPhnZScoreState() {
  const selected = getPhnSelectedModel();
  const structureSelect = el('phn-structure-select');
  const targetInput = el('phn-target-z');
  const measuredInput = el('phn-measured-mm');
  const bsaInput = el('phn-bsa-input');
  const targetZ = targetInput && targetInput.value !== '' ? Number(targetInput.value) : 0;
  const currentStructure = structureSelect ? structureSelect.value : null;

  if (phnZScoreState.selectedStructure && currentStructure && phnZScoreState.selectedStructure !== currentStructure) {
    if (measuredInput) measuredInput.value = '';
    phnZScoreState.measuredMm = null;
  }

  const measuredMm = measuredInput && measuredInput.value !== '' ? Number(measuredInput.value) : null;
  phnZScoreState = {
    selectedModel: selected ? selected.key : PHN_DEFAULT_MODEL_KEY,
    selectedStructure: currentStructure,
    targetZ,
    measuredMm,
    bsa: bsaInput && bsaInput.value !== '' ? Number(bsaInput.value) : null
  };
  return phnZScoreState;
}

function updatePhnModelComparison() {
  if (!window.PhnCalculator) return;
  const selected = getPhnSelectedModel();
  if (!selected) return;
  const state = readPhnZScoreState();
  const structure = selected.model.structures.find((item) => item.key === state.selectedStructure);
  updatePhnModelRangeNotes(state.selectedModel);
  updatePhnBsaRangeWarning(state.selectedModel, state.bsa);

  const referenceNote = structure?.coefficients?.referenceNote || '';
  setPhnText('phn-structure-definition', referenceNote);

  setPhnText('phn-result-model', selected.model.label);
  setPhnText('phn-result-structure', structure ? structure.label : '—');
  setPhnText('phn-result-bsa', state.bsa && state.bsa > 0 ? `${state.bsa.toFixed(2)} m²` : '—');
  setPhnText('phn-target-z-label', Number.isFinite(state.targetZ) ? state.targetZ.toFixed(1) : '—');

  if (!(state.bsa > 0) || !structure) {
    setPhnExpectedOutputs('—');
    setPhnText('phn-measured-help', 'Enter BSA and a measured value to calculate Z-score.');
    return;
  }

  if (!Number.isFinite(state.targetZ)) {
    setPhnError('Target Z-score must be a number.');
    return;
  }

  if (window.PhnCalculator.isDetroitPettersenOutOfRange(state.selectedModel, state.bsa)) {
    setPhnExpectedOutputs(formatPhnOutOfRangeText());
    const measuredOutput = el('phn-measured-z');
    if (measuredOutput) measuredOutput.innerHTML = 'Calculated Z-score: <span class="result-number">—</span>';
    setPhnText('phn-measured-help', window.PhnCalculator.DETROIT_BSA_RANGE_MESSAGE);
    setPhnError('');
    return;
  }

  try {
    const expected = window.PhnCalculator.calculateModelExpectedSizes(state.selectedModel, state.selectedStructure, state.bsa, state.targetZ);
    setPhnText('phn-expected-neg2', expected.zNeg2OutOfRange ? formatPhnOutOfRangeText() : formatPhnSizeMm(expected.zNeg2Mm));
    setPhnText('phn-expected-zero', formatPhnSizeMm(expected.z0Mm));
    setPhnText('phn-expected-pos2', formatPhnSizeMm(expected.zPos2Mm));
    setPhnText('phn-expected-target', expected.targetOutOfRange ? formatPhnOutOfRangeText() : formatPhnSizeMm(expected.targetMm));
    setPhnError('');
  } catch (error) {
    setPhnError(error.message || 'Unable to compute expected size.');
    return;
  }

  const measuredOutput = el('phn-measured-z');
  if (state.measuredMm == null) {
    if (measuredOutput) measuredOutput.innerHTML = 'Calculated Z-score: <span class="result-number">—</span>';
    setPhnText('phn-measured-help', 'Enter a measured value to calculate Z-score.');
    return;
  }

  if (!(state.measuredMm > 0)) {
    if (measuredOutput) measuredOutput.innerHTML = 'Calculated Z-score: <span class="result-number">—</span>';
    setPhnText('phn-measured-help', 'Measured value must be a positive number.');
    return;
  }

  try {
    const zScore = window.PhnCalculator.calculateModelMeasuredZScore(state.selectedModel, state.selectedStructure, state.measuredMm, state.bsa);
    if (measuredOutput) measuredOutput.innerHTML = `Calculated Z-score: <span class="result-number">${zScore.toFixed(2)}</span>`;
    setPhnText('phn-measured-help', `Calculated with ${selected.model.label} for ${structure.label}.`);
  } catch (error) {
    if (measuredOutput) measuredOutput.innerHTML = 'Calculated Z-score: <span class="result-number">—</span>';
    setPhnText('phn-measured-help', error.message || 'Unable to calculate measured Z-score.');
  }
}

function calculatePhnMeasuredZ() {
  updatePhnModelComparison();
}

// -----------------------------
// Router & Navigation Styling
// -----------------------------
function getActivePath() {
  const rawPath = window.location.pathname || '/';
  const normalizedPath = window.normalizeRoute ? window.normalizeRoute(rawPath) : rawPath;

  // Real Home section anchors must never be interpreted as legacy SPA routes.
  const homeSectionHashes = new Set(['#all-calculators-heading', '#featured-tools-heading']);
  if ((normalizedPath === '/' || normalizedPath === '/index.html') && homeSectionHashes.has(window.location.hash)) {
    return '/';
  }
  if ((normalizedPath === '/' || normalizedPath === '/index.html') && window.location.hash) {
    const legacy = window.normalizeRoute ? window.normalizeRoute(window.location.hash) : window.location.hash.replace('#', '/');
    history.replaceState({}, '', legacy);
    return legacy;
  }

  if (normalizedPath === '/index.html') return '/';
  return normalizedPath || '/';
}

function navigateTo(path, options = {}) {
  const target = window.normalizeRoute ? window.normalizeRoute(path) : (path || '/');
  const current = getActivePath();
  const { resetScrollTop = false } = options;

  if (current !== target) {
    history.pushState({}, '', target);
  }
  route();

  if (current !== target && typeof window.trackAnalyticsPageView === 'function') {
    window.trackAnalyticsPageView();
  }

  if (resetScrollTop) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}


// Source and cannula-comparison links point into the Circuit Pressure page's collapsed <details>.
function getCircuitPressureReferenceTarget() {
  const hash = window.location.hash || '';
  if (hash !== '#cp-cannula-reference' && !/^#cp-ref-\d+$/.test(hash)) return null;
  return document.getElementById(hash.slice(1));
}

function revealCircuitPressureReference() {
  const target = getCircuitPressureReferenceTarget();
  if (!target) return;
  const details = target.closest('details');
  if (details) details.open = true;
  requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'instant' }));
}

// Circuit Pressure & Drainage prototype: CPB/ECMO toggle and one scenario card at a time.
function initCircuitPressurePage() {
  const page = el('circuit-pressure-page');
  if (!page) return;
  const toggles = Array.from(page.querySelectorAll('[data-cp-circuit-toggle]'));
  const panels = Array.from(page.querySelectorAll('[data-cp-panel]'));
  const scenarios = Array.from(page.querySelectorAll('[data-cp-scenario]'));
  const cards = Array.from(page.querySelectorAll('[data-cp-card]'));

  const selectScenario = (id) => {
    scenarios.forEach(button => button.setAttribute('aria-pressed', String(button.getAttribute('data-cp-scenario') === id)));
    cards.forEach(card => card.classList.toggle('hidden', card.getAttribute('data-cp-card') !== id));
  };

  const selectCircuit = (circuit) => {
    toggles.forEach(button => button.setAttribute('aria-pressed', String(button.getAttribute('data-cp-circuit-toggle') === circuit)));
    panels.forEach(panel => panel.classList.toggle('hidden', panel.getAttribute('data-cp-circuit') !== circuit));
    scenarios.forEach(button => button.classList.toggle('hidden', button.getAttribute('data-cp-circuit') !== circuit));
    const first = scenarios.find(button => button.getAttribute('data-cp-circuit') === circuit);
    selectScenario(first ? first.getAttribute('data-cp-scenario') : '');
  };

  toggles.forEach(button => button.addEventListener('click', () => selectCircuit(button.getAttribute('data-cp-circuit-toggle'))));
  scenarios.forEach(button => button.addEventListener('click', () => selectScenario(button.getAttribute('data-cp-scenario'))));
  selectCircuit('cpb');
  window.addEventListener('hashchange', revealCircuitPressureReference);
  revealCircuitPressureReference();
}

// -----------------------------
// CPB Setup (steps 1–3: patient, Hct, flow & DO2)
// Reuses the site's own formulas (computeBSA, calculatePreCpbHct, computeOnPumpHctAdjustment,
// calcCaO2, calcRequiredFlowLmin, calcDO2i). Patient values live in this page only and are never stored.
// -----------------------------
// Hb ≈ Hct ÷ 3 is an approximation, used here only to plan flow (shown as approximate on screen).
const CPB_SETUP_HCT_TO_HB_DIVISOR = 3;
const CPB_SETUP_SITE_DEFAULTS = { primeVolumeMl: 1200, rbcUnitVolumeMl: 300, rbcUnitHctPercent: 60, targetDo2i: 280, bsaMethod: 'Mosteller', sao2: 100, pao2: 250 };
const CPB_SETUP_PATIENT_LABELS = { adult_m: 'Adult M', adult_f: 'Adult F', child: 'Child', infant: 'Infant', neonate: 'Neonate' };

// The current case is kept on this device so leaving the page (another tool, the phone going to sleep)
// does not lose it during a long CPB. Only the numbers typed into this page are kept, with no names or
// identifiers. It is removed by New case and ignored once it has not been touched for 24 hours.
const CPB_SETUP_CASE_STORAGE_KEY = 'perfusiontools.cpbSetup.case.v1';
const CPB_SETUP_CASE_MAX_IDLE_MS = 24 * 60 * 60 * 1000;
const CPB_SETUP_CASE_FIELDS = ['cs-pttype', 'cs-height', 'cs-weight', 'cs-bsa-method', 'cs-pre-hct', 'cs-prime', 'cs-ebv-coef',
  'cs-prime-rbc-units', 'cs-prime-replace-crystalloid', 'cs-cur-hct', 'cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed', 'cs-net-io-added', 'cs-net-io-removed', 'cs-whatif-match-rbc-hf', 'cs-target-do2i', 'cs-sao2', 'cs-pao2',
  'cs-hep-dose', 'cs-hep-strategy', 'cs-hep-given', 'cs-hep-additional', 'cs-hep-prime', 'cs-prot-basis', 'cs-prot-ratio', 'cs-prot-custom-ref'];

// Preserve the difference between an empty optional input and an invalid numeric entry.
function readCpbSetupHctNumber(input) {
  if (!input) return null;
  if (input.validity?.badInput) return NaN;
  const raw = String(input.value ?? '').trim();
  if (raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : NaN;
}

function computeCpbSetupNetIoChange(added, removed) {
  const addedMl = added ?? 0;
  const removedMl = removed ?? 0;
  if (!Number.isFinite(addedMl) || addedMl < 0 || !Number.isFinite(removedMl) || removedMl < 0) return NaN;
  return addedMl - removedMl;
}

function getCpbSetupCaseStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch (_) {
    return null;
  }
}

function readCpbSetupCase(now = Date.now(), storage = getCpbSetupCaseStorage()) {
  if (!storage) return null;
  try {
    const parsed = JSON.parse(storage.getItem(CPB_SETUP_CASE_STORAGE_KEY) || 'null');
    if (!parsed || parsed.version !== 1 || typeof parsed.fields !== 'object' || !parsed.fields) return null;
    if (!(now - Number(parsed.savedAt) <= CPB_SETUP_CASE_MAX_IDLE_MS)) {
      storage.removeItem(CPB_SETUP_CASE_STORAGE_KEY);
      return null;
    }
    const fields = {};
    CPB_SETUP_CASE_FIELDS.forEach(id => {
      if (typeof parsed.fields[id] === 'string') fields[id] = parsed.fields[id].slice(0, 32);
    });
    // Migrate the old signed net I/O only when neither new field was saved.
    const legacyNetIo = parsed.fields['cs-net-io'];
    if (fields['cs-net-io-added'] === undefined && fields['cs-net-io-removed'] === undefined
      && typeof legacyNetIo === 'string' && legacyNetIo.trim() !== '') {
      const net = Number(legacyNetIo);
      if (Number.isFinite(net)) {
        fields['cs-net-io-added'] = String(Math.max(0, net));
        fields['cs-net-io-removed'] = String(Math.max(0, -net));
      }
    }
    const live = {};
    ['flow', 'hb', 'pao2'].forEach(key => {
      if (parsed.live && (parsed.live[key] === null || Number.isFinite(parsed.live[key]))) live[key] = parsed.live[key];
    });
    // Each RBC field is a number or null (left blank); an incomplete spec is restored as incomplete.
    const rbcField = (value) => (value === null || Number.isFinite(value) ? value : undefined);
    const rbc = parsed.rbc && rbcField(parsed.rbc.volume) !== undefined && rbcField(parsed.rbc.hct) !== undefined
      ? { volume: parsed.rbc.volume, hct: parsed.rbc.hct } : null;
    const cannula = sanitizeCpbSetupCannulaState(parsed.cannula);
    // givenManual: true when the initial UFH given was typed (not following the step 5 plan); null in older cases.
    const givenManual = typeof parsed.givenManual === 'boolean' ? parsed.givenManual : null;
    // Patient type the UFH entries were made for, while they still need review after a type change.
    const ufhReviewFrom = Object.prototype.hasOwnProperty.call(CPB_SETUP_PATIENT_LABELS, parsed.ufhReviewFrom) ? parsed.ufhReviewFrom : null;
    const ufhReviewEntries = typeof parsed.ufhReviewEntries === 'string' ? parsed.ufhReviewEntries.slice(0, 160) : '';
    return { startedAt: Number(parsed.startedAt) || Number(parsed.savedAt), savedAt: Number(parsed.savedAt), fields, live, rbc, cannula, givenManual, ufhReviewFrom, ufhReviewEntries };
  } catch (_) {
    return null;
  }
}

function writeCpbSetupCase(caseData, now = Date.now(), storage = getCpbSetupCaseStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(CPB_SETUP_CASE_STORAGE_KEY, JSON.stringify({
      version: 1, startedAt: caseData.startedAt || now, savedAt: now,
      fields: caseData.fields, live: caseData.live, rbc: caseData.rbc, cannula: caseData.cannula, givenManual: caseData.givenManual === true,
      ufhReviewFrom: caseData.ufhReviewFrom || null, ufhReviewEntries: caseData.ufhReviewEntries || ''
    }));
    return true;
  } catch (_) {
    return false;
  }
}

function clearCpbSetupCase(storage = getCpbSetupCaseStorage()) {
  if (!storage) return;
  try { storage.removeItem(CPB_SETUP_CASE_STORAGE_KEY); } catch (_) { /* Nothing kept, nothing to clear. */ }
}

function computeCpbSetupPlan({ patientType, heightCm, weightKg, bsaMethod, preCpbHct, primeVolumeMl, ebvCoefValue, primeRbcUnits = 0, rbcUnitVolumeMl, rbcUnitHctPercent, replaceCrystalloidInPrime = false, targetDo2i, sao2, pao2 }) {
  const hasBody = heightCm > 0 && weightKg > 0;
  const bsa = hasBody ? computeBSA(heightCm, weightKg, bsaMethod) : null;
  const bmi = hasBody ? weightKg / Math.pow(heightCm / 100, 2) : null;
  let hct = null;
  let ebvMl = null;
  let effectiveCrystalloidPrimeMl = null;
  let effectivePrimeVolumeMl = null;
  let transfusedRbcVolumeMl = null;
  let rbcExceedsPrime = false;
  let hctMessage = '';
  if ([preCpbHct, primeVolumeMl, primeRbcUnits, ebvCoefValue].some(Number.isNaN)) {
    hctMessage = 'Check the numeric inputs for predicted Hct.';
  } else if (weightKg > 0 && preCpbHct > 0 && primeVolumeMl === null) {
    hctMessage = 'Enter the prime volume (mL).';
  } else if (weightKg > 0 && preCpbHct > 0) {
    const result = calculatePreCpbHct({
      patientType, ebvCoef: ebvCoefValue, weightKg, preCpbHct, primeVolumeMl,
      rbcUnits: primeRbcUnits, rbcVolumePerUnitMl: rbcUnitVolumeMl, rbcUnitHct: rbcUnitHctPercent,
      replaceCrystalloidInPrime
    });
    hct = Number.isFinite(result.resultHctPercent) ? result.resultHctPercent : null;
    ebvMl = Number.isFinite(result.ebvMl) ? result.ebvMl : null;
    effectiveCrystalloidPrimeMl = Number.isFinite(result.effectiveCrystalloidPrimeMl) ? result.effectiveCrystalloidPrimeMl : null;
    effectivePrimeVolumeMl = Number.isFinite(result.effectivePrimeVolumeMl) ? result.effectivePrimeVolumeMl : null;
    transfusedRbcVolumeMl = Number.isFinite(result.transfusedRbcVolumeMl) ? result.transfusedRbcVolumeMl : null;
    rbcExceedsPrime = Boolean(result.rbcExceedsPrime);
    hctMessage = result.validationMessage || '';
  }
  const hb = hct !== null ? hct / CPB_SETUP_HCT_TO_HB_DIVISOR : null;
  // A blank SaO2 or PaO2 is missing, not zero: no CaO2, so no planned flow.
  const cao2 = hb !== null && sao2 > 0 && Number.isFinite(pao2) && pao2 >= 0 ? calcCaO2(hb, sao2, pao2) : null;
  const plannedFlow = bsa && cao2 && targetDo2i > 0 ? calcRequiredFlowLmin(targetDo2i, bsa, cao2) : null;
  return { bsa, bmi, ebvMl, hct, hb, cao2, plannedFlow, hctMessage, effectiveCrystalloidPrimeMl, effectivePrimeVolumeMl, transfusedRbcVolumeMl, rbcExceedsPrime };
}

function computeCpbSetupLiveDo2({ flowLmin, hb, sao2, pao2, bsa, targetDo2i }) {
  if (!(bsa > 0) || !(flowLmin > 0) || !(hb > 0) || !(sao2 > 0) || !Number.isFinite(pao2) || pao2 < 0) return null;
  const cao2 = calcCaO2(hb, sao2, pao2);
  const do2i = calcDO2i(flowLmin, bsa, cao2);
  const flowForTarget = targetDo2i > 0 ? calcRequiredFlowLmin(targetDo2i, bsa, cao2) : null;
  // Compare the displayed integers, as the GDP page does, so "280" is never shown as below a target of 280.
  return { do2i, flowForTarget, atTarget: targetDo2i > 0 ? Math.round(do2i) >= Math.round(targetDo2i) : null };
}

const isCpbSetupPediatricType = (type) => ['child', 'infant', 'neonate'].includes(type);

// Adult male and female share one group (same size range and prime); each pediatric type is its own.
function getCpbSetupPatientGroup(type) {
  return isCpbSetupPediatricType(type) ? type : 'adult';
}

// The live flow starts at the planned flow rounded up, so it begins at or above target: to 0.1 L/min for an
// adult, and to 0.01 L/min for a child, where 0.1 L/min can be a large share of the flow.
function computeCpbSetupStartFlow(plannedFlow, patientType) {
  if (!(plannedFlow > 0)) return null;
  const stepsPerLiter = isCpbSetupPediatricType(patientType) ? 100 : 10;
  return Math.ceil(plannedFlow * stepsPerLiter - 1e-9) / stepsPerLiter;
}

// Flow slider scale. A pediatric slider ends near 2.5 times the planned flow so 0.01 L/min steps can be set by touch.
// An adult slider spans about half to 1.5 times the planned flow (rounded out to 0.5 L/min), so the useful range
// fills the track; a value outside it still widens the slider (see the live check render).
const CPB_SETUP_ADULT_FLOW_SCALE_LOW = 0.5;
const CPB_SETUP_ADULT_FLOW_SCALE_HIGH = 1.5;
const CPB_SETUP_ADULT_FLOW_SCALE_ROUNDING = 0.5;
function getCpbSetupFlowScale(plannedFlow, patientType) {
  if (!isCpbSetupPediatricType(patientType)) {
    if (!(plannedFlow > 0)) return { min: 0.1, max: 8, step: 0.05 };
    const rounding = CPB_SETUP_ADULT_FLOW_SCALE_ROUNDING;
    const min = Math.max(0.1, Math.floor(plannedFlow * CPB_SETUP_ADULT_FLOW_SCALE_LOW / rounding) * rounding);
    const max = Math.ceil(plannedFlow * CPB_SETUP_ADULT_FLOW_SCALE_HIGH / rounding) * rounding;
    return { min, max, step: 0.05 };
  }
  return { min: 0.1, max: plannedFlow > 0 ? Math.max(1, Math.ceil(plannedFlow * 2.5)) : 8, step: 0.01 };
}

// One line for the copied or printed summary: what the UFH total is made of.
// Flow slider range: the scale, widened only as far as the live flow when it falls outside (e.g. an entered value
// kept from a different plan), so the thumb always matches the number used.
function getCpbSetupFlowSliderRange(scale, liveFlow) {
  if (!(liveFlow > 0)) return { ...scale };
  return { min: Math.min(scale.min, liveFlow), max: Math.max(scale.max, liveFlow), step: scale.step };
}

function describeCpbSetupUfhGiven({ initialGiven, additional, prime, initialIsPlan }) {
  const amount = (value) => (value < 0 ? 'invalid entry' : `${Math.round(value ?? 0).toLocaleString('en-US')} U`);
  const initial = initialGiven === null ? 'not entered' : `${amount(initialGiven)}${initialIsPlan ? ' (planned, not entered)' : ''}`;
  return `initial ${initial} · additional ${amount(additional)} · circuit prime ${amount(prime)}`;
}

// --- Step 4: cannulation ---
// Sites are placed on a 300 × 460 anatomy drawing (patient's right on the left of the picture).
// kinds = which cannula groups are listed for the site; access = direct cannulation and/or via a side graft.
const CPB_SETUP_ARTERIAL_SITES = [
  { id: 'asc', label: 'Ascending aorta', short: 'Asc. aorta', x: 151, y: 138, kinds: ['art-aortic', 'art-ped-aortic'], access: ['direct'] },
  { id: 'arch', label: 'Arch graft side branch (TAR)', short: 'Arch graft', x: 165, y: 99, kinds: ['art-aortic'], access: ['graft'] },
  { id: 'innom', label: 'Innominate artery', short: 'Innominate a.', x: 145, y: 101, kinds: ['art-aortic', 'art-ped-aortic'], access: ['direct', 'graft'] },
  { id: 'raxa', label: 'Right axillary artery', short: 'Rt axillary a.', x: 102, y: 100, kinds: ['art-aortic', 'art-ped-aortic'], access: ['direct', 'graft'] },
  { id: 'rfa', label: 'Right femoral artery', short: 'Rt femoral a.', x: 124, y: 392, kinds: ['art-femoral', 'art-ped-femoral'], access: ['direct', 'graft'] },
  { id: 'lfa', label: 'Left femoral artery', short: 'Lt femoral a.', x: 180, y: 392, kinds: ['art-femoral', 'art-ped-femoral'], access: ['direct', 'graft'] }
];
// SVC takes straight or angled single-stage cannulas (no femoral cannulas); RA takes two-/multi-stage;
// IVC also takes femoral venous cannulas; femoral veins take femoral venous cannulas (and pediatric venous).
// Rt IJV drains the SVC percutaneously (e.g. MICS): adults use the Medtronic Bio-Medicus NextGen cannula
// (catalogued as "femoral arterial or jugular venous"; its jugular venous curve is used), children a
// pediatric arterial or venous cannula.
const CPB_SETUP_VENOUS_SITES = [
  { id: 'ra', label: 'Right atrium (two-stage)', short: 'RA', x: 135, y: 167, kinds: ['ven-twostage'], access: ['direct'] },
  { id: 'svc', label: 'Superior vena cava', short: 'SVC', x: 138, y: 124, kinds: ['ven-straight', 'ven-angled'], access: ['direct'] },
  { id: 'rijv', label: 'Right internal jugular vein (to SVC)', short: 'Rt IJV', x: 130, y: 74, kinds: ['ven-jugular', 'art-ped-femoral', 'ven-ped-perc'], access: ['direct'] },
  { id: 'ivc', label: 'Inferior vena cava', short: 'IVC', x: 139, y: 222, kinds: ['ven-straight', 'ven-angled', 'ven-femoral'], access: ['direct'] },
  { id: 'rfv', label: 'Right femoral vein', short: 'Rt femoral v.', x: 136, y: 404, kinds: ['ven-femoral', 'ven-ped-perc'], access: ['direct'] },
  { id: 'lfv', label: 'Left femoral vein', short: 'Lt femoral v.', x: 167, y: 404, kinds: ['ven-femoral', 'ven-ped-perc'], access: ['direct'] }
];
const CPB_SETUP_CANNULA_KIND_LABELS = {
  'art-aortic': 'Aortic', 'art-femoral': 'Femoral arterial', 'ven-twostage': 'Two/multi-stage',
  'ven-straight': 'Straight', 'ven-angled': 'Angled', 'ven-femoral': 'Femoral venous',
  'art-ped-aortic': 'Pediatric', 'art-ped-femoral': 'Pediatric arterial', 'ven-ped-perc': 'Pediatric venous',
  'ven-jugular': 'Jugular (adult)'
};
const CPB_SETUP_PEDIATRIC_KINDS = ['art-ped-aortic', 'art-ped-femoral', 'ven-ped-perc'];
const CPB_SETUP_UPPER_VENOUS_SITES = ['svc', 'rijv'];
// CPB cannulas from the Cannula Pressure Drop data, grouped for site lists. Medtronic first (used in most
// centres), then LivaNova and Getinge. Dual-lumen ECMO, aortic root and cardioplegia cannulas are not listed here.
const CPB_SETUP_CANNULA_GROUPS = [
  { id: 'mdt-dlp-ped-arterial', manufacturer: 'Medtronic', model: 'DLP Pediatric One-piece Arterial Cannula', name: 'DLP pediatric one-piece arterial', kind: 'art-ped-aortic' },
  { id: 'mdt-nextgen-ped-fa', manufacturer: 'Medtronic', model: 'Bio-Medicus NextGen Pediatric Arterial Cannula', name: 'Bio-Medicus NextGen pediatric arterial', kind: 'art-ped-femoral' },
  { id: 'mdt-nextgen-ped-fv', manufacturer: 'Medtronic', model: 'Bio-Medicus NextGen Pediatric Venous Cannula', name: 'Bio-Medicus NextGen pediatric venous', kind: 'ven-ped-perc' },
  { id: 'mdt-eopa3d', manufacturer: 'Medtronic', model: 'EOPA 3D Arterial Cannulae', name: 'EOPA 3D', kind: 'art-aortic' },
  { id: 'mdt-select3d', manufacturer: 'Medtronic', model: 'Select 3D II Arterial Cannulae', name: 'Select 3D II', kind: 'art-aortic' },
  { id: 'mdt-eopa', manufacturer: 'Medtronic', model: 'EOPA Arterial Cannulae', name: 'EOPA', kind: 'art-aortic' },
  { id: 'mdt-select-angled', manufacturer: 'Medtronic', model: 'Select Series Angled Tip Arterial Cannulae', name: 'Select angled tip', kind: 'art-aortic' },
  { id: 'mdt-nextgen-fa', manufacturer: 'Medtronic', model: 'Bio-Medicus NextGen Femoral Arterial Cannula', name: 'Bio-Medicus NextGen femoral arterial', kind: 'art-femoral' },
  { id: 'mdt-mc2', manufacturer: 'Medtronic', model: 'MC2 Two Stage Venous Cannulae', name: 'MC2 two-stage', kind: 'ven-twostage' },
  { id: 'mdt-mc2-reduced', manufacturer: 'Medtronic', model: 'MC2 Two Stage Venous Cannulae — Reduced Stage Body', name: 'MC2 reduced stage body', kind: 'ven-twostage' },
  { id: 'mdt-mc2-thin', manufacturer: 'Medtronic', model: 'MC2 Two Stage Venous Cannulae — Thin-wall Body', name: 'MC2 thin-wall body', kind: 'ven-twostage' },
  { id: 'mdt-mc2-oval', manufacturer: 'Medtronic', model: 'MC2 Two Stage Venous Cannulae — Oval Body', name: 'MC2 oval body', kind: 'ven-twostage' },
  { id: 'mdt-dlp-single', manufacturer: 'Medtronic', model: 'DLP Single Stage Venous Cannulae', name: 'DLP single stage', kind: 'ven-straight' },
  { id: 'mdt-dlp-malleable', manufacturer: 'Medtronic', model: 'DLP Malleable Single Stage Venous Cannulae', name: 'DLP malleable single stage', kind: 'ven-straight' },
  { id: 'mdt-dlp-angle', manufacturer: 'Medtronic', model: 'DLP Right Angle Single Stage Venous Cannulae', name: 'DLP right angle', kind: 'ven-angled' },
  { id: 'mdt-dlp-metal', manufacturer: 'Medtronic', model: 'DLP Single Stage Venous Cannulae with Right Angle Metal Tip', name: 'DLP right angle metal tip', kind: 'ven-angled' },
  { id: 'mdt-multistage-fv', manufacturer: 'Medtronic', model: 'Bio-Medicus Multi-stage Femoral Venous Cannula with Insertion Kit', name: 'Bio-Medicus multi-stage femoral venous', kind: 'ven-femoral' },
  { id: 'mdt-nextgen-jugular', manufacturer: 'Medtronic', model: 'Bio-Medicus NextGen Jugular Venous Cannula', name: 'Bio-Medicus NextGen (femoral arterial / jugular venous)', kind: 'ven-jugular' },
  { id: 'mdt-nextgen-bicaval', manufacturer: 'Medtronic', model: 'Bio-Medicus NextGen Femoral Bi-caval Venous Cannula', name: 'Bio-Medicus NextGen femoral bi-caval', kind: 'ven-femoral' },
  { id: 'ln-optiflow-curved', manufacturer: 'LivaNova', model: 'Optiflow Aortic Arch Cannulae — Curved Tip, Wire-reinforced Tubing', name: 'Optiflow curved', kind: 'art-aortic' },
  { id: 'ln-optiflow-straight', manufacturer: 'LivaNova', model: 'Optiflow Aortic Arch Cannulae — Straight Tip, Wire-reinforced Tubing', name: 'Optiflow straight', kind: 'art-aortic' },
  { id: 'ln-arch-curved', manufacturer: 'LivaNova', model: 'Aortic Arch Cannulae — Curved Tip with Suture Flange, Wire-reinforced Tubing', name: 'Aortic arch curved', kind: 'art-aortic' },
  { id: 'ln-arch-straight', manufacturer: 'LivaNova', model: 'Aortic Arch Cannulae — Straight Tip with Suture Collar, Wire-reinforced Tubing', name: 'Aortic arch straight', kind: 'art-aortic' },
  { id: 'ln-fa-pu', manufacturer: 'LivaNova', model: 'Arterial Femoral Cannulae — Polyurethane tubing with suture ring, with introducer', name: 'Femoral arterial, PU with introducer', kind: 'art-femoral' },
  { id: 'ln-fa-wire', manufacturer: 'LivaNova', model: 'Arterial Femoral Cannulae — Straight Tip with Suture Collar, Wire-reinforced', name: 'Femoral arterial, wire-reinforced', kind: 'art-femoral' },
  { id: 'ln-dual-stage', manufacturer: 'LivaNova', model: 'Dual Stage Venous Return Cannulae — Wire-reinforced Tubing', name: 'Dual stage', kind: 'ven-twostage' },
  { id: 'ln-triple-stage', manufacturer: 'LivaNova', model: 'Triple Stage Venous Return — Wire-reinforced Tubing', name: 'Triple stage', kind: 'ven-twostage' },
  { id: 'ln-straight-bullet', manufacturer: 'LivaNova', model: 'Single Stage Straight Bullet Tip Venous Return Cannulae — Straight Bullet Tip, Wire-reinforced Tubing', name: 'Straight bullet tip', kind: 'ven-straight' },
  { id: 'ln-angle-lighthouse', manufacturer: 'LivaNova', model: 'Single Stage Right Angle Lighthouse Tip Venous Return Cannulae — Right Angle Lighthouse Tip, Wire-reinforced Tubing', name: 'Right angle lighthouse tip', kind: 'ven-angled' },
  { id: 'ln-angle-bullet', manufacturer: 'LivaNova', modelPrefix: 'Single Stage Right Angle Bullet Tip Venous Return Cannulae with Suture Ring', name: 'Right angle bullet tip', kind: 'ven-angled' },
  { id: 'ln-rap-fv', manufacturer: 'LivaNova', model: 'RAP FV Femoral Venous Cannulae', name: 'RAP FV femoral venous', kind: 'ven-femoral' },
  { id: 'ln-fv-wire', manufacturer: 'LivaNova', model: 'Venous Femoral Cannulae — Wire-reinforced, Silicone Introducer', name: 'Femoral venous, wire-reinforced', kind: 'ven-femoral' },
  { id: 'gt-hls-arterial', manufacturer: 'Getinge / Maquet', model: 'HLS Arterial Cannula', name: 'HLS arterial (PAS)', kind: 'art-femoral' },
  { id: 'gt-hls-pvl', manufacturer: 'Getinge / Maquet', model: 'HLS Venous Cannula', category: 'femoral venous', name: 'HLS venous, long (PVL)', kind: 'ven-femoral' },
  { id: 'gt-hls-pvs', manufacturer: 'Getinge / Maquet', model: 'HLS Venous Cannula', category: 'venous', name: 'HLS venous, short (PVS)', kind: 'ven-straight' }
];
// Nominal connector and graft sizes as Fr equivalents (diameter in mm × 3, as in the Unit Converter).
// These compare diameters only; no pressure drop is calculated for a graft or connector.
const CPB_SETUP_GRAFT_CONNECTORS = [{ label: '1/4"', inch: 0.25 }, { label: '3/8"', inch: 0.375 }];
const CPB_SETUP_GRAFT_SIZES_MM = [8, 10];
const CPB_SETUP_DEFAULT_SVC_SPLIT = 35;

function cpbSetupCannulaGroupFor(entry) {
  if (!entry) return null;
  return CPB_SETUP_CANNULA_GROUPS.find(group => group.manufacturer === entry.manufacturer
    && (group.model ? entry.model === group.model : String(entry.model || '').startsWith(group.modelPrefix))
    && (!group.category || entry.category === group.category)) || null;
}

// Short chip label from the data's size text: "22 Fr distal / 22 Fr proximal" → "22/22 Fr",
// "PAS 1515 · 15 Fr / 5.0 mm · 15 cm" → "15 Fr · 15 cm", "16 Fr / 5.2 mm" → "16 Fr".
function cpbSetupCannulaSizeLabel(size) {
  const text = String(size || '').trim();
  const distal = /^(\d+)\s*Fr distal\s*\/\s*(\d+)\s*Fr proximal/i.exec(text);
  if (distal) return `${distal[1]}/${distal[2]} Fr`;
  const pas = /^PAS \d+ · (\d+) Fr \/ [\d.]+ mm · (\d+) cm$/.exec(text);
  if (pas) return `${pas[1]} Fr · ${pas[2]} cm`;
  return text.split(' / ')[0];
}

function cpbSetupCannulaFr(label) {
  const match = /^(\d+(?:\.\d+)?)(?:\/[\d/]+)?\s*Fr/.exec(String(label || ''));
  return match ? Number(match[1]) : null;
}

function cpbSetupCannulaMedium(entry) {
  return /water|h2o/i.test(String(entry?.testMedium || '')) ? 'water' : 'medium not stated';
}

function cpbSetupCannulaKey(entry) {
  return [entry.manufacturer, entry.model, entry.size, entry.cannulaOrderCode || ''].join('|');
}

// Groups the cannula data into listed groups (fixed order above); entries that fit no group are left out.
function buildCpbSetupCannulaCatalog(items) {
  const groups = CPB_SETUP_CANNULA_GROUPS.map(group => ({ ...group, options: [] }));
  (Array.isArray(items) ? items : []).forEach(entry => {
    const group = cpbSetupCannulaGroupFor(entry);
    if (!group) return;
    const target = groups.find(item => item.id === group.id);
    const label = cpbSetupCannulaSizeLabel(entry.size);
    target.options.push({ key: cpbSetupCannulaKey(entry), label, fr: cpbSetupCannulaFr(label), medium: cpbSetupCannulaMedium(entry), entry });
  });
  const curveOf = (entry) => JSON.stringify((getPressureDropSeries(entry)[0] || {}).points || []);
  groups.forEach(group => {
    // Variants of one size with the same curve (e.g. vented / non-vented connectors) share one button,
    // which lists their order codes; variants with different curves are told apart by order code.
    const merged = [];
    group.options.forEach(option => {
      const twin = merged.find(other => other.label === option.label && curveOf(other.entry) === curveOf(option.entry));
      if (twin) {
        if (option.entry.cannulaOrderCode) twin.codes.push(option.entry.cannulaOrderCode);
      } else {
        merged.push({ ...option, codes: option.entry.cannulaOrderCode ? [option.entry.cannulaOrderCode] : [] });
      }
    });
    group.options = merged;
    group.options.forEach(option => {
      if (group.options.filter(other => other.label === option.label).length > 1 && option.entry.cannulaOrderCode) {
        option.label = `${option.label} · ${option.entry.cannulaOrderCode}`;
      }
    });
    group.medium = group.options.length ? group.options[0].medium : '';
  });
  return groups.filter(group => group.options.length);
}

// Pressure drop at a flow, read from the manufacturer curve exactly as on the Cannula Pressure Drop page
// (raw points, linear between them, no extrapolation beyond a verified chart end).
function cpbSetupCannulaDeltaP(entry, flowLmin) {
  if (!entry || !(flowLmin > 0)) return { state: 'no_flow', value: null };
  const series = getPressureDropSeries(entry)[0];
  return interpolatePressureDropForEntry(entry, series ? series.points : [], flowLmin);
}

// Share of the total flow drained by each venous cannula. With an upper (SVC or Rt IJV) cannula and a
// lower one, the upper cannula(s) take splitPercent and the lower ones share the rest; otherwise all
// selected cannulas share equally.
function cpbSetupHasUpperSplit(venIds) {
  const ids = Array.isArray(venIds) ? venIds : [];
  return ids.some(id => CPB_SETUP_UPPER_VENOUS_SITES.includes(id)) && ids.some(id => !CPB_SETUP_UPPER_VENOUS_SITES.includes(id));
}

function cpbSetupVenousShares(venIds, splitPercent = CPB_SETUP_DEFAULT_SVC_SPLIT) {
  const ids = Array.isArray(venIds) ? venIds : [];
  const shares = {};
  if (!ids.length) return shares;
  if (ids.length === 1) { shares[ids[0]] = 1; return shares; }
  const split = Math.min(90, Math.max(10, Number(splitPercent) || CPB_SETUP_DEFAULT_SVC_SPLIT)) / 100;
  const upper = ids.filter(id => CPB_SETUP_UPPER_VENOUS_SITES.includes(id));
  const lower = ids.filter(id => !CPB_SETUP_UPPER_VENOUS_SITES.includes(id));
  ids.forEach(id => {
    if (!cpbSetupHasUpperSplit(ids)) shares[id] = 1 / ids.length;
    else shares[id] = upper.includes(id) ? split / upper.length : (1 - split) / lower.length;
  });
  return shares;
}

function cpbSetupVenousConfigLabel(venIds) {
  const ids = Array.isArray(venIds) ? venIds : [];
  const has = (id) => ids.includes(id);
  if (!ids.length) return 'Not set';
  if (has('ra') && ids.length === 1) return 'RA two-stage';
  if (has('svc') && has('ivc') && ids.length === 2) return 'Bicaval (SVC + IVC)';
  if (has('svc') && ids.length === 2 && (has('rfv') || has('lfv'))) return 'Bicaval (SVC + femoral v.)';
  if (has('rijv') && ids.length === 2 && (has('rfv') || has('lfv'))) return 'Rt IJV + femoral v.';
  if (ids.every(id => id === 'rfv' || id === 'lfv')) return 'Femoral venous';
  return ids.map(id => CPB_SETUP_VENOUS_SITES.find(site => site.id === id)?.short || id).join(' + ');
}

function createCpbSetupCannulaState() {
  return { art: null, ven: [], picks: {}, filters: {}, access: {}, graftSize: {}, split: CPB_SETUP_DEFAULT_SVC_SPLIT };
}

// Keeps only known sites and short strings from a stored case.
function sanitizeCpbSetupCannulaState(raw) {
  const state = createCpbSetupCannulaState();
  if (!raw || typeof raw !== 'object') return state;
  const allSites = CPB_SETUP_ARTERIAL_SITES.concat(CPB_SETUP_VENOUS_SITES);
  const siteById = (id) => allSites.find(site => site.id === id);
  if (CPB_SETUP_ARTERIAL_SITES.some(site => site.id === raw.art)) state.art = raw.art;
  if (Array.isArray(raw.ven)) {
    state.ven = raw.ven.filter((id, index) => CPB_SETUP_VENOUS_SITES.some(site => site.id === id) && raw.ven.indexOf(id) === index);
  }
  allSites.forEach(site => {
    const pick = raw.picks && raw.picks[site.id];
    if (typeof pick === 'string' && pick.length <= 300) state.picks[site.id] = pick;
    const filter = raw.filters && raw.filters[site.id];
    if (filter === 'all' || site.kinds.includes(filter)) state.filters[site.id] = filter;
    const access = raw.access && raw.access[site.id];
    if (siteById(site.id).access.includes(access)) state.access[site.id] = access;
    const graft = raw.graftSize && Number(raw.graftSize[site.id]);
    if (CPB_SETUP_GRAFT_SIZES_MM.includes(graft)) state.graftSize[site.id] = graft;
  });
  const split = Number(raw.split);
  if (Number.isFinite(split) && split >= 10 && split <= 90) state.split = Math.round(split);
  return state;
}

// --- Steps 5–6: heparin and protamine ---
const CPB_SETUP_HEPARIN_DOSES = [250, 300, 350, 400];
// Pediatric starting dose. Pediatric CPB studies commonly give 400 U/kg (e.g. Guzzetta 2005, JECT 2014;46:224),
// and the heparin dose response rises as weight falls (JECT 1994: mean 3.9 mg/kg at <= 5 kg vs 3.0 mg/kg
// above 20 kg). It is a starting point only: confirm with ACT and heparin concentration.
const CPB_SETUP_PEDIATRIC_HEPARIN_DOSE = 400;
const CPB_SETUP_PROTAMINE_RATIOS = [0.6, 0.8, 0.9, 1.0];
const CPB_SETUP_PROTAMINE_BASES = [
  { id: 'total', label: 'Total UFH', short: 'total UFH' },
  { id: 'initial', label: 'Initial bolus', short: 'initial bolus' },
  { id: 'custom', label: 'Custom reference', short: 'custom reference' }
];

// Same formula as the Heparin Management page: protamine mg = UFH reference ÷ 100 × ratio, also shown
// rounded for drawing up as on the Heparin Management page: nearest 10 mg (= 1 mL at 10 mg/mL), or 1 mg below 50 mg. Total and initial references need the initial UFH actually given (not the plan);
// a blank additional or prime amount counts as 0, and a negative one withholds the total because it is a typing error.
function computeCpbSetupProtamine({ basis = 'total', ratio, initialGiven, additional, prime, customReference }) {
  const given = initialGiven > 0 ? initialGiven : null;
  const extraNegative = additional < 0 || prime < 0;
  const extra = (additional ?? 0) + (prime ?? 0);
  const references = {
    total: given !== null && !extraNegative ? given + extra : null,
    initial: given,
    custom: customReference > 0 ? customReference : null
  };
  const ratioValid = ratio > 0;
  const mgFor = (reference) => (reference > 0 && ratioValid ? reference / 100 * ratio : null);
  const byBasis = { total: mgFor(references.total), initial: mgFor(references.initial), custom: mgFor(references.custom) };
  const mg = byBasis[basis] ?? null;
  return {
    references, byBasis, ratioValid, reference: references[basis] ?? null, mg,
    rounded: mg !== null ? roundProtamineForDrawUp(mg).mg : null,
    roundedMl: mg !== null ? roundProtamineForDrawUp(mg).ml : null,
    needsGiven: basis !== 'custom' && given === null,
    negativeExtra: basis === 'total' && extraNegative
  };
}

// Page warnings repeated at the top of a copied or printed summary when they are showing.
const CPB_SETUP_SUMMARY_WARNING_IDS = ['cs-ufh-review-text', 'cs-height-warning', 'cs-weight-warning', 'cs-pre-hct-warning', 'cs-prime-rbc-warning', 'cs-cur-hct-warning', 'cs-sao2-warning', 'cs-hep-high',
  'cs-prot-negative-warn', 'cs-prot-ratio-warn', 'cs-prot-high-warn'];

// Institution defaults the CPB setup page uses (and can save from its Institution defaults box).
const CPB_SETUP_DEFAULT_KEYS = ['primeVolumeMl', 'rbcUnitVolumeMl', 'rbcUnitHctPercent', ...Object.values(EBV_COEF_DEFAULT_KEYS),
  'targetDo2i', 'gdpBsaMethod', 'heparinDoseUnitsPerKg', 'protamineRatio', 'protamineBasis', 'circuitPrimeHeparinUnits'];

function cpbSetupSummaryLines(plan, liveFlow, liveResult, heparinText) {
  const lines = [];
  if (liveResult && Number.isFinite(liveFlow)) {
    lines.push(`Live ${liveFlow.toFixed(2)} L/min · DO₂i ${Math.round(liveResult.do2i)}`);
  }
  if (plan.plannedFlow) lines.push(`Plan ${plan.plannedFlow.toFixed(2)} L/min`);
  if (Number.isFinite(plan.hct)) lines.push(`Predicted Hct ${plan.hct.toFixed(1)}%`);
  if (heparinText && heparinText !== '–') lines.push(`Planned UFH ${heparinText} U`);
  return lines;
}

function initCpbSetupPage() {
  const page = el('cpb-setup-page');
  if (!page || initCpbSetupPage.initialized) return;
  initCpbSetupPage.initialized = true;

  const numberValue = (id) => {
    const input = el(id);
    if (!input || String(input.value).trim() === '') return null;
    const value = Number(input.value);
    return Number.isFinite(value) ? value : null;
  };
  const setValue = (id, value) => {
    const input = el(id);
    if (!input) return;
    if (input.type === 'checkbox') {
      input.checked = value === true || value === '1' || value === 'true';
      return;
    }
    input.value = value === null || value === undefined ? '' : String(value);
  };
  const fixed = (value, digits) => (Number.isFinite(value) ? value.toFixed(digits) : '–');
  // Lines wrap only between "·" parts, never inside a value such as "Hb ≈ 10.2 g/dL".
  const keepUnits = (text) => text.split(' · ').map(part => part.replace(/ /g, '\u00a0')).join(' · ');

  // Re-read after a save or reset in the Institution defaults box so New case and the offers use the new values.
  let saved = readInstitutionDefaults().values;
  const showDefaultsChip = () => {
    const chip = el('cs-defaults-chip');
    if (chip && chip.classList) chip.classList.toggle('hidden', !CPB_SETUP_DEFAULT_KEYS.some(key => saved[key] !== undefined));
  };
  showDefaultsChip();

  const isPediatricType = isCpbSetupPediatricType;
  // Saved institution defaults (else site defaults) for the protocol fields; New case returns to these.
  // keepCaseValues (Reset to site defaults during a case): leave the dosing-weight choice and the
  // circuit prime heparin already given alone, since they are case values, not saved defaults.
  const applyProtocolDefaults = ({ keepCaseValues = false } = {}) => {
    // The prime default is for adult circuits. For a child the field starts blank and must be entered.
    const pediatric = isPediatricType(el('cs-pttype')?.value);
    if (!pediatric) setValue('cs-prime', saved.primeVolumeMl ?? CPB_SETUP_SITE_DEFAULTS.primeVolumeMl);
    else if (!keepCaseValues) setValue('cs-prime', '');
    setValue('cs-target-do2i', saved.targetDo2i ?? CPB_SETUP_SITE_DEFAULTS.targetDo2i);
    setValue('cs-bsa-method', saved.gdpBsaMethod ?? CPB_SETUP_SITE_DEFAULTS.bsaMethod);
    setValue('cs-hep-dose', saved.heparinDoseUnitsPerKg ?? HEPARIN_SITE_DEFAULT_DOSE_UNITS_PER_KG);
    setValue('cs-prot-ratio', saved.protamineRatio ?? 0.8);
    setValue('cs-prot-basis', saved.protamineBasis ?? 'total');
    if (keepCaseValues) return;
    setValue('cs-hep-strategy', 'auto');
    setValue('cs-hep-prime', '');
  };
  applyProtocolDefaults();

  const rbc = {
    savedVolume: saved.rbcUnitVolumeMl ?? null,
    savedHct: saved.rbcUnitHctPercent ?? null,
    volume: saved.rbcUnitVolumeMl ?? CPB_SETUP_SITE_DEFAULTS.rbcUnitVolumeMl,
    hct: saved.rbcUnitHctPercent ?? CPB_SETUP_SITE_DEFAULTS.rbcUnitHctPercent
  };
  setValue('cs-rbc-vol', rbc.volume);
  setValue('cs-rbc-hct', rbc.hct);

  // undefined = follow the plan; null = the user cleared the field (no value, no result).
  const live = { flow: undefined, hb: undefined, pao2: undefined };
  const resetLive = () => { live.flow = undefined; live.hb = undefined; live.pao2 = undefined; };

  // Restore the case kept on this device, if any (case values win over defaults).
  const caseState = { startedAt: null };
  const storedCase = readCpbSetupCase();
  if (storedCase) {
    Object.entries(storedCase.fields).forEach(([id, value]) => setValue(id, value));
    // Older saved cases had no auto-HF toggle, so preserve non-auto-HF behavior unless explicitly stored.
    if (storedCase.fields['cs-whatif-match-rbc-hf'] === undefined) setValue('cs-whatif-match-rbc-hf', false);
    Object.entries(storedCase.live).forEach(([key, value]) => { if (value !== null) live[key] = value; });
    if (storedCase.rbc) {
      rbc.volume = storedCase.rbc.volume;
      rbc.hct = storedCase.rbc.hct;
      setValue('cs-rbc-vol', rbc.volume);
      setValue('cs-rbc-hct', rbc.hct);
    }
    caseState.startedAt = storedCase.startedAt;
  }
  // --- Step 4: cannulation (sites, cannula lists, ΔP at the live flow) ---
  const cannula = storedCase ? storedCase.cannula : createCpbSetupCannulaState();
  const cannUi = { catalog: null, failed: false, openLists: {}, popupTimer: null };
  const cannSites = { art: CPB_SETUP_ARTERIAL_SITES, ven: CPB_SETUP_VENOUS_SITES };
  const siteRole = (site) => (CPB_SETUP_ARTERIAL_SITES.includes(site) ? 'art' : 'ven');
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  // Results: the computed value is bold (class cs-out); a result line has the value first and its details
  // below in small text. Without a result the line is a plain note (a prompt such as "Enter ...").
  // parts: strings and { value } items; spaces inside each part do not wrap (as keepUnits).
  const fillParts = (node, parts) => {
    const nowrap = (text) => keepUnits(String(text));
    if (typeof document === 'undefined' || typeof node.replaceChildren !== 'function') {
      node.textContent = parts.map(part => nowrap(typeof part === 'string' ? part : part.value)).join('');
      return;
    }
    node.replaceChildren(...parts.map(part => (typeof part === 'string'
      ? document.createTextNode(nowrap(part)) : make('strong', 'cs-out', nowrap(part.value)))));
  };
  const setParts = (id, parts) => { const node = el(id); if (node) fillParts(node, parts); };
  const showResult = (id, mainParts, detail = '') => {
    const node = el(id);
    if (!node) return;
    if (!mainParts) { node.className = 'cs-note'; node.textContent = detail; return; }
    node.className = 'cs-result';
    if (typeof document === 'undefined' || typeof node.replaceChildren !== 'function') {
      fillParts(node, detail ? [...mainParts, ` · ${detail}`] : mainParts);
      return;
    }
    const main = make('span', 'cs-result-main');
    fillParts(main, mainParts);
    node.replaceChildren(main, ...(detail ? [make('span', 'cs-result-detail', keepUnits(detail))] : []));
  };
  const graftFr = (mm) => mm * 3;
  // inch × 25.4 mm × 3, rounded on exact tenths (1/4" = 19.05 → 19.1 Fr).
  const connectorFr = (inch) => Math.round(inch * 254 * 3) / 10;
  const graftState = (site) => {
    const access = site.access.includes(cannula.access[site.id]) ? cannula.access[site.id] : site.access[0];
    return { on: access === 'graft', access, size: cannula.graftSize[site.id] || CPB_SETUP_GRAFT_SIZES_MM[0] };
  };
  const dpText = (result) => {
    if (result.state === 'exact' || result.state === 'interpolated') return `${result.value.toFixed(1)} mmHg`;
    if (result.state === 'endpoint_adjusted') return `≈${result.value.toFixed(1)} mmHg`;
    if (result.state === 'no_flow') return 'ΔP needs a flow';
    return 'outside curve';
  };
  const findOption = (site, key) => {
    if (!cannUi.catalog || !key) return null;
    for (const group of cannUi.catalog) {
      if (!site.kinds.includes(group.kind)) continue;
      const option = group.options.find(item => item.key === key);
      if (option) return { group, option };
    }
    return null;
  };
  // What is chosen at a site, with its ΔP at the given flow.
  const describePick = (site, flowLmin) => {
    const key = cannula.picks[site.id];
    const graft = graftState(site);
    const prefix = graft.on ? `${graft.size} mm graft (≈${graftFr(graft.size)} Fr) + ` : '';
    if (key && key.startsWith('conn|')) {
      const connector = CPB_SETUP_GRAFT_CONNECTORS.find(item => `conn|${item.label}` === key);
      if (!graft.on || !connector) return null;
      return { text: `${prefix}${connector.label} connector (≈${connectorFr(connector.inch).toFixed(1)} Fr) · ΔP not calculated`, short: `${graft.size} mm graft + ${connector.label} · ΔP n/a`, medium: null, connector };
    }
    const found = findOption(site, key);
    if (!found) return null;
    const dp = dpText(cpbSetupCannulaDeltaP(found.option.entry, flowLmin));
    return {
      // ΔP in brackets so it reads as the value of that cannula, e.g. "EOPA 22 Fr (24.6 mmHg)".
      text: `${prefix}${found.group.name} ${found.option.label} (${dp})`,
      short: `${graft.on ? `${graft.size} mm graft + ` : ''}${found.option.label} (${dp})`,
      medium: found.option.medium, option: { ...found.option, groupKind: found.group.kind }
    };
  };

  const showSitePopup = (site) => {
    const popup = el('cs-site-popup');
    if (!popup || !popup.style) return;
    popup.textContent = site.label;
    popup.style.left = `${site.x / 300 * 100}%`;
    popup.style.top = `${site.y / 460 * 100}%`;
    popup.style.background = siteRole(site) === 'art' ? '#dc2626' : '#2563eb';
    popup.classList.remove('hidden');
    clearTimeout(cannUi.popupTimer);
    cannUi.popupTimer = setTimeout(() => popup.classList.add('hidden'), 1500);
  };
  const selectSite = (site) => {
    if (siteRole(site) === 'art') {
      cannula.art = cannula.art === site.id ? null : site.id;
      if (cannula.art) showSitePopup(site);
    } else if (cannula.ven.includes(site.id)) {
      cannula.ven = cannula.ven.filter(id => id !== site.id);
    } else {
      cannula.ven = cannula.ven.concat(site.id);
      showSitePopup(site);
    }
    render();
  };

  // Site dots on the drawing and the site chips are built once; render only updates their state.
  const siteButtons = [];
  const dotLayer = el('cs-site-dots');
  ['art', 'ven'].forEach(role => {
    cannSites[role].forEach(site => {
      if (dotLayer && typeof document !== 'undefined') {
        const dot = make('button', 'cs-site-dot');
        dot.type = 'button';
        dot.setAttribute('data-role', role);
        dot.setAttribute('aria-label', site.label);
        dot.title = site.label;
        dot.style.left = `${site.x / 300 * 100}%`;
        dot.style.top = `${site.y / 460 * 100}%`;
        dot.addEventListener('click', () => selectSite(site));
        dotLayer.appendChild(dot);
        siteButtons.push({ site, node: dot });
      }
      const row = el(role === 'art' ? 'cs-art-chips' : 'cs-ven-chips');
      if (row && typeof document !== 'undefined') {
        const chip = make('button', 'cs-site-chip', site.short);
        chip.type = 'button';
        chip.setAttribute('data-role', role);
        chip.title = site.label;
        chip.addEventListener('click', () => selectSite(site));
        row.appendChild(chip);
        siteButtons.push({ site, node: chip });
      }
    });
  });
  const svcSplit = el('cs-svc-split');
  if (svcSplit) {
    svcSplit.addEventListener('input', () => {
      const value = Number(svcSplit.value);
      if (Number.isFinite(value)) cannula.split = value;
      render();
    });
  }

  const buildBlock = (site, flowLmin, flowNote) => {
    const role = siteRole(site);
    const block = make('div', 'cs-cann-block');
    block.setAttribute('data-role', role);
    const head = make('div', 'cs-cann-block-head');
    head.appendChild(make('span', 'cs-cann-block-title', `${site.label}${flowNote ? ` · ${flowNote}` : ''}`));
    const filter = cannula.filters[site.id] || 'all';
    if (site.kinds.length > 1) {
      const tools = make('div', 'cs-cann-row-tools');
      ['all'].concat(site.kinds).forEach(kind => {
        const chip = make('button', 'cs-mini-chip', kind === 'all' ? 'All' : CPB_SETUP_CANNULA_KIND_LABELS[kind]);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(filter === kind));
        chip.setAttribute('data-focus-key', `${site.id}|filter|${kind}`);
        chip.addEventListener('click', () => { cannula.filters[site.id] = kind; cannUi.openLists[site.id] = true; render(); });
        tools.appendChild(chip);
      });
      head.appendChild(tools);
    }
    block.appendChild(head);

    const graft = graftState(site);
    if (site.access.length > 1) {
      const tools = make('div', 'cs-cann-row-tools', 'Access ');
      site.access.forEach(access => {
        const chip = make('button', 'cs-mini-chip', access === 'direct' ? 'Direct' : 'Via graft');
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(graft.access === access));
        chip.setAttribute('data-focus-key', `${site.id}|access|${access}`);
        chip.addEventListener('click', () => { cannula.access[site.id] = access; render(); });
        tools.appendChild(chip);
      });
      block.appendChild(tools);
    }
    const pick = describePick(site, flowLmin);
    if (graft.on) {
      const box = make('div', 'cs-graft');
      const sizes = make('div', 'cs-cann-row-tools', 'Graft ');
      CPB_SETUP_GRAFT_SIZES_MM.forEach(mm => {
        const chip = make('button', 'cs-mini-chip', `${mm} mm (≈${graftFr(mm)} Fr)`);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(graft.size === mm));
        chip.setAttribute('data-focus-key', `${site.id}|graft|${mm}`);
        chip.addEventListener('click', () => { cannula.graftSize[site.id] = mm; render(); });
        sizes.appendChild(chip);
      });
      box.appendChild(sizes);
      let note = 'Cannula ΔP only; graft resistance is not included.';
      if (pick && pick.connector) {
        note = graft.size === 10 && pick.connector.inch === 0.25
          ? 'The 1/4" connector is much smaller than a 10 mm graft: secure it with a firm tie. Fr values compare diameters only; ΔP is not calculated.'
          : 'Fr values compare diameters only; graft and connector ΔP are not calculated.';
      } else if (pick && pick.option && pick.option.fr !== null && pick.option.fr >= graftFr(graft.size) - 2) {
        note = `Cannula size is close to the ${graft.size} mm graft (≈${graftFr(graft.size)} Fr). Graft resistance is not included.`;
      }
      box.appendChild(make('span', 'cs-note', note));
      block.appendChild(box);
    }

    // The list stays open until a size is picked, then folds to the chosen line ("Change" reopens it).
    const listOpen = !pick || cannUi.openLists[site.id] === true;
    const selected = make('div', 'cs-cann-selected');
    const selectedText = make('span', '', pick ? 'Selected: ' : 'Choose a cannula below.');
    if (pick) selectedText.appendChild(make('strong', '', pick.text));
    selected.appendChild(selectedText);
    if (pick) {
      const change = make('button', 'cs-link text-xs', listOpen ? 'Hide list' : 'Change');
      change.type = 'button';
      change.setAttribute('aria-expanded', String(listOpen));
      change.setAttribute('data-focus-key', `${site.id}|change`);
      change.addEventListener('click', () => { cannUi.openLists[site.id] = !listOpen; render(); });
      selected.appendChild(change);
    }
    block.appendChild(selected);
    if (role === 'ven' && pick && pick.option && /^art-/.test(pick.option.groupKind || '')) {
      block.appendChild(make('span', 'cs-note', 'Arterial cannula used for drainage: its curve was measured in the forward (arterial) direction.'));
    }
    if (!listOpen) return block;

    const list = make('div', 'cs-cann-list');
    const addGroup = (name, meta, buttons) => {
      const row = make('div', 'cs-cann-group');
      const title = make('div', 'cs-cann-group-name', name);
      title.appendChild(make('span', 'cs-cann-group-meta', meta));
      row.appendChild(title);
      const sizes = make('div', 'cs-cann-sizes');
      buttons.forEach(button => sizes.appendChild(button));
      row.appendChild(sizes);
      list.appendChild(row);
    };
    const sizeButton = (key, label, detail, aria, extra = {}) => {
      const button = make('button', 'cs-size-btn');
      button.type = 'button';
      button.appendChild(make('span', 'cs-size-label', label));
      button.appendChild(make('span', 'cs-size-dp', detail));
      button.setAttribute('aria-pressed', String(cannula.picks[site.id] === key));
      button.setAttribute('aria-label', aria);
      button.setAttribute('data-focus-key', `${site.id}|pick|${key}`);
      Object.entries(extra).forEach(([name, value]) => button.setAttribute(name, value));
      button.addEventListener('click', () => {
        cannula.picks[site.id] = key;
        cannUi.openLists[site.id] = false;
        render();
      });
      return button;
    };
    if (graft.on) {
      addGroup('Connector into graft', 'straight connector · diameter only', CPB_SETUP_GRAFT_CONNECTORS.map(connector => {
        const fr = connectorFr(connector.inch).toFixed(1);
        return sizeButton(`conn|${connector.label}`, connector.label, `≈${fr} Fr`, `${connector.label} connector, about ${fr} French`, { 'data-connector': 'true' });
      }));
    }
    if (!cannUi.catalog) {
      list.appendChild(make('p', 'cs-note', cannUi.failed ? 'Cannula data could not be loaded. Check the connection and reopen the page.' : 'Loading cannula data…'));
    } else {
      const kinds = filter === 'all' ? site.kinds : [filter];
      // Pediatric cannulas come first for a child, infant or neonate and last for an adult.
      const pediatricPatient = ['child', 'infant', 'neonate'].includes(el('cs-pttype')?.value);
      const groups = cannUi.catalog.filter(group => kinds.includes(group.kind));
      const isPediatric = (group) => CPB_SETUP_PEDIATRIC_KINDS.includes(group.kind);
      groups.filter(group => isPediatric(group) === pediatricPatient).concat(groups.filter(group => isPediatric(group) !== pediatricPatient)).forEach(group => {
        addGroup(group.name, `${group.manufacturer} · ${group.medium}`, group.options.map(option => {
          const result = cpbSetupCannulaDeltaP(option.entry, flowLmin);
          const detail = result.state === 'no_flow' ? '–' : (result.value === null ? 'out of range' : `${result.state === 'endpoint_adjusted' ? '≈' : ''}${result.value.toFixed(1)}`);
          const codes = option.codes && option.codes.length > 1 ? ` (${option.codes.join(', ')})` : '';
          const button = sizeButton(option.key, option.label, detail, `${group.name} ${option.label}${codes}, ΔP ${detail}`, { 'data-out': String(result.state !== 'no_flow' && result.value === null) });
          if (codes) button.title = `Same curve: ${option.codes.join(', ')}`;
          return button;
        }));
      });
    }
    block.appendChild(list);
    return block;
  };

  const renderCannulation = (flowLmin) => {
    const hasFlow = flowLmin > 0;
    siteButtons.forEach(({ site, node }) => {
      const on = siteRole(site) === 'art' ? cannula.art === site.id : cannula.ven.includes(site.id);
      node.setAttribute('aria-pressed', String(on));
    });
    // The flow every ΔP below is read at is shown in bold.
    const flowNote = el('cs-cann-flow');
    if (flowNote && typeof document !== 'undefined') {
      if (hasFlow) {
        flowNote.replaceChildren('ΔP at the live flow ', make('strong', 'cs-cann-flow-strong', `${Number(flowLmin).toFixed(2)}\u00a0L/min`), ' (step 3) · manufacturer curves, not blood');
      } else {
        flowNote.replaceChildren('Set a flow in step 3 to read cannula ΔP.');
      }
    }
    const shares = cpbSetupVenousShares(cannula.ven, cannula.split);
    const hasSvcSplit = cpbSetupHasUpperSplit(cannula.ven);
    const upperLabel = cannula.ven.filter(id => CPB_SETUP_UPPER_VENOUS_SITES.includes(id))
      .map(id => CPB_SETUP_VENOUS_SITES.find(site => site.id === id).short).join(' + ');
    const config = cpbSetupVenousConfigLabel(cannula.ven);
    setText('cs-ven-config', cannula.ven.length ? config : 'one or more');
    const splitPanel = el('cs-ven-split');
    if (splitPanel && splitPanel.classList) splitPanel.classList.toggle('hidden', !hasSvcSplit);
    const shareNote = el('cs-ven-share-note');
    if (shareNote && shareNote.classList) shareNote.classList.toggle('hidden', !(cannula.ven.length > 1 && !hasSvcSplit));
    if (svcSplit && document.activeElement !== svcSplit) svcSplit.value = String(cannula.split);
    setText('cs-svc-split-value', `${upperLabel || 'SVC'} ${cannula.split}% · lower ${100 - cannula.split}%`);
    // The panel reads the same shares as the cannula blocks and the ΔP lookups, so the two cannot differ by
    // a rounding step (4.10 L/min at 35% once showed 1.44 here and 1.43 on the cannula).
    const sumShares = (ids) => ids.reduce((total, id) => total + (shares[id] || 0), 0);
    const upperFlowShare = sumShares(cannula.ven.filter(id => CPB_SETUP_UPPER_VENOUS_SITES.includes(id)));
    const lowerFlowShare = sumShares(cannula.ven.filter(id => !CPB_SETUP_UPPER_VENOUS_SITES.includes(id)));
    setText('cs-split-flows', hasFlow
      ? keepUnits(`${upperLabel || 'SVC'} ${(flowLmin * upperFlowShare).toFixed(2)} L/min · lower ${(flowLmin * lowerFlowShare).toFixed(2)} L/min · each cannula's ΔP uses its share`)
      : 'Each venous cannula\'s ΔP uses its share of the flow.');

    // Rebuild the site blocks, keeping keyboard focus on the same control.
    const focusKey = typeof document !== 'undefined' && document.activeElement && document.activeElement.getAttribute
      ? document.activeElement.getAttribute('data-focus-key') : null;
    const artSite = CPB_SETUP_ARTERIAL_SITES.find(site => site.id === cannula.art) || null;
    const venSites = cannula.ven.map(id => CPB_SETUP_VENOUS_SITES.find(site => site.id === id)).filter(Boolean);
    const artHost = el('cs-art-block');
    const venHost = el('cs-ven-blocks');
    if (artHost && venHost && typeof document !== 'undefined') {
      artHost.replaceChildren(...(artSite ? [buildBlock(artSite, hasFlow ? flowLmin : null, '')] : []));
      venHost.replaceChildren(...venSites.map(site => {
        const share = shares[site.id];
        const note = share < 1 ? (hasFlow ? `${(flowLmin * share).toFixed(2)} L/min (${Math.round(share * 100)}%)` : `${Math.round(share * 100)}% of flow`) : '';
        return buildBlock(site, hasFlow ? flowLmin * share : null, note);
      }));
      if (focusKey) {
        const target = page.querySelector(`[data-focus-key="${focusKey.replace(/"/g, '\\"')}"]`);
        if (target && target.focus) target.focus();
      }
    }

    // Summary: step header, summary panel, and a note when curves were measured in different media.
    const artPick = artSite ? describePick(artSite, hasFlow ? flowLmin : null) : null;
    const venPicks = venSites.map(site => ({ site, share: shares[site.id], pick: describePick(site, hasFlow ? flowLmin * shares[site.id] : null) }));
    const artLine = artSite ? `${artSite.short} · ${artPick ? artPick.short : 'cannula not chosen'}` : 'Arterial not set';
    // Venous side: the configuration, then each chosen venous cannula (named by site when there is more than one).
    const venDetail = venPicks.filter(item => item.pick)
      .map(item => (venPicks.length > 1 ? `${item.site.short} ${item.pick.short}` : item.pick.short))
      .join('; ');
    const venLine = venDetail ? `${config} · ${venDetail}` : config;
    setText('cs-summary-cannula', artSite || venSites.length ? `${artLine} | ${venLine}` : 'Choose arterial and venous sites');
    const sumHost = el('cs-sum-cannula');
    if (sumHost && typeof document !== 'undefined') {
      if (!artSite && !venSites.length) {
        sumHost.replaceChildren(make('span', '', 'Not set'));
      } else {
        const line = (label, value, full) => {
          const row = make('div', 'cs-sum-line');
          if (full) row.setAttribute('data-full', full);
          row.appendChild(make('span', '', label));
          row.appendChild(make('span', '', value));
          return row;
        };
        const rows = [line(artSite ? `A · ${artSite.short}` : 'A', artSite ? (artPick ? artPick.short : 'not chosen') : 'not set', artPick ? artPick.text : '')];
        if (venSites.length) {
          venPicks.forEach(({ site, share, pick }) => {
            rows.push(line(`V · ${site.short}${share < 1 ? ` (${Math.round(share * 100)}%)` : ''}`, pick ? pick.short : 'not chosen', pick ? pick.text : ''));
          });
        } else {
          rows.push(line('V', 'not set'));
        }
        sumHost.replaceChildren(...rows);
      }
    }
    const media = [artPick, ...venPicks.map(item => item.pick)].filter(item => item && item.medium).map(item => item.medium);
    const mixed = media.some(medium => medium !== media[0]);
    setText('cs-cann-status', cannUi.failed
      ? 'Cannula data could not be loaded.'
      : (mixed ? 'The chosen curves were measured in different media (water vs not stated): compare their ΔP with care.' : ''));
  };

  // --- Steps 5–6: heparin and protamine ---
  const fmtUnits = (value) => Math.round(value).toLocaleString('en-US');
  const buildChips = (hostId, items, onPick) => {
    const host = el(hostId);
    if (!host || typeof document === 'undefined') return [];
    return items.map(item => {
      const chip = make('button', 'cs-site-chip', item.label);
      chip.type = 'button';
      chip.addEventListener('click', () => { onPick(item.value); render(); });
      host.appendChild(chip);
      return { value: item.value, node: chip };
    });
  };
  const pressChips = (chips, isOn) => chips.forEach(({ value, node }) => node.setAttribute('aria-pressed', String(isOn(value))));
  // The dose follows the patient type's default (adult: saved or 300 U/kg, child: 400 U/kg) until the user picks one.
  const defaultHeparinDose = (type) => (isPediatricType(type) ? CPB_SETUP_PEDIATRIC_HEPARIN_DOSE : (saved.heparinDoseUnitsPerKg ?? HEPARIN_SITE_DEFAULT_DOSE_UNITS_PER_KG));
  // A restored case keeps its dose only if it actually stored one (cases saved before this step had none).
  // A case saved before the heparin step has no dose field and follows the default; a dose the user
  // cleared is stored as '' and stays blank on restore.
  const storedDose = storedCase && storedCase.fields ? storedCase.fields['cs-hep-dose'] : undefined;
  let hepDoseFollowsDefault = storedDose === undefined
    || (storedDose.trim() !== '' && Number(storedDose) === defaultHeparinDose(el('cs-pttype')?.value));
  const doseChips = buildChips('cs-hep-dose-chips', CPB_SETUP_HEPARIN_DOSES.map(dose => ({ value: dose, label: String(dose) })), (dose) => { hepDoseFollowsDefault = false; setValue('cs-hep-dose', dose); });
  const doseInput = el('cs-hep-dose');
  if (doseInput) doseInput.addEventListener('input', () => { hepDoseFollowsDefault = false; });
  const strategyChips = buildChips('cs-hep-strategy-chips', [['auto', 'Auto'], ['tbw', 'TBW'], ['abw', 'ABW'], ['ibw', 'IBW']].map(([value, label]) => ({ value, label })), (value) => setValue('cs-hep-strategy', value));
  const basisChips = buildChips('cs-prot-basis-chips', CPB_SETUP_PROTAMINE_BASES.map(basis => ({ value: basis.id, label: basis.label })), (value) => setValue('cs-prot-basis', value));
  const ratioChips = buildChips('cs-prot-ratio-chips', CPB_SETUP_PROTAMINE_RATIOS.map(ratio => ({ value: ratio, label: ratio.toFixed(1) })), (ratio) => setValue('cs-prot-ratio', ratio));
  const toggleHidden = (id, hidden) => { const node = el(id); if (node && node.classList) node.classList.toggle('cs-hidden', hidden); };
  let plannedBolus = null;
  // Initial UFH given follows the step 5 planned bolus until the user types a different amount.
  // Older saved cases (no flag) follow the plan only if the field was blank.
  let hepGivenFollowsPlan = !storedCase ? true
    : (storedCase.givenManual !== null && storedCase.givenManual !== undefined ? !storedCase.givenManual
      : String(storedCase.fields?.['cs-hep-given'] ?? '').trim() === '');
  const givenInput = el('cs-hep-given');
  if (givenInput) givenInput.addEventListener('input', () => { hepGivenFollowsPlan = false; });
  const usePlan = el('cs-hep-use-plan');
  const primeIncludeButton = el('cs-hep-prime-include');
  if (primeIncludeButton) primeIncludeButton.addEventListener('click', () => { if (saved.circuitPrimeHeparinUnits !== undefined) { setValue('cs-hep-prime', saved.circuitPrimeHeparinUnits); render(); } });
  if (usePlan) usePlan.addEventListener('click', () => { if (plannedBolus) { hepGivenFollowsPlan = true; setValue('cs-hep-given', plannedBolus); render(); } });

  // --- Patient type change during a case ---
  let lastPatientType = el('cs-pttype')?.value || 'adult_m';
  let ufhReviewFrom = storedCase ? storedCase.ufhReviewFrom : null;
  // The UFH entries as they were at that change, to tell later whether they were edited since.
  let ufhReviewEntries = storedCase ? storedCase.ufhReviewEntries : '';
  const duringCpbEntryIds = ['cs-cur-hct', 'cs-net-io-added', 'cs-net-io-removed', 'cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed'];
  const ufhEntryIds = ['cs-hep-given', 'cs-hep-additional', 'cs-hep-prime', 'cs-prot-custom-ref'];
  // An initial amount that only follows the plan is not an entry.
  const readUfhEntries = () => ufhEntryIds.map(id => (id === 'cs-hep-given' && hepGivenFollowsPlan ? '' : String(el(id)?.value ?? '').trim()));
  const hasUfhEntries = () => readUfhEntries().some(entry => entry !== '');
  // Live values and the prime belong to the previous patient size, so they go back to the plan or default.
  // The During CPB entries are cleared too: that section is usually folded, and its current Hct drives live Hb.
  // Recorded UFH is never deleted on its own: it is flagged until the user keeps or clears it.
  const handlePatientTypeChange = (patientType) => {
    const previousType = lastPatientType;
    lastPatientType = patientType;
    if (getCpbSetupPatientGroup(previousType) === getCpbSetupPatientGroup(patientType)) return;
    resetLive();
    duringCpbEntryIds.forEach(id => setValue(id, ''));
    setValue('cs-pre-hct', '');
    setText('cs-copy-status', '');
    if (isPediatricType(previousType) !== isPediatricType(patientType)) {
      setValue('cs-prime', isPediatricType(patientType) ? '' : (saved.primeVolumeMl ?? CPB_SETUP_SITE_DEFAULTS.primeVolumeMl));
    }
    const currentEntries = readUfhEntries().join('|');
    const backToEntryGroup = ufhReviewFrom !== null && getCpbSetupPatientGroup(ufhReviewFrom) === getCpbSetupPatientGroup(patientType);
    if (backToEntryGroup && currentEntries === ufhReviewEntries) {
      // Back to the type these same amounts were entered for: nothing left to review.
      ufhReviewFrom = null;
      return;
    }
    // Amounts edited since the change may belong to the type just left, so the review stays open.
    if (ufhReviewFrom === null || backToEntryGroup) {
      ufhReviewFrom = previousType;
      ufhReviewEntries = currentEntries;
    }
  };
  const renderUfhReview = (patientType) => {
    if (!hasUfhEntries()) ufhReviewFrom = null;
    const label = (type) => CPB_SETUP_PATIENT_LABELS[type] || type;
    setText('cs-ufh-review-text', ufhReviewFrom === null ? ''
      : `Patient type changed from ${label(ufhReviewFrom)} to ${label(patientType)}: review the UFH entries in step 6. Protamine is withheld until you confirm or clear them.`);
    toggleHidden('cs-ufh-review-text', ufhReviewFrom === null);
    toggleHidden('cs-ufh-review', ufhReviewFrom === null);
  };
  const ufhReviewKeep = el('cs-ufh-review-keep');
  if (ufhReviewKeep) ufhReviewKeep.addEventListener('click', () => { ufhReviewFrom = null; render(); });
  const ufhReviewClear = el('cs-ufh-review-clear');
  if (ufhReviewClear) {
    ufhReviewClear.addEventListener('click', () => {
      ufhEntryIds.forEach(id => setValue(id, ''));
      hepGivenFollowsPlan = true;
      ufhReviewFrom = null;
      render();
    });
  }

  const renderHeparinProtamine = ({ patientType, heightCm, weightKg, bsaMethod }) => {
    const pediatric = isPediatricType(patientType);
    if (hepDoseFollowsDefault && numberValue('cs-hep-dose') !== defaultHeparinDose(patientType)) setValue('cs-hep-dose', defaultHeparinDose(patientType));
    const dose = numberValue('cs-hep-dose');
    setText('cs-hep-dose-note', pediatric && hepDoseFollowsDefault
      ? `Pediatric starting dose ${CPB_SETUP_PEDIATRIC_HEPARIN_DOSE} U/kg (common in pediatric CPB studies; smaller patients need more). Change it to your protocol.`
      : '');
    // Children are dosed on total body weight: the adult IBW/ABW rules do not apply.
    const strategy = pediatric ? 'tbw' : (el('cs-hep-strategy')?.value || 'auto');
    const sex = patientType === 'adult_f' ? 'female' : (pediatric ? null : 'male');
    pressChips(doseChips, (value) => value === dose);
    pressChips(strategyChips, (value) => value === strategy);
    toggleHidden('cs-hep-strategy-wrap', pediatric);
    toggleHidden('cs-hep-peds', !pediatric);
    const plan = dose > 0 ? computeHeparinPlan({ heightCm, weightKg, sex, doseUnit: dose, weightStrategy: strategy, bsaMethod }) : null;
    plannedBolus = plan ? plan.initialBolus : null;
    if (hepGivenFollowsPlan) {
      const planText = plannedBolus ? String(plannedBolus) : '';
      if (String(el('cs-hep-given')?.value ?? '') !== planText) setValue('cs-hep-given', planText);
    }
    const weightLabel = { auto: plan && plan.bmi >= 30 ? 'ABW (0.4)' : 'TBW', tbw: 'TBW', ibw: 'IBW', abw: 'ABW (0.4)' }[strategy];
    if (plan) {
      showResult('cs-hep-result', ['Bolus ', { value: `${fmtUnits(plan.initialBolus)} U` }],
        `${dose} U/kg × ${plan.dosingWeight.toFixed(1)} kg (${weightLabel}) · TBW ${plan.tbw.toFixed(1)} kg`);
      setParts('cs-summary-heparin', [`${dose} U/kg · ${strategy === 'auto' ? `Auto → ${weightLabel}` : weightLabel} → `, { value: `${fmtUnits(plan.initialBolus)} U` }]);
    } else {
      showResult('cs-hep-result', null, dose > 0 ? 'Needs height and weight (step 1).' : 'Enter a dose (U/kg).');
      setText('cs-summary-heparin', dose > 0 ? 'Needs height and weight' : 'Enter a dose (U/kg)');
    }
    const obese = Boolean(plan && !pediatric && plan.bmi >= 30);
    toggleHidden('cs-hep-obese', !obese);
    toggleHidden('cs-hep-why', !obese);
    if (obese) {
      const autoWeight = plan.abw;
      setText('cs-hep-obese', keepUnits(`BMI ${plan.bmi.toFixed(1)}: consider an adjusted dosing weight. Auto uses ABW (0.4) ${autoWeight.toFixed(1)} kg → ${fmtUnits(autoWeight * dose)} U · TBW ${fmtUnits(plan.tbwBolus)} U${plan.bmi >= 50 ? ' · BMI ≥ 50: ACT may be unreliable, consider heparin concentration or anti-Xa' : ''}. Reasons below.`));
    }
    toggleHidden('cs-hep-high', !(plan && plan.isHighDose));
    setText('cs-sum-heparin', plan ? fmtUnits(plan.initialBolus) : '–');
    setText('cs-sum-heparin-note', plan ? `${dose} U/kg · ${weightLabel}` : '');

    // Protamine uses the UFH actually given; the plan is only copied in on request.
    const basis = el('cs-prot-basis')?.value || 'total';
    const ratio = numberValue('cs-prot-ratio');
    pressChips(basisChips, (value) => value === basis);
    pressChips(ratioChips, (value) => value === ratio);
    toggleHidden('cs-prot-custom-wrap', basis !== 'custom');
    const givenIsPlan = hepGivenFollowsPlan && Boolean(plannedBolus);
    // The button only brings the plan back after the amount was changed by hand.
    toggleHidden('cs-hep-use-plan', !plannedBolus || givenIsPlan);
    if (usePlan) usePlan.disabled = !plannedBolus;
    setText('cs-hep-use-plan', plannedBolus ? `Use planned bolus (${fmtUnits(plannedBolus)} U)` : 'Use planned bolus');
    setText('cs-hep-given-note', givenIsPlan ? 'From the step 5 planned bolus. Change it if the amount given differs.' : '');
    toggleHidden('cs-hep-given-note', !givenIsPlan);
    // The saved prime heparin is offered, never added on its own: one tap puts it in this case.
    const primeValue = String(el('cs-hep-prime')?.value ?? '').trim();
    const offerSavedPrime = saved.circuitPrimeHeparinUnits !== undefined && primeValue === '';
    const primeInclude = el('cs-hep-prime-include');
    if (primeInclude) primeInclude.textContent = offerSavedPrime ? primeHeparinSuggestionText(saved.circuitPrimeHeparinUnits) : '';
    toggleHidden('cs-hep-prime-include', !offerSavedPrime);
    // A negative entry is a typing error: name it, and give no protamine dose that would use it (as on the Heparin Management page).
    const negative = [['cs-hep-given', 'Initial UFH given', 'enter the dose given'], ['cs-hep-additional', 'Additional UFH', 'enter 0 if none'],
      ['cs-hep-prime', 'Circuit prime heparin', 'enter 0 if none'], ['cs-prot-custom-ref', 'Custom UFH reference', 'enter a positive amount'], ['cs-prot-ratio', 'Ratio', 'enter a positive ratio']]
      .filter(([id]) => (numberValue(id) ?? 0) < 0).map(([, label, fix]) => `${label} is negative: ${fix}.`);
    setText('cs-prot-negative-warn', negative.join(' '));
    toggleHidden('cs-prot-negative-warn', !negative.length);
    toggleHidden('cs-prot-ratio-warn', !(ratio > 1.0));
    toggleHidden('cs-sum-protamine-check', !negative.length);
    // Retain the editable UFH entries, but clear every previous result before returning.
    if (ufhReviewFrom !== null) {
      const pending = 'Withheld pending UFH review';
      setText('cs-sum-protamine', '–');
      setText('cs-sum-protamine-note', pending);
      setText('cs-summary-protamine', pending);
      showResult('cs-prot-result', null, 'Review the UFH entries above the Patient step before calculating protamine.');
      el('cs-prot-compare')?.replaceChildren();
      toggleHidden('cs-sum-protamine-plan', true);
      toggleHidden('cs-prot-high-warn', true);
      return;
    }
    const prot = computeCpbSetupProtamine({
      basis, ratio, initialGiven: numberValue('cs-hep-given'), additional: numberValue('cs-hep-additional'),
      prime: numberValue('cs-hep-prime'), customReference: numberValue('cs-prot-custom-ref')
    });
    const basisInfo = CPB_SETUP_PROTAMINE_BASES.find(item => item.id === basis) || CPB_SETUP_PROTAMINE_BASES[0];
    if (prot.mg !== null) {
      // Say when the initial UFH in the reference is the plan, not an entered amount.
      const planNote = givenIsPlan && basis !== 'custom' ? ', initial = planned bolus' : '';
      showResult('cs-prot-result', ['Protamine ', { value: `${prot.mg.toFixed(1)} mg` }, ` (≈ ${fmtUnits(prot.rounded)} mg = ${prot.roundedMl} mL)`],
        `${fmtUnits(prot.reference)} U (${basisInfo.short}${planNote}) ÷ 100 × ${ratio}`);
      // The summary names the UFH amount used and flags negative entries, so a copied or printed
      // summary cannot hide an entry that needs correcting.
      setParts('cs-summary-protamine', [`${negative.length ? 'Check entries · ' : ''}${basisInfo.label} ${fmtUnits(prot.reference)} U${planNote ? ' (initial = plan)' : ''} · ratio ${ratio} → `,
        { value: `${prot.mg.toFixed(1)} mg` }, ` (≈ ${fmtUnits(prot.rounded)} mg = ${prot.roundedMl} mL)`]);
    } else {
      const need = !prot.ratioValid ? 'Enter a ratio.' : prot.negativeExtra ? 'Not calculated: correct the negative UFH entry.' : (prot.needsGiven ? 'Enter the initial UFH given (or height, weight and dose for the step 5 plan).' : 'Enter a custom UFH reference.');
      showResult('cs-prot-result', null, need);
      setText('cs-summary-protamine', `${negative.length ? 'Check entries · ' : ''}${prot.negativeExtra ? 'Not calculated' : prot.needsGiven ? 'Enter heparin given' : 'Needs a reference and ratio'}`);
    }
    const compare = el('cs-prot-compare');
    if (compare && typeof document !== 'undefined') {
      compare.replaceChildren(...CPB_SETUP_PROTAMINE_BASES.map(item => {
        const tile = make('div', `rounded-xl border p-2 text-xs ${item.id === basis ? 'border-sky-600 bg-sky-50 dark:border-sky-400 dark:bg-sky-900/30' : 'border-slate-200 dark:border-primary-700'}`);
        tile.appendChild(make('div', 'font-semibold text-slate-800 dark:text-slate-100', item.label));
        const mg = prot.byBasis[item.id];
        tile.appendChild(make('div', 'text-base font-bold text-slate-900 dark:text-white', mg !== null ? `${mg.toFixed(1)} mg` : '–'));
        tile.appendChild(make('div', 'text-slate-500 dark:text-slate-400', prot.references[item.id] ? `${fmtUnits(prot.references[item.id])} U` : (item.id === 'custom' ? 'no reference' : 'needs UFH given')));
        return tile;
      }));
    }
    toggleHidden('cs-prot-high-warn', !(prot.mg !== null && prot.mg >= 400));
    setText('cs-sum-protamine', prot.mg !== null ? prot.mg.toFixed(1) : '–');
    setText('cs-sum-protamine-note', prot.mg !== null ? `≈ ${fmtUnits(prot.rounded)} mg = ${prot.roundedMl} mL · ${basisInfo.short} · ${ratio}` : '');
    // The plan stands in for the initial UFH until an amount is entered: the summary tile says so too.
    toggleHidden('cs-sum-protamine-plan', !(prot.mg !== null && givenIsPlan && basis !== 'custom'));
  };

  if (typeof loadCannulaPressureDropData === 'function') {
    loadCannulaPressureDropData()
      .then(items => { cannUi.catalog = buildCpbSetupCannulaCatalog(items); render(); })
      .catch(() => { cannUi.failed = true; render(); });
  }

  const clockTime = (epoch) => {
    const date = new Date(epoch);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  };
  const hasCaseInput = () => ['cs-height', 'cs-weight', 'cs-pre-hct', 'cs-cur-hct', 'cs-hep-given', 'cs-hep-additional', 'cs-prot-custom-ref'].some(id => String(el(id)?.value ?? '').trim() !== '')
    || Boolean(cannula.art) || cannula.ven.length > 0;
  const saveCase = () => {
    if ([...CPB_SETUP_CASE_FIELDS, 'cs-rbc-vol', 'cs-rbc-hct'].some(id => el(id)?.validity?.badInput)) {
      setText('cs-case-status', 'Invalid numeric entry: changes are not saved until corrected. The last saved case may be restored.');
      return;
    }
    if (!hasCaseInput()) {
      clearCpbSetupCase();
      caseState.startedAt = null;
      setText('cs-case-status', 'This browser saves case values locally. New case clears them. A case can be restored for 24 h after its last save.');
      return;
    }
    const now = Date.now();
    if (!caseState.startedAt) caseState.startedAt = now;
    const fields = {};
    CPB_SETUP_CASE_FIELDS.forEach(id => {
      const input = el(id);
      if (input) fields[id] = input.type === 'checkbox' ? (input.checked ? '1' : '0') : String(input.value ?? '');
    });
    const kept = writeCpbSetupCase({ startedAt: caseState.startedAt, fields, live: { ...live }, rbc: { volume: rbc.volume > 0 ? rbc.volume : null, hct: rbc.hct > 0 ? rbc.hct : null }, cannula, givenManual: !hepGivenFollowsPlan, ufhReviewFrom, ufhReviewEntries }, now);
    setText('cs-case-status', kept
      ? `Case kept on this device since ${clockTime(caseState.startedAt)} · New case clears it.`
      : 'This browser is blocking storage: values will be lost if you leave the page.');
  };

  // The EBV coefficient box shows the saved (or site) value for the patient type as a placeholder;
  // a typed value overrides it for this case only.
  const defaultEbvCoef = (patientType) => {
    const key = EBV_COEF_DEFAULT_KEYS[patientType];
    return (key && saved[key] !== undefined) ? saved[key] : ebvCoef(patientType);
  };

  // Opening and closing slide (height + fade) instead of jumping; off when the user asks for reduced motion.
  const CS_SLIDE_MS = 240;
  const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const slidePanel = (panel, open) => {
    if (!panel || !panel.classList) return;
    const isHidden = panel.classList.contains('hidden');
    if (open === !isHidden && !panel.csSlide) return;
    if (typeof panel.animate !== 'function' || prefersReducedMotion()) {
      panel.classList.toggle('hidden', !open);
      return;
    }
    // Start from the height shown right now, so a click during a slide reverses it smoothly.
    const from = isHidden ? 0 : panel.getBoundingClientRect().height;
    if (panel.csSlide) panel.csSlide.cancel();
    panel.classList.remove('hidden');
    const padding = getComputedStyle(panel);
    const full = panel.getBoundingClientRect().height;
    const shut = { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 };
    const shown = { height: `${full}px`, paddingTop: padding.paddingTop, paddingBottom: padding.paddingBottom, opacity: 1 };
    const start = from === 0 ? shut : { ...shown, height: `${from}px` };
    panel.style.overflow = 'hidden';
    panel.style.boxSizing = 'border-box';
    const slide = panel.animate([start, open ? shown : shut], { duration: CS_SLIDE_MS, easing: 'cubic-bezier(.2,.7,.3,1)' });
    panel.csSlide = slide;
    const done = () => {
      if (panel.csSlide !== slide) return;
      panel.csSlide = null;
      panel.style.overflow = '';
      panel.style.boxSizing = '';
      if (!open) panel.classList.add('hidden');
    };
    slide.onfinish = done;
    // A cancelled slide (another click) hands over to the next one, which sets the final state.
    slide.oncancel = () => { if (panel.csSlide === slide) panel.csSlide = null; };
  };
  // Keeps the tapped header where it was on screen while steps above it close or the page gets shorter.
  const holdInView = (anchor) => {
    if (!anchor || typeof anchor.getBoundingClientRect !== 'function' || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return () => {};
    const top = anchor.getBoundingClientRect().top;
    const follow = () => {
      const shift = anchor.getBoundingClientRect().top - top;
      // 'instant': the site uses smooth scrolling, which would lag behind the slide.
      if (Math.abs(shift) > 0.5) window.scrollBy({ top: shift, left: 0, behavior: 'instant' });
    };
    const until = Date.now() + CS_SLIDE_MS + 60;
    const tick = () => { follow(); if (Date.now() < until) window.requestAnimationFrame(tick); };
    window.requestAnimationFrame(tick);
    return follow;
  };

  // After a step opens, scroll smoothly so it sits in the middle of the visible area (between the fixed
  // header and the phone tab bar); a step taller than that area is lined up just below the header.
  let revealTimer = null;
  const revealStep = (section) => {
    if (!section || typeof section.getBoundingClientRect !== 'function' || typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    const header = document.querySelector('body > header');
    let top = (header ? Math.max(0, header.getBoundingClientRect().bottom) : 0) + 8;
    // On mobile/tablet the summary is sticky above the steps; keep the opened step below it.
    // On desktop it sits in its own column beside the steps, so it does not overlap.
    const summary = el('cs-summary');
    if (summary && typeof summary.getBoundingClientRect === 'function' && getComputedStyle(summary).position === 'sticky') {
      const summaryRect = summary.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      const overlapsHorizontally = summaryRect.left < sectionRect.right && summaryRect.right > sectionRect.left;
      const stickyTop = parseFloat(getComputedStyle(summary).top);
      if (overlapsHorizontally && Number.isFinite(stickyTop)) top = Math.max(top, stickyTop + summaryRect.height + 8);
    }
    const nav = document.querySelector('[data-mobile-calculator-nav]');
    const navTop = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : window.innerHeight;
    const bottom = Math.min(window.innerHeight, navTop) - 8;
    const rect = section.getBoundingClientRect();
    const room = bottom - top;
    const targetTop = rect.height <= room ? top + (room - rect.height) / 2 : top;
    const delta = rect.top - targetTop;
    if (Math.abs(delta) < 4) return;
    window.scrollBy({ top: delta, left: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  };

  // One step open at a time; clicking an open step closes it unless keepOpen is set.
  // anchor: the header that was tapped, kept in place while the steps slide, then the opened step is centered.
  const openStep = (name, keepOpen = false, anchor = null) => {
    const follow = holdInView(anchor);
    let opened = null;
    page.querySelectorAll('[data-cs-toggle]').forEach(button => {
      const isTarget = button.getAttribute('data-cs-toggle') === name;
      const wasOpen = button.getAttribute('aria-expanded') === 'true';
      const isOpen = isTarget && (keepOpen || !wasOpen);
      if (isOpen && !wasOpen) opened = button;
      button.setAttribute('aria-expanded', String(isOpen));
      slidePanel(el(button.getAttribute('aria-controls')), isOpen);
    });
    follow();
    if (revealTimer) clearTimeout(revealTimer);
    revealTimer = null;
    if (anchor && opened && typeof opened.closest === 'function') {
      const section = opened.closest('.cs-step');
      revealTimer = setTimeout(() => { revealTimer = null; revealStep(section); }, prefersReducedMotion() ? 0 : CS_SLIDE_MS + 80);
    }
  };

  const render = () => {
    const patientType = el('cs-pttype')?.value || 'adult_m';
    if (patientType !== lastPatientType) handlePatientTypeChange(patientType);
    renderUfhReview(patientType);
    const heightCm = numberValue('cs-height');
    const weightKg = numberValue('cs-weight');
    const bsaMethod = el('cs-bsa-method')?.value || 'Mosteller';
    const hctNumberValue = (id) => readCpbSetupHctNumber(el(id));
    const preCpbHct = hctNumberValue('cs-pre-hct');
    // A blank prime is missing (as on the Predicted Hematocrit page); an entered 0 is allowed.
    const primeVolumeMl = hctNumberValue('cs-prime');
    const ebvInput = el('cs-ebv-coef');
    if (ebvInput) ebvInput.placeholder = String(defaultEbvCoef(patientType));
    const ebvCoefValue = hctNumberValue('cs-ebv-coef') ?? defaultEbvCoef(patientType);
    const primeRbcUnits = hctNumberValue('cs-prime-rbc-units') ?? 0;
    const replaceCrystalloidInPrime = Boolean(el('cs-prime-replace-crystalloid')?.checked);
    const targetDo2i = numberValue('cs-target-do2i');
    const sao2 = numberValue('cs-sao2');
    const pao2 = numberValue('cs-pao2');

    showInputWarning('cs-height-warning', getPlausibleRangeWarning('heightCm', heightCm));
    showInputWarning('cs-weight-warning', getPlausibleRangeWarning('weightKg', weightKg));
    showInputWarning('cs-pre-hct-warning', getPlausibleRangeWarning('hematocritPercent', preCpbHct));
    // calcCaO2 clamps SaO2 to 0–100%, so say so instead of silently using 100%.
    showInputWarning('cs-sao2-warning', sao2 > 100 ? 'SaO₂ above 100% is calculated as 100%.' : '');

    const plan = computeCpbSetupPlan({
      patientType, heightCm, weightKg, bsaMethod, preCpbHct, primeVolumeMl, ebvCoefValue, primeRbcUnits,
      rbcUnitVolumeMl: rbc.volume, rbcUnitHctPercent: rbc.hct, replaceCrystalloidInPrime, targetDo2i, sao2, pao2
    });

    const rbcOverPrimeMl = plan.rbcExceedsPrime ? plan.transfusedRbcVolumeMl - primeVolumeMl : 0;
    showInputWarning('cs-prime-rbc-warning', rbcOverPrimeMl > 0
      ? `RBC volume exceeds the total prime by ${Math.round(rbcOverPrimeMl)} mL: Hct is calculated with ${Math.round(plan.effectivePrimeVolumeMl)} mL of prime.` : '');

    // Step 1
    const patientLabel = CPB_SETUP_PATIENT_LABELS[patientType] || patientType;
    if (plan.bsa) {
      showResult('cs-patient-result', ['BSA ', { value: `${plan.bsa.toFixed(2)} m²` }], `${bsaMethod} · BMI ${plan.bmi.toFixed(1)}`);
      setParts('cs-summary-patient', [`${patientLabel} · ${heightCm} cm · ${weightKg} kg · BSA `, { value: `${plan.bsa.toFixed(2)} m²` }]);
    } else {
      showResult('cs-patient-result', null, '');
      setText('cs-summary-patient', 'Enter height and weight');
    }

    // Step 2
    const rbcIsSaved = rbc.savedVolume !== null && rbc.volume === rbc.savedVolume && rbc.hct === rbc.savedHct;
    const rbcIsSite = rbc.savedVolume === null && rbc.volume === CPB_SETUP_SITE_DEFAULTS.rbcUnitVolumeMl && rbc.hct === CPB_SETUP_SITE_DEFAULTS.rbcUnitHctPercent;
    const rbcValid = rbc.volume > 0 && rbc.hct > 0;
    setText('cs-rbc-unit-text', rbcValid ? `${rbc.volume} mL · Hct ${rbc.hct}%` : 'incomplete');
    const rbcMessage = el('cs-rbc-message');
    const rbcInvalidText = 'Enter both unit volume and unit Hct to use RBC in the prime or during CPB.';
    if (!rbcValid) setText('cs-rbc-message', rbcInvalidText);
    else if (rbcMessage && rbcMessage.textContent === rbcInvalidText) setText('cs-rbc-message', 'Used for RBC in the prime and for blood given during CPB.');
    const tag = el('cs-rbc-unit-tag');
    if (tag) {
      tag.textContent = !rbcValid ? 'needs values' : (rbcIsSaved ? 'your default' : (rbcIsSite ? 'site default' : 'this case only'));
      tag.className = `rounded-full px-2 py-0.5 ${rbcIsSaved || rbcIsSite ? 'cs-chip' : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'}`;
    }
    const saveButton = el('cs-rbc-save');
    if (saveButton && saveButton.classList) saveButton.classList.toggle('hidden', rbcIsSaved || !rbcValid);

    if (plan.hct !== null) {
      const primeSplitDetail = replaceCrystalloidInPrime && plan.transfusedRbcVolumeMl > 0
        ? (plan.rbcExceedsPrime
          ? ` · Prime 0 mL crystalloid + ${Math.round(plan.transfusedRbcVolumeMl)} mL RBC (RBC exceeds prime)`
          : ` · Prime ${Math.round(plan.effectiveCrystalloidPrimeMl)} mL crystalloid + ${Math.round(plan.transfusedRbcVolumeMl)} mL RBC`)
        : '';
      showResult('cs-hct-result', ['Predicted on-CPB Hct ', { value: `${plan.hct.toFixed(1)}%` }],
        `Hb ≈ ${plan.hb.toFixed(1)} g/dL (Hct ÷ 3, approx.) · EBV ${Math.round(plan.ebvMl)} mL${primeSplitDetail}`);
      setParts('cs-summary-hct', [`Pre-CPB ${preCpbHct}% → on CPB `, { value: `${plan.hct.toFixed(1)}%` }, ` · Hb ≈ ${plan.hb.toFixed(1)} g/dL`]);
    } else {
      showResult('cs-hct-result', null, plan.hctMessage || (weightKg > 0 ? 'Enter pre-CPB Hct.' : 'Enter weight in step 1 and pre-CPB Hct.'));
      setText('cs-summary-hct', 'Enter pre-CPB Hct');
    }

    const currentHct = hctNumberValue('cs-cur-hct');
    const netIoChange = computeCpbSetupNetIoChange(hctNumberValue('cs-net-io-added'), hctNumberValue('cs-net-io-removed'));
    const plannedRbcUnits = hctNumberValue('cs-add-rbc-units') ?? 0;
    const plannedFluid = hctNumberValue('cs-add-fluid') ?? 0;
    const additionalUfRemoved = hctNumberValue('cs-uf-removed') ?? 0;
    const currentHctInput = el('cs-cur-hct');
    // A blank current Hct is optional. An entered one must be a possible percentage before anything uses it.
    const currentHctError = currentHct === null ? '' : validateHctPercent(currentHct, 'Current Hct');
    const hasCurrentHct = currentHct !== null && !currentHctError;
    showInputWarning('cs-cur-hct-warning', currentHctError ? `${currentHctError} Live Hb does not use it.` : getPlausibleRangeWarning('hematocritPercent', currentHct));
    if (currentHctInput) currentHctInput.placeholder = plan.hct !== null ? plan.hct.toFixed(1) : '';
    const whatIfHct = currentHct ?? plan.hct;
    let nextHct = null;
    if ([primeVolumeMl, primeRbcUnits, ebvCoefValue, currentHct, netIoChange, plannedRbcUnits, plannedFluid, additionalUfRemoved].some(Number.isNaN)) {
      showResult('cs-whatif-result', null, 'Check numeric entries. Added and Removed must be 0 mL or greater.');
    } else if (primeVolumeMl === null) {
      showResult('cs-whatif-result', null, 'Enter the prime volume (mL) first.');
    } else if (primeVolumeMl < 0 || primeRbcUnits < 0) {
      // Checked on the raw entries: the RBC-inclusive baseline below would otherwise clamp a negative prime into a valid volume.
      showResult('cs-whatif-result', null, 'Prime volume and RBC units in the prime cannot be negative.');
    } else if (weightKg > 0 && whatIfHct > 0) {
      const matchRbcWithHf = Boolean(el('cs-whatif-match-rbc-hf')?.checked);
      const whatIfPrimeVolume = replaceCrystalloidInPrime
        ? Math.max(primeVolumeMl, primeRbcUnits * (rbc.volume || 0))
        : primeVolumeMl + primeRbcUnits * (rbc.volume || 0);
      const whatIf = computeOnPumpHctAdjustment({
        // The circuit volume at CPB start includes RBC product added to the prime (or fixed prime if crystalloid was replaced);
        // its cells are already reflected in the current Hct, so only the starting circuit volume is used here.
        patientType, weightKg, ebvCoefValue, primeVolume: whatIfPrimeVolume,
        netIoChange, currentHct: whatIfHct,
        addedCrystalloid: plannedFluid, rbcUnits: plannedRbcUnits,
        // When no RBC product is used, an incomplete RBC spec must not block the fluid/UF estimate.
        rbcUnitVol: rbc.volume || CPB_SETUP_SITE_DEFAULTS.rbcUnitVolumeMl, rbcUnitHct: rbc.hct || CPB_SETUP_SITE_DEFAULTS.rbcUnitHctPercent, ultrafiltrationRemoved: additionalUfRemoved,
        matchRbcWithHf
      });
      const usesRbcProduct = plannedRbcUnits > 0 || primeRbcUnits > 0;
      if (usesRbcProduct && !rbcValid) {
        showResult('cs-whatif-result', null, 'Enter the RBC unit volume and Hct first.');
      } else if (Number.isFinite(whatIf.predictedHct)) {
        const change = whatIf.predictedHct - whatIfHct;
        nextHct = whatIf.predictedHct;
        const hfDetail = matchRbcWithHf && whatIf.autoHfRemoved > 0
          ? ` · Total HF ${Math.round(whatIf.totalHfRemoved)} mL (${Math.round(whatIf.autoHfRemoved)} mL RBC-matched${additionalUfRemoved > 0 ? ` + ${Math.round(additionalUfRemoved)} mL` : ''})`
          : '';
        showResult('cs-whatif-result', [`Hct ${whatIfHct.toFixed(1)}% → `, { value: `${whatIf.predictedHct.toFixed(1)}%` }, ` (${change >= 0 ? '+' : ''}${change.toFixed(1)})`],
          `Hb ≈ ${(whatIf.predictedHct / CPB_SETUP_HCT_TO_HB_DIVISOR).toFixed(1)} g/dL${hfDetail}`);
      } else {
        showResult('cs-whatif-result', null, whatIf.validationMessage || '');
      }
    } else {
      showResult('cs-whatif-result', null, 'Needs weight and a current Hct.');
    }
    // The large Hct in the summary is the prediction at CPB start; an entered current Hct is shown beside it.
    const hasPlannedChange = plannedRbcUnits > 0 || plannedFluid > 0 || additionalUfRemoved > 0;
    const currentHctText = hasCurrentHct
      ? `Current ${currentHct.toFixed(1)}% (entered)${hasPlannedChange && nextHct !== null ? ` → ${nextHct.toFixed(1)}% after planned changes (estimate)` : ''}` : '';
    setText('cs-sum-cur-hct', currentHctText);

    // Step 3
    if (plan.plannedFlow) {
      showResult('cs-flow-result', ['Planned flow ', { value: `${plan.plannedFlow.toFixed(2)} L/min` }],
        `CI ${(plan.plannedFlow / plan.bsa).toFixed(2)} · for DO₂i ${targetDo2i} at Hb ≈ ${plan.hb.toFixed(1)} g/dL`);
    } else {
      showResult('cs-flow-result', null, 'Needs BSA (step 1), Hct (step 2), a target DO₂i, SaO₂ and PaO₂.');
    }
    const liveFlow = live.flow !== undefined ? live.flow : computeCpbSetupStartFlow(plan.plannedFlow, patientType);
    // Live Hb follows an entered current Hct, else the predicted Hct, until it is set by hand.
    // An invalid current Hct gives no Hb, rather than falling back to the prediction unnoticed.
    const predictedHb = currentHctError ? null : plan.hb;
    const followedHb = hasCurrentHct ? currentHct / CPB_SETUP_HCT_TO_HB_DIVISOR : predictedHb;
    const liveHb = live.hb !== undefined ? live.hb : (followedHb !== null ? Math.round(followedHb * 10) / 10 : null);
    const livePao2 = live.pao2 !== undefined ? live.pao2 : pao2;
    // The flow slider range is recomputed from the scale on every render (never carried over), and only
    // widened to hold the live flow itself, so the track cannot keep growing. It is left alone while either
    // flow slider has focus, so it never moves under a thumb being dragged.
    const scale = getCpbSetupFlowScale(plan.plannedFlow, patientType);
    const scaledFlowInput = el('cs-live-flow');
    const flowSliderFocused = ['cs-live-flow', 'cs-cann-live-flow'].some(id => { const input = el(id); return input && document.activeElement === input; });
    if (scaledFlowInput && !flowSliderFocused) {
      const flowRange = getCpbSetupFlowSliderRange(scale, liveFlow);
      ['min', 'max', 'step'].forEach(name => {
        if (scaledFlowInput[name] !== String(flowRange[name])) scaledFlowInput[name] = String(flowRange[name]);
      });
    }
    // Sliders follow the plan until moved; a slider is disabled while its value cannot be known yet.
    [['cs-live-flow', liveFlow, 2, 'L/min'], ['cs-live-hb', liveHb, 1, 'g/dL'], ['cs-live-pao2', livePao2, 0, 'mmHg']].forEach(([id, value, digits]) => {
      const input = el(id);
      if (input) {
        input.disabled = value === null;
        if (value !== null && document.activeElement !== input) {
          // Widen the slider when a value falls outside its range, so the thumb matches the number used.
          // The flow slider's range is set above from its scale.
          const min = Number(input.min);
          const max = Number(input.max);
          if (id !== 'cs-live-flow' && Number.isFinite(min) && value < min) input.min = String(value);
          if (id !== 'cs-live-flow' && Number.isFinite(max) && value > max) input.max = String(value);
          input.value = String(value);
        }
      }
      setText(`${id}-value`, value === null ? '–' : Number(value).toFixed(digits));
    });
    // Say which live values the user set and which still follow the plan.
    const liveSource = (key, planText) => (live[key] !== undefined ? 'Entered' : planText);
    setText('cs-live-flow-source', liveFlow === null ? '' : liveSource('flow', 'From plan, rounded up'));
    setText('cs-live-hb-source', liveHb === null ? (currentHctError ? 'Correct the current Hct' : '') : liveSource('hb', hasCurrentHct ? 'From current Hct' : 'From predicted Hct'));
    setText('cs-live-pao2-source', livePao2 === null ? '' : liveSource('pao2', 'From plan'));
    const enteredLive = [['flow', 'flow'], ['hb', 'Hb'], ['pao2', 'PaO₂']].filter(([key]) => live[key] !== undefined).map(([, label]) => label);
    const liveSourceParts = [];
    if (live.hb === undefined && hasCurrentHct) liveSourceParts.push('Hb from current Hct');
    if (enteredLive.length) liveSourceParts.push(`entered: ${enteredLive.join(', ')}`);
    const liveSourceSummary = liveSourceParts.join(' · ') || 'all from plan';
    // Step 4 has its own copy of the live flow slider; both edit the same live flow.
    const stepFlowInput = el('cs-live-flow');
    const cannFlowInput = el('cs-cann-live-flow');
    if (stepFlowInput && cannFlowInput) {
      cannFlowInput.disabled = stepFlowInput.disabled;
      cannFlowInput.min = stepFlowInput.min;
      cannFlowInput.max = stepFlowInput.max;
      cannFlowInput.step = stepFlowInput.step;
      if (liveFlow !== null && document.activeElement !== cannFlowInput) cannFlowInput.value = String(liveFlow);
    }
    setText('cs-cann-live-flow-value', liveFlow === null ? '–' : Number(liveFlow).toFixed(2));
    const liveResult = livePao2 === null ? null : computeCpbSetupLiveDo2({ flowLmin: liveFlow, hb: liveHb, sao2, pao2: livePao2, bsa: plan.bsa, targetDo2i });
    const bar = el('cs-do2-bar');
    const mark = el('cs-do2-target-mark');
    const barMax = 500;
    if (liveResult) {
      const status = el('cs-live-status');
      if (status) {
        // No target, no above/below judgement: show the DO₂i alone.
        const hasTarget = liveResult.atTarget !== null;
        status.textContent = hasTarget
          ? `DO₂i ${Math.round(liveResult.do2i)} · ${liveResult.atTarget ? 'at or above' : 'below'} target ${targetDo2i}`
          : `DO₂i ${Math.round(liveResult.do2i)}`;
        status.className = `cs-status ${!hasTarget ? 'bg-slate-100 text-slate-700 dark:bg-primary-700 dark:text-slate-100' : liveResult.atTarget ? 'cs-status-ok' : 'cs-status-low'}`;
      }
      setParts('cs-live-result', liveResult.flowForTarget !== null ? ['Flow for target at this Hb: ', { value: `${fixed(liveResult.flowForTarget, 2)} L/min` }] : ['Enter a target DO₂i to compare.']);
      if (bar && bar.style) {
        bar.style.width = `${Math.min(100, Math.max(0, liveResult.do2i / barMax * 100))}%`;
        const barColor = liveResult.atTarget === null ? 'bg-slate-400' : liveResult.atTarget ? 'bg-sky-500' : 'bg-amber-500';
        bar.className = `absolute inset-y-0 left-0 rounded-full ${barColor}`;
      }
    } else {
      const status = el('cs-live-status');
      if (status) { status.textContent = ''; status.className = 'cs-status hidden'; }
      setParts('cs-live-result', ['Needs BSA, flow, Hb, SaO₂ and PaO₂.']);
      if (bar && bar.style) bar.style.width = '0%';
    }
    if (mark && mark.style) {
      mark.style.display = targetDo2i > 0 ? '' : 'none';
      if (targetDo2i > 0) mark.style.left = `${Math.min(100, targetDo2i / barMax * 100)}%`;
    }
    setParts('cs-summary-flow', plan.plannedFlow
      ? [`Target ${targetDo2i} → `, { value: `${plan.plannedFlow.toFixed(2)} L/min` }, liveResult ? ` · live DO₂i ${Math.round(liveResult.do2i)}` : '']
      : ['Needs BSA and Hct']);

    // Summary panel
    setText('cs-sum-bsa', fixed(plan.bsa, 2));
    setText('cs-sum-hct', fixed(plan.hct, 1));
    setText('cs-sum-hb', plan.hb !== null ? `Hb ≈ ${plan.hb.toFixed(1)} g/dL` : '');
    setText('cs-sum-flow', fixed(plan.plannedFlow, 2));
    setText('cs-sum-target', targetDo2i > 0 ? `DO₂i ${targetDo2i}` : '');
    setText('cs-sum-do2', liveResult ? String(Math.round(liveResult.do2i)) : '–');
    setText('cs-sum-live', liveResult ? `${Number(liveFlow).toFixed(2)} L/min · Hb ${Number(liveHb).toFixed(1)} · PaO₂ ${Math.round(livePao2)} · ${liveSourceSummary}` : '');
    renderCannulation(liveFlow);
    renderHeparinProtamine({ patientType, heightCm, weightKg, bsaMethod });
    const miniParts = cpbSetupSummaryLines(plan, liveFlow, liveResult, el('cs-sum-heparin')?.textContent);
    // A folded summary still says when a warning needs checking.
    if (visibleSummaryWarnings().length) miniParts.unshift('Check warnings');
    setText('cs-summary-mini', miniParts.length ? miniParts.join('\n') : 'Tap to show');
    saveCase();
  };

  page.querySelectorAll('[data-cs-toggle]').forEach(button => {
    button.addEventListener('click', () => openStep(button.getAttribute('data-cs-toggle'), false, button));
  });
  ['cs-pttype', 'cs-height', 'cs-weight', 'cs-bsa-method', 'cs-pre-hct', 'cs-prime', 'cs-ebv-coef', 'cs-prime-rbc-units', 'cs-prime-replace-crystalloid',
    'cs-cur-hct', 'cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed', 'cs-net-io-added', 'cs-net-io-removed', 'cs-whatif-match-rbc-hf', 'cs-target-do2i', 'cs-sao2', 'cs-pao2',
    'cs-hep-dose', 'cs-hep-given', 'cs-hep-additional', 'cs-hep-prime', 'cs-prot-ratio', 'cs-prot-custom-ref'].forEach(id => {
    const input = el(id);
    if (input) {
      input.addEventListener('input', render);
      input.addEventListener('change', render);
    }
  });

  const rbcEdit = el('cs-rbc-edit');
  if (rbcEdit) {
    rbcEdit.addEventListener('click', () => {
      const panel = el('cs-rbc-edit-panel');
      const willOpen = rbcEdit.getAttribute('aria-expanded') !== 'true';
      rbcEdit.setAttribute('aria-expanded', String(willOpen));
      rbcEdit.textContent = willOpen ? 'Done' : 'Edit';
      slidePanel(panel, willOpen);
    });
  }
  [['cs-rbc-vol', 'volume'], ['cs-rbc-hct', 'hct']].forEach(([id, field]) => {
    const input = el(id);
    if (!input) return;
    input.addEventListener('input', () => {
      const value = numberValue(id);
      // A blank or non-positive entry is invalid: keep it visible as invalid instead of the old value.
      rbc[field] = value !== null && value > 0 ? value : null;
      render();
    });
  });
  const rbcSave = el('cs-rbc-save');
  if (rbcSave) {
    rbcSave.addEventListener('click', () => {
      if (!(rbc.volume > 0 && rbc.hct > 0)) {
        setText('cs-rbc-message', 'Not saved: enter both unit volume and unit Hct.');
        return;
      }
      const result = saveInstitutionDefaults({ rbcUnitVolumeMl: rbc.volume, rbcUnitHctPercent: rbc.hct });
      if (result.ok) {
        refreshSavedDefaults();
        setText('cs-rbc-message', 'Saved as your default on this device.');
        renderInstitutionDefaultsBar(cpbDefaultsConfig);
      } else if (result.invalidKeys && result.invalidKeys.length) {
        setText('cs-rbc-message', `Not saved: ${result.invalidKeys.map(describeInstitutionDefaultRange).join('; ')}.`);
      } else {
        setText('cs-rbc-message', 'Could not save: this browser is blocking local storage.');
      }
      render();
    });
  }

  const whatIfToggle = el('cs-whatif-toggle');
  if (whatIfToggle) {
    whatIfToggle.addEventListener('click', () => {
      const willOpen = whatIfToggle.getAttribute('aria-expanded') !== 'true';
      whatIfToggle.setAttribute('aria-expanded', String(willOpen));
      slidePanel(el('cs-whatif'), willOpen);
    });
  }

  const liveKeys = { 'cs-live-flow': 'flow', 'cs-cann-live-flow': 'flow', 'cs-live-hb': 'hb', 'cs-live-pao2': 'pao2' };
  Object.entries(liveKeys).forEach(([id, key]) => {
    const input = el(id);
    if (!input) return;
    // Dragging a slider recalculates on every step.
    input.addEventListener('input', () => {
      const value = numberValue(id);
      live[key] = value === null ? undefined : value;
      render();
    });
  });
  const liveReset = el('cs-live-reset');
  if (liveReset) liveReset.addEventListener('click', () => { resetLive(); render(); });

  const newCase = el('cs-new-case');
  if (newCase) {
    newCase.addEventListener('click', () => {
      ['cs-height', 'cs-weight', 'cs-pre-hct', 'cs-ebv-coef', 'cs-cur-hct'].forEach(id => setValue(id, ''));
      setValue('cs-prime-rbc-units', '');
      setValue('cs-prime-replace-crystalloid', false);
      setValue('cs-whatif-match-rbc-hf', true);
      // Blank (placeholder 0) is calculated as 0, so there is no 0 to delete before typing.
      ['cs-add-rbc-units', 'cs-add-fluid', 'cs-uf-removed', 'cs-net-io-added', 'cs-net-io-removed'].forEach(id => setValue(id, ''));
      lastPatientType = 'adult_m';
      ufhReviewFrom = null;
      // The previous case's "Summary copied." must not stand beside an empty summary.
      setText('cs-copy-status', '');
      setValue('cs-pttype', 'adult_m');
      applyProtocolDefaults();
      clearCpbSetupCase();
      caseState.startedAt = null;
      resetLive();
      setValue('cs-sao2', CPB_SETUP_SITE_DEFAULTS.sao2);
      setValue('cs-pao2', CPB_SETUP_SITE_DEFAULTS.pao2);
      rbc.volume = rbc.savedVolume ?? CPB_SETUP_SITE_DEFAULTS.rbcUnitVolumeMl;
      rbc.hct = rbc.savedHct ?? CPB_SETUP_SITE_DEFAULTS.rbcUnitHctPercent;
      setValue('cs-rbc-vol', rbc.volume);
      setValue('cs-rbc-hct', rbc.hct);
      Object.assign(cannula, createCpbSetupCannulaState());
      ['cs-hep-given', 'cs-hep-additional', 'cs-prot-custom-ref'].forEach(id => setValue(id, ''));
      hepDoseFollowsDefault = true;
      hepGivenFollowsPlan = true;
      cannUi.openLists = {};
      openStep('patient', true);
      render();
    });
  }

  // Institution defaults box: saves this page's protocol values (never patient values) for next time.
  function refreshSavedDefaults() {
    saved = readInstitutionDefaults().values;
    rbc.savedVolume = saved.rbcUnitVolumeMl ?? null;
    rbc.savedHct = saved.rbcUnitHctPercent ?? null;
    showDefaultsChip();
  }
  const cpbDefaultsConfig = {
    containerId: 'cs-institution-defaults',
    keys: CPB_SETUP_DEFAULT_KEYS,
    note: 'Prime volume and heparin dose are saved from adult cases only; EBV coefficient and circuit prime heparin only when entered.',
    readCurrentValues: () => {
      const result = { values: {}, invalidLabels: [] };
      const patientType = el('cs-pttype')?.value || 'adult_m';
      // The saved prime starts adult cases, so a pediatric prime never overwrites it.
      if (!isPediatricType(patientType)) collectInstitutionDefaultInput(result, 'primeVolumeMl', el('cs-prime')?.value);
      // RBC unit values are saved together, and only when both are valid (as the RBC Save button does).
      if (rbc.volume > 0 && rbc.hct > 0) {
        collectInstitutionDefaultInput(result, 'rbcUnitVolumeMl', rbc.volume);
        collectInstitutionDefaultInput(result, 'rbcUnitHctPercent', rbc.hct);
      }
      const ebvKey = EBV_COEF_DEFAULT_KEYS[patientType];
      if (ebvKey) collectInstitutionDefaultInput(result, ebvKey, el('cs-ebv-coef')?.value);
      collectInstitutionDefaultInput(result, 'targetDo2i', el('cs-target-do2i')?.value);
      collectInstitutionDefaultInput(result, 'gdpBsaMethod', el('cs-bsa-method')?.value);
      // Children start at 400 U/kg, so a pediatric case never overwrites the adult heparin dose.
      if (!isPediatricType(patientType)) collectInstitutionDefaultInput(result, 'heparinDoseUnitsPerKg', el('cs-hep-dose')?.value);
      collectInstitutionDefaultInput(result, 'protamineRatio', el('cs-prot-ratio')?.value);
      collectInstitutionDefaultInput(result, 'protamineBasis', el('cs-prot-basis')?.value);
      // A blank prime heparin field keeps the saved value (it is only offered, as on the Heparin page).
      collectInstitutionDefaultInput(result, 'circuitPrimeHeparinUnits', el('cs-hep-prime')?.value);
      return result;
    },
    applySiteDefaults: () => {
      refreshSavedDefaults();
      applyProtocolDefaults({ keepCaseValues: true });
      hepDoseFollowsDefault = true;
      rbc.volume = CPB_SETUP_SITE_DEFAULTS.rbcUnitVolumeMl;
      rbc.hct = CPB_SETUP_SITE_DEFAULTS.rbcUnitHctPercent;
      setValue('cs-rbc-vol', rbc.volume);
      setValue('cs-rbc-hct', rbc.hct);
      setText('cs-rbc-message', 'Used for RBC in the prime and for blood given during CPB.');
    },
    onSaved: refreshSavedDefaults,
    onChange: () => render()
  };
  renderInstitutionDefaultsBar(cpbDefaultsConfig);

  // Copy summary / Print: plain text of the step summaries (numbers only, no names or identifiers).
  // Text of the page warnings that are showing now (see CPB_SETUP_SUMMARY_WARNING_IDS).
  function visibleSummaryWarnings() {
    return CPB_SETUP_SUMMARY_WARNING_IDS
      .filter(id => { const node = el(id); return node && node.classList && !node.classList.contains('hidden') && !node.classList.contains('cs-hidden'); })
      .map(id => String(el(id)?.textContent ?? '').replace(/\u00a0/g, ' ').trim()).filter(Boolean);
  }
  const summaryText = () => {
    const text = (id) => String(el(id)?.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${clockTime(now.getTime())}`;
    // Warnings shown on the page go into the copy/print too, ahead of the numbers they affect.
    const warnings = visibleSummaryWarnings();
    const lines = [`CPB setup summary · ${stamp}`,
      ...(warnings.length ? ['CHECK BEFORE USE:', ...warnings.map(warning => `  ! ${warning}`)] : []),
      `Patient: ${text('cs-summary-patient')}`,
      `Hct: ${text('cs-summary-hct')}`,
      ...(text('cs-sum-cur-hct') ? [`During CPB: ${text('cs-sum-cur-hct')}`] : []),
      `Flow & DO2: ${text('cs-summary-flow')}${text('cs-sum-live') ? ` (live ${text('cs-sum-live')})` : ''}`,
      `Cannulation: ${text('cs-summary-cannula')}`];
    const cannulaRows = el('cs-sum-cannula')?.querySelectorAll ? Array.from(el('cs-sum-cannula').querySelectorAll('.cs-sum-line')) : [];
    cannulaRows.forEach(row => {
      const parts = Array.from(row.children).map(child => String(child.textContent).replace(/\u00a0/g, ' ').trim());
      lines.push(`  ${parts[0]}: ${row.getAttribute('data-full') || parts[1]}`);
    });
    const ufhGiven = ufhReviewFrom !== null ? 'Pending review' : describeCpbSetupUfhGiven({
      initialGiven: numberValue('cs-hep-given'), additional: numberValue('cs-hep-additional'), prime: numberValue('cs-hep-prime'),
      initialIsPlan: hepGivenFollowsPlan && Boolean(plannedBolus)
    });
    lines.push(`Planned heparin: ${text('cs-summary-heparin')}`, `UFH given: ${ufhGiven}`, `Protamine: ${text('cs-summary-protamine')}`,
      'Reference values (manufacturer curves, published formulas). Check against your institutional protocol.');
    return lines.join('\n');
  };
  const copyButton = el('cs-copy-summary');
  if (copyButton) {
    copyButton.addEventListener('click', () => {
      const value = summaryText();
      const done = (ok) => setText('cs-copy-status', ok ? 'Summary copied.' : 'Copy was blocked by the browser: use Print instead.');
      const fallback = () => {
        try {
          const area = document.createElement('textarea');
          area.value = value;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          const ok = document.execCommand('copy');
          area.remove();
          done(ok);
        } catch (_) { done(false); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(() => done(true), fallback);
      else fallback();
    });
  }
  // Every print (this button, Ctrl/Cmd+P or the browser menu) prints the current case summary.
  const preparePrint = () => {
    const printNode = el('cs-print');
    if (!printNode) return;
    if (printNode.parentNode !== document.body) document.body.appendChild(printNode);
    setText('cs-print', summaryText());
  };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeprint', preparePrint);
  const printButton = el('cs-print-summary');
  if (printButton) {
    printButton.addEventListener('click', () => {
      preparePrint();
      window.print();
    });
  }

  // Mobile: the summary panel starts folded to one line; desktop always shows it.
  const summaryPanel = el('cs-summary');
  // "?" next to Dosing weight shows or hides a short TBW/IBW/ABW/Auto explanation.
  const weightHelpToggle = el('cs-hep-weight-help-toggle');
  if (weightHelpToggle) {
    weightHelpToggle.addEventListener('click', () => {
      const open = weightHelpToggle.getAttribute('aria-expanded') !== 'true';
      weightHelpToggle.setAttribute('aria-expanded', String(open));
      toggleHidden('cs-hep-weight-help', !open);
    });
  }
  const summaryToggle = el('cs-summary-toggle');
  const desktopQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1024px)') : null;
  const syncSummaryToggle = () => {
    if (!summaryPanel || !summaryToggle) return;
    const folded = summaryPanel.getAttribute('data-folded') === 'true';
    summaryToggle.setAttribute('aria-expanded', String(Boolean(desktopQuery && desktopQuery.matches) || !folded));
  };
  if (summaryToggle && summaryPanel) {
    summaryToggle.addEventListener('click', () => {
      if (desktopQuery && desktopQuery.matches) return;
      summaryPanel.setAttribute('data-folded', String(summaryPanel.getAttribute('data-folded') !== 'true'));
      syncSummaryToggle();
    });
    if (desktopQuery && desktopQuery.addEventListener) desktopQuery.addEventListener('change', syncSummaryToggle);
    syncSummaryToggle();
  }

  render();
  if (storedCase) setText('cs-case-status', `Restored the case kept on this device (started ${clockTime(storedCase.startedAt)}) · New case clears it.`);
}

function route() {
  const path = getActivePath();
  // About, Privacy, Terms and Contact are standalone documents. Legacy entry points that still
  // reach the home document (e.g. /#privacy) load the real page instead of an empty view.
  const standaloneInformationalViews = { '/info': 'view-info', '/privacy': 'view-privacy', '/terms': 'view-terms', '/contact': 'view-contact' };
  // /faq is served the About document offline by the service worker; move to its real URL.
  const informationalAliases = { '/faq': '/info' };
  if (informationalAliases[path]) {
    window.location.replace(`${informationalAliases[path]}/`);
    return;
  }
  if (standaloneInformationalViews[path] && !el(standaloneInformationalViews[path])) {
    window.location.replace(`${path}/`);
    return;
  }
  // First-paint Home visibility must not override the router after startup.
  document.documentElement.classList.remove('initial-home-route');
  const sections = ['view-home', 'view-bsa', 'view-phn-echo', 'view-do2i', 'view-hct', 'view-lbm', 'view-priming-volume', 'view-heparin', 'view-timecalc', 'view-unit-converter', 'view-quick-reference', 'view-info', 'view-privacy', 'view-terms', 'view-contact'];
  sections.forEach(sid => {
    const section = el(sid);
    if (section) section.classList.add('hidden');
  });

  let key = 'home';
  const showSection = (id) => {
    const section = el(id);
    if (section) section.classList.remove('hidden');
  };

  if (path.includes('phn-echo') || path.includes('z-score')) { showSection('view-phn-echo'); key = 'phn-echo'; }
  else if (path.includes('bsa')) { showSection('view-bsa'); key = 'bsa'; }
  else if (path.includes('do2i') || path.includes('gdp')) { showSection('view-do2i'); key = 'do2i'; }
  else if (path.includes('predicted-hct')) { showSection('view-hct'); key = 'predicted-hct'; }
  else if (path.includes('lbm')) { showSection('view-lbm'); key = 'lbm'; }
  else if (path.includes('priming-volume')) { showSection('view-priming-volume'); key = 'priming-volume'; }
  else if (path.includes('heparin')) { showSection('view-heparin'); key = 'heparin'; }
  else if (path.includes('timecalc')) { showSection('view-timecalc'); key = 'timecalc'; }
  else if (path.includes('unit-converter')) { showSection('view-unit-converter'); key = 'unit-converter'; }
  else if (path.includes('cannula-pressure-drop')) { key = 'cannula-pressure-drop'; }
  else if (path.includes('circuit-pressure')) { key = 'circuit-pressure'; }
  else if (path.includes('oxygen-extraction-ratio')) { key = 'o2er'; }
  else if (path.includes('cpb-setup')) { key = 'cpb-setup'; }
  else if (path.includes('quick-reference')) { showSection('view-quick-reference'); key = 'quick-reference'; }
  else if (path.includes('research')) { key = 'research'; }
  else if (path.includes('info')) { showSection('view-info'); key = 'info'; }
  else if (path.includes('privacy')) { showSection('view-privacy'); key = 'privacy'; }
  else if (path.includes('terms')) { showSection('view-terms'); key = 'terms'; }
  else if (path.includes('contact')) { showSection('view-contact'); key = 'contact'; }
  else { showSection('view-home'); key = 'home'; }
  document.body.classList.toggle('pt-home-active', key === 'home');
  // The Home document ships one static <h1> (the visible hero). Its shared route heading is a <p>,
  // hidden on Home; when a legacy route shows another view in this document, expose it as the h1.
  const routeHeading = el('page-heading');
  if (routeHeading && routeHeading.tagName === 'P') {
    if (key === 'home') {
      routeHeading.removeAttribute('role');
      routeHeading.removeAttribute('aria-level');
    } else {
      routeHeading.setAttribute('role', 'heading');
      routeHeading.setAttribute('aria-level', '1');
    }
  }

  // A session that started on an informational route populates Home on first visit.
  if (key === 'home') renderInitialHomeDiscovery(true);

  const navMap = {
    'home': ['nav-home', 'side-home', 'mob-home'],
    'o2er': ['nav-o2er', 'side-o2er', 'mob-o2er'],
    'do2i': ['nav-do2i', 'side-do2i', 'mob-do2i'],
    'predicted-hct': ['nav-hct', 'side-hct', 'mob-hct'],
    'bsa': ['nav-bsa', 'side-bsa', 'mob-bsa'],
    'phn-echo': ['nav-phn-echo', 'side-phn-echo', 'mob-phn-echo'],
    'lbm': ['nav-lbm', 'side-lbm', 'mob-lbm'],
    'heparin': ['nav-heparin', 'side-heparin', 'mob-heparin'],
    'priming-volume': ['nav-priming', 'side-priming', 'mob-priming'],
    'timecalc': ['nav-time', 'side-time', 'mob-time'],
    'unit-converter': ['nav-unit-converter', 'side-unit-converter', 'mob-unit-converter'],
    'quick-reference': ['nav-quick-reference', 'side-quick-reference', 'mob-quick-reference'],
    'cannula-pressure-drop': ['nav-cannula-pressure-drop', 'side-cannula-pressure-drop', 'mob-cannula-pressure-drop'],
    'circuit-pressure': ['nav-circuit-pressure', 'side-circuit-pressure', 'mob-circuit-pressure'],
    'cpb-setup': ['nav-cpb-setup', 'side-cpb-setup', 'mob-cpb-setup'],
    'info': ['nav-info', 'side-info', 'mob-info']
  };

  const hasHomeView = Boolean(document.getElementById('view-home'));
  if (hasHomeView) {
    document.querySelectorAll('.nav-link, .sidebar-link').forEach(l => {
      l.classList.remove('bg-primary-800', 'text-accent-400', 'bg-slate-100', 'text-primary-900', 'text-accent-600', 'border', 'border-slate-200', 'border-primary-900', 'dark:border-primary-700', 'bg-primary-700', 'dark:bg-primary-800', 'dark:text-accent-400');
      l.removeAttribute('aria-current');
    });
    document.querySelectorAll('[id^="mob-"]').forEach(l => {
      l.classList.remove('text-accent-600', 'dark:text-accent-400');
      l.classList.add('text-slate-400', 'dark:text-slate-500');
      l.removeAttribute('aria-current');
    });

    updateMetaForRoute(path || '/');

    let sideEl = null;
    if (key && navMap[key]) {
      const navEl = el(navMap[key][0]);
      if (navEl) {
        navEl.classList.add('bg-slate-100', 'text-primary-900', 'border', 'border-slate-200', 'dark:bg-primary-800', 'dark:text-accent-400', 'dark:border-primary-700');
        navEl.setAttribute('aria-current', 'page');
      }

      sideEl = el(navMap[key][1]);
      if (sideEl) {
        sideEl.classList.add('bg-slate-100', 'text-accent-600', 'dark:bg-primary-800', 'dark:text-accent-400');
        sideEl.setAttribute('aria-current', 'page');
      }

      const mobEl = el(navMap[key][2]);
      if (mobEl) {
        mobEl.classList.remove('text-slate-400', 'dark:text-slate-500');
        mobEl.classList.add('text-accent-600', 'dark:text-accent-400');
        mobEl.setAttribute('aria-current', 'page');
      }
    }
  }

  // Informational routes remain paint-hidden until their correct view is active.
  document.documentElement.classList.remove('root-route-pending');

  const topResetRoutes = new Set(['timecalc', 'unit-converter', 'quick-reference', 'info']);
  if (getResearchFragmentTarget()) {
    resetScrollToTop();
  } else if (topResetRoutes.has(key) && !shouldPreserveQuickReferenceHashScroll()) {
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });
  }

  if (key === 'heparin') {
    initHeparinManagement();
  }
  if (key === 'quick-reference') {
    initQuickReference();
  }
}

// -----------------------------
// Event Wiring
// -----------------------------
function getResearchFragmentTarget() {
  const pathname = window.location.pathname || '/';
  let id;
  try {
    id = decodeURIComponent((window.location.hash || '').slice(1));
  } catch (_) {
    return null;
  }
  const isResearchPage = /^\/research(?:\/\d{4}-\d{2}-\d{2})?\/?$/.test(pathname);
  const isResearchTarget = /^(?:pmid-\d+|doi-10\.\d{4,9}-[a-z0-9][a-z0-9._-]*|week-\d{4}-\d{2}-\d{2})$/.test(id);
  const isEditorialTarget = /^\/info\/?$/.test(pathname) && id === 'editorial-methodology';
  return ((isResearchPage && isResearchTarget) || isEditorialTarget) ? el(id) : null;
}

function resetScrollToTop() {
  const researchTarget = getResearchFragmentTarget();
  if (researchTarget) {
    // About's target is initially hidden until route() reveals the informational view.
    requestAnimationFrame(() => researchTarget.scrollIntoView({ block: 'start', behavior: 'instant' }));
    return;
  }
  if (shouldPreserveQuickReferenceHashScroll()) return;
  if (getCircuitPressureReferenceTarget()) return;
  if (['#all-calculators-heading', '#featured-tools-heading'].includes(window.location.hash) && isHomeCalculatorDirectoryContext()) return;

  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  setTimeout(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, 20);
}

if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual';
}

window.addEventListener('load', resetScrollToTop);
window.addEventListener('pageshow', resetScrollToTop);
window.addEventListener('popstate', () => {
  route();
  if (typeof window.trackAnalyticsPageView === 'function') {
    window.trackAnalyticsPageView();
  }
  resetScrollToTop();
});

// -----------------------------
// Calculator result readiness (shared with analytics)
// -----------------------------
const FEEDBACK_CALCULATOR_ROUTES = {
  '/bsa/': 'bsa',
  '/gdp/': 'gdp',
  '/heparin/': 'heparin',
  '/predicted-hct/': 'predicted_hct',
  '/lbm/': 'lbm',
  '/timecalc/': 'timecalc',
  '/z-score/': 'z_score',
  '/cannula-pressure-drop/': 'cannula_pressure_drop',
  '/priming-volume/': 'priming_volume',
  '/unit-converter/': 'unit_converter'
};
const FEEDBACK_RESULT_CONTEXTS = {
  '/bsa/': { insertAfter: '[data-feedback-result-anchor="bsa-primary"]', readinessTarget: '#bsa-result-display' },
  '/gdp/': { insertAfter: '[data-feedback-result-anchor="gdp-primary"]', readinessTarget: '#current-do2i' },
  '/heparin/': { insertAfter: '#hep2-results', readinessTarget: '#hep2-results' },
  '/priming-volume/': { insertAfter: '[data-feedback-result-anchor="priming-primary"]', readinessTarget: '#priming-builder-total', isReady: () => isPositiveNumericResult(el('priming-builder-total')) },
  '/cannula-pressure-drop/': { resolve: resolvePressureDropFeedbackContext },
  '/timecalc/': { resolve: resolveTimeFeedbackContext },
  '/lbm/': { insertAfter: '[data-feedback-result-anchor="lbm-primary"]', readinessTarget: '#lbm_result', isReady: isLbmFeedbackReady },
  '/predicted-hct/': { resolve: resolveHctFeedbackContext },
  '/unit-converter/': { resolve: resolveUnitConverterFeedbackContext },
  '/z-score/': { insertAfter: '[data-feedback-result-anchor="z-score-primary"]', readinessTarget: '#phn-expected-zero', isReady: isZScoreFeedbackReady }
};
function normalizeFeedbackPath(pathname) {
  const path = pathname || '/';
  return path.length > 1 && !path.endsWith('/') ? `${path}/` : path;
}

function isElementVisible(node) {
  if (!node || node.hidden || node.classList.contains('hidden') || node.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle ? window.getComputedStyle(node) : null;
  return !style || (style.display !== 'none' && style.visibility !== 'hidden');
}

function getNodeText(node) {
  return (node?.innerText || node?.textContent || '').replace(/\s+/g, ' ').trim();
}

function parseFirstFeedbackNumber(node) {
  const text = getNodeText(node);
  if (!text || text === '—' || /NaN|Infinity|validation error|enter .* to|select .* to|out of range|not calculated/i.test(text)) return null;
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function isNumericResultReady(node, options = {}) {
  if (!isElementVisible(node)) return false;
  const value = parseFirstFeedbackNumber(node);
  if (value === null) return false;
  if (options.positive) return value > 0;
  if (options.nonZero) return value !== 0;
  return true;
}

function isPositiveNumericResult(node) {
  return isNumericResultReady(node, { positive: true });
}

function isFeedbackResultReady(node) {
  if (!isElementVisible(node)) return false;
  const text = getNodeText(node);
  if (!text || text === '—' || /^[-—0.% mlkg/]*$/i.test(text)) return false;
  if (/NaN|Infinity|validation error|enter .* to|select .* to|weight required/i.test(text)) return false;
  return /\d/.test(text);
}

function isTimeFeedbackReady(context) {
  const summary = context.readinessTarget || el('time-summary-preview');
  if (!isElementVisible(summary)) return false;
  const text = (summary.value || getNodeText(summary)).trim();
  if (!text || /no complete timed events yet|add event|start.*stop/i.test(text)) return false;
  return /\d{1,2}:\d{2}|\d+\s*min/i.test(text);
}

function resolveTimeFeedbackContext() {
  const isTransplantMode = timeLiveMode === 'transplant';
  const readinessTarget = el(isTransplantMode ? 'transplant-summary-preview' : 'time-summary-preview');
  // The shared anchor remains available when the active timer mode changes.
  const insertAfter = el('time-feedback-anchor');
  return { insertAfter, readinessTarget, isReady: isTimeFeedbackReady };
}

function resolvePressureDropFeedbackContext() {
  const page = el('cannula-pressure-drop-page');
  const activeView = page?.dataset.pressureDropView;
  const viewId = activeView === 'target' ? 'pressure-drop-target-view' : 'pressure-drop-single-view';
  const resultId = activeView === 'target' ? 'pressure-drop-target-results' : 'pressure-drop-results';
  const insertAfter = el(viewId);
  const readinessTarget = el(resultId);
  // Resolve readiness from the active workflow, outside rerendered results.
  return { insertAfter, readinessTarget, isReady: () =>
    isElementVisible(insertAfter) && isElementVisible(readinessTarget) &&
    isPressureDropAnalyticsReady(activeView, el('pressure-drop-single-view'), el('pressure-drop-target-view')) };
}

function isLbmFeedbackReady() {
  const height = Number(el('lbm_h_cm')?.value || 0);
  const weight = Number(el('lbm_w_kg')?.value || 0);
  if (!Number.isFinite(height) || !Number.isFinite(weight) || height <= 0 || weight <= 0) return false;
  return isNumericResultReady(el('lbm_result'), { positive: true });
}

function resolveHctFeedbackContext() {
  const mode = el('hct_mode')?.value === 'onpump' ? 'onpump' : 'pre';
  const context = mode === 'onpump'
    ? { insertAfter: el('onpump-extra-results'), readinessTarget: el('pred_hct_result') }
    : { insertAfter: el('hct-primary-results'), readinessTarget: el('pred_hct') };
  context.isReady = () => isElementVisible(context.insertAfter) && isNumericResultReady(context.readinessTarget, { positive: true });
  return context;
}

function resolveUnitConverterFeedbackContext() {
  const activeTab = Array.from(document.querySelectorAll('[data-unit-tab]')).find((button) => button.classList.contains('bg-accent-500/15'))?.dataset.unitTab || 'flow';
  if (activeTab === 'pressure') {
    const panel = el('unit-panel-pressure');
    return { insertAfter: panel, readinessTarget: el('unit-pressure-mmhg-value'), isReady: (context) => isElementVisible(panel) && isNumericResultReady(context.readinessTarget) };
  }
  if (activeTab === 'cannula') {
    const panel = el('unit-panel-cannula');
    const target = isNumericResultReady(el('cannula-output-mm'), { positive: true }) ? el('cannula-output-mm') : el('tubing-output-mm');
    return { insertAfter: panel, readinessTarget: target, isReady: () => isElementVisible(panel) && (isNumericResultReady(el('cannula-output-mm'), { positive: true }) || isNumericResultReady(el('tubing-output-mm'), { positive: true })) };
  }
  if (activeTab === 'patient') {
    // Weight, height and hemoglobin convert independently, so any one of them is a finished result.
    const panel = el('unit-panel-patient');
    const outputIds = ['unit-patient-weight-kg', 'unit-patient-height-cm', 'unit-patient-hb-gdl'];
    const readyOutput = () => outputIds.map(el).find(node => isNumericResultReady(node, { positive: true })) || el(outputIds[0]);
    return { insertAfter: panel, readinessTarget: readyOutput(), isReady: () => isElementVisible(panel) && Boolean(readyOutput() && isNumericResultReady(readyOutput(), { positive: true })) };
  }
  const panel = el('unit-panel-flow');
  return { insertAfter: panel, readinessTarget: el('unit-flow-mlmin'), isReady: (context) => isElementVisible(panel) && isNumericResultReady(context.readinessTarget, { positive: true }) };
}

function isZScoreFeedbackReady() {
  if (!isElementVisible(el('phn-expected-zero'))) return false;
  if (isElementVisible(el('phn-model-bsa-warning'))) return false;
  return isNumericResultReady(el('phn-expected-zero'), { positive: true }) || /Calculated Z-score:\s*-?\d+(?:\.\d+)?/i.test(getNodeText(el('phn-measured-z')));
}

function resolveFeedbackResultContext(pagePath) {
  const definition = FEEDBACK_RESULT_CONTEXTS[pagePath];
  if (!definition) return null;
  const context = definition.resolve ? definition.resolve() : {
    insertAfter: document.querySelector(definition.insertAfter),
    readinessTarget: document.querySelector(definition.readinessTarget),
    isReady: definition.isReady
  };
  if (!context) return null;
  const readyCheck = context.isReady || (() => isFeedbackResultReady(context.readinessTarget));
  return { insertAfter: context.insertAfter, readinessTarget: context.readinessTarget, isReady: () => readyCheck(context) };
}

function isCalculatorAnalyticsVisible(node) {
  // A displayed child of a hidden result panel is still a stale result.
  for (let current = node; current; current = current.parentElement) {
    if (!isElementVisible(current)) return false;
  }
  return Boolean(node);
}

function isPrimingAnalyticsReady() {
  const segment = getCurrentPrimingTubingSegment();
  const segmentReady = segment.ready && Number.isFinite(segment.volumeMl) && segment.volumeMl > 0 &&
    isCalculatorAnalyticsVisible(el('priming-volume'));
  // Either the displayed single-segment calculation OR the assembled total is
  // a valid result. No values leave this local readiness check.
  return segmentReady || (isCalculatorAnalyticsVisible(el('priming-builder-total')) &&
    isPositiveNumericResult(el('priming-builder-total')));
}

function isTimeAnalyticsReady() {
  // Summary text can contain a timer setting or a free-text label with digits.
  // Only a complete interval qualifies; a running Live timer is incomplete.
  return getOrderedTimeRows().some(row =>
    !timeLiveTimers[row.id]?.running &&
    parseTimeToMinutes(el(`time-start-${row.id}`)?.value || '') !== null &&
    parseTimeToMinutes(el(`time-end-${row.id}`)?.value || '') !== null &&
    isCalculatorAnalyticsVisible(el(`time-result-${row.id}`))
  );
}

function resolveCalculatorAnalyticsResultContext(pagePath) {
  if (pagePath === '/priming-volume/') return { isReady: isPrimingAnalyticsReady };
  if (pagePath === '/timecalc/' && timeLiveMode !== 'transplant') return { isReady: isTimeAnalyticsReady };
  if (pagePath === '/cannula-pressure-drop/') {
    const page = el('cannula-pressure-drop-page');
    return { isReady: () => isCalculatorAnalyticsVisible(page) && isPressureDropAnalyticsReady(
      page?.dataset.pressureDropView,
      el('pressure-drop-single-view'),
      el('pressure-drop-target-view')
    ) };
  }
  if (pagePath === '/timecalc/' && timeLiveMode === 'transplant') {
    return { isReady: () => isCalculatorAnalyticsVisible(el('transplant-summary-preview')) &&
      hasCompletedTransplantInterval(transplantState, transplantState.activeType) };
  }
  const context = resolveFeedbackResultContext(pagePath);
  return context ? { isReady: () => isCalculatorAnalyticsVisible(context.readinessTarget) && context.isReady() } : null;
}

function getCalculatorAnalyticsMode(pagePath) {
  if (pagePath === '/predicted-hct/') return el('hct_mode')?.value === 'onpump' ? 'onpump' : 'pre';
  if (pagePath === '/unit-converter/') {
    return Array.from(document.querySelectorAll('[data-unit-tab]')).find((button) => button.classList.contains('bg-accent-500/15'))?.dataset.unitTab || 'flow';
  }
  if (pagePath === '/timecalc/') return ['record', 'live', 'transplant'].includes(timeLiveMode) ? timeLiveMode : 'record';
  return undefined;
}

function initCalculatorAnalytics() {
  const pagePath = normalizeFeedbackPath(window.location.pathname);
  const calculatorSlug = FEEDBACK_CALCULATOR_ROUTES[pagePath];
  const analytics = window.perfusionCalculatorAnalytics;
  if (!calculatorSlug || !analytics) return;

  const calculatorRootIds = {
    bsa: 'view-bsa', gdp: 'view-do2i', heparin: 'view-heparin', predicted_hct: 'view-hct',
    priming_volume: 'view-priming-volume', z_score: 'view-phn-echo',
    cannula_pressure_drop: 'cannula-pressure-drop-page', lbm: 'view-lbm',
    unit_converter: 'view-unit-converter', timecalc: 'view-timecalc'
  };
  const calculatorRoot = el(calculatorRootIds[calculatorSlug]);
  const excludedButtonPattern = /(?:reset|clear|new-case|case-start-new|copy)/i;
  const resultCopyButtonIds = new Set(['time-summary-copy', 'transplant-summary-copy']);
  const calculationButtonSelector = [
    '.time-start-now', '.time-end-now', '.time-live-start', '.time-live-stop',
    '[data-transplant-now]', '#priming-add-tubing-item', '#priming-add-oxygenator-item',
    '#phn-calc-bsa-btn', '#phn-use-bsa-btn', '#onpump_use_pre_hct', '[data-tubing-inch]',
    '[data-hep-dose]', '[data-hep-bsa-method]', '#bsa-unit-metric', '#bsa-unit-imperial',
    '#target-260', '#target-280', '#target-300', '#target-360'
  ].join(',');

  function isCalculationInteraction(event) {
    const target = event.target;
    if (!(target instanceof Element) || !calculatorRoot?.contains(target) ||
        !isCalculatorAnalyticsVisible(target) || target.closest('[data-feedback-step], .feedback-card')) return false;
    if (event.type === 'input' || event.type === 'change') {
      return target.matches('input, select') && !target.matches(
        '[type="checkbox"], [type="radio"], [type="search"], [readonly], #priming-segment-name, [id^="time-label-"]'
      );
    }
    if (event.type !== 'click') return false;
    if (resultCopyButtonIds.has(target.closest('button')?.id)) return false;
    const button = target.closest('button');
    if (!button || excludedButtonPattern.test(button.id || '')) return false;
    return Boolean(button.matches(calculationButtonSelector));
  }

  function checkCompletion() {
    try {
      const context = resolveCalculatorAnalyticsResultContext(pagePath);
      if (context?.isReady()) analytics.complete(calculatorSlug, getCalculatorAnalyticsMode(pagePath));
    } catch (_) { /* Analytics must not interrupt clinical functionality. */ }
  }

  ['input', 'change', 'click'].forEach((eventName) => {
    document.addEventListener(eventName, (event) => {
      if (!event.isTrusted) return;
      if (!isCalculationInteraction(event)) return;
      try {
        analytics.start(calculatorSlug, getCalculatorAnalyticsMode(pagePath), true);
        setTimeout(checkCompletion, 0);
      } catch (_) { /* Analytics failures are non-clinical. */ }
    });
  });
}

// Mobile Heparin section links move focus/scroll only. Intercept native hashes
// so these structural interactions do not change URL-based analytics eligibility.
function initHeparinSectionNavigation() {
  const navigation = el('heparin-section-nav');
  if (!navigation || navigation.dataset.sectionNavigationInitialized === 'true') return;
  navigation.dataset.sectionNavigationInitialized = 'true';
  const allowedTargets = new Set(['#hep2-pre-title', '#hep2-during-title', '#hep2-post-title']);

  navigation.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[data-heparin-section-link]');
    if (!link || !navigation.contains(link)) return;
    const targetId = link.getAttribute('href');
    if (!allowedTargets.has(targetId)) return;
    const target = el(targetId.slice(1));
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: 'start' });
  });
}

// Mobile layout helpers only: no clinical inputs are stored or transmitted.
function refreshMobileSelectionSummary(select) {
  const summary = el(`${select.id}-selection-summary`);
  if (!summary) return;
  const option = select.options[select.selectedIndex];
  const label = option?.textContent.trim() || '';
  summary.textContent = label;
  summary.hidden = !select.value || label.length < 24;
}

function initMobileCalculatorLayout() {
  document.querySelectorAll('select[data-selection-summary]').forEach(select => {
    const summary = document.createElement('p');
    summary.id = `${select.id}-selection-summary`;
    summary.className = 'selection-summary';
    const descriptions = (select.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
    select.setAttribute('aria-describedby', [...descriptions, summary.id].join(' '));
    select.insertAdjacentElement('afterend', summary);
    const update = () => refreshMobileSelectionSummary(select);
    select.addEventListener('change', update);
    update();
  });
  document.querySelectorAll('main .overflow-x-auto').forEach(region => {
    if (!region.querySelector('table')) return;
    const hint = document.createElement('p');
    hint.className = 'table-scroll-hint';
    hint.textContent = 'Swipe or scroll horizontally to see all columns.';
    region.insertAdjacentElement('beforebegin', hint);
    region.setAttribute('tabindex', '0');
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', 'Scrollable reference table');
    const update = () => { hint.hidden = region.clientWidth === 0 || region.scrollWidth <= region.clientWidth + 1; };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(region);
    update();
  });
}

const BACK_TO_TOP_SCROLL_THRESHOLD_PX = 240;
const MOBILE_BACK_TO_TOP_MEDIA_QUERY = '(max-width: 768px)';

function isMobileViewport() {
  return window.matchMedia ? window.matchMedia(MOBILE_BACK_TO_TOP_MEDIA_QUERY).matches : window.innerWidth <= 768;
}

function isCardioplegiaShortcutVisible() {
  const shortcutEl = document.getElementById('cardioplegia-shortcut');
  if (!shortcutEl || shortcutEl.classList.contains('hidden') || shortcutEl.hidden || shortcutEl.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle ? window.getComputedStyle(shortcutEl) : null;
  return !style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0');
}

function isMobileTimeCalculatorShortcutBlockingBackToTop() {
  const path = window.normalizeRoute ? window.normalizeRoute(window.location.pathname || '/') : (window.location.pathname || '/');
  return isMobileViewport() && path.includes('timecalc') && isCardioplegiaShortcutVisible();
}

function setBackToTopVisible(button, shouldShow) {
  button.classList.toggle('opacity-0', !shouldShow);
  button.classList.toggle('pointer-events-none', !shouldShow);
  button.classList.toggle('translate-y-2', !shouldShow);
  button.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');
  if (shouldShow) button.removeAttribute('tabindex');
  else button.setAttribute('tabindex', '-1');
}

function removeNestedBackToTopButtons() {
  document.querySelectorAll('[data-mobile-calculator-nav] #back-to-top, [data-mobile-calculator-nav] .back-to-top-button')
    .forEach(button => button.remove());
}

function updateBackToTopVisibility() {
  const button = el('back-to-top');
  if (!button) return;
  const hasScrolledPastThreshold = (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0) > BACK_TO_TOP_SCROLL_THRESHOLD_PX;
  setBackToTopVisible(button, hasScrolledPastThreshold && !isMobileTimeCalculatorShortcutBlockingBackToTop());
}

function initBackToTopButton() {
  const button = el('back-to-top');
  if (!button || button.dataset.backToTopInitialized === 'true') return;
  button.dataset.backToTopInitialized = 'true';

  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    updateBackToTopVisibility();
  });
  window.addEventListener('scroll', updateBackToTopVisibility, { passive: true });
  window.addEventListener('resize', updateBackToTopVisibility);
  const mobileQuery = window.matchMedia ? window.matchMedia(MOBILE_BACK_TO_TOP_MEDIA_QUERY) : null;
  if (mobileQuery) {
    if (mobileQuery.addEventListener) mobileQuery.addEventListener('change', updateBackToTopVisibility);
    else if (mobileQuery.addListener) mobileQuery.addListener(updateBackToTopVisibility);
  }
  updateBackToTopVisibility();
}

window.addEventListener('DOMContentLoaded', () => {
  removeLegacyBsaPatientPayload();
  // Scrolling the page over a focused number field must not change its value. Dropping focus keeps
  // the typed number and lets the page scroll as usual.
  document.addEventListener?.('wheel', (event) => {
    const target = event.target;
    if (target && target.type === 'number' && target === document.activeElement) target.blur();
  }, { passive: true });
  document.documentElement.style.scrollPaddingTop = '0px';
  resetScrollToTop();
  setTimeout(resetScrollToTop, 10);
  initStandaloneTopNav();
  initMobileCalculatorNav();
  removeNestedBackToTopButtons();
  initBackToTopButton();
  initCalculatorDiscovery();
  const primaryTopNav = el('nav-home') ? el('nav-home').closest('nav') : null;
  if (primaryTopNav && !primaryTopNav.classList.contains('pt-primary-nav')) {
    primaryTopNav.classList.add('overflow-x-auto', 'whitespace-nowrap', 'max-w-[68%]', 'pr-1');
    attachTopNavOverflowArrow(primaryTopNav, 'top-nav-main-next');
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (link.classList.contains('sidebar-link') || href.startsWith('/')) {
      setTimeout(resetScrollToTop, 50);
    }
  });

  const hasElement = (id) => !!el(id);
  const hasGdpCalculator = hasGdpCalculatorDom();
  const hasStandaloneBsaCalculator = hasRequiredElements(['view-bsa', 'bsa_height', 'bsa_weight', 'bsa-method-standalone', 'bsa-result']);
  const hasPhnEchoCalculator = hasRequiredElements(['view-phn-echo', 'phn-bsa-input', 'phn-model-select', 'phn-structure-select']);
  const hasHctCalculator = hasRequiredElements(['view-hct', 'hct_mode', 'pttype', 'wt_hct', 'pre_hct', 'prime']);
  const hasLbmCalculator = hasRequiredElements(['view-lbm', 'lbm_h_cm', 'lbm_w_kg', 'lbm_sex', 'lbm_formula']);
  const hasPrimingCalculator = hasRequiredElements(['view-priming-volume', 'priming-id', 'priming-length', 'priming-volume']);
  const hasUnitConverter = hasRequiredElements(['view-unit-converter', 'unit-flow-lmin', 'unit-flow-mlmin', 'unit-pressure-value']);
  const hasHeparinCalculator = hasRequiredElements(['view-heparin', 'hep2-height', 'hep2-weight', 'hep2-sex']);
  const hasTimeCalculator = hasRequiredElements(['view-timecalc', 'time-mode-record', 'time-mode-live', 'time-rows']);
  const hasCannulaPressureDropPage = hasElement('cannula-pressure-drop-page');

  document.querySelectorAll('a[data-route]').forEach(link => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!href || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      if (href.startsWith('/')) {
                const standaloneRoutes = new Set([
          '/bsa/',
          '/gdp/',
          '/oxygen-extraction-ratio/',
          '/oxygen-extraction-ratio',
          '/heparin/',
          '/predicted-hct/',
          '/lbm/',
          '/timecalc/',
          '/z-score/',
          '/quick-reference/',
          '/cannula-pressure-drop/',
          '/circuit-pressure/',
          '/cpb-setup/',
          '/priming-volume/',
          '/unit-converter/',
          '/bsa',
          '/gdp',
          '/heparin',
          '/predicted-hct',
          '/lbm',
          '/timecalc',
          '/z-score',
          '/quick-reference',
          '/cannula-pressure-drop',
          '/circuit-pressure',
          '/cpb-setup',
          '/priming-volume',
          '/unit-converter',
          // About, Privacy, Terms and Contact are standalone static pages.
          '/info/',
          '/privacy/',
          '/terms/',
          '/contact/',
          '/info',
          '/privacy',
          '/terms',
          '/contact'
        ]);
        if (standaloneRoutes.has(href)) {
          return;
        }
        e.preventDefault();
        const shouldResetScrollTop = link.classList.contains('nav-link') || link.id === 'brand-home';
        navigateTo(href, { resetScrollTop: shouldResetScrollTop });
      }
    });
  });

  const now = new Date();
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = now.getFullYear();

  route();
  if (hasCannulaPressureDropPage) initCannulaPressureDropPage();
  if (hasElement('circuit-pressure-page')) initCircuitPressurePage();
  if (hasElement('cpb-setup-page')) initCpbSetupPage();

  if (hasGdpCalculator) {
    // GDP event listeners
    gdpIds.forEach(id => {
      const x = el(id);
      if (x) {
        const updateGdpInput = () => {
          lastChangedId = id;
          if (id === 'bsa') {
            bsaManualOverride = true;
            setText('bsa-hint', el('bsa').value ? 'manual' : 'auto-calc');
          }
          updateGDP();
        };
        x.addEventListener('input', updateGdpInput);
        x.addEventListener('change', updateGdpInput);
      }
    });

    ['target-260', 'target-280', 'target-300', 'target-360'].forEach(id => {
      const btn = el(id);
      if (btn) {
        btn.addEventListener('click', () => {
          targetMode = 'preset';
          targetDO2i = parseInt(btn.dataset.value, 10) || 0;
          updateTargetDisplay();
          updateGDP();
        });
      }
    });

    const targetCustomPill = el('target-custom-pill');
    const targetCustomInput = el('target-custom');
    if (targetCustomPill && targetCustomInput) {
      targetCustomPill.addEventListener('click', () => {
        targetMode = 'custom';
        const v = parseFloat(targetCustomInput.value) || 0;
        targetDO2i = v > 0 ? v : 0;
        updateTargetDisplay();
        updateGDP();
      });
      targetCustomInput.addEventListener('input', () => {
        targetMode = 'custom';
        const v = parseFloat(targetCustomInput.value) || 0;
        targetDO2i = v > 0 ? v : 0;
        updateTargetDisplay();
        updateGDP();
      });
    }

    const tempSlider = el('gdp-temp-slider');
    const tempInput = el('gdp-temp-c');
    const syncGdpTemperature = (value, options = {}) => {
      const temperature = clamp(parseFloat(value) || GDP_DEFAULT_TEMPERATURE_C, 20, 37);
      const displayValue = temperature.toFixed(1);
      if (tempSlider) tempSlider.value = String(temperature);
      if (tempInput && options.commitInput !== false) tempInput.value = displayValue;
      updateGDP();
    };
    if (tempSlider) {
      tempSlider.addEventListener('input', () => syncGdpTemperature(tempSlider.value));
    }
    if (tempInput) {
      tempInput.addEventListener('input', () => syncGdpTemperature(tempInput.value, { commitInput: false }));
      tempInput.addEventListener('change', () => syncGdpTemperature(tempInput.value));
    }
    document.querySelectorAll('[data-gdp-temp-preset]').forEach((button) => {
      button.addEventListener('click', () => syncGdpTemperature(button.dataset.gdpTempPreset));
    });

    const resetBtn = el('do2i-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        lastChangedId = null;
        resetGDP();
      });
    }
  }

  if (hasStandaloneBsaCalculator) {
    // Standalone BSA event listeners
    ['bsa_height', 'bsa_weight'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', updateStandaloneBsa);
    });
    const bsaMethodStandalone = el('bsa-method-standalone');
    if (bsaMethodStandalone) bsaMethodStandalone.addEventListener('change', updateStandaloneBsa);

    const metricBtn = el('bsa-unit-metric');
    if (metricBtn) metricBtn.addEventListener('click', () => setBsaUnit(BSA_UNIT.metric));
    const imperialBtn = el('bsa-unit-imperial');
    if (imperialBtn) imperialBtn.addEventListener('click', () => setBsaUnit(BSA_UNIT.imperial));

    updateBsaUnitUi();
    updateStandaloneBsa();
  }

  if (hasPhnEchoCalculator) {
    // PHN pediatric echo predictor listeners
    updatePhnMeasuredStructureOptions();
    const phnBsaInput = el('phn-bsa-input');
    if (phnBsaInput) phnBsaInput.addEventListener('input', updatePhnEchoPredictor);

    const phnCalcBsaBtn = el('phn-calc-bsa-btn');
    if (phnCalcBsaBtn) phnCalcBsaBtn.addEventListener('click', calculatePhnBsaFromInputs);

    const phnUseBsaBtn = el('phn-use-bsa-btn');
    if (phnUseBsaBtn) phnUseBsaBtn.addEventListener('click', usePhnCalculatedBsa);

    ['phn-height-cm', 'phn-weight-kg'].forEach((id) => {
      const node = el(id);
      if (node) node.addEventListener('input', calculatePhnBsaFromInputs);
    });

    const phnBsaMethod = el('phn-bsa-method');
    if (phnBsaMethod) phnBsaMethod.addEventListener('change', calculatePhnBsaFromInputs);

    ['phn-model-select', 'phn-structure-select', 'phn-target-z', 'phn-measured-mm'].forEach((id) => {
      const node = el(id);
      if (node) node.addEventListener('input', updatePhnModelComparison);
      if (node && node.tagName === 'SELECT') {
        node.addEventListener('change', () => {
          if (id === 'phn-model-select') {
            const measuredInput = el('phn-measured-mm');
            if (measuredInput) measuredInput.value = '';
            phnZScoreState.measuredMm = null;
            populatePhnStructureOptions(phnZScoreState.selectedStructure);
          } else if (id === 'phn-structure-select') {
            const structureSelect = el('phn-structure-select');
            const currentStructure = structureSelect ? structureSelect.value : null;
            if (phnZScoreState.selectedStructure && currentStructure && phnZScoreState.selectedStructure !== currentStructure) {
              const measuredInput = el('phn-measured-mm');
              if (measuredInput) measuredInput.value = '';
              phnZScoreState.measuredMm = null;
            }
          }
          updatePhnModelComparison();
        });
      }
    });

    updatePhnEchoPredictor();
  }

  if (hasHctCalculator) {
    // Predicted Hct event listeners
    ['wt_hct', 'pre_hct', 'prime', 'rbc_units', 'rbc_unit_vol', 'rbc_hct', 'ebv_coef'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', updateHct);
    });
    // A typed EBV coefficient is the user's own value, so stop treating it as an auto-filled institution default.
    const hctCoefInput = el('ebv_coef');
    if (hctCoefInput) hctCoefInput.addEventListener('input', () => { delete hctCoefInput.dataset.institutionDefault; });
    ['hct_mode', 'current_hct', 'onpump_fluids', 'onpump_rbc_units', 'onpump_rbc_unit_vol', 'onpump_rbc_hct', 'onpump_removed', 'onpump_reservoir_level', 'onpump_added_since_cpb', 'onpump_removed_since_cpb', 'target_hct'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', updateHct);
      if (x) x.addEventListener('change', updateHct);
    });
    ['rbc_replace_prime', 'onpump_match_rbc_hf'].forEach(id => {
      const checkbox = el(id);
      if (checkbox) checkbox.addEventListener('change', updateHct);
    });
    const preSection = el('hct-pre-mode');
    if (preSection) {
      const handlePreBaselineSync = (event) => {
        const targetId = event.target?.id;
        if (targetId) syncPreBaselineToOnPump(targetId);
        const modeInput = el('hct_mode');
        if (modeInput && modeInput.value !== 'pre') setHctMode('pre');
        else updateHct();
      };
      preSection.addEventListener('input', handlePreBaselineSync);
      preSection.addEventListener('change', handlePreBaselineSync);
    }
    const onPumpSection = el('hct-onpump-mode');
    if (onPumpSection) {
      const onPumpOverrideIds = new Set(ONPUMP_SYNCED_FIELDS);
      const handleOnPumpInteraction = (event) => {
        const target = event.target;
        if (target && onPumpOverrideIds.has(target.id)) target.dataset.manualOverride = 'true';
        const modeInput = el('hct_mode');
        if (modeInput && modeInput.value !== 'onpump') setHctMode('onpump');
        // Restore only on change, so a field can be emptied and retyped without being refilled mid-edit.
        if (event.type === 'change' && restoreOnPumpSyncIfCleared(target)) updateHct();
      };
      onPumpSection.addEventListener('input', handleOnPumpInteraction);
      onPumpSection.addEventListener('change', handleOnPumpInteraction);
    }
    const usePreHctBtn = el('onpump_use_pre_hct');
    if (usePreHctBtn) {
      usePreHctBtn.addEventListener('click', () => {
        const preValue = usePreHctBtn.dataset.preHct;
        const currentInput = el('current_hct');
        if (!preValue || !currentInput) return;
        syncPreBaselineToOnPump();
        currentInput.value = preValue;
        setHctMode('onpump');
      });
    }
    applyHctInstitutionDefaults();
    renderInstitutionDefaultsBar(getHctInstitutionDefaultsConfig());
    setHctMode(el('hct_mode')?.value || 'pre');
    const pttypeSelect = el('pttype');
    if (pttypeSelect) {
      pttypeSelect.addEventListener('change', () => {
        syncEbvCoefWithInstitutionDefault('pttype', 'ebv_coef');
        syncPreBaselineToOnPump('pttype');
        syncPreBaselineToOnPump('ebv_coef');
        updateHct();
      });
    }
  }

  if (hasLbmCalculator) {
    // LBM event listeners
    ['lbm_h_cm', 'lbm_w_kg', 'lbm_sex', 'lbm_formula', 'lbm_bsa_formula'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', updateLBM);
    });
    ['lbm_sex', 'lbm_formula', 'lbm_bsa_formula'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('change', updateLBM);
    });
  }

  if (hasPrimingCalculator) {
    ['priming-id', 'priming-custom-id', 'priming-length', 'priming-length-unit', 'priming-quantity'].forEach(id => {
      const x = el(id);
      if (x) {
        x.addEventListener('input', updatePrimingVolume);
        x.addEventListener('change', updatePrimingVolume);
        if (id === 'priming-length') {
          x.addEventListener('blur', () => {
            x.dataset.touched = 'true';
            updatePrimingVolume();
          });
        }
      }
    });
    ['priming-oxygenator-volume'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', () => readPrimingNonNegative(x));
    });
    const oxygenatorModel = el('priming-oxygenator-model');
    if (oxygenatorModel) oxygenatorModel.addEventListener('change', handlePrimingOxygenatorModelChange);
    const addTubing = el('priming-add-tubing-item');
    if (addTubing) addTubing.addEventListener('click', addCurrentPrimingTubingItem);
    const addOxygenator = el('priming-add-oxygenator-item');
    if (addOxygenator) addOxygenator.addEventListener('click', addPrimingOxygenatorItem);
    const clearBuilder = el('priming-clear-builder');
    if (clearBuilder) clearBuilder.addEventListener('click', clearPrimingBuilderItems);
  }

  if (hasUnitConverter) {
    ['unit-flow-lmin', 'unit-flow-weight'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('input', updateUnitConverterFlow);
    });

    ['unit-patient-weight', 'unit-patient-weight-from', 'unit-patient-height', 'unit-patient-height-from',
      'unit-patient-hb', 'unit-patient-hb-from'].forEach(id => {
      const x = el(id);
      if (!x) return;
      x.addEventListener(id.endsWith('-from') ? 'change' : 'input', updateUnitConverterPatient);
    });

    ['unit-pressure-value', 'unit-pressure-from'].forEach(id => {
      const x = el(id);
      if (!x) return;
      const eventName = id === 'unit-pressure-from' ? 'change' : 'input';
      x.addEventListener(eventName, updateUnitConverterPressure);
    });
    ['cannula-size-type', 'cannula-gauge-value'].forEach(id => {
      const x = el(id);
      if (x) x.addEventListener('change', () => {
        if (id === 'cannula-size-type') updateCannulaInputMode();
        updateCannulaConverter();
    renderAvailableCurveDatasets();
    syncPressureDropSelectors('manufacturer');
    updatePressureDropReference();
      });
    });
    const cannulaFrMmInput = el('cannula-fr-mm-value');
    if (cannulaFrMmInput) cannulaFrMmInput.addEventListener('input', updateCannulaConverter);
    document.querySelectorAll('[data-tubing-inch]').forEach((button) => {
      button.addEventListener('click', () => {
        const inchValue = Number(button.dataset.tubingInch);
        updateTubingPresetConverter(inchValue, button);
      });
    });

    ['pressure-drop-manufacturer', 'pressure-drop-product-family', 'pressure-drop-model', 'pressure-drop-size', 'pressure-drop-target-flow'].forEach(id => {
      const x = el(id);
      if (!x) return;
      const eventName = x.tagName === 'SELECT' ? 'change' : 'input';
      x.addEventListener(eventName, () => {
        if (id === 'pressure-drop-manufacturer') syncPressureDropSelectors('manufacturer');
        else if (id === 'pressure-drop-product-family') syncPressureDropSelectors('family');
        else if (id === 'pressure-drop-model') syncPressureDropSelectors('model');
        else if (id === 'pressure-drop-size') syncPressureDropSelectors('size');
        updatePressureDropReference();
      });
    });

    document.querySelectorAll('[data-unit-tab]').forEach(button => {
      button.addEventListener('click', () => {
        setUnitConverterTab(button.dataset.unitTab || 'flow');
      });
    });
  }

  setupContactActions();
  initMobileCalculatorLayout();
  initCalculatorAnalytics();

  if (hasTimeCalculator) {
    initTimeCalculator();
  }
  if (hasHeparinCalculator) {
    initHeparinManagement();
    initHeparinSectionNavigation();
  }

  if (hasGdpCalculator) {
    applyGdpInstitutionDefaults();
    renderInstitutionDefaultsBar(getGdpInstitutionDefaultsConfig());
    updateTargetDisplay();
    updateGDP();
  }
  if (hasHctCalculator) updateHct();
  if (hasLbmCalculator) updateLBM();
  if (hasPrimingCalculator) {
    updatePrimingVolume();
    renderPrimingBuilder();
  }
  if (hasUnitConverter) {
    initUnitConverterLabels();
    updateUnitConverterFlow();
    updateUnitConverterPressure();
    updateUnitConverterPatient();
    updateCannulaInputMode();
    updateCannulaConverter();
    resetTubingPresetConverter();
    // A link such as /unit-converter/#patient opens that tab directly.
    const requestedTab = (window.location.hash || '').replace('#', '');
    setUnitConverterTab(['flow', 'pressure', 'cannula', 'patient'].includes(requestedTab) ? requestedTab : 'flow');
  }
});

