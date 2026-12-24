const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const sitemapPaths = require('../sitemap-paths');
const { generateSitemap, getPageLastmod } = require('../generate-sitemap');
const { loadIssues, issuePath } = require('../scripts/research-content');
const researchIssues = loadIssues();
const researchIssueHtml = researchIssues.map(issue => fs.readFileSync(path.join(__dirname, '..', issuePath(issue), 'index.html'), 'utf8')).join('\n');

const repoRoot = path.join(__dirname, '..');
const rootSitemap = fs.readFileSync(path.join(repoRoot, 'sitemap.xml'), 'utf8');
const distSitemap = fs.readFileSync(path.join(repoRoot, 'dist', 'sitemap.xml'), 'utf8');
const redirects = fs.readFileSync(path.join(repoRoot, '_redirects'), 'utf8');
const indexHtml = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
const distIndexHtml = fs.readFileSync(path.join(repoRoot, 'dist', 'index.html'), 'utf8');
const bsaHtml = fs.readFileSync(path.join(repoRoot, 'bsa', 'index.html'), 'utf8');
const distBsaHtml = fs.readFileSync(path.join(repoRoot, 'dist', 'bsa', 'index.html'), 'utf8');
const researchHtml = fs.readFileSync(path.join(repoRoot, 'research', 'index.html'), 'utf8');

const expectedIndexablePaths = [
  '/',
  '/bsa/',
  '/lbm/',
  '/gdp/',
  '/oxygen-extraction-ratio/',
  '/heparin/',
  '/predicted-hct/',
  '/z-score/',
  '/priming-volume/',
  '/timecalc/',
  '/unit-converter/',
  '/quick-reference/',
  '/research/',
  '/cannula-pressure-drop/',
  '/circuit-pressure/',
  '/cpb-setup/',
  '/info/',
  '/privacy/',
  '/terms/',
  '/contact/',
  ...researchIssues.map(issuePath)
];
const informationalPages = ['info', 'privacy', 'terms', 'contact'];

function extractLocs(xml) {
  assert(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'Sitemap should have an XML declaration.');
  assert(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'Sitemap should include the sitemap urlset namespace.');
  assert(xml.trim().endsWith('</urlset>'), 'Sitemap should close the urlset element.');
  return Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map(match => match[1]);
}

function getLastmodForLoc(xml, loc) {
  const urlBlocks = Array.from(xml.matchAll(/<url>([\s\S]*?)<\/url>/g))
    .map((match) => match[1]);
  const block = urlBlocks.find((entry) => entry.includes(`<loc>${loc}</loc>`));
  assert(block, `Sitemap entry should exist for ${loc}.`);

  const lastmodMatch = block.match(/<lastmod>([^<]+)<\/lastmod>/);
  return lastmodMatch ? lastmodMatch[1] : null;
}

function getJsonLdNodes(html) {
  return Array.from(
    html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)
  )
    .map((match) => JSON.parse(match[1]))
    .flatMap((block) => block['@graph'] || [block]);
}


function getRouteMetaBlock(html, routePath) {
  const escapedRoute = routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`"${escapedRoute}": \\{([\\s\\S]*?)\\n      \\}`, 'm');
  const match = html.match(pattern);
  assert(match, `Route metadata for ${routePath} should exist.`);
  return match[1];
}

function assertRouteMetaIncludes(html, routePath, expectedSnippets) {
  const block = getRouteMetaBlock(html, routePath);
  expectedSnippets.forEach(snippet => {
    assert(block.includes(snippet), `${routePath} metadata should include ${snippet}.`);
  });
  return block;
}

function assertSitemapUrls(xml, label) {
  const locs = extractLocs(xml);
  expectedIndexablePaths.forEach(routePath => {
    assert(locs.includes(`https://perfusiontools.com${routePath}`), `${label} sitemap should include ${routePath}.`);
  });
}

assert.deepStrictEqual(sitemapPaths, expectedIndexablePaths, 'Sitemap path registry should contain only canonical indexable pages.');
assertSitemapUrls(rootSitemap, 'Root');
assertSitemapUrls(distSitemap, 'Dist');
assert.strictEqual(rootSitemap, distSitemap, 'Root and dist sitemap.xml should stay synchronized.');
assert.strictEqual(indexHtml, distIndexHtml, 'Root and dist index.html should stay synchronized.');
assert.strictEqual(researchHtml, fs.readFileSync(path.join(repoRoot, 'dist', 'research', 'index.html'), 'utf8'));
assert(indexHtml.includes('href="/research/"'), 'Home should link to weekly research.');
assert(researchHtml.includes('November 23–29, 2026'), 'Research issue should show its current briefing window.');
assert(researchHtml.includes('November 16–22, 2026'), 'Research archive should preserve the preceding week.');
['43066649', '42803386', '43070178'].forEach((pmid) => {
  assert(researchIssueHtml.includes(`PMID ${pmid}`), `Current research briefing should link PMID ${pmid}.`);
});
assert(researchIssueHtml.includes('First published September 28') && researchIssueHtml.includes('First published November 21'),
  'Revisited and prior-week additions must preserve their true first-online publication dates.');
assert(researchIssueHtml.includes('PMID 42985492') && researchIssueHtml.includes('PMID 42684926'), 'Research archive should link both studies reviewed in the November 15 briefing.');
assert(researchIssueHtml.includes('First published September 30') && researchIssueHtml.includes('First published September 2'), 'Revisited studies must clearly retain their actual first-online publication dates.');
assert(researchHtml.includes('October 26 – November 1, 2026'), 'Research archive should show the previous publication window.');
const researchCards = Array.from(
  researchIssueHtml.matchAll(/<article class="research-card">([\s\S]*?)<\/article>/g),
  match => match[1]
);
assert(researchCards.length > 0, 'Research page should contain at least one selected study.');
researchCards.forEach((card, index) => {
  const originalLinks = card.match(/href="https:\/\/(?:pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/|doi\.org\/10\.\d{4,9}\/[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*)"/g) || [];
  assert.strictEqual(originalLinks.length, 1, `Research study card ${index + 1} should link to exactly one original PubMed or DOI record.`);
});

const bsaUrl = 'https://perfusiontools.com/bsa/';
const rootBsaLastmod = getLastmodForLoc(rootSitemap, bsaUrl);
const distBsaLastmod = getLastmodForLoc(distSitemap, bsaUrl);
assert.strictEqual(rootBsaLastmod, distBsaLastmod);
assert.strictEqual(bsaHtml, distBsaHtml, 'Source and dist BSA HTML should remain synchronized.');

const bsaNodes = getJsonLdNodes(bsaHtml);
const bsaMedicalPage = bsaNodes.find((node) => node['@type'] === 'MedicalWebPage');
assert(bsaMedicalPage, 'BSA MedicalWebPage structured data should exist.');
assert.strictEqual(bsaMedicalPage.url, bsaUrl);
assert.strictEqual(rootBsaLastmod, bsaMedicalPage.dateModified);

for (const routePath of expectedIndexablePaths) {
  const sourcePath = path.join(repoRoot, routePath.slice(1), 'index.html');
  const sourceHtml = fs.readFileSync(sourcePath, 'utf8');
  const medicalPage = getJsonLdNodes(sourceHtml).find(node => node['@type'] === 'MedicalWebPage');
  const expectedLastmod = medicalPage && medicalPage.dateModified ? medicalPage.dateModified : null;
  assert.strictEqual(getLastmodForLoc(rootSitemap, `https://perfusiontools.com${routePath}`), expectedLastmod,
    `${routePath} lastmod should match source MedicalWebPage.dateModified, or be omitted when absent.`);
}

assert.strictEqual(generateSitemap(), rootSitemap, 'Generated sitemap should match tracked output.');
assert.strictEqual(generateSitemap(), generateSitemap(), 'Repeated generation should be byte-identical.');
const generatorSource = fs.readFileSync(path.join(repoRoot, 'generate-sitemap.js'), 'utf8');
function generateOnDate(today) {
  const context = {
    require: createRequire(path.join(repoRoot, 'generate-sitemap.js')),
    __dirname: repoRoot, module: { exports: {} },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [today])); }
      static now() { return Date.parse(today); }
    }
  };
  vm.runInNewContext(generatorSource, context);
  return context.module.exports.generateSitemap();
}
assert.strictEqual(generateOnDate('2026-10-04T00:00:00Z'), rootSitemap);
assert.strictEqual(generateOnDate('2027-01-15T00:00:00Z'), rootSitemap,
  'A later build calendar date must not change sitemap dates.');

const jsonLd = block => `<script type="application/ld+json">${JSON.stringify(block)}</script>`;
const datedPage = { '@type': 'MedicalWebPage', dateModified: '2026-10-04' };
assert.strictEqual(getPageLastmod(jsonLd(datedPage), 'fixture.html'), '2026-10-04');
assert.strictEqual(getPageLastmod(jsonLd({ '@graph': [datedPage] }), 'fixture.html'), '2026-10-04');
assert.strictEqual(getPageLastmod(jsonLd([datedPage]), 'fixture.html'), '2026-10-04');
assert.strictEqual(getPageLastmod(jsonLd({ ...datedPage, '@type': ['WebPage', 'MedicalWebPage'] }), 'fixture.html'), '2026-10-04');
assert.strictEqual(getPageLastmod('<script data-test="metadata" type=\'application/ld+json\'>' + JSON.stringify(datedPage) + '</script>', 'fixture.html'), '2026-10-04');
for (const block of [{ '@type': 'WebPage', dateModified: '2026-10-04' }, { '@type': 'MedicalWebPage' }]) {
  assert.strictEqual(getPageLastmod(jsonLd(block), 'fixture.html'), null);
}
assert.strictEqual(getPageLastmod('<html></html>', 'fixture.html'), null);
for (const dateModified of ['2026-02-29', '2026-13-01', '2026-04-31', '2026-10-04T00:00:00Z', '2026-1-4', 20261004]) {
  assert.strictEqual(getPageLastmod(jsonLd({ ...datedPage, dateModified }), 'fixture.html'), null);
}
assert.strictEqual(getPageLastmod(jsonLd({ ...datedPage, dateModified: '2028-02-29' }), 'fixture.html'), '2028-02-29');
assert.throws(() => getPageLastmod('<script type="application/ld+json">{broken}</script>', 'fixture.html'), /Malformed JSON-LD in fixture\.html/);
assert.throws(() => getPageLastmod(jsonLd(datedPage) + '<script type="application/ld+json">{broken}</script>', 'fixture.html'), /Malformed JSON-LD/,
  'Malformed later blocks must not be ignored after finding a date.');
assert.throws(() => generateSitemap(path.join(repoRoot, 'tests', 'sitemap-indexability.test.js')), /Cannot read sitemap source.*index\.html/);

// About, Privacy, Terms and Contact are standalone, indexable static pages (AdSense review needs real policy pages).
for (const page of informationalPages) {
  assert(!new RegExp(`^/${page}/?\\s+/\\s+200$`, 'm').test(redirects), `/${page}/ must not be rewritten to the home document.`);
  assert(new RegExp(`^/${page}\\s+/${page}/\\s+301$`, 'm').test(redirects), `/${page} should redirect to /${page}/.`);
  const pageHtml = fs.readFileSync(path.join(repoRoot, page, 'index.html'), 'utf8');
  const distPageHtml = fs.readFileSync(path.join(repoRoot, 'dist', page, 'index.html'), 'utf8');
  assert.strictEqual(distPageHtml, pageHtml, `/${page}/ source and dist HTML must remain synchronized.`);
  assert(pageHtml.includes(`<link rel="canonical" href="https://perfusiontools.com/${page}/" />`), `/${page}/ should self-canonicalize.`);
  assert(!/noindex/i.test(pageHtml), `/${page}/ should be indexable.`);
  assert.strictEqual((pageHtml.match(/<h1\b/g) || []).length, 1, `/${page}/ should have exactly one static h1.`);
  assert(!new RegExp(`<section id="view-${page}" class="[^"]*\\bhidden\\b`).test(pageHtml), `/${page}/ content should be visible without JavaScript.`);
  assert(!indexHtml.includes(`id="view-${page}"`), `Home document should no longer carry the /${page}/ view.`);
}
assert(indexHtml.includes('<link rel="canonical" href="https://perfusiontools.com/" />'), 'Home canonical should remain unchanged.');
// Search results cut long titles, so keep every indexed page at 60 characters or fewer.
for (const route of sitemapPaths) {
  const file = `${route.slice(1)}index.html`;
  const staticTitle = fs.readFileSync(path.join(repoRoot, file), 'utf8').match(/<title>([^<]*)<\/title>/)[1].replace(/&amp;/g, '&');
  assert(staticTitle.length <= 60, `${file} title is ${staticTitle.length} characters: ${staticTitle}`);
}

// The shared-link image must exist in both the source and the deployed output.
const shareImage = indexHtml.match(/<meta property="og:image" content="https:\/\/perfusiontools\.com\/([^"]+)"/)[1];
for (const file of [shareImage, `dist/${shareImage}`]) {
  const image = fs.readFileSync(path.join(repoRoot, file));
  assert.strictEqual(image.toString('latin1', 1, 4), 'PNG', `${file} must be a PNG`);
  assert.deepStrictEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630], `${file} must match the declared size`);
}

assert(indexHtml.includes('<title>PerfusionTools – CPB &amp; ECMO Calculators and References</title>'), 'Home title should describe the current calculator and reference offering.');
assert(indexHtml.includes('canonicalPath: "/"'), 'Home route metadata should keep canonical /.');
assert(!getRouteMetaBlock(indexHtml, '/').includes('noindex'), 'Home route metadata should remain indexable.');
assert(indexHtml.includes('"@type":"ItemList"'), 'Home ItemList JSON-LD should remain unchanged.');

assert(indexHtml.includes('<a href="/quick-reference/" data-route id="nav-quick-reference"'), 'Top navigation should link to the existing clinical reference.');
assert(indexHtml.includes('<a href="/#all-calculators-heading"'), 'Top navigation should link to the current calculator directory.');
assert(indexHtml.includes('<a href="/info/" id="nav-info"'), 'Header navigation should keep the /info/ link.');
assert(indexHtml.includes('<a href="/info/" data-route id="mob-info"'), 'Mobile navigation should keep the /info/ link.');

assert(indexHtml.includes('animate-pulse-flow'), 'The original animated blue brand mark should remain on the homepage.');
assert(indexHtml.includes('id="pt-tool-search"') && indexHtml.includes('data-clarity-mask="true"'),
  'The homepage search must be usable and masked in Clarity.');
assert(indexHtml.includes('window.PerfusionToolsCalculatorRegistry'),
  'Homepage search should reuse the existing calculator registry.');
assert(indexHtml.includes('id="featured-calculator-list"') && indexHtml.includes('id="calculator-category-list"'),
  'Quick Access and the complete calculator directory must remain visible.');
const toolSearchScript = indexHtml.match(/<script>\s*renderInitialHomeDiscovery\(\);([\s\S]*?)<\/script>/)?.[1];
assert(toolSearchScript, 'Homepage search initialization script should exist.');
assert.doesNotThrow(() => new vm.Script(toolSearchScript), 'Homepage search script must have valid JavaScript syntax.');

// Unknown URLs must return a real 404. Without a top-level 404.html, Cloudflare Pages
// treats the site as a single-page app and serves the home page with HTTP 200 (soft 404).
const notFoundHtml = fs.readFileSync(path.join(repoRoot, '404.html'), 'utf8');
assert.strictEqual(fs.readFileSync(path.join(repoRoot, 'dist', '404.html'), 'utf8'), notFoundHtml,
  'dist/404.html must be copied from the source 404.html.');
assert(/<meta name="robots" content="noindex" \/>/.test(notFoundHtml), 'The 404 page must not be indexed.');
assert(!notFoundHtml.includes('rel="canonical"'), 'The 404 page must not declare a canonical URL.');
assert(notFoundHtml.includes('href="/"'), 'The 404 page must link back to the home page.');
assert(!rootSitemap.includes('404'), 'The 404 page must not be listed in the sitemap.');
assert(indexHtml.includes('id="about-perfusiontools-heading"'), 'Home should describe the site in static HTML.');

// Home ships one static h1: the visible hero. The shared route heading (hidden on Home) is a <p>
// that main.js exposes as a level-1 heading only when a legacy route shows another view.
assert.strictEqual((indexHtml.match(/<h1\b/g) || []).length, 1, 'Home should have exactly one static h1.');
assert(/<h1 class="pt-hero-title">/.test(indexHtml), 'The visible hero title should be the Home h1.');
assert(/<p id="page-heading" /.test(indexHtml), 'The hidden Home route heading should not be a second h1.');
const mainJsSource = fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8');
assert(mainJsSource.includes("routeHeading.setAttribute('aria-level', '1');"), 'Legacy Home-document routes should keep a level-1 heading.');

// Structured-data ids and site urls use the same trailing-slash form as the canonicals.
const topLevelPages = fs.readdirSync(repoRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !['dist', 'node_modules', 'next-examples', '.git'].includes(entry.name))
  .map(entry => `${entry.name}/index.html`)
  .filter(file => fs.existsSync(path.join(repoRoot, file)));
assert(topLevelPages.length >= 15, 'Expected the calculator and information pages to be checked.');
for (const file of ['index.html', ...topLevelPages]) {
  const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
  assert(!/https:\/\/perfusiontools\.com\/[a-z-]+#/.test(html), `${file} JSON-LD ids should use the trailing-slash URL.`);
  assert(!html.includes('"url":"https://perfusiontools.com"'), `${file} site urls should end with a slash.`);
  // A visible "Last reviewed" date must match the page's structured-data dateModified.
  const reviewed = html.match(/<p id="page-last-reviewed"[^>]*>Last reviewed: <time datetime="(\d{4}-\d{2}-\d{2})">\1<\/time><\/p>/);
  if (reviewed) {
    const modified = [...html.matchAll(/"dateModified":"(\d{4}-\d{2}-\d{2})"/g)].map(match => match[1]);
    assert(modified.length > 0 && modified.every(date => date === reviewed[1]),
      `${file} JSON-LD dateModified should equal the visible Last reviewed date ${reviewed[1]}.`);
  }
}
const heparinHtml = fs.readFileSync(path.join(repoRoot, 'heparin', 'index.html'), 'utf8');
assert(heparinHtml.includes('Last reviewed: <time datetime="2026-12-13">2026-12-13</time>'),
  'Heparin shows the date it was last reviewed (2026-12-13).');



console.log('All sitemap indexability tests passed.');
