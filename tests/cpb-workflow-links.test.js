'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const expectedLinks = {
  bsa: ['/priming-volume/', '/gdp/', '/predicted-hct/', '/heparin/', '/lbm/', '/cpb-setup/'],
  lbm: ['/bsa/', '/gdp/'],
  'priming-volume': ['/predicted-hct/', '/gdp/', '/unit-converter/', '/cpb-setup/'],
  'predicted-hct': ['/priming-volume/', '/bsa/', '/gdp/', '/cpb-setup/'],
  gdp: ['/bsa/', '/predicted-hct/', '/cpb-setup/']
};

function getWorkflowHrefs(html, page) {
  const container = html.match(/<div[^>]*data-cpb-workflow-links[^>]*>([\s\S]*?)<\/div>/);
  assert(container, `${page} should have one contextual CPB workflow link group.`);
  assert.strictEqual((html.match(/data-cpb-workflow-links/g) || []).length, 1, `${page} should not duplicate the workflow link group.`);
  return [...container[1].matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
}

Object.entries(expectedLinks).forEach(([page, expected]) => {
  const source = fs.readFileSync(path.join(root, page, 'index.html'), 'utf8');
  const built = fs.readFileSync(path.join(root, 'dist', page, 'index.html'), 'utf8');
  const hrefs = getWorkflowHrefs(source, page);

  assert.deepStrictEqual(hrefs, expected, `${page} should link to the expected adjacent CPB workflow tools.`);
  assert.strictEqual(new Set(hrefs).size, hrefs.length, `${page} should not duplicate a related-tool destination.`);
  hrefs.forEach((href) => {
    assert(/^\/[a-z0-9-]+\/$/.test(href), `${page} should use a clean canonical internal path: ${href}`);
  });
  assert.strictEqual(built, source, `${page} source and dist HTML should remain synchronized.`);
});

for (const page of ['heparin', 'cannula-pressure-drop']) {
  const html = fs.readFileSync(path.join(root, page, 'index.html'), 'utf8');
  assert(html.includes('<a href="/cpb-setup/" class="calculator-related-link">'), `${page} should link to CPB Setup from its content.`);
}

console.log('All CPB workflow internal-link tests passed.');

// Contextual content links must resolve to existing topics and work in both directions.
const referenceTopics = {
  gdp: ['temp'],
  'predicted-hct': ['muf'],
  timecalc: ['acp', 'rcp', 'tca'],
  'unit-converter': ['acp', 'rcp']
};
const referenceHtml = fs.readFileSync(path.join(root, 'quick-reference/index.html'), 'utf8');
const toolBlock = referenceHtml.match(/<section data-clinical-tool-links[\s\S]*?<\/section>/)?.[0];
assert(toolBlock, 'Clinical Reference must provide contextual return links.');
assert.strictEqual((referenceHtml.match(/data-clinical-tool-links/g) || []).length, 1);
assert.deepStrictEqual([...toolBlock.matchAll(/href="(\/[a-z-]+\/)"/g)].map(match => match[1]),
  Object.keys(referenceTopics).map(slug => `/${slug}/`), 'Return links must match the explicitly related tools without duplicates.');
for (const [slug, topics] of Object.entries(referenceTopics)) {
  const source = fs.readFileSync(path.join(root, slug, 'index.html'), 'utf8');
  assert.strictEqual(source, fs.readFileSync(path.join(root, 'dist', slug, 'index.html'), 'utf8'));
  const block = source.match(/<section data-clinical-reference-links[\s\S]*?<\/section>/)?.[0];
  assert(block, `${slug} needs a contextual reference block.`);
  assert.strictEqual((source.match(/data-clinical-reference-links/g) || []).length, 1);
  assert.deepStrictEqual([...block.matchAll(/href="([^"]+)"/g)].map(match => match[1]),
    topics.map(topic => `/quick-reference/#${topic}`), `${slug} must use the supported topic deep links.`);
  assert(!/<(?:input|button|select|form|script|style)\b/.test(block + toolBlock), 'Content linking adds no calculator controls or executable code.');
  assert(!block.includes('data-route'), 'Topic links must retain full document navigation and their fragments.');
  for (const topic of topics) {
    assert(referenceHtml.includes(`data-quick-ref-topic="${topic}"`), `Missing reference topic ${topic}.`);
    assert(toolBlock.includes(`href="#${topic}"`), `Return context must identify ${topic}.`);
  }
  assert((block.match(/min-h-11/g) || []).length === topics.length, 'Topic links need 44px tap targets.');
}
assert(referenceHtml.includes('Interval records and unit conversions do not establish clinical targets or safe durations.'));
assert(fs.readFileSync(path.join(root, 'timecalc/index.html'), 'utf8').includes('Recorded durations do not establish safe perfusion or circulatory-arrest limits.'));
console.log('Calculator and Clinical Reference topic links resolve in both directions.');
