'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const mainJs = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const wiringStart = mainJs.indexOf('if (hasHctCalculator) {');
const wiringEnd = mainJs.indexOf('\n  if (hasLbmCalculator) {', wiringStart);
assert(wiringStart >= 0 && wiringEnd > wiringStart, 'Predicted Hct wiring block must exist.');

const wiring = mainJs.slice(wiringStart, wiringEnd);
const preInputArray = wiring.match(/\[([^\]]+)\]\.forEach\(id => \{\s+const x = el\(id\);\s+if \(x\) x\.addEventListener\('input', updateHct\);/);
assert(preInputArray, 'Pre-CPB inputs must retain direct input-to-updateHct wiring.');

const preInputIds = Array.from(preInputArray[1].matchAll(/'([^']+)'/g), match => match[1]);
assert.deepStrictEqual(preInputIds, [
  'wt_hct', 'pre_hct', 'prime', 'rbc_units', 'rbc_unit_vol', 'rbc_hct', 'ebv_coef'
]);
assert.strictEqual(preInputIds.filter(id => id === 'prime').length, 1, '#prime must have exactly one calculator input registration.');

const wiringWithoutPreArray = wiring.replace(preInputArray[0], '');
assert(!/el\(['"]prime['"]\).*addEventListener/s.test(wiringWithoutPreArray), '#prime must not gain a duplicate direct listener.');
assert(!wiring.match(/prime[^\n]*addEventListener\('change', updateHct\)/), '#prime must remain immediate-input-only, without a calculator change listener.');

// Wheel scrolling over a focused number field must not change its value.
const wheelSource = mainJs.match(/document\.addEventListener\?\.\('wheel', (\(event\) => \{[\s\S]*?\n  \}), \{ passive: true \}\);/);
assert(wheelSource, 'Wheel guard must be registered on the document.');
const fakeDocument = { activeElement: null };
const onWheel = new Function('document', `return ${wheelSource[1]};`)(fakeDocument);
const field = (type) => ({ type, blurred: false, blur() { this.blurred = true; } });
const focused = field('number');
fakeDocument.activeElement = focused;
onWheel({ target: focused });
assert(focused.blurred, 'A focused number field drops focus before the wheel can step it.');
const unfocused = field('number');
const text = field('text');
onWheel({ target: unfocused });
fakeDocument.activeElement = text;
onWheel({ target: text });
assert(!unfocused.blurred && !text.blurred);

// Typing into an On-pump RBC product field must mark it as a manual override,
// otherwise the next Pre-CPB sync silently replaces the value.
const syncedDeclaration = mainJs.match(/const ONPUMP_SYNCED_FIELDS = [^\n]+;/);
const onPumpStart = wiring.indexOf("const onPumpSection = el('hct-onpump-mode');");
const onPumpEnd = wiring.indexOf("const usePreHctBtn", onPumpStart);
assert(syncedDeclaration && onPumpStart >= 0 && onPumpEnd > onPumpStart, 'On-pump wiring block must exist.');
const listeners = {};
const section = { addEventListener: (type, handler) => { listeners[type] = handler; } };
new Function('el', 'setHctMode', 'restoreOnPumpSyncIfCleared', 'updateHct',
  `${syncedDeclaration[0]}\n${wiring.slice(onPumpStart, onPumpEnd)}`)(
  (id) => (id === 'hct-onpump-mode' ? section : null), () => {}, () => false, () => {});
for (const type of ['input', 'change']) {
  for (const id of ['onpump_rbc_unit_vol', 'onpump_rbc_hct']) {
    const target = { id, dataset: {} };
    listeners[type]({ type, target });
    assert.strictEqual(target.dataset.manualOverride, 'true', `${id} ${type} must be kept as a manual override.`);
  }
}
const unsynced = { id: 'onpump_fluids', dataset: {} };
listeners.input({ type: 'input', target: unsynced });
assert.strictEqual(unsynced.dataset.manualOverride, undefined);

console.log('Predicted Hct interaction wiring verified.');
