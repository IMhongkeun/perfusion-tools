'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { configuration, reportingMonth, gaBody, gaRows, gscBody, request, accessToken, collectMonthly, scopes } = require('../scripts/reporting/google-monthly');
const { renderHtml } = require('../scripts/reporting/monthly-report');
const config = { propertyId: '123456789', siteUrl: 'sc-domain:perfusiontools.com' };
const env = { GOOGLE_ACCESS_TOKEN: 'SYNTHETIC_SECRET' };
const asOf = '2026-12-11';
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(data) });
function gaResponse(body, rows, metadata = {}) {
  return { metricHeaders: body.metrics.map(metric => ({ name: metric.name })), dimensionHeaders: body.dimensions,
    rowCount: rows.length, metadata: { timeZone: 'Asia/Seoul', ...metadata }, rows: rows.map(row => ({
      dimensionValues: row.d.map(value => ({ value })), metricValues: row.m.map(value => ({ value: String(value) }))
    })) };
}
function mockGoogle({ missingCustom = false, threshold = false, staleGsc = false, failGa = false } = {}) {
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer SYNTHETIC_SECRET');
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, body });
    if (url.includes('analyticsdata')) {
      if (failGa) return response({ message: 'SYNTHETIC_PRIVATE_ERROR' }, 403);
      if (url.endsWith('/metadata')) return response({ dimensions: missingCustom ? [] : ['calculator_slug', 'result_count_bucket', 'tool_slug'].map(name => ({ apiName: `customEvent:${name}` })) });
      const dimensions = body.dimensions.map(item => item.name);
      if (!dimensions.length && body.metrics.length === 4) return response(gaResponse(body, [{ d: [], m: [10, 12, 20, 30] }], threshold ? { subjectToThresholding: true } : {}));
      if (!dimensions.length) return response(gaResponse(body, [{ d: [], m: [1] }]));
      if (dimensions[0] === 'eventName') return response(gaResponse(body, [
        { d: ['calculator_start'], m: [4] }, { d: ['calculation_complete'], m: [5] },
        { d: ['internal_search'], m: [3] }, { d: ['internal_search_result_click'], m: [2] }
      ]));
      if (dimensions[0] === 'pagePath') return response(gaResponse(body, [{ d: ['/gdp/'], m: [8, 6, 7] }]));
      if (dimensions[0] === 'deviceCategory') return response(gaResponse(body, [{ d: ['mobile'], m: [20, 8, 12] }]));
      if (dimensions[0] === 'customEvent:calculator_slug') return response(gaResponse(body, [
        { d: ['priming_volume', 'calculator_start'], m: [3, 2] }, { d: ['priming_volume', 'calculation_complete'], m: [2, 1] }
      ]));
      if (dimensions[0] === 'customEvent:tool_slug') return response(gaResponse(body, [{ d: ['circuit_pressure'], m: [1] }]));
      assert.fail('Unexpected GA request');
    }
    assert(url.includes('webmasters'));
    assert.equal(body.dataState, 'final'); assert.equal(body.type, 'web');
    if (!body.dimensions.length) return response({ rows: [{ clicks: 4, impressions: 50, position: 7 }] });
    const dimension = body.dimensions[0];
    const key = dimension === 'page' ? 'https://perfusiontools.com/gdp/' : dimension === 'device' ? 'MOBILE' : staleGsc ? body.startDate : body.endDate;
    return response({ rows: [{ keys: [key], clicks: 4, impressions: 50, position: 7 }] });
  };
  return { fetch: fetcher, wait: async () => {}, calls };
}
(async () => {
  assert.deepEqual(configuration({ GA4_PROPERTY_ID: '123456789', GSC_SITE_URL: config.siteUrl }), config);
  for (const invalid of [{}, { GA4_PROPERTY_ID: '../private', GSC_SITE_URL: config.siteUrl }, { GA4_PROPERTY_ID: '1', GSC_SITE_URL: 'sc-domain:evil.test' }]) assert.throws(() => configuration(invalid));
  assert.equal(reportingMonth(new Date('2026-12-31T15:01:00Z')), '2026-12', 'Use Korea calendar month at the year boundary.');
  assert.equal(reportingMonth(new Date('2026-12-31T14:59:00Z')), '2026-11');
  assert(scopes.every(scope => scope.endsWith('.readonly')));
  const body = gaBody('2026-11', [], ['activeUsers']);
  const filters = body.dimensionFilter.andGroup.expressions;
  assert(filters.some(filter => filter.filter.fieldName === 'hostName' && filter.filter.stringFilter.value === 'perfusiontools.com'));
  const urlFilter = filters.find(filter => filter.filter.fieldName === 'pageLocation').filter.stringFilter;
  const fullRegex = new RegExp(`^(?:${urlFilter.value})$`);
  assert(fullRegex.test('https://perfusiontools.com/gdp/'));
  for (const url of ['http://perfusiontools.com/gdp/', 'https://www.perfusiontools.com/gdp/', 'https://preview.pages.dev/gdp/', 'https://perfusiontools.com/gdp/?weight=70', 'https://perfusiontools.com/gdp/#case', 'https://perfusiontools.com/private-case/']) assert(!fullRegex.test(url));
  const searchRegex = new RegExp(gscBody('2026-11', []).dimensionFilterGroups[0].filters[0].expression);
  assert(searchRegex.test('https://perfusiontools.com/'));
  assert(!searchRegex.test('https://perfusiontools.com/?q=private'));
  let called = false;
  await assert.rejects(accessToken({}, { fetch: () => { called = true; } }), /GOOGLE_AUTH_REQUIRED/);
  assert.equal(called, false);
  await assert.rejects(request('https://evil.test/', { token: 'SECRET' }, { fetch: () => { called = true; } }), /GOOGLE_ENDPOINT/);
  assert.equal(called, false);
  let refreshed = 0;
  const refreshedToken = await accessToken({ GOOGLE_OAUTH_CLIENT_ID: 'id', GOOGLE_OAUTH_CLIENT_SECRET: 'secret', GOOGLE_OAUTH_REFRESH_TOKEN: 'refresh' }, { fetch: async (url, options) => {
    refreshed++; assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.equal(new URLSearchParams(options.body).get('grant_type'), 'refresh_token');
    return response({ access_token: 'NEW_SECRET', token_type: 'Bearer' });
  } });
  assert.equal(refreshed, 1); assert.equal(refreshedToken, 'NEW_SECRET');
  const mock = mockGoogle();
  const result = await collectMonthly({ month: '2026-11', config, env, asOf }, mock);
  assert.equal(result.input.sources.length, 4);
  assert.equal(result.input.sources[0].metrics.activeUsers, 10, 'Monthly users come from a dimensionless report.');
  assert.equal(result.input.sources[0].metrics.calculatorCompletes, 5);
  assert.equal(result.input.sources[0].calculators[0].key, 'priming_volume');
  assert.equal(result.input.sources[0].calculators[0].metrics.startUsers, 2);
  assert.equal(result.input.sources[0].tools[0].key, 'circuit_pressure');
  assert.equal(result.input.sources[1].metrics.clicks, 4);
  assert.equal(result.input.sources[1].devices[0].key, 'mobile');
  assert.equal(result.input.sources[0].metrics.pwaInstalls, undefined, 'An absent event is unknown, not an invented zero.');
  assert.equal(result.diagnostics.length, 0);
  assert(!result.input.sources.some(source => source.source === 'clarity'));
  const html = renderHtml(result.report);
  assert(html.includes('Clarity 당월: 자료 미확인'));
  assert(html.includes('125%'));
  assert(!JSON.stringify(result).includes('SYNTHETIC_SECRET'));
  assert(mock.calls.every(call => !JSON.stringify(call.body).includes('search_term')));
  assert(mock.calls.filter(call => call.body?.dateRanges).every(call => call.body.dateRanges.length === 1));
  assert(mock.calls.some(call => call.body?.dateRanges?.[0].startDate === '2026-10-01'));
  for (const options of [{ missingCustom: true }, { threshold: true }, { staleGsc: true }, { failGa: true }]) {
    const collected = await collectMonthly({ month: '2026-11', config, env, asOf }, mockGoogle(options));
    if (options.missingCustom) { assert(!collected.input.sources[0].calculators); assert(collected.diagnostics.some(item => item.code === 'CALCULATOR_DIMENSION_MISSING')); }
    if (options.threshold) assert.equal(collected.input.sources[0].status, 'partial');
    if (options.staleGsc) assert.equal(collected.input.sources[1].status, 'partial');
    if (options.failGa) { assert.equal(collected.input.sources.length, 2); assert(collected.diagnostics.some(item => item.code === 'GOOGLE_PERMISSION')); }
    assert(!JSON.stringify(collected).includes('SYNTHETIC_PRIVATE_ERROR'));
  }
  const planned = gaBody('2026-11', ['pagePath'], ['eventCount']);
  const malformed = gaResponse(planned, [{ d: ['/gdp/'], m: [1] }]);
  malformed.rowCount = 2;
  assert.throws(() => gaRows(malformed, ['pagePath'], ['eventCount']), /GOOGLE_TRUNCATED/);
  const duplicate = gaResponse(planned, [{ d: ['/gdp/'], m: [1] }, { d: ['/gdp/'], m: [2] }]);
  assert.throws(() => gaRows(duplicate, ['pagePath'], ['eventCount']), /GOOGLE_DUPLICATE/);
  const invalidValue = gaResponse(planned, [{ d: ['/gdp/'], m: ['PRIVATE_VALUE'] }]);
  assert.throws(() => gaRows(invalidValue, ['pagePath'], ['eventCount']), error => !error.message.includes('PRIVATE_VALUE'));
  const baseMock = mockGoogle();
  const invalidPage = { ...baseMock, fetch: async (url, options) => {
    const response = await baseMock.fetch(url, options);
    const data = JSON.parse(await response.text());
    if (data.dimensionHeaders?.[0]?.name === 'pagePath') data.rows[0].dimensionValues[0].value = '/gdp/?SYNTHETIC_PRIVATE';
    return { ...response, text: async () => JSON.stringify(data) };
  } };
  const sanitized = await collectMonthly({ month: '2026-11', config, env, asOf }, invalidPage);
  assert(!JSON.stringify(sanitized).includes('SYNTHETIC_PRIVATE'));
  assert(!sanitized.input.sources[0].pages);
  let attempts = 0;
  const recovered = await request('https://oauth2.googleapis.com/token', {}, { wait: async () => {}, fetch: async () => ++attempts < 3 ? response({}, 429) : response({ ok: true }) });
  assert.equal(attempts, 3); assert(recovered.ok);
  attempts = 0;
  await assert.rejects(request('https://oauth2.googleapis.com/token', {}, { wait: async () => {}, fetch: async () => { attempts++; throw new Error('PRIVATE_TOKEN'); } }), error => /GOOGLE_NETWORK/.test(error.message) && !error.message.includes('PRIVATE_TOKEN'));
  assert.equal(attempts, 3);
  await assert.rejects(collectMonthly({ month: '2026-12', config, env, asOf }, mock), /INCOMPLETE_MONTH/);
  // At 2026-11-30T15:30:00Z (Dec 1 KST, Nov 30 LA), GA4 (Asia/Seoul) is complete but GSC (America/Los_Angeles) must be marked partial.
  const tzBoundary = await collectMonthly({ month: '2026-11', config, env, now: new Date('2026-11-30T15:30:00Z') }, mockGoogle());
  assert.equal(tzBoundary.input.sources.find(s => s.source === 'ga4' && s.period === 'current').status, 'complete');
  assert.equal(tzBoundary.input.sources.find(s => s.source === 'gsc' && s.period === 'current').status, 'partial');
  assert.equal(tzBoundary.report.rows.find(row => row.source === 'GSC' && row.metric === '클릭' && row.item === '전체').difference, '미확인');
  const cliParent = fs.mkdtempSync(path.join(os.tmpdir(), 'google-monthly-test-'));
  const cliOutput = path.join(cliParent, 'must-not-exist');
  const cli = spawnSync(process.execPath, [path.join(__dirname, '../scripts/reporting/google-monthly.js'), '--out', cliOutput], { encoding: 'utf8', env: { ...process.env, GA4_PROPERTY_ID: config.propertyId, GSC_SITE_URL: config.siteUrl, GOOGLE_ACCESS_TOKEN: '', GOOGLE_OAUTH_CLIENT_ID: '', GOOGLE_OAUTH_CLIENT_SECRET: '', GOOGLE_OAUTH_REFRESH_TOKEN: '' } });
  assert.equal(cli.status, 1); assert(cli.stderr.includes('GOOGLE_AUTH_REQUIRED'));
  assert(!fs.existsSync(cliOutput));
  fs.rmSync(cliParent, { recursive: true, force: true });
  const template = fs.readFileSync(path.join(__dirname, '../docs/monthly-private-workflow.example.yml'), 'utf8');
  assert(template.includes('if: github.event.repository.private == true'));
  assert(template.includes("cron: '0 0 5 * *'"));
  assert(!template.includes('pull_request:'));
  assert(template.includes('contents: read') && template.includes('REPLACE_WITH_REVIEWED_COMMIT_SHA'));
  assert(!fs.existsSync(path.join(__dirname, '../.github/workflows/monthly-private-workflow.example.yml')));
  console.log('Read-only Google monthly request planning, privacy, scope, retry and missing-data tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
