'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sourceHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const distHtml = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function getClasses(tagPattern, message) {
  const match = sourceHtml.match(tagPattern);
  assert(match, message);
  return match[1].split(/\s+/);
}

const bodyClasses = getClasses(/<body class="([^"]+)"/, 'The shared page body should exist.');
assert(bodyClasses.includes('flex') && bodyClasses.includes('flex-col'), 'Body should remain the normal-flow flex-column page shell.');
assert(bodyClasses.includes('min-h-screen'), 'Body should provide a 100vh fallback minimum height.');
assert(bodyClasses.includes('min-h-[100dvh]'), 'Body should use the visible dynamic viewport height when supported.');
assert(bodyClasses.includes('pb-[var(--bottom-nav-height)]') && bodyClasses.includes('md:pb-0'), 'Mobile bottom-nav and desktop padding behavior should remain intact.');

const wrapperClasses = getClasses(/<div class="([^"]*pt-\[var\(--header-height\)\][^"]*)">/, 'The shared header-offset content wrapper should exist.');
assert(wrapperClasses.includes('flex-1'), 'The content wrapper should expand to fill the page shell.');

const sidebarClasses = getClasses(/<aside id="desktop-sidebar" class="([^"]+)"/, 'The desktop sidebar should exist.');
assert(sidebarClasses.includes('sticky') && sidebarClasses.includes('top-[var(--header-height)]'), 'Desktop sidebar should retain its sticky header offset.');
assert(sidebarClasses.includes('self-start'), 'Desktop sidebar should size independently instead of stretching the grid row.');
assert(sidebarClasses.includes('max-h-[calc(100dvh-var(--header-height))]'), 'Desktop sidebar should use the visible viewport as its maximum height when supported.');
assert(sidebarClasses.includes('overflow-y-auto'), 'A tall desktop navigation should remain internally scrollable.');
assert(!sidebarClasses.includes('h-[calc(100vh-var(--header-height))]'), 'Desktop sidebar must not force short page wrappers to viewport height.');

const footerClasses = getClasses(/<footer class="([^"]+)"/, 'The desktop footer should exist.');
assert(footerClasses.includes('mt-auto'), 'The footer should consume remaining space after short content.');
assert(!footerClasses.includes('mt-10'), 'The footer should not add an extra fixed margin below a flex-filled short page.');
assert(!footerClasses.some(className => /^(fixed|sticky|absolute|bottom-)/.test(className)), 'The footer must remain in normal document flow.');

// Privacy, Terms and Contact are standalone static pages; each renders its card statically.
const informationalPages = { 'view-privacy': 'privacy', 'view-terms': 'terms', 'view-contact': 'contact' };
const pageHtmlByView = {};
for (const [viewId, page] of Object.entries(informationalPages)) {
  const pageHtml = fs.readFileSync(path.join(root, page, 'index.html'), 'utf8');
  pageHtmlByView[viewId] = pageHtml;
  assert(!sourceHtml.includes(`id="${viewId}"`), `${viewId} should no longer be duplicated in the home document.`);
  assert(pageHtml.includes(`id="${viewId}"`), `${viewId} should exist on /${page}/.`);
  assert.strictEqual(fs.readFileSync(path.join(root, 'dist', page, 'index.html'), 'utf8'), pageHtml, `/${page}/ source and dist should match.`);
  const pageFooter = pageHtml.match(/<footer class="([^"]+)"/);
  assert(pageFooter && pageFooter[1].split(/\s+/).includes('mt-auto'), `/${page}/ footer should consume remaining space after short content.`);
}

const informationalCardClasses = ['p-6', 'bg-white', 'dark:bg-primary-900', 'rounded-2xl', 'shadow-card', 'border', 'border-slate-200', 'dark:border-primary-800'];
for (const [viewId, pageHtml] of Object.entries(pageHtmlByView)) {
  const match = pageHtml.match(new RegExp(`<section id="${viewId}" class="([^"]+)"`));
  assert(match, `${viewId} should expose its section classes.`);
  const viewClasses = match[1].split(/\s+/);
  assert(!viewClasses.includes('hidden'), `${viewId} should be visible without JavaScript.`);
  informationalCardClasses.forEach(className => {
    assert(viewClasses.includes(className), `${viewId} should apply the shared ${className} card primitive directly to its section.`);
  });
}

const contactHtml = pageHtmlByView['view-contact'];
const contactSectionStart = contactHtml.match(/<section id="view-contact" class="([^"]+)">\s*([\s\S]{0,300})/);
assert(contactSectionStart, 'Contact section should remain present.');
assert(!contactSectionStart[2].startsWith('<div class="bg-white'), 'Contact should not retain a redundant nested card wrapper.');
assert(!contactSectionStart[1].split(/\s+/).some(className => className.startsWith('max-w-') || /^(w-|mx-|ml-|mr-)/.test(className)), 'Contact should not add a view-specific width or horizontal positioning constraint.');
assert(contactSectionStart[1].includes('flex') && contactSectionStart[1].includes('flex-col') && contactSectionStart[1].includes('gap-4'), 'Contact should preserve its internal vertical spacing on the section.');
assert(contactHtml.includes('href="mailto:admin@perfusiontools.com">admin@perfusiontools.com</a>'), 'Contact email and mailto behavior should remain unchanged.');
assert(contactHtml.includes('id="contact-copy"') && contactHtml.includes('<span>Copy Address</span>'), 'Contact Copy Address control should remain present.');
assert(contactHtml.includes('<script src="/main.js"></script>'), 'Contact page should load main.js so Copy Address stays wired.');
assert(mainJs.includes("else if (path.includes('contact')) { showSection('view-contact'); key = 'contact'; }"), 'Contact routing should remain wired.');
assert(/standaloneInformationalViews\[path\] && !el\(standaloneInformationalViews\[path\]\)\) \{\s*window\.location\.replace\(`\$\{path\}\/`\);/.test(mainJs),
  'Legacy /#info, /#privacy, /#terms and /#contact entries must load the standalone pages.');
assert(/const informationalAliases = \{ '\/faq': '\/info' \};\s*if \(informationalAliases\[path\]\) \{\s*window\.location\.replace\(`\$\{informationalAliases\[path\]\}\/`\);/.test(mainJs),
  'The /faq alias (served the About document offline) must move to /info/ instead of routing to an empty view.');
assert(sourceHtml.includes('<noscript><style>#view-home.pt-home.hidden { display: grid; }</style></noscript>'),
  'The static Home directory must be visible without JavaScript.');
assert(pageHtmlByView['view-privacy'].includes('>Privacy Policy</h1>') && pageHtmlByView['view-terms'].includes('>Terms of Use</h1>'), 'Privacy and Terms content should remain present.');
assert.strictEqual(sourceHtml, distHtml, 'Source and production index pages should remain synchronized after build.');

console.log('All informational page layout tests passed.');

const mobileCss = fs.readFileSync(path.join(root, 'mobile.css'), 'utf8');
assert(/@media \(max-width: 767px\)\s*\{\s*body > footer\.hidden\s*\{\s*display: block;/.test(mobileCss),
  'Mobile policy links must remain visible below the desktop breakpoint.');
const siteMap = fs.readFileSync(path.join(root, 'dist/sitemap.xml'), 'utf8');
for (const [, route] of siteMap.matchAll(/<loc>https:\/\/perfusiontools\.com(.*?)<\/loc>/g)) {
  const page = fs.readFileSync(path.join(root, 'dist', route, 'index.html'), 'utf8');
  const footer = page.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/)?.[0];
  assert(page.includes('href="/mobile.css"'), route);
  for (const slug of ['privacy', 'terms', 'contact']) {
    assert(footer?.includes('href="/' + slug + '/"'), route + ' needs a ' + slug + ' link');
  }
}
