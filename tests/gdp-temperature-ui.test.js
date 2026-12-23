'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const gdpHtml = fs.readFileSync(path.join(__dirname, '..', 'gdp', 'index.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

assert(
  gdpHtml.includes('.gdp-temp-tile') &&
  gdpHtml.includes('min-height: 4.25rem;') &&
  gdpHtml.includes('display: flex;') &&
  gdpHtml.includes('justify-content: center;'),
  'GDP temperature context should define one shared tile class with a consistent min-height and flex alignment.'
);

assert(
  (gdpHtml.match(/class="gdp-temp-tile/g) || []).length === 3,
  'Temperature input, selected temp, and VO2 fraction should all use the shared gdp-temp-tile class.'
);

assert(
  gdpHtml.includes('items-stretch') &&
  gdpHtml.includes('grid-cols-1 min-[420px]:grid-cols-3'),
  'GDP temperature context should stretch equal-height tiles on desktop while preserving single-column mobile stacking.'
);

assert(
  gdpHtml.includes('id="gdp-temp-c"') &&
  gdpHtml.includes('id="gdp-temp-display"') &&
  gdpHtml.includes('id="gdp-vo2-fraction"'),
  'GDP temperature input and read-only display IDs should remain unchanged.'
);

assert(
  gdpHtml.indexOf('selected temp</div>') < gdpHtml.indexOf('id="gdp-temp-display"') &&
  gdpHtml.indexOf('VO₂ fraction</div>') < gdpHtml.indexOf('id="gdp-vo2-fraction"'),
  'GDP temperature result tiles should place their titles above their values.'
);

assert(
  mainJs.includes('function calculateGdpVo2Fraction(temperatureC)') &&
  mainJs.includes('return Math.pow(GDP_Q10, (temperatureC - GDP_DEFAULT_TEMPERATURE_C) / 10);'),
  'GDP VO2 temperature correction logic should remain unchanged.'
);

const disclosure = gdpHtml.match(/<details\b([^>]*\bid="gdp-temperature-reference"[^>]*)>([\s\S]*?)<\/details>/);
assert(disclosure, 'Q10 controls and results must have a native, keyboard-accessible disclosure.');
assert(!/\bopen(?:\s|=|$)/.test(disclosure[1]), 'Q10 reference should be collapsed initially.');
assert(disclosure[2].includes('<summary') && disclosure[2].includes('excluded from the target comparison above'),
  'Collapsed reference must identify its separate interpretation basis.');
for (const id of ['gdp-temp-c', 'gdp-temp-slider', 'temp-reference-flow', 'corrected-do2-floor']) {
  assert(disclosure[2].includes(`id="${id}"`), `${id} belongs inside the Q10 reference.`);
}
const primary = gdpHtml.slice(gdpHtml.indexOf('id="gdp-primary-results"'), gdpHtml.indexOf('<details id="gdp-temperature-reference"'));
for (const id of ['current-do2i', 'gdp-selected-target', 'gdp-target-difference', 'gdp-adequacy-bar', 'required-flow']) {
  assert(primary.includes(`id="${id}"`), `${id} must remain visible above the Q10 disclosure.`);
}
assert(!primary.includes('temp-reference-flow') && !primary.includes('corrected-do2-floor'),
  'Q10 result values must not be mixed into primary selected-target results.');
assert(primary.includes('not a validated clinical safety range') && primary.includes('selected target ±10%'),
  'Preserved display band must expose its numeric basis and limitations.');
for (const label of ['standard', 'high-normal', '(min)', '(pediatric)']) {
  assert(!gdpHtml.match(/id="target-pill-row"([\s\S]*?)<\/section>/)[1].includes(label),
    'Preset buttons must not suggest universal clinical standards.');
}
assert(gdpHtml.includes('adult 260 / 280 / 300; pediatric 360'), 'Preset context must remain adjacent to the controls.');
const ids = Array.from(gdpHtml.matchAll(/\bid="([^"]+)"/g), match => match[1]);
assert.strictEqual(ids.length, new Set(ids).size, 'Rearranged result and temperature sections must preserve unique IDs.');

assert(gdpHtml.includes('Q10 = 2.2 is a fixed reference value, not a validated constant.') &&
  gdpHtml.includes('https://doi.org/10.1051/ject/199123472') &&
  gdpHtml.includes('estimates below 25°C or in children go beyond that evidence'),
  'The fixed Q10 must disclose its source and evidence limits.');

// The shared range reset hides native slider parts, so the temperature slider must draw its own.
assert(/#gdp-temp-slider \{[^}]*height: 28px;[^}]*background: linear-gradient/.test(gdpHtml),
  'The temperature slider needs a visible track and height.');
for (const thumb of ['::-webkit-slider-thumb', '::-moz-range-thumb']) {
  assert(new RegExp(`#gdp-temp-slider${thumb} \\{[^}]*width: \\d+px;[^}]*background: #`).test(gdpHtml),
    `The temperature slider needs a visible ${thumb}.`);
}
console.log('All GDP temperature context UI tests passed.');
