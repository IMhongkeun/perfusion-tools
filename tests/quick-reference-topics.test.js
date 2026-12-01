const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('quick-reference/index.html');
const main = read('main.js');

// Load the Quick Reference data block the page renders from.
const dataStart = main.indexOf('window.quickReferenceData = {');
const dataEnd = main.indexOf('\n};\n', dataStart) + 3;
const context = { window: {} };
vm.runInNewContext(main.slice(dataStart, dataEnd), context);
const tabIds = context.window.quickReferenceData.tabs.map(tab => tab.id);

const navStart = html.indexOf('<nav id="quick-reference-index"');
const nav = html.slice(navStart, html.indexOf('</nav>', navStart));
assert(navStart !== -1, 'Quick Reference opens with the topic index');

// Every in-page topic has exactly one card that opens it through its hash.
const topicCards = [...nav.matchAll(/<a href="#([a-z]+)" data-quick-ref-topic="([a-z]+)"/g)].map(match => [match[1], match[2]]);
assert.deepStrictEqual(topicCards.map(card => card[1]).sort(), [...tabIds].sort(), 'Each data topic has one index card');
topicCards.forEach(([hash, topic]) => assert.strictEqual(hash, topic, `Card for ${topic} must link #${topic}`));

// Topic pages sit in the same index with the same card style.
const pageCards = [...nav.matchAll(/<a href="(\/[a-z-]+\/)" class="([^"]+)"/g)];
assert.deepStrictEqual(pageCards.map(match => match[1]), ['/circuit-pressure/', '/cannula-pressure-drop/']);
const topicClass = nav.match(/data-quick-ref-topic="acp" class="([^"]+)"/)[1];
pageCards.forEach(match => assert.strictEqual(match[2], topicClass, `${match[1]} card matches the topic card style`));

// Groups, in reading order.
const groups = [...nav.matchAll(/<h3 id="quick-ref-group-[a-z]+"[^>]*>([^<]+)<\/h3>/g)].map(match => match[1]);
assert.deepStrictEqual(groups, ['Bypass management', 'Cerebral protection &amp; circulatory arrest', 'Blood management', 'Circuit &amp; cannulas']);

// Temperature management values follow STS/SCA/AmSECT 2015 [2] and EACTS 2024 [1] (reviewed 2026-12-01).
const temperature = context.window.quickReferenceData.tabs.find(tab => tab.id === 'temp');
const tempValues = Object.fromEntries(temperature.cards.map(card => [card.id, `${card.value} ${card.unit}`.trim()]));
assert.deepStrictEqual(tempValues, {
  'temp-outlet-max': '37 °C',
  'temp-cooling-gradient': '≤10 °C',
  'temp-rewarm-gradient-warm': '≤4 °C',
  'temp-rewarm-gradient-cold': '≤10 °C',
  'temp-rewarm-rate': '≤0.5 °C/min',
  'temp-sites': 'Outlet + NP/PA',
  'temp-weaning': 'No set target'
});
temperature.cards.forEach(card => {
  assert(/Class I|STS\/SCA\/AmSECT|EACTS/.test(card.info), `${card.id} states its source`);
  assert.strictEqual(card.lastReviewed, '2026-12-01');
});
const tempEvidence = html.slice(html.indexOf('<summary>Temperature management (adult CPB)</summary>'), html.indexOf('</details>', html.indexOf('<summary>Temperature management (adult CPB)</summary>')));
assert((tempEvidence.match(/<li>/g) || []).length === 8, 'Each temperature card, the site comparison and the patient-site tip have evidence entries');

// Site comparison and tips: every cited number resolves to a listed reference.
const referenceIds = new Set([...html.matchAll(/<li id="qr-ref-(\d+)"/g)].map(match => Number(match[1])));
const comparison = temperature.siteComparison;
assert.deepStrictEqual(Array.from(comparison.rows, row => row.site), ['Oxygenator arterial outlet', 'Pulmonary artery', 'Nasopharynx', 'Esophagus', 'Bladder', 'Rectum']);
const cited = [...comparison.rows.flatMap(row => row.refs), ...temperature.tips.items.flatMap(item => item.refs)];
cited.forEach(number => assert(referenceIds.has(number), `[${number}] is cited but not listed`));
[25, 26, 27, 28].forEach(number => assert(cited.includes(number), `[${number}] should be cited by the temperature topic`));
assert(/not guideline values/.test(temperature.tips.subtitle), 'Tips are labeled as interpretation, not guideline values');
assert(temperature.tips.items.some(item => /2–3°C tighter/.test(item.text)), 'Patient-site margin tip is present');
const initSource = main.slice(main.indexOf('function initQuickReference()'));
assert(initSource.includes('if (tab.siteComparison) renderQuickReferenceSiteComparison(panel, tab.siteComparison);'));
assert(initSource.includes('if (tab.tips) renderQuickReferenceTips(panel, tab.tips);'));
assert(tempEvidence.includes('href="#qr-ref-1"') && tempEvidence.includes('href="#qr-ref-2"'), 'Temperature evidence cites [1] and [2]');

// Detail view exists, starts hidden, and the old tab strip is gone.
assert(/<section id="quick-reference-detail"[^>]*hidden>/.test(html), 'Detail view starts hidden');
assert(html.includes('id="quick-reference-back"') && html.includes('id="quick-reference-panels"'));
assert(!html.includes('quick-reference-tabs') && !html.includes('quick-reference-topics') && !html.includes('quick-reference-pressure-drop-cta'));
const initStart = main.indexOf('function initQuickReference()');
const init = main.slice(initStart, main.indexOf('\n}\n', initStart));
assert(!init.includes("role', 'tab"), 'No tab roles remain');
assert(init.includes("window.addEventListener('hashchange'"), 'Hash changes switch between index and topic');
assert(init.includes('showTopic(hashTab, true);') && init.includes("} else if (!getQuickReferenceHashId()) {"),
  'Only topic hashes or an empty hash change the view');
// "All topics" may only step back in history onto the clean index entry.
assert(init.includes('openingFromCleanIndex = !getQuickReferenceHashId();'), 'Index origin is recorded only from the clean index URL');
assert(init.includes("history.replaceState({ quickReferenceFromIndex: true }, '', window.location.href);"), 'Topic entry opened from the index is marked');
assert(init.includes('if (state && state.quickReferenceFromIndex && getQuickReferenceHashTabId()) {'), 'Back steps in history only from a marked topic entry');

// Built output stays in sync.
if (fs.existsSync(path.join(root, 'dist'))) {
  assert.strictEqual(read('dist/quick-reference/index.html'), html, 'dist/quick-reference out of sync');
}

console.log('quick-reference-topics tests passed');
