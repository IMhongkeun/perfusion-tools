'use strict';

// Same static copy pipeline as before, using Node's standard library so the
// established npm build also works on Windows without a POSIX shell.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { generateSitemap } = require('../generate-sitemap');
const { generateResearch } = require('./generate-research');
const { renderHomeDirectory } = require('./render-home-directory');
const root = path.resolve(__dirname, '..');
const researchPages = generateResearch(root);
// Home calculator directory is written into index.html before it is copied to dist.
renderHomeDirectory(root);
const output = path.join(root, 'dist');
if (path.dirname(output) !== root || path.basename(output) !== 'dist') {
  throw new Error('Build output must remain the repository dist directory.');
}
fs.rmSync(output, { recursive: true, force: true });
const pages = ['bsa', 'gdp', 'heparin', 'predicted-hct', 'lbm', 'timecalc',
  'z-score', 'quick-reference', 'research', 'cannula-pressure-drop', 'priming-volume', 'unit-converter', 'circuit-pressure', 'cpb-setup',
  'info', 'privacy', 'terms', 'contact', 'admin/feedback'];
const appIcons = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
for (const directory of ['', 'data', 'icons', ...pages]) fs.mkdirSync(path.join(output, directory), { recursive: true });
for (const file of ['index.html', '404.html', 'main.js', 'tool-workspace.js', 'analytics.js', 'pwa.js', 'mobile.css', '_redirects',
  'favicon.svg', 'manifest.webmanifest', 'ads.txt', 'data/cannula-pressure-drop.json', ...appIcons,
  ...pages.map(page => `${page}/index.html`)]) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}
for (const route of researchPages.keys()) {
  const directory = route.slice(1);
  fs.mkdirSync(path.join(output, directory), { recursive: true });
  fs.copyFileSync(path.join(root, directory, 'index.html'), path.join(output, directory, 'index.html'));
}
fs.writeFileSync(path.join(output, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: https://perfusiontools.com/sitemap.xml\n');
const sitemap = generateSitemap(root);
fs.writeFileSync(path.join(root, 'sitemap.xml'), sitemap);
fs.writeFileSync(path.join(output, 'sitemap.xml'), sitemap);
writeServiceWorker();
console.log('Static build complete.');

// The service worker version is a hash of everything it can serve, so any change to
// a page, script, or data file produces a new version automatically (no manual bumps),
// and an unchanged site keeps the same version across rebuilds.
function writeServiceWorker() {
  const versionPlaceholder = '__PERFUSIONTOOLS_BUILD_VERSION__';
  const template = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  if (template.split(versionPlaceholder).length !== 2) {
    throw new Error('sw.js must contain the build version placeholder exactly once.');
  }
  const hash = crypto.createHash('sha256');
  // Include the worker's own logic so a caching-policy change also gets a new version.
  hash.update(template);
  for (const file of listFiles(output).sort()) {
    hash.update(file);
    hash.update(fs.readFileSync(path.join(output, file)));
  }
  const buildVersion = hash.digest('hex').slice(0, 12);
  fs.writeFileSync(path.join(output, 'sw.js'), template.replace(versionPlaceholder, buildVersion));
}

function listFiles(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(directory, relative));
    else if (relative !== 'sw.js') files.push(relative);
  }
  return files;
}
