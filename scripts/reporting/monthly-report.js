'use strict';

// Offline reporting only. This module is never copied into the public build.
const fs = require('node:fs');
const path = require('node:path');
const allowedPaths = new Set(require('../../sitemap-paths'));
const repositoryRoot = path.resolve(__dirname, '../..');
const sourceNames = { gsc: 'GSC', ga4: 'GA4', clarity: 'Clarity' };
const calculatorModes = {
  bsa: [], gdp: [], heparin: [], predicted_hct: ['pre', 'onpump'], priming_volume: [],
  z_score: [], cannula_pressure_drop: [], lbm: [], unit_converter: ['flow', 'pressure', 'cannula'],
  timecalc: ['record', 'live', 'transplant']
};
const toolSlugs = new Set([...Object.keys(calculatorModes), 'circuit_pressure', 'quick_reference']);
const metricLabels = {
  clicks: '클릭', impressions: '노출', averagePosition: '평균 게재순위',
  activeUsers: '활성 사용자', totalUsers: '전체 사용자', sessions: '세션', views: '조회수',
  calculatorStarts: '계산기 시작 이벤트', calculatorCompletes: '계산 완료 이벤트',
  resultCopies: '결과 복사 이벤트', pwaInstalls: 'PWA 설치 이벤트', searches: '내부 검색 이벤트',
  searchNoResults: '결과 0개 검색 이벤트', searchSelections: '검색 결과 선택 이벤트',
  deadClickPercent: 'Dead click 세션 비율 (%)', rageClickPercent: 'Rage click 세션 비율 (%)',
  starts: '시작 이벤트', completes: '완료 이벤트', startUsers: '시작 이벤트 사용자',
  completeUsers: '완료 이벤트 사용자', selections: '선택 이벤트'
};
const metricSets = {
  gsc: ['clicks', 'impressions', 'averagePosition'],
  ga4: ['activeUsers', 'totalUsers', 'sessions', 'views', 'calculatorStarts', 'calculatorCompletes',
    'resultCopies', 'pwaInstalls', 'searches', 'searchNoResults', 'searchSelections'],
  clarity: ['sessions', 'deadClickPercent', 'rageClickPercent']
};
const rowMetrics = {
  gsc: { pages: metricSets.gsc, devices: metricSets.gsc },
  ga4: { pages: ['views', 'activeUsers', 'sessions'], devices: ['activeUsers', 'sessions', 'views'],
    calculators: ['starts', 'completes', 'startUsers', 'completeUsers', 'resultCopies'], tools: ['selections'] },
  clarity: {}
};
const csvHeaders = ['source', 'period', 'status', 'timeZone', 'productionOnly', 'coverage', 'routes',
  'startDate', 'endDate', 'kind', 'key', 'mode', 'metric', 'value'];
const missing = '미확인';
class ReportError extends Error { constructor(code) { super(`보고서 처리 실패 [${code}]`); } }
function fail(code) { throw new ReportError(code); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) fail('SCHEMA');
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
function monthRange(month) {
  if (typeof month !== 'string' || !/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) fail('MONTH');
  const [year, number] = month.split('-').map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10) };
}
function previousMonth(month) {
  monthRange(month);
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7);
}
function dateInTimeZone(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function koreanToday(now = new Date()) {
  return dateInTimeZone(now, 'Asia/Seoul');
}
function resolveClock({ asOf, now } = {}) {
  if (asOf !== undefined) {
    if (!validDate(asOf)) fail('SCHEMA');
    if (now === undefined) return { asOf, instant: null };
  }
  const instant = now === undefined ? new Date() : new Date(now);
  if (!Number.isFinite(instant.getTime())) fail('SCHEMA');
  return { asOf: asOf !== undefined ? asOf : koreanToday(instant), instant };
}
function metrics(value, allowed) {
  keys(value, allowed);
  for (const [key, number] of Object.entries(value)) {
    if (number === null) continue;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 ||
        (key.endsWith('Percent') && number > 100) ||
        (!key.endsWith('Percent') && key !== 'averagePosition' && !Number.isSafeInteger(number))) fail('METRIC');
  }
  return { ...value };
}
function validateInput(input, options = {}) {
  const { asOf, instant } = resolveClock(options);
  keys(input, ['schemaVersion', 'month', 'synthetic', 'sources', 'changes']);
  if (input.schemaVersion !== 1 || typeof input.synthetic !== 'boolean' || !Array.isArray(input.sources) || input.sources.length > 6) fail('SCHEMA');
  monthRange(input.month);
  if (input.month > asOf.slice(0, 7)) fail('FUTURE_MONTH');
  const periods = { current: input.month, previous: previousMonth(input.month) };
  const seen = new Set();
  const sources = input.sources.map(source => {
    keys(source, ['source', 'period', 'status', 'timeZone', 'productionOnly', 'coverage', 'routes', 'startDate', 'endDate', 'metrics', 'pages', 'devices', 'calculators', 'tools']);
    if (!Object.hasOwn(sourceNames, source.source) || !Object.hasOwn(periods, source.period) ||
        !['complete', 'partial', 'missing', 'failed'].includes(source.status) ||
        ![true, false, null].includes(source.productionOnly) ||
        !['all_routes', 'selected_routes', 'unknown'].includes(source.coverage)) fail('SOURCE');
    const id = `${source.source}:${source.period}`;
    if (seen.has(id)) fail('DUPLICATE_SOURCE');
    seen.add(id);
    if (typeof source.timeZone !== 'string' || source.timeZone.length > 64) fail('TIME_ZONE');
    try { new Intl.DateTimeFormat('en', { timeZone: source.timeZone }); } catch (_) { fail('TIME_ZONE'); }
    const range = monthRange(periods[source.period]);
    // When a wall-clock instant is known, evaluate month closure in the source's declared timezone rather than KST.
    const sourceAsOf = instant ? dateInTimeZone(instant, source.timeZone) : asOf;
    if (!validDate(source.startDate) || !validDate(source.endDate) || source.startDate > source.endDate || source.startDate < range.start || source.endDate > range.end) fail('DATE_RANGE');
    if (['complete', 'partial'].includes(source.status) && source.endDate > sourceAsOf) fail('DATE_RANGE');
    if (source.status === 'complete' && (source.startDate !== range.start || source.endDate !== range.end || source.endDate >= sourceAsOf)) fail('INCOMPLETE_MONTH');
    const routes = source.routes === undefined ? [] : source.routes;
    if (!Array.isArray(routes) || routes.some(route => !allowedPaths.has(route)) || new Set(routes).size !== routes.length ||
        (source.coverage === 'selected_routes' ? routes.length === 0 : routes.length !== 0)) fail('ROUTE_SCOPE');
    const clean = { ...source, routes: [...routes].sort(), metrics: metrics(source.metrics === undefined ? {} : source.metrics, metricSets[source.source]) };
    for (const kind of ['pages', 'devices', 'calculators', 'tools']) {
      if (source[kind] === undefined) continue;
      if (!rowMetrics[source.source][kind] || !Array.isArray(source[kind]) || source[kind].length > 1000) fail('ROWS');
      const rowKeys = new Set();
      clean[kind] = source[kind].map(row => {
        keys(row, ['key', 'mode', 'metrics']);
        if (kind === 'pages' && !allowedPaths.has(row.key)) fail('PAGE_PATH');
        if (kind === 'devices' && !['desktop', 'mobile', 'tablet'].includes(row.key)) fail('DEVICE');
        if (kind === 'tools' && !toolSlugs.has(row.key)) fail('TOOL');
        if (kind === 'calculators' && !Object.hasOwn(calculatorModes, row.key)) fail('CALCULATOR');
        if (row.mode !== undefined && (kind !== 'calculators' || !calculatorModes[row.key].includes(row.mode))) fail('MODE');
        const rowId = `${row.key}:${row.mode || ''}`;
        if (rowKeys.has(rowId)) fail('DUPLICATE_ROW');
        rowKeys.add(rowId);
        return { key: row.key, ...(row.mode === undefined ? {} : { mode: row.mode }), metrics: metrics(row.metrics, rowMetrics[source.source][kind]) };
      });
    }
    if (['missing', 'failed'].includes(source.status) && [clean.metrics, ...['pages', 'devices', 'calculators', 'tools'].flatMap(kind => (clean[kind] || []).map(row => row.metrics))].some(values => Object.values(values).some(value => value !== null))) fail('UNAVAILABLE_VALUES');
    const g = clean.metrics;
    if (source.source === 'clarity' && g.sessions === 0 && [g.deadClickPercent, g.rageClickPercent].some(value => value > 0)) fail('CLARITY_COUNTS');
    if (g.searchNoResults != null && g.searches != null && g.searchNoResults > g.searches) fail('SEARCH_COUNTS');
    for (const values of [g, ...(clean.pages || []).map(row => row.metrics), ...(clean.devices || []).map(row => row.metrics)]) {
      if (source.source === 'gsc' && values.clicks != null && values.impressions != null && values.clicks > values.impressions) fail('GSC_COUNTS');
    }
    return clean;
  });
  const changes = input.changes === undefined ? [] : input.changes;
  if (!Array.isArray(changes) || changes.length > 100) fail('CHANGES');
  changes.forEach(change => {
    keys(change, ['date', 'code']);
    if (!validDate(change.date) || change.date > asOf || !['P0', 'P1', 'P2-1', 'P2-2', 'P3-1'].includes(change.code)) fail('CHANGE');
  });
  return { schemaVersion: 1, month: input.month, synthetic: input.synthetic, sources, changes: [...changes].sort((a, b) => a.date.localeCompare(b.date)) };
}

// Strict CSV reader: quoted fields, CRLF and escaped quotes are supported.
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  for (let index = 0; index <= text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === undefined) fail('CSV_QUOTES');
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index++; }
        else { quoted = false; closed = true; }
      } else field += char;
      continue;
    }
    if (char === '"') {
      if (field || closed) fail('CSV_QUOTES');
      quoted = true; continue;
    }
    if (char === ',' || char === '\n' || char === '\r' || char === undefined) {
      row.push(field); field = ''; closed = false;
      if (char !== ',') {
        if (row.some(value => value !== '')) rows.push(row);
        row = [];
        if (char === '\r' && text[index + 1] === '\n') index++;
      }
    } else {
      if (closed) fail('CSV_QUOTES');
      field += char;
    }
  }
  if (JSON.stringify(rows.shift()) !== JSON.stringify(csvHeaders) || rows.length > 10000) fail('CSV_HEADER');
  return rows.map(values => {
    if (values.length !== csvHeaders.length) fail('CSV_COLUMNS');
    return Object.fromEntries(csvHeaders.map((header, index) => [header, values[index]]));
  });
}
function csvToInput(text, month, synthetic) {
  monthRange(month);
  const sources = new Map();
  for (const row of parseCsv(text)) {
    if (!['true', 'false', 'unknown'].includes(row.productionOnly)) fail('CSV_BOOLEAN');
    const meta = { source: row.source, period: row.period, status: row.status, timeZone: row.timeZone,
      productionOnly: row.productionOnly === 'unknown' ? null : row.productionOnly === 'true',
      coverage: row.coverage, routes: row.routes ? row.routes.split('|') : [], startDate: row.startDate, endDate: row.endDate };
    const id = `${row.source}:${row.period}`;
    if (!sources.has(id)) sources.set(id, { meta, metrics: {}, rows: new Map() });
    const source = sources.get(id);
    if (JSON.stringify(meta) !== JSON.stringify(source.meta)) fail('CSV_METADATA');
    if (!['summary', 'pages', 'devices', 'calculators', 'tools'].includes(row.kind)) fail('CSV_KIND');
    let target = source.metrics;
    if (row.kind === 'summary') { if (row.key || row.mode) fail('CSV_KEY'); }
    else {
      if (!row.key) fail('CSV_KEY');
      const rowId = `${row.kind}:${row.key}:${row.mode}`;
      if (!source.rows.has(rowId)) source.rows.set(rowId, { kind: row.kind, key: row.key, ...(row.mode ? { mode: row.mode } : {}), metrics: {} });
      target = source.rows.get(rowId).metrics;
    }
    if (!row.metric) { if (row.value || row.kind !== 'summary') fail('CSV_METRIC'); continue; }
    if (Object.hasOwn(target, row.metric)) fail('DUPLICATE_METRIC');
    if (row.value && !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(row.value)) fail('CSV_NUMBER');
    Object.defineProperty(target, row.metric, { value: row.value === '' ? null : Number(row.value), enumerable: true });
  }
  return { schemaVersion: 1, month, synthetic, sources: [...sources.values()].map(source => {
    const result = { ...source.meta, metrics: source.metrics };
    for (const { kind, ...row } of source.rows.values()) (result[kind] ||= []).push(row);
    return result;
  }) };
}
function parseInput(text, format, options = {}) {
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) fail('INPUT_SIZE');
  let input;
  if (format === 'csv') input = csvToInput(text, options.month, options.synthetic === true);
  else if (format === 'json') {
    try { input = JSON.parse(text); } catch (_) { fail('JSON'); }
    if (options.month && input.month !== options.month) fail('MONTH_MISMATCH');
  } else fail('FORMAT');
  return validateInput(input, options);
}
function comparable(current, previous) {
  return current?.status === 'complete' && previous?.status === 'complete' &&
    current.productionOnly === true && previous.productionOnly === true &&
    current.timeZone === previous.timeZone && current.coverage !== 'unknown' && current.coverage === previous.coverage &&
    JSON.stringify(current.routes) === JSON.stringify(previous.routes);
}
function ratio(numerator, denominator) { return numerator == null || denominator == null || denominator === 0 ? null : numerator / denominator * 100; }
function display(value) { return value == null ? missing : new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(value); }
function buildReport(input, options = {}) {
  const clock = resolveClock(options);
  const data = validateInput(input, clock.instant ? { asOf: clock.asOf, now: clock.instant } : { asOf: clock.asOf });
  const asOf = clock.asOf;
  const rows = [], warnings = [];
  const get = (source, period) => data.sources.find(item => item.source === source && item.period === period);
  const value = (source, values, key) => {
    if (!source || !['complete', 'partial'].includes(source.status)) return null;
    if (source.source === 'clarity' && key.endsWith('Percent') && values?.sessions === 0) return null;
    return values?.[key] ?? null;
  };
  function add(section, source, item, metric, current, previous, compare, percent = false) {
    const difference = compare && current != null && previous != null ? current - previous : null;
    rows.push({ section, source: sourceNames[source], item, metric,
      current: current == null ? missing : `${display(current)}${percent ? '%' : ''}`,
      previous: previous == null ? missing : `${display(previous)}${percent ? '%' : ''}`,
      difference: difference == null ? missing : `${display(difference)}${percent ? 'pp' : ''}`,
      change: !percent && metric !== metricLabels.averagePosition && difference != null && previous !== 0 ? `${display(difference / previous * 100)}%` : missing });
  }
  for (const source of Object.keys(sourceNames)) {
    const current = get(source, 'current'), previous = get(source, 'previous');
    const compare = comparable(current, previous);
    for (const [period, record] of [['당월', current], ['전월', previous]]) {
      if (!record || ['missing', 'failed'].includes(record.status)) warnings.push(`${sourceNames[source]} ${period}: 자료 미확인. 0으로 대체하지 않았습니다.`);
      if (record?.status === 'partial') warnings.push(`${sourceNames[source]} ${period}: 부분 기간 자료입니다.`);
      if (record && record.productionOnly !== true) warnings.push(`${sourceNames[source]} ${period}: 운영 트래픽만 포함됐는지 확인되지 않았습니다.`);
      if (record?.coverage === 'selected_routes') warnings.push(`${sourceNames[source]} ${period}: 선택된 경로 범위의 통계이며 전체 사이트와 동일하지 않습니다.`);
    }
    if (!compare) warnings.push(`${sourceNames[source]}: 완전한 기간·시간대·운영 트래픽·수집 범위 조건이 일치하지 않아 증감 비교를 생략했습니다.`);
    for (const key of metricSets[source]) add('전체 현황', source, '전체', metricLabels[key], value(current, current?.metrics, key), value(previous, previous?.metrics, key), compare, key.endsWith('Percent'));
    const derived = source === 'gsc' ? [['CTR', 'clicks', 'impressions']] : source === 'ga4' ? [
      ['완료/시작 이벤트 비율', 'calculatorCompletes', 'calculatorStarts'], ['결과 0개 검색 비율', 'searchNoResults', 'searches']
    ] : [];
    for (const [label, numerator, denominator] of derived) add('전체 현황', source, '전체', label,
      ratio(value(current, current?.metrics, numerator), value(current, current?.metrics, denominator)),
      ratio(value(previous, previous?.metrics, numerator), value(previous, previous?.metrics, denominator)), compare, true);
    for (const kind of Object.keys(rowMetrics[source])) {
      const section = { calculators: '계산기별 이벤트', pages: '주요 페이지', devices: '기기별 지표', tools: '검색 결과 선택 도구' }[kind];
      const ids = [...new Set([...(current?.[kind] || []), ...(previous?.[kind] || [])].map(row => `${row.key}:${row.mode || ''}`))].sort();
      for (const id of ids) {
        const now = current?.[kind]?.find(row => `${row.key}:${row.mode || ''}` === id);
        const old = previous?.[kind]?.find(row => `${row.key}:${row.mode || ''}` === id);
        const entry = now || old, label = `${entry.key}${entry.mode ? ` (${entry.mode})` : ''}`;
        for (const key of rowMetrics[source][kind]) add(section, source, label, metricLabels[key], value(current, now?.metrics, key), value(previous, old?.metrics, key), compare);
        if (kind === 'calculators') add(section, source, label, '완료/시작 이벤트 비율', ratio(value(current, now?.metrics, 'completes'), value(current, now?.metrics, 'starts')), ratio(value(previous, old?.metrics, 'completes'), value(previous, old?.metrics, 'starts')), compare, true);
        if (source === 'gsc') add(section, source, label, 'CTR', ratio(value(current, now?.metrics, 'clicks'), value(current, now?.metrics, 'impressions')), ratio(value(previous, old?.metrics, 'clicks'), value(previous, old?.metrics, 'impressions')), compare, true);
      }
    }
  }
  return { ...data, asOf, rows, warnings: [...new Set(warnings)] };
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }
function csvCell(value) {
  const text = String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replace(/"/g, '""')}"`;
}
function renderCsv(report) {
  const columns = ['section', 'source', 'item', 'metric', 'current', 'previous', 'difference', 'change'];
  return '\uFEFF' + ['dataset,month,' + columns.join(','), ...report.rows.map(row => [report.synthetic ? 'synthetic' : 'operational', report.month, ...columns.map(key => row[key])].map(csvCell).join(','))].join('\r\n') + '\r\n';
}
function renderHtml(report) {
  const e = escapeHtml;
  const sections = ['전체 현황', '계산기별 이벤트', '주요 페이지', '기기별 지표', '검색 결과 선택 도구'];
  const notes = [
    '분모가 0이거나 지표가 없으면 비율·증감률을 미확인으로 표시합니다. 비율 차이는 percentage point(pp)입니다.',
    '완료/시작은 이벤트 비율이며 동일 사용자를 추적한 전환율이 아닙니다. 100%를 넘더라도 자르지 않습니다.',
    'calculator_start는 문서 로드마다 계산기별 한 번, calculation_complete는 지원되는 서로 다른 모드별 한 번 중복 제거됩니다. 모드별 시작과 완료가 같은 사용자 집합이라는 보장은 없습니다.',
    '월간 사용자 수는 제공된 월간 집계만 사용합니다. 일별·페이지별·모드별 사용자 수와 서로 다른 서비스의 사용자 수를 합산하지 않습니다.',
    'Clarity 비율은 제공된 월간 대시보드 값이며 일별 비율을 평균하지 않습니다. 최근 24·48·72시간 API 스냅샷을 월간 데이터로 합치지 마세요.',
    'GSC 표의 페이지·검색어 행은 전체 통계를 모두 포함하지 않을 수 있습니다. 이 보고서는 검색어 원문을 입력받지 않으며 행 합계를 전체 합계로 사용하지 않습니다.',
    '증감은 관측치 비교이며 배포의 인과 효과나 계산기 결함을 입증하지 않습니다. GA4와 Clarity의 경로 차단·URL fragment 제외 등 수집 범위 차이를 고려하세요.'
  ];
  const metadata = report.sources.map(source => `<li>${e(sourceNames[source.source])} · ${e(source.period)} · ${e(source.status)} · ${e(source.startDate)} ~ ${e(source.endDate)} · ${e(source.timeZone)} · 운영 트래픽 ${source.productionOnly === true ? '확인(입력자 선언)' : '미확인/혼입 가능'} · ${e(source.coverage)}${source.routes.length ? ` (${source.routes.map(e).join(', ')})` : ''}</li>`).join('');
  const tables = sections.map(section => {
    const rows = report.rows.filter(row => row.section === section);
    return `<section><h2>${section}</h2>${rows.length ? `<div class="table-wrap"><table><thead><tr>${['출처', '항목', '지표', '당월', '전월', '차이 / pp', '증감률'].map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${['source', 'item', 'metric', 'current', 'previous', 'difference', 'change'].map(key => `<td>${e(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p>${missing}</p>`}</section>`;
  }).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>PerfusionTools ${e(report.month)} 월간 운영 보고서</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 20px;color:#172c40;background:#f7fafc}h1,h2{line-height:1.3}section,aside{background:white;padding:20px;margin:20px 0;border:1px solid #cedae4;border-radius:10px}.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:9px;border:1px solid #d6e0e7;text-align:left}th{background:#eaf2f7}li{margin:8px 0}.notice{font-weight:700;color:#944200}@media print{body{background:white;margin:0;max-width:none}section{break-inside:auto}.table-wrap{overflow:visible}}</style></head><body><header><h1>${e(report.month)} 월간 운영 보고서</h1><p>전월 ${e(previousMonth(report.month))} 비교 · 기준일 ${e(report.asOf)} (Asia/Seoul)</p><p class="notice">${report.synthetic ? '합성 테스트 데이터 · 운영 실적이 아닙니다.' : '비공개 운영 보고서 · 공개 배포 금지'}</p></header><aside><h2>데이터 상태</h2><ul>${report.warnings.map(warning => `<li>${e(warning)}</li>`).join('') || '<li>입력 메타데이터상 비교 조건이 일치합니다. 실제 수집 설정을 별도 확인하세요.</li>'}</ul><h3>조회 기간·시간대·수집 범위</h3><ul>${metadata || `<li>${missing}</li>`}</ul></aside>${tables}<section><h2>배포·계측 변경 이력</h2><ul>${report.changes.map(change => `<li>${e(change.date)} · ${e(change.code)}</li>`).join('') || `<li>${missing} — 실제 운영 적용일을 입력하세요.</li>`}</ul></section><section><h2>해석의 한계</h2><ul>${notes.map(note => `<li>${e(note)}</li>`).join('')}</ul></section><section><h2>다음 작업</h2><ol><li>미확인·부분 수집·개발 트래픽 혼입과 시간대/경로 범위를 먼저 확인합니다.</li><li>계산기별 이벤트와 검색 결과 0개 기록을 살펴보고, 누락 계측과 실제 이용량을 구분합니다.</li><li>Clarity 대시보드 설정·마스킹 녹화와 GA4 자동 수집 설정을 검증합니다. 이 보고서가 해당 검증을 대신하지 않습니다.</li><li>완전한 다음 달 자료가 확보된 뒤 같은 조건으로 비교합니다.</li></ol></section></body></html>\n`;
}
function canonicalDestination(destination) {
  let existing = path.resolve(destination), suffix = [];
  while (!fs.existsSync(existing)) { suffix.unshift(path.basename(existing)); const parent = path.dirname(existing); if (parent === existing) fail('OUTPUT_PATH'); existing = parent; }
  return path.join(fs.realpathSync(existing), ...suffix);
}
function checkOutputDirectory(directory) {
  const target = canonicalDestination(directory);
  const relative = path.relative(fs.realpathSync(repositoryRoot), target);
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) fail('OUTPUT_INSIDE_REPOSITORY');
  if (fs.existsSync(target)) fail('OUTPUT_EXISTS');
  if (!fs.statSync(path.dirname(target)).isDirectory()) fail('OUTPUT_PARENT');
  return target;
}
function writeReport(report, directory) {
  const target = checkOutputDirectory(directory);
  // A new exclusive directory prevents replacement, mixing months or following output symlinks.
  fs.mkdirSync(target, { mode: 0o700 });
  fs.writeFileSync(path.join(target, 'report.html'), renderHtml(report), { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(target, 'comparison.csv'), renderCsv(report), { flag: 'wx', mode: 0o600 });
  return target;
}
function runCli(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === '--synthetic') { if (options.synthetic) fail('ARGUMENTS'); options.synthetic = true; continue; }
    if (!['--input', '--out', '--month'].includes(key) || !args[index + 1] || Object.hasOwn(options, key.slice(2))) fail('ARGUMENTS');
    options[key.slice(2)] = args[++index];
  }
  if (!options.input || !options.out) fail('ARGUMENTS');
  if (fs.statSync(options.input).size > 2 * 1024 * 1024) fail('INPUT_SIZE');
  const format = path.extname(options.input).slice(1).toLowerCase();
  const report = buildReport(parseInput(fs.readFileSync(options.input, 'utf8'), format, options));
  writeReport(report, options.out);
  process.stdout.write('비공개 월간 보고서 생성 완료: report.html, comparison.csv\n');
}
if (require.main === module) {
  try { runCli(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`${error instanceof ReportError ? error.message : '보고서 처리 실패 [IO]'}\n`); process.exitCode = 1; }
}
module.exports = { validateInput, parseInput, buildReport, renderHtml, renderCsv, writeReport, checkOutputDirectory, monthRange, previousMonth, dateInTimeZone, ReportError };
