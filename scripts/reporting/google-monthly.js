'use strict';

// Read-only Google APIs. Secrets remain in the caller's private environment.
const fs = require('node:fs');
const path = require('node:path');
const { monthRange, previousMonth, dateInTimeZone, buildReport, writeReport, checkOutputDirectory, ReportError } = require('./monthly-report');
const routes = require('../../sitemap-paths');
const calculatorModes = {
  bsa: [], gdp: [], heparin: [], predicted_hct: ['pre', 'onpump'], priming_volume: [],
  z_score: [], cannula_pressure_drop: [], lbm: [], unit_converter: ['flow', 'pressure', 'cannula'],
  timecalc: ['record', 'live', 'transplant']
};
const calculatorSlugs = Object.keys(calculatorModes);
const tools = [...calculatorSlugs, 'circuit_pressure', 'quick_reference'];
const eventFields = {
  calculator_start: 'calculatorStarts', calculation_complete: 'calculatorCompletes',
  result_copy: 'resultCopies', pwa_installed: 'pwaInstalls', internal_search: 'searches',
  internal_search_result_click: 'searchSelections'
};
const approvedDimensions = ['calculator_slug', 'calculator_mode', 'result_count_bucket', 'tool_slug'];
const scopes = ['https://www.googleapis.com/auth/analytics.readonly', 'https://www.googleapis.com/auth/webmasters.readonly'];
const approvedEndpoints = new Set(['sc-domain:perfusiontools.com', 'https://perfusiontools.com/'].map(site =>
  `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`));
const fail = code => { throw new ReportError(code); };
function todayKst(now = new Date()) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function reportingMonth(now = new Date()) { return previousMonth(todayKst(now).slice(0, 7)); }
function configuration(env) {
  if (!/^\d+$/.test(env.GA4_PROPERTY_ID || '') || !['sc-domain:perfusiontools.com', 'https://perfusiontools.com/'].includes(env.GSC_SITE_URL)) fail('GOOGLE_CONFIG');
  return { propertyId: env.GA4_PROPERTY_ID, siteUrl: env.GSC_SITE_URL };
}
async function request(url, { token, body, form, method = 'POST' } = {}, dependencies = {}) {
  if (url !== 'https://oauth2.googleapis.com/token' && !/^https:\/\/analyticsdata\.googleapis\.com\/v1beta\/properties\/\d+(?::runReport|\/metadata)$/.test(url) && !approvedEndpoints.has(url)) fail('GOOGLE_ENDPOINT');
  const fetcher = dependencies.fetch || fetch;
  const wait = dependencies.wait || (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetcher(url, { method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
        ...(method === 'GET' ? {} : { body: form ? new URLSearchParams(form).toString() : JSON.stringify(body) }) });
      if ((response.status === 429 || response.status >= 500) && attempt < 2) { await wait(500 * 2 ** attempt); continue; }
      if (!response.ok) fail(response.status === 401 ? 'GOOGLE_AUTH' : response.status === 403 ? 'GOOGLE_PERMISSION' : 'GOOGLE_HTTP');
      const text = await response.text();
      if (Buffer.byteLength(text) > 2 * 1024 * 1024) fail('GOOGLE_SIZE');
      try { return JSON.parse(text); } catch (_) { fail('GOOGLE_JSON'); }
    } catch (error) {
      if (error instanceof ReportError) throw error;
      if (attempt === 2) fail('GOOGLE_NETWORK');
      await wait(500 * 2 ** attempt);
    }
  }
}
async function accessToken(env, dependencies) {
  if (env.GOOGLE_ACCESS_TOKEN) return env.GOOGLE_ACCESS_TOKEN;
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REFRESH_TOKEN) fail('GOOGLE_AUTH_REQUIRED');
  const data = await request('https://oauth2.googleapis.com/token', { form: {
    client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
    refresh_token: env.GOOGLE_OAUTH_REFRESH_TOKEN, grant_type: 'refresh_token'
  } }, dependencies);
  if (typeof data.access_token !== 'string' || !data.access_token || data.token_type?.toLowerCase() !== 'bearer') fail('GOOGLE_AUTH');
  return data.access_token;
}
const gaExact = (fieldName, value) => ({ filter: { fieldName, stringFilter: { matchType: 'EXACT', value, caseSensitive: true } } });
const gaList = (fieldName, values) => ({ filter: { fieldName, inListFilter: { values, caseSensitive: true } } });
function gaBody(month, dimensions, metricNames, extra = []) {
  const range = monthRange(month);
  return { dateRanges: [{ startDate: range.start, endDate: range.end }],
    dimensions: dimensions.map(name => ({ name })), metrics: metricNames.map(name => ({ name })),
    dimensionFilter: { andGroup: { expressions: [gaExact('hostName', 'perfusiontools.com'), gaList('pagePath', routes),
      { filter: { fieldName: 'pageLocation', stringFilter: { matchType: 'FULL_REGEXP', value: `https://perfusiontools\\.com(?:${routes.map(regexEscape).join('|')})`, caseSensitive: true } } }, ...extra] } },
    limit: '1000', keepEmptyRows: false };
}
function gaRows(data, dimensions, metricNames) {
  if (!data || !Array.isArray(data.metricHeaders) || JSON.stringify(data.metricHeaders.map(header => header.name)) !== JSON.stringify(metricNames) ||
      JSON.stringify((data.dimensionHeaders || []).map(header => header.name)) !== JSON.stringify(dimensions)) fail('GOOGLE_SCHEMA');
  const rows = data.rows || [];
  if (!Array.isArray(rows) || rows.length > 1000 || (data.rowCount !== undefined && (!Number.isSafeInteger(data.rowCount) || data.rowCount !== rows.length))) fail('GOOGLE_TRUNCATED');
  const seen = new Set();
  return rows.map(row => {
    if ((row.dimensionValues || []).length !== dimensions.length || row.metricValues?.length !== metricNames.length) fail('GOOGLE_SCHEMA');
    const id = JSON.stringify(row.dimensionValues || []);
    if (seen.has(id)) fail('GOOGLE_DUPLICATE');
    seen.add(id);
    const values = row.metricValues.map(item => {
      if (typeof item.value !== 'string' || !/^\d+$/.test(item.value) || !Number.isSafeInteger(Number(item.value))) fail('GOOGLE_METRIC');
      return Number(item.value);
    });
    return { dimensions: (row.dimensionValues || []).map(item => item.value), values };
  });
}
function limitedGa(data) {
  const meta = data.metadata || {};
  return meta.subjectToThresholding === true || meta.dataLossFromOtherRow === true ||
    Boolean(meta.samplingMetadatas?.length || meta.dataTruncationReasons?.length || meta.schemaRestrictionResponse?.activeMetricRestrictions?.length);
}
async function collectGa(month, period, config, token, dependencies) {
  const base = `https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}`;
  const diagnostics = []; let partial = false;
  const run = async (dimensions, metrics, extra = []) => {
    const data = await request(`${base}:runReport`, { token, body: gaBody(month, dimensions, metrics, extra) }, dependencies);
    partial ||= limitedGa(data);
    return { data, rows: gaRows(data, dimensions, metrics) };
  };
  const summaryNames = ['activeUsers', 'totalUsers', 'sessions', 'screenPageViews'];
  const summary = await run([], summaryNames);
  if (!summary.rows.length) fail('GOOGLE_EMPTY');
  if (summary.rows.length !== 1 || typeof summary.data.metadata?.timeZone !== 'string') fail('GOOGLE_SCHEMA');
  const range = monthRange(month);
  const source = { source: 'ga4', period, status: 'complete', timeZone: summary.data.metadata.timeZone,
    productionOnly: true, coverage: 'selected_routes', routes: [...routes], startDate: range.start, endDate: range.end,
    metrics: Object.fromEntries(['activeUsers', 'totalUsers', 'sessions', 'views'].map((key, index) => [key, summary.rows[0].values[index]])) };
  const optional = async (code, callback) => { try { await callback(); } catch (_) { diagnostics.push({ source: 'ga4', period, code }); } };
  await optional('EVENTS_UNAVAILABLE', async () => {
    const result = await run(['eventName'], ['eventCount'], [gaList('eventName', Object.keys(eventFields))]);
    const eventMetrics = {};
    for (const row of result.rows) { if (!Object.hasOwn(eventFields, row.dimensions[0])) fail('GOOGLE_IDENTIFIER'); eventMetrics[eventFields[row.dimensions[0]]] = row.values[0]; }
    Object.assign(source.metrics, eventMetrics);
  });
  for (const [kind, dimension] of [['pages', 'pagePath'], ['devices', 'deviceCategory']]) {
    await optional('BREAKDOWN_UNAVAILABLE', async () => {
      const result = await run([dimension], ['screenPageViews', 'activeUsers', 'sessions'], kind === 'devices' ? [gaList(dimension, ['desktop', 'mobile', 'tablet'])] : []);
      const allowed = kind === 'pages' ? routes : ['desktop', 'mobile', 'tablet'];
      source[kind] = result.rows.map(row => { if (!allowed.includes(row.dimensions[0])) fail('GOOGLE_IDENTIFIER'); return { key: row.dimensions[0], metrics: { views: row.values[0], activeUsers: row.values[1], sessions: row.values[2] } }; });
    });
  }
  let metadata;
  await optional('CUSTOM_DIMENSIONS_UNAVAILABLE', async () => { metadata = await request(`${base}/metadata`, { token, method: 'GET' }, dependencies); });
  const dimensions = new Set((metadata?.dimensions || []).map(item => item.apiName).filter(name => approvedDimensions.some(field => name === `customEvent:${field}`)));
  if (dimensions.has('customEvent:calculator_slug')) {
    await optional('CALCULATORS_UNAVAILABLE', async () => {
      const result = await run(['customEvent:calculator_slug', 'eventName'], ['eventCount', 'totalUsers'], [gaList('customEvent:calculator_slug', calculatorSlugs), gaList('eventName', ['calculator_start', 'calculation_complete', 'result_copy'])]);
      const records = new Map();
      for (const row of result.rows) {
        const [slug, event] = row.dimensions;
        if (!calculatorSlugs.includes(slug) || !['calculator_start', 'calculation_complete', 'result_copy'].includes(event)) fail('GOOGLE_IDENTIFIER');
        const record = records.get(slug) || { key: slug, metrics: {} };
        const key = { calculator_start: 'starts', calculation_complete: 'completes', result_copy: 'resultCopies' }[event];
        record.metrics[key] = row.values[0];
        if (event !== 'result_copy') record.metrics[event === 'calculator_start' ? 'startUsers' : 'completeUsers'] = row.values[1];
        records.set(slug, record);
      }
      source.calculators = [...records.values()];
    });
  } else diagnostics.push({ source: 'ga4', period, code: 'CALCULATOR_DIMENSION_MISSING' });
  // Never guess a custom dimension or substitute query text for missing metadata.
  if (dimensions.has('customEvent:result_count_bucket')) {
    await optional('SEARCH_BUCKET_UNAVAILABLE', async () => {
      const result = await run([], ['eventCount'], [gaExact('eventName', 'internal_search'), gaExact('customEvent:result_count_bucket', 'zero')]);
      if (result.rows.length > 1) fail('GOOGLE_SCHEMA');
      if (result.rows[0]) source.metrics.searchNoResults = result.rows[0].values[0];
    });
  } else diagnostics.push({ source: 'ga4', period, code: 'SEARCH_DIMENSION_MISSING' });
  if (dimensions.has('customEvent:tool_slug')) {
    await optional('SEARCH_TOOLS_UNAVAILABLE', async () => {
      const result = await run(['customEvent:tool_slug'], ['eventCount'], [gaExact('eventName', 'internal_search_result_click'), gaList('customEvent:tool_slug', tools)]);
      source.tools = result.rows.map(row => { if (!tools.includes(row.dimensions[0])) fail('GOOGLE_IDENTIFIER'); return { key: row.dimensions[0], metrics: { selections: row.values[0] } }; });
    });
  }
  if (partial) source.status = 'partial';
  return { source, diagnostics };
}
function regexEscape(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function gscBody(month, dimensions) {
  const range = monthRange(month);
  return { startDate: range.start, endDate: range.end, type: 'web', dataState: 'final', dimensions,
    dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'includingRegex', expression: `^https://perfusiontools\\.com(?:${routes.map(regexEscape).join('|')})$` }] }],
    aggregationType: 'auto', rowLimit: 1000 };
}
function gscMetrics(row) {
  if (!Number.isSafeInteger(row.clicks) || !Number.isSafeInteger(row.impressions) || row.clicks < 0 || row.impressions < row.clicks || typeof row.position !== 'number' || !Number.isFinite(row.position) || row.position < 0) fail('GOOGLE_METRIC');
  return { clicks: row.clicks, impressions: row.impressions, averagePosition: row.position };
}
async function collectGsc(month, period, config, token, dependencies) {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(config.siteUrl)}/searchAnalytics/query`;
  const run = async dimensions => {
    const data = await request(endpoint, { token, body: gscBody(month, dimensions) }, dependencies);
    if (!Array.isArray(data.rows || []) || (data.rows || []).length >= 1000) fail('GOOGLE_TRUNCATED');
    return data.rows || [];
  };
  const summary = await run([]);
  if (!summary.length) fail('GOOGLE_EMPTY');
  if (summary.length !== 1) fail('GOOGLE_SCHEMA');
  const range = monthRange(month);
  const source = { source: 'gsc', period, status: 'complete', timeZone: 'America/Los_Angeles', productionOnly: true,
    coverage: 'selected_routes', routes: [...routes], startDate: range.start, endDate: range.end, metrics: gscMetrics(summary[0]) };
  const diagnostics = [];
  for (const [kind, dimension] of [['pages', 'page'], ['devices', 'device']]) {
    try {
      const result = await run([dimension]);
      source[kind] = result.map(row => {
        if (!Array.isArray(row.keys) || row.keys.length !== 1) fail('GOOGLE_SCHEMA');
        let key = row.keys[0];
        if (kind === 'pages') {
          const url = new URL(key);
          if (url.origin !== 'https://perfusiontools.com' || url.search || url.hash || url.username || url.password || !routes.includes(url.pathname)) fail('GOOGLE_IDENTIFIER');
          key = url.pathname;
        } else {
          key = key.toLowerCase();
          if (!['desktop', 'mobile', 'tablet'].includes(key)) fail('GOOGLE_IDENTIFIER');
        }
        return { key, metrics: gscMetrics(row) };
      });
    } catch (_) { diagnostics.push({ source: 'gsc', period, code: 'BREAKDOWN_UNAVAILABLE' }); }
  }
  // Dates contain no page/query data. Missing end-day traffic is inconclusive, so
  // conservatively mark partial rather than claiming a complete zero-traffic day.
  const dates = await run(['date']);
  if (!dates.some(row => row.keys?.[0] === range.end)) source.status = 'partial';
  return { source, diagnostics };
}
async function collectMonthly({ month, config, env = process.env, asOf, now = new Date() }, dependencies = {}) {
  const referenceDate = asOf !== undefined ? asOf : todayKst(now);
  const targetMonth = month || reportingMonth(now);
  if (monthRange(targetMonth).end >= referenceDate) fail('INCOMPLETE_MONTH');
  const token = await accessToken(env, dependencies);
  const input = { schemaVersion: 1, month: targetMonth, synthetic: false, sources: [], changes: [] }, diagnostics = [];
  for (const [period, rangeMonth] of [['current', targetMonth], ['previous', previousMonth(targetMonth)]]) {
    for (const [source, collect] of [['ga4', collectGa], ['gsc', collectGsc]]) {
      try {
        const result = await collect(rangeMonth, period, config, token, dependencies);
        if (asOf === undefined && result.source.status === 'complete' && result.source.endDate >= dateInTimeZone(now, result.source.timeZone)) {
          result.source.status = 'partial';
        }
        input.sources.push(result.source);
        diagnostics.push(...result.diagnostics);
      } catch (error) { diagnostics.push({ source, period, code: error instanceof ReportError ? error.message.match(/\[([^\]]+)\]/)[1] : 'GOOGLE_SCHEMA' }); }
    }
  }
  const report = buildReport(input, asOf !== undefined ? { asOf: referenceDate } : { now });
  return { input, report, diagnostics };
}
async function runCli(args, env = process.env) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (!['--month', '--out', '--out-root'].includes(args[index]) || !args[index + 1] || Object.hasOwn(options, args[index].slice(2))) fail('ARGUMENTS');
    options[args[index].slice(2)] = args[++index];
  }
  if (Boolean(options.out) === Boolean(options['out-root'])) fail('ARGUMENTS');
  const month = options.month || reportingMonth();
  monthRange(month);
  const output = checkOutputDirectory(options.out || path.join(options['out-root'], month));
  const config = configuration(env);
  const result = await collectMonthly({ month, config, env });
  if (!result.input.sources.length) fail('GOOGLE_NO_SOURCES');
  const directory = writeReport(result.report, output);
  fs.writeFileSync(path.join(directory, 'collection-status.json'), JSON.stringify({ month: result.input.month, diagnostics: result.diagnostics }, null, 2), { flag: 'wx', mode: 0o600 });
  const incomplete = result.input.sources.length !== 4 || result.input.sources.some(source => source.status !== 'complete') || result.diagnostics.length > 0;
  process.stdout.write(incomplete ? '보고서 생성: 일부 자료 미확인 [PARTIAL]\n' : 'GA4/GSC 월간 보고서 생성 완료; Clarity 미확인\n');
  if (incomplete) process.exitCode = 2;
}
if (require.main === module) runCli(process.argv.slice(2)).catch(error => { process.stderr.write(`${error instanceof ReportError ? error.message : '보고서 처리 실패 [GOOGLE_IO]'}\n`); process.exitCode = 1; });
module.exports = { configuration, reportingMonth, gaBody, gaRows, gscBody, request, accessToken, collectMonthly, runCli, scopes };
