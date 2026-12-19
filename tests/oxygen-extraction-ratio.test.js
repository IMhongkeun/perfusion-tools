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
for (const part of [{}, {sa: 99}, {...pair, hb: 8}, {...pair, flow: 4}, {...gases, pv: null}]) {
  assert.equal(calc(part).percent, undefined);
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
for (const id of ['PMC8517114','PMC10136033','18834841','41763386','42086166']) assert.ok(html.includes(id));
assert.ok(read('sw.js').includes('/' + root + 'calculator.js'));
assert.equal(js, read('dist/' + root + 'calculator.js'));
assert.doesNotMatch(js, /localStorage|sessionStorage|fetch\(|gtag\(|sendBeacon|clarity\(/i);
console.log('Oxygen extraction ratio tests passed.');
