'use strict';

// Same static copy pipeline as before, using Node's standard library so the
// established npm build also works on Windows without a POSIX shell.
const childProcess = require('node:child_process');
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
// Compile Tailwind after the generated HTML above exists, so every class it uses is scanned.
buildTailwindCss();
const output = path.join(root, 'dist');
if (path.dirname(output) !== root || path.basename(output) !== 'dist') {
  throw new Error('Build output must remain the repository dist directory.');
}
fs.rmSync(output, { recursive: true, force: true });
const pages = ['bsa', 'gdp', 'oxygen-extraction-ratio', 'heparin', 'predicted-hct', 'lbm', 'timecalc',
  'z-score', 'quick-reference', 'research', 'cannula-pressure-drop', 'priming-volume', 'unit-converter', 'circuit-pressure', 'cpb-setup',
  'info', 'privacy', 'terms', 'contact', 'admin/feedback'];
const appIcons = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
for (const directory of ['', 'data', 'icons', ...pages]) fs.mkdirSync(path.join(output, directory), { recursive: true });
for (const file of ['index.html', '404.html', 'main.js', 'oxygen-extraction-ratio/calculator.js', 'tool-workspace.js', 'analytics.js', 'pwa.js', 'mobile.css', 'tailwind.css', '_redirects',
  'favicon.svg', 'og-image.png', 'manifest.webmanifest', 'ads.txt', 'data/cannula-pressure-drop.json', ...appIcons,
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

// Pages load /tailwind.css instead of compiling Tailwind in the browser with the Play CDN.
// The pinned tailwindcss devDependency (same v3.4.17 the CDN served) compiles
// tailwind.config.js once per build. The build stops if the compiler is missing, so a
// deploy can never ship pages without their styles.
function buildTailwindCss() {
  let cliPath;
  try {
    cliPath = require.resolve('tailwindcss/lib/cli.js', { paths: [root] });
  } catch (_) {
    throw new Error('tailwindcss is not installed. Run `npm ci` before `npm run build`.');
  }
  childProcess.execFileSync(process.execPath, [cliPath,
    '--config', path.join(root, 'tailwind.config.js'),
    '--input', path.join(root, 'tailwind.input.css'),
    // No --minify: its color minification rewrites colors such as text-red-200/80 to
    // rounded hsla() values, so the rendered colors would drift from the Play CDN output.
    '--output', path.join(root, 'tailwind.css')], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
}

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
