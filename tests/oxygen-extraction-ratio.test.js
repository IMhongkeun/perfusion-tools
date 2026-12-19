'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = path => fs.readFileSync(path, 'utf8');
const root = 'oxygen-extraction-ratio/';
const html = read(root + 'index.html');
const js = read(root + 'calculator.js');
const main = read('main.js');
const clamp = main.match(/^function clamp\([^]*?^}/m)[0];
const content = main.match(/^function calcCaO2\([^]*?^}/m)[0];
const calc = vm.runInNewContext([clamp, content, js, 'computeOxygenExtraction'].join('\n'));
const pair = { sa: 100, sv: 75 };
const gases = { ...pair, hb: 8, pa: 200, pv: 40 };
const close = (a, b) => assert.ok(Math.abs(a-b) < 1e-9, a + ' vs ' + b);
close(calc(pair).percent, 25);
close(calc({sa: 96, sv: 72}).percent, 25);
for (const part of [{}, {sa: 99}]) {
  assert.equal(calc(part).percent, undefined);
}
// Incomplete blood gases or flow without gases keep the saturation estimate as the result.
for (const part of [{...pair, hb: 8}, {...pair, flow: 4}, {...gases, pv: null}]) {
  const partial = calc(part);
  close(partial.percent, 25);
  assert.equal(partial.ca, undefined);
  assert.ok(partial.hint);
}
for (const bad of [{sa: 0}, {sa: 101}, {sv: 0.75}, {sv: 100}, {sa: 70}, {hb: NaN},
  {pa: Infinity}, {pv: 2000}, {flow: -1}, {bsa: 0}]) {
  assert.ok(calc({...gases, ...bad}).error);
}
assert.equal(calc(gases).delivery, undefined);
assert.equal(calc({...gases, flow: 4.5}).partial, true);
const result = calc({...gases, flow: 4.5, bsa: 1.8});
close(result.ca, 11.34);
close(result.cv, 8.164);
close(result.av, 3.176);
close(result.percent, 317.6 / 11.34);
close(result.estimate, 25);
close(result.delivery, 283.5);
close(result.consumption, 79.4);
close(result.percent, 100 * result.consumption / result.delivery);
const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1])['@graph'];
for (const type of ['MedicalWebPage','WebApplication','FAQPage','BreadcrumbList']) {
  assert.ok(graph.some(node => node['@type'] === type), type);
}
for (const id of ['PMC8517114','PMC10136033','18834841','41763386','42086166','10.1016/j.xjon.2025.101554']) assert.ok(html.includes(id));
assert.ok(read('sw.js').includes('/' + root + 'calculator.js'));
assert.equal(js, read('dist/' + root + 'calculator.js'));
assert.doesNotMatch(html, /oe-example|oe-teaching|Load example/);
assert.doesNotMatch(js, /teaching|oe-example/);
assert.match(js, /beforeunload/);
// Each history row removes with a compact × that keeps a descriptive accessible name.
assert.match(js, /remove\.textContent = '×'/);
assert.match(js, /'Remove reading ' \+ \(i \+ 1\) \+ ' at ' \+ row\.time/);
// Keep the absolutely positioned screen-reader label inside its scrollable header cell.
assert.match(html, /<th class="relative"><span class="sr-only">Remove<\/span><\/th>/);
// Analytics gets only the fixed slug and method; warnings cover the blood gas fields; the trend redraws on resize.
assert.match(js, /analyticsSlug = 'oxygen_extraction_ratio'/);
assert.match(js, /perfusionCalculatorAnalytics\?\.\[action\]\(analyticsSlug, \.\.\.args\)/);
assert.doesNotMatch(js, /trackAnalytics\([^)]*(percent|ca|cv|sa|sv|hb)\b/);
for (const key of ['hemoglobinGdl', 'venousSaturationPercent', 'arterialPo2Mmhg', 'venousPo2Mmhg']) assert.ok(js.includes("'" + key + "'"));
assert.match(js, /addEventListener\('resize'/);
assert.ok(read('analytics.js').includes("oxygen_extraction_ratio: new Set(['saturation', 'content'])"));
assert.match(html, /in-line venous monitor \(for example CDI\), confirm it was recently calibrated/);
assert.match(html, /Interpret extraction with temperature in mind/);
assert.match(html, /href="\/bsa\/" target="_blank" rel="noopener"/);
const faqText = html.match(/Is 25% a treatment threshold during CPB\?<\/summary><p>([^<]*)</)[1];
assert.ok(graph.some(node => node['@type'] === 'FAQPage' && node.mainEntity.some(item => item.acceptedAnswer.text === faqText)));
assert.doesNotMatch(js, /localStorage|sessionStorage|fetch\(|gtag\(|sendBeacon|clarity\(/i);
console.log('Oxygen extraction ratio tests passed.');
