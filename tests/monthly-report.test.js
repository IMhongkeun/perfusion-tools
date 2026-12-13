'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { validateInput, parseInput, buildReport, renderHtml, renderCsv, writeReport, monthRange, previousMonth } = require('../scripts/reporting/monthly-report');
const root = path.resolve(__dirname, '..');
const fixturePath = path.join(__dirname, 'fixtures/monthly-report.synthetic.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const options = { asOf: '2026-12-11' };
const fresh = () => structuredClone(fixture);
const report = buildReport(fixture, options);
const find = (source, metric, item = '전체') => report.rows.find(row => row.source === source && row.metric === metric && row.item === item);
assert.equal(find('GSC', 'CTR').current, '11%');
assert.equal(find('GSC', 'CTR').difference, '1pp');
assert.equal(find('GSC', '클릭').change, '10%');
assert.equal(find('GA4', '완료/시작 이벤트 비율').current, '125%', 'Completion event ratios must not be capped.');
assert.equal(find('GA4', '완료/시작 이벤트 비율', 'predicted_hct (onpump)').current, '150%');
assert.equal(find('GA4', '결과 0개 검색 비율').current, '25%');
assert.equal(find('GA4', '결과 0개 검색 비율').previous, '미확인', 'Zero denominator is not a zero ratio.');
assert.equal(find('GA4', '활성 사용자').current, '17', 'Use supplied monthly unique users, not page/device sums.');
assert.equal(find('Clarity', 'Dead click 세션 비율 (%)').difference, '2.5pp');
assert.equal(find('Clarity', 'Rage click 세션 비율 (%)').current, '0%');
assert.equal(find('GA4', '전체 사용자').current, '미확인');
assert.equal(previousMonth('2026-01'), '2025-12');
assert.deepEqual(monthRange('2024-02'), { start: '2024-02-01', end: '2024-02-29' });
assert.deepEqual(monthRange('2025-02'), { start: '2025-02-01', end: '2025-02-28' });
assert.throws(() => monthRange('2026-13'));
assert.throws(() => monthRange('private'));
const html = renderHtml(report);
assert(html.includes('합성 테스트 데이터 · 운영 실적이 아닙니다.'));
assert(html.includes('동일 사용자를 추적한 전환율이 아닙니다.'));
assert(html.includes('최근 24·48·72시간 API 스냅샷을 월간 데이터로 합치지 마세요.'));
assert(html.includes('default-src &#39;none&#39;') || html.includes("default-src 'none'"));
assert(!/<script|<iframe|<img|<link|https?:\/\//.test(html), 'Report must have no network or executable resources.');
assert(html.includes('America/Los_Angeles') && html.includes('Asia/Seoul') && html.includes('UTC'));
assert.equal(renderHtml(buildReport(fixture, options)), html, 'Rendering must be deterministic at the same as-of date.');
assert(renderCsv(report).startsWith('\uFEFFdataset,month,'));
assert(renderCsv(report).includes('synthetic'));
assert.deepEqual(buildReport(parseInput(JSON.stringify(fixture), 'json', options), options), report);

for (const modify of [
  data => { data.patientName = 'SYNTHETIC_PRIVATE'; },
  data => { data.sources[0].search_term = 'SYNTHETIC_PRIVATE'; },
  data => { data.sources[0].metrics.weight = 70; },
  data => { data.sources[2].pages[0].key = '/priming-volume/?weight=70'; },
  data => { data.sources[2].pages[0].key = 'https://perfusiontools.com/gdp/'; },
  data => { data.sources[2].pages[0].key = '/private-case/'; },
  data => { data.sources[2].calculators[0].key = 'circuit_pressure'; },
  data => { data.sources[2].calculators[0].mode = 'private'; },
  data => { data.sources[2].tools[0].key = 'unapproved'; },
  data => { data.sources[2].metrics.activeUsers = '17'; },
  data => { data.sources[2].metrics.views = -1; },
  data => { data.sources[2].metrics.views = Infinity; },
  data => { data.sources[2].metrics.views = NaN; },
  data => { data.sources[2].metrics.views = 1.5; },
  data => { data.sources[2].metrics.views = Number.MAX_SAFE_INTEGER + 1; },
  data => { data.sources[4].metrics.deadClickPercent = 101; },
  data => { data.sources[0].metrics.clicks = 1001; },
  data => { data.sources[2].metrics.searchNoResults = 9; },
  data => { data.sources[0].timeZone = 'SYNTHETIC_PRIVATE'; },
  data => { data.sources[0].endDate = '2026-11-31'; },
  data => { data.sources[0].startDate = '2026-10-31'; },
  data => { data.sources[0].endDate = '2026-11-20'; },
  data => { data.sources.push(data.sources[0]); },
  data => { data.sources[2].calculators.push(data.sources[2].calculators[0]); },
  data => { data.sources[4].routes.push('/timecalc/?case=private'); },
  data => { data.sources[4].routes = []; },
  data => { data.sources[0].routes = ['/gdp/']; },
  data => { data.changes = [{ date: '2026-11-15', code: '<script>' }]; },
  data => { data.changes = [{ date: '2026-11-15', code: 'P0', notes: 'private' }]; },
  data => { data.changes = [{ date: '2027-01-01', code: 'P0' }]; }
]) {
  const data = fresh(); modify(data);
  assert.throws(() => buildReport(data, options), error => !error.message.includes('SYNTHETIC_PRIVATE'));
}
assert.throws(() => parseInput('{"private": "SECRET" invalid}', 'json'), /\[JSON\]/);
assert.throws(() => parseInput('x'.repeat(2 * 1024 * 1024 + 1), 'json'), /INPUT_SIZE/);
assert.throws(() => parseInput(JSON.stringify(fixture), 'json', { ...options, month: '2026-10' }), /MONTH_MISMATCH/);
{
  const data = fresh(); data.month = '2026-12';
  assert.throws(() => buildReport(data, options));
  data.month = '2027-01'; assert.throws(() => buildReport(data, options), /FUTURE_MONTH/);
}
for (const change of [
  source => { source.productionOnly = false; },
  source => { source.productionOnly = null; },
  source => { source.timeZone = 'UTC'; },
  source => { source.coverage = 'unknown'; },
  source => { source.status = 'partial'; source.endDate = '2026-11-15'; }
]) {
  const data = fresh(); change(data.sources[2]);
  const result = buildReport(data, options);
  const row = result.rows.find(row => row.source === 'GA4' && row.metric === '활성 사용자' && row.item === '전체');
  assert.equal(row.current, '17'); assert.equal(row.difference, '미확인'); assert.equal(row.change, '미확인');
  assert(result.warnings.some(warning => warning.startsWith('GA4:')));
}
{
  const data = fresh(); data.sources[4].routes = ['/'];
  const result = buildReport(data, options);
  assert.equal(result.rows.find(row => row.source === 'Clarity' && row.metric === '세션').difference, '미확인');
}
for (const status of ['missing', 'failed']) {
  const data = fresh(); data.sources[2] = { ...data.sources[2], status, metrics: {}, pages: [], devices: [], tools: [], calculators: [] };
  const result = buildReport(data, options);
  assert.equal(result.rows.find(row => row.source === 'GA4' && row.metric === '활성 사용자' && row.item === '전체').current, '미확인');
  data.sources[2].metrics.views = 0;
  assert.throws(() => validateInput(data, options), /UNAVAILABLE_VALUES/);
}
{
  const data = { schemaVersion: 1, month: '2026-11', synthetic: false, sources: [] };
  const result = buildReport(data, options);
  assert(result.rows.every(row => row.current === '미확인'));
  assert(renderHtml(result).includes('비공개 운영 보고서'));
}

// CSV is a normalized aggregate contract, not a vendor export guessing heuristic.
const header = 'source,period,status,timeZone,productionOnly,coverage,routes,startDate,endDate,kind,key,mode,metric,value';
const csv = '\uFEFF' + header + '\r\n' + [
  'gsc,current,complete,America/Los_Angeles,true,all_routes,,2026-11-01,2026-11-30,summary,,,clicks,110',
  'gsc,current,complete,America/Los_Angeles,true,all_routes,,2026-11-01,2026-11-30,summary,,,impressions,1000',
  'gsc,current,complete,America/Los_Angeles,true,all_routes,,2026-11-01,2026-11-30,pages,/gdp/,,clicks,10',
  'ga4,current,complete,"Asia/Seoul",true,all_routes,,2026-11-01,2026-11-30,calculators,priming_volume,,starts,4',
  'clarity,current,complete,UTC,true,selected_routes,/|/quick-reference/,2026-11-01,2026-11-30,summary,,,deadClickPercent,12.5'
].join('\r\n');
const csvData = parseInput(csv, 'csv', { ...options, month: '2026-11', synthetic: true });
assert.equal(csvData.sources[0].metrics.clicks, 110);
assert.equal(csvData.sources[1].calculators[0].metrics.starts, 4);
assert.equal(csvData.sources[2].metrics.deadClickPercent, 12.5);
assert(buildReport(csvData, options).synthetic);
for (const invalid of [
  csv.replace(',110', ',=HYPERLINK("private")'), csv.replace(',110', ',-1'),
  csv.replace(',110', ',Infinity'), csv + '\r\n' + csv.split('\r\n')[1],
  csv.replace('Asia/Seoul', 'Asia/Seoul"oops'), csv.replace('pages,/gdp/', 'pages,/gdp/?case=private'),
  csv.replace('impressions', 'search_term'), csv.replace('true,all_routes,,2026-11-01', 'false,all_routes,,2026-11-01'),
  csv.replace('deadClickPercent,12.5', 'deadClickPercent,101'), csv.replace('"Asia/Seoul"', '"Asia/Seoul'),
  csv.replace('metric,value', 'metric,value,notes'), csv.replace(',,clicks,110', ',,clicks,"110,000"')
]) assert.throws(() => parseInput(invalid, 'csv', { ...options, month: '2026-11' }));
assert.throws(() => parseInput(csv, 'csv', options), /MONTH/);

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'perfusion-report-test-'));
try {
  const output = path.join(temporary, 'private-report');
  writeReport(report, output);
  assert.equal(fs.readFileSync(path.join(output, 'report.html'), 'utf8'), html);
  assert.equal(fs.readFileSync(path.join(output, 'comparison.csv'), 'utf8'), renderCsv(report));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(output).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(output, 'report.html')).mode & 0o777, 0o600);
  }
  assert.throws(() => writeReport(report, output), 'Never overwrite an existing report directory.');
  for (const directory of [root, path.join(root, 'dist/monthly-private'), path.join(root, 'data/private')])
    assert.throws(() => writeReport(report, directory), /OUTPUT_INSIDE_REPOSITORY/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(root, path.join(temporary, 'repo-link'));
    assert.throws(() => writeReport(report, path.join(temporary, 'repo-link/private')), /OUTPUT_INSIDE_REPOSITORY/);
  }
  const run = args => spawnSync(process.execPath, [path.join(root, 'scripts/reporting/monthly-report.js'), ...args], { encoding: 'utf8' });
  const success = run(['--input', fixturePath, '--out', path.join(temporary, 'cli-report')]);
  assert.equal(success.status, 0, success.stderr);
  assert(!success.stdout.includes(temporary), 'Do not log input/output paths or data.');
  fs.writeFileSync(path.join(temporary, 'bad.json'), '{"patient":"SYNTHETIC_PRIVATE_IDENTIFIER" invalid}');
  const failed = run(['--input', path.join(temporary, 'bad.json'), '--out', path.join(temporary, 'failed')]);
  assert.equal(failed.status, 1);
  assert(!failed.stderr.includes('SYNTHETIC_PRIVATE_IDENTIFIER') && !failed.stderr.includes(temporary));
  assert(!fs.existsSync(path.join(temporary, 'failed')));
  assert.equal(run(['--input', fixturePath, '--out', path.join(root, 'dist/private')]).status, 1);
  assert.equal(run(['--input', fixturePath, '--out', output]).status, 1);
  assert.equal(run(['--input', fixturePath, '--out', path.join(temporary, 'new'), '--token', 'private']).status, 1);
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
assert(!fs.existsSync(path.join(root, 'dist/report.html')));
assert(!fs.existsSync(path.join(root, 'dist/scripts/reporting')));
assert.equal(find('GSC', '평균 게재순위').change, '미확인', 'Do not assign relative growth to average rank.');
{
  const data = fresh(); data.sources[4].metrics = { sessions: 0, deadClickPercent: 0 };
  const result = buildReport(data, options);
  assert.equal(result.rows.find(row => row.source === 'Clarity' && row.metric.startsWith('Dead click')).current, '미확인');
  data.sources[4].metrics.deadClickPercent = 1;
  assert.throws(() => buildReport(data, options), /CLARITY_COUNTS/);
}
{
  const data = fresh();
  data.changes = [{ date: '2026-11-02', code: 'P0' }, { date: '2026-10-15', code: 'P1' }];
  const result = buildReport(data, options);
  assert.equal(result.changes[0].date, '2026-10-15');
  assert(renderHtml(result).includes('2026-11-02 · P0'));
}
assert(renderCsv({ ...report, rows: [{ ...report.rows[0], item: '=HYPERLINK("https://invalid.test")' }] })
  .includes("'="), 'CSV cells must not execute spreadsheet formulas.');
assert(renderHtml({ ...report, warnings: ['<script>private</script>'] }).includes('&lt;script&gt;private&lt;/script&gt;'));

for (const invalid of [null, false, 0, '']) {
  const data = fresh(); data.sources[0].metrics = invalid;
  assert.throws(() => buildReport(data, options), /SCHEMA/);
  const changed = fresh(); changed.changes = invalid;
  assert.throws(() => buildReport(changed, options), /CHANGES/);
}
{
  const data = { schemaVersion: 1, month: '2026-12', synthetic: true, sources: [{
    source: 'ga4', period: 'current', status: 'partial', timeZone: 'Asia/Seoul',
    productionOnly: null, coverage: 'unknown', startDate: '2026-12-01', endDate: '2026-12-10', metrics: { views: 4 }
  }] };
  assert(buildReport(data, options).warnings.some(warning => warning.includes('부분 기간')));
  data.sources[0].endDate = '2026-12-12';
  assert.throws(() => buildReport(data, options), /DATE_RANGE/);
}
// Month closure must be checked in each source's declared timezone, not only Asia/Seoul.
{
  const kstDec1LaNov30 = new Date('2026-11-30T15:30:00Z'); // 2026-12-01 00:30 KST, 2026-11-30 07:30 America/Los_Angeles
  const laComplete = fresh();
  assert.throws(() => validateInput(laComplete, { now: kstDec1LaNov30 }), /INCOMPLETE_MONTH/,
    'Complete November record in America/Los_Angeles must be rejected while local date is still November 30.');

  const seoulOnly = { schemaVersion: 1, month: '2026-11', synthetic: true, sources: [fresh().sources[2], fresh().sources[3]] };
  assert.equal(validateInput(seoulOnly, { now: kstDec1LaNov30 }).month, '2026-11',
    'Complete November record in Asia/Seoul is valid once Asia/Seoul reaches December 1.');

  const laPartial = fresh();
  laPartial.sources[0].status = 'partial';
  laPartial.sources[4].status = 'partial'; // UTC is also still 2026-11-30 at 15:30Z
  const partialReport = buildReport(laPartial, { now: kstDec1LaNov30 });
  assert.equal(partialReport.asOf, '2026-12-01');
  assert.equal(partialReport.rows.find(row => row.source === 'GSC' && row.metric === '클릭' && row.item === '전체').difference, '미확인');

  const laDec1 = new Date('2026-12-01T08:01:00Z'); // 2026-12-01 00:01 America/Los_Angeles
  assert.equal(buildReport(fresh(), { now: laDec1 }).month, '2026-11',
    'All sources accept complete November records once America/Los_Angeles reaches December 1.');
}
console.log('Offline monthly report validation, statistics, privacy, CSV and CLI tests passed.');
