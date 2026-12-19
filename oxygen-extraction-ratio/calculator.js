'use strict';

// Saturations are percentages. The full calculation reuses GDP's oxygen content
// coefficients on both sides (Zhou et al., doi:10.3389/fcvm.2021.724713).
function computeOxygenExtraction({ sa, sv, hb, pa, pv, flow, bsa }) {
  const missing = value => value == null;
  const given = [sa, sv, hb, pa, pv, flow, bsa].filter(value => !missing(value));
  if (given.some(value => !Number.isFinite(value) || value <= 0)) {
    return { error: 'Use positive numbers. Check for a missing digit or a zero.' };
  }
  if ([sa, sv].some(value => !missing(value) && (value <= 1 || value > 100))) {
    return { error: 'Use percentages above 1 and up to 100. For example, enter 75 for 75%.' };
  }
  if (missing(sa) || missing(sv)) return { hint: 'Enter SaO₂ and SvO₂ as percentages.' };
  if (sv >= sa) return { error: 'Check sampling sites and timing. SvO₂ must be lower than SaO₂ for this estimate.' };
  const estimate = 100 * (sa - sv) / sa;
  const gases = [hb, pa, pv];
  // Until all three blood gas values are present, the saturation estimate stays the main result.
  if (gases.every(missing)) {
    const hint = missing(flow) && missing(bsa)
      ? 'Excludes dissolved oxygen. Add Hb, PaO₂ and PvO₂ for the content method.'
      : 'Excludes dissolved oxygen. Add Hb, PaO₂ and PvO₂ for the content method, DO₂i and VO₂i.';
    return { estimate, percent: estimate, hint };
  }
  if (gases.some(missing)) {
    const names = ['Hb', 'PaO₂', 'PvO₂'].filter((_, i) => missing(gases[i]));
    return { estimate, percent: estimate, hint: 'Saturation estimate shown. Add ' + names.join(', ') + ' for the content method.' };
  }
  const ca = calcCaO2(hb, sa, pa);
  const cv = calcCaO2(hb, sv, pv);
  const av = ca - cv;
  if (![ca, cv, av].every(value => Number.isFinite(value) && value > 0)) {
    return { error: 'Check units and samples. Arterial oxygen content must exceed mixed venous content.' };
  }
  const percent = 100 * (av / ca);
  const result = { ca, cv, av, percent, estimate };
  if (missing(flow) || missing(bsa)) {
    result.hint = 'Includes dissolved oxygen. Add both pump flow and BSA for DO₂i and VO₂i.';
    result.partial = missing(flow) !== missing(bsa);
    return result;
  }
  // L/min/m² × 10 dL/L × mL O₂/dL → mL O₂/min/m², assuming full systemic pump flow.
  const factor = 10 * flow / bsa;
  const delivery = factor * ca;
  const consumption = factor * av;
  if (![delivery, consumption].every(value => Number.isFinite(value) && value > 0)) {
    return { error: 'Check pump flow and BSA.' };
  }
  return { ...result, delivery, consumption, hint: 'Indexed values assume full CPB and representative mixed venous blood.' };
}

function initOxygenExtraction() {
  const get = key => document.getElementById('oe-' + key);
  const ids = ['sa', 'sv', 'hb', 'pa', 'pv', 'flow', 'bsa'];
  const entries = [];
  // Analytics receives only the fixed slug and method name, never entered or calculated values.
  const analyticsSlug = 'oxygen_extraction_ratio';
  const analyticsMode = result => result.ca == null ? 'saturation' : 'content';
  const trackAnalytics = (action, ...args) => {
    try { window.perfusionCalculatorAnalytics?.[action](analyticsSlug, ...args); } catch { /* Analytics must not affect the calculator. */ }
  };
  // Plausible-range warnings flag likely typos or unit mistakes; the result is still shown.
  const rangeChecks = [
    ['hb', 'Hb', 'hemoglobinGdl'],
    ['sv', 'SvO₂', 'venousSaturationPercent'],
    ['pa', 'PaO₂', 'arterialPo2Mmhg'],
    ['pv', 'PvO₂', 'venousPo2Mmhg']
  ];
  const read = () => Object.fromEntries(ids.map(id => {
    const input = get(id);
    return [id, input.validity.badInput ? NaN : input.value === '' ? null : input.valueAsNumber];
  }));
  const put = (key, text) => { get(key).textContent = text; };
  const format = value => value == null ? '—' : value.toFixed(1) + '%';
  const metric = (key, value, unit, digits) => {
    put(key, value == null ? '' : value.toFixed(digits));
    if (value != null) {
      const label = document.createElement('span');
      label.textContent = unit;
      get(key).append(label);
    }
  };
  const render = () => {
    const result = computeOxygenExtraction(read());
    const { ca, cv, av, delivery, consumption, percent, estimate, error, hint } = result;
    put('value', format(percent));
    put('mode', error ? 'Check inputs' : ca != null ? 'Oxygen content' : 'Saturation estimate');
    put('alt', ca != null ? 'Saturation only · ' + format(estimate) : '');
    const warnings = rangeChecks.map(([id, label, rangeKey]) => {
      const warning = getPlausibleRangeWarning(rangeKey, get(id).valueAsNumber);
      return warning && label + ' — ' + warning;
    });
    put('status', error || [...warnings, hint].filter(Boolean).join(' '));
    get('bar').style.width = (percent ?? 0) + '%';
    get('content').hidden = ca == null;
    get('index').hidden = delivery == null;
    for (const [id, value] of Object.entries({ ca, cv, av })) metric(id, value, 'mL O₂/dL', 2);
    metric('do', delivery, 'mL/min/m²', 1);
    metric('vo', consumption, 'mL/min/m²', 1);
    get('save').disabled = percent == null;
    get('more').querySelector('small').textContent = ids.slice(2).some(id => get(id).value || get(id).validity.badInput) ? 'In use' : 'Optional';
    put('notice', '');
    return result;
  };

  // Only adjacent observations using the same method are joined. Spacing is by reading, not elapsed time.
  function drawTrend() {
    const chart = get('chart');
    chart.replaceChildren();
    if (entries.length < 2) return;
    const svg = (tag, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      return node;
    };
    const width = Math.max(290, chart.clientWidth);
    const graph = svg('svg', { viewBox: '0 0 ' + width + ' 150', role: 'img', 'aria-label': 'O₂ER by reading, oldest first. Values are in the table.' });
    const max = Math.min(100, Math.max(40, Math.ceil(Math.max(...entries.map(row => row.percent)) / 20) * 20));
    const y = value => 124 - 104 * value / max;
    for (const tick of [0, max / 2, max]) {
      const label = svg('text', { x: 5, y: y(tick) + 4, fill: 'currentColor', 'font-size': 11 });
      label.textContent = tick + '%';
      graph.append(label, svg('line', { x1: 40, x2: width - 14, y1: y(tick), y2: y(tick), stroke: 'currentColor', opacity: .2 }));
    }
    const x = i => 44 + (width - 64) * i / (entries.length - 1);
    entries.forEach((row, i) => {
      if (i && entries[i - 1].method === row.method) {
        graph.append(svg('line', { x1: x(i - 1), x2: x(i), y1: y(entries[i - 1].percent), y2: y(row.percent), stroke: 'currentColor', 'stroke-width': 2 }));
      }
      const dot = svg('circle', { cx: x(i), cy: y(row.percent), r: 4, fill: 'currentColor' });
      const tip = svg('title', {});
      tip.textContent = row.time + ' · ' + row.method + ' · ' + format(row.percent);
      dot.append(tip);
      graph.append(dot);
    });
    chart.append(graph);
  }

  function historyTable() {
    get('log').hidden = !entries.length;
    get('rows').replaceChildren();
    entries.forEach((row, i) => {
      const tr = get('rows').insertRow();
      const previous = entries[i - 1];
      const delta = previous && previous.method === row.method ? row.percent - previous.percent : null;
      const change = delta == null ? '—' : (delta > 0 ? '+' : '') + delta.toFixed(1);
      for (const value of [row.time, format(row.percent), change, row.method, row.sv + '%', row.delivery?.toFixed(1) ?? '—', row.consumption?.toFixed(1) ?? '—']) {
        tr.insertCell().textContent = value;
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      // A plain × keeps the row compact; the accessible name still says which reading is removed.
      remove.className = 'oe-remove';
      remove.textContent = '×';
      remove.title = 'Remove reading';
      remove.setAttribute('aria-label', 'Remove reading ' + (i + 1) + ' at ' + row.time);
      remove.addEventListener('click', () => {
        entries.splice(i, 1);
        put('notice', 'Reading removed.');
        historyTable();
      });
      tr.insertCell().append(remove);
    });
    drawTrend();
  }

  ids.forEach(id => get(id).addEventListener('input', event => {
    const result = render();
    if (!event.isTrusted) return;
    trackAnalytics('start', 'saturation', true);
    if (result.percent != null && !result.error) trackAnalytics('complete', analyticsMode(result));
  }));
  // Redraw the trend at the new width after rotation or window resizing.
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(drawTrend);
  });
  get('save').addEventListener('click', () => {
    const result = render();
    if (get('save').disabled) return;
    if (entries.length >= 200) return put('notice', '200 readings reached. Copy the table before starting a new case.');
    const time = new Date().toTimeString().slice(0, 8);
    entries.push({ time, method: result.ca == null ? 'Saturation' : 'Content', ...read(), ...result });
    historyTable();
    put('notice', 'Reading added at ' + time + '. Check every field before the next reading.');
  });
  get('copy').addEventListener('click', async event => {
    trackAnalytics('copy', undefined, event.isTrusted);
    const rows = [['Local time', 'Method', 'O2ER (%)', 'SaO2 (%)', 'SvO2 (%)', 'Hb (g/dL)', 'PaO2 (mmHg)', 'PvO2 (mmHg)', 'Flow (L/min)', 'BSA (m2)', 'DO2i (mL/min/m2)', 'VO2i (mL/min/m2)']];
    for (const row of entries) rows.push([row.time, row.method, row.percent.toFixed(1), ...ids.map(id => row[id]), row.delivery?.toFixed(1), row.consumption?.toFixed(1)]);
    try {
      await navigator.clipboard.writeText(rows.map(row => row.join('\t')).join('\n'));
      put('notice', 'Table copied.');
    } catch {
      put('notice', 'Clipboard unavailable. Select the table to copy it.');
    }
  });
  get('reset').addEventListener('click', () => {
    if (entries.length && !window.confirm('Clear all readings and inputs for a new case?')) return;
    entries.length = 0;
    ids.forEach(id => { get(id).value = ''; });
    get('more').open = false;
    historyTable();
    render();
    get('sa').focus();
  });
  // Readings live only in this tab, so warn before leaving the page with unsaved history.
  window.addEventListener('beforeunload', event => {
    if (!entries.length) return;
    event.preventDefault();
    event.returnValue = '';
  });
  render();
}

if (typeof document !== 'undefined') initOxygenExtraction();
