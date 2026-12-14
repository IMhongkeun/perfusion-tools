'use strict';

// Pages must use the build-time /tailwind.css, not the Tailwind Play CDN that compiled
// CSS in the browser on every page view.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function listHtml(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!prefix && ['.git', 'node_modules', 'next-examples'].includes(entry.name)) continue;
      files.push(...listHtml(directory, relative));
    } else if (entry.name.endsWith('.html')) {
      files.push(relative);
    }
  }
  return files;
}

// Search Console verification file is not a site page.
const pages = listHtml(root).filter(file => !/^(dist\/)?naver[0-9a-f]+\.html$/.test(file));
assert(pages.length > 40, 'Expected source and dist pages to be checked.');
for (const file of pages) {
  const html = read(file);
  assert(!html.includes('cdn.tailwindcss.com'), `${file} must not load the Tailwind Play CDN.`);
  assert(!/tailwind\.config\s*=/.test(html), `${file} must not keep an inline Tailwind config.`);
  // Last in <head>, where the Play CDN injected its <style>, so page styles keep the same cascade order.
  assert(/<link rel="stylesheet" href="\/tailwind\.css" \/>\s*<\/head>/.test(html),
    `${file} must load /tailwind.css as the last element of <head>.`);
}

const css = read('tailwind.css');
assert.strictEqual(read('dist/tailwind.css'), css, 'dist/tailwind.css must match the generated source copy.');
assert(css.includes('tailwindcss v3.4.17'), 'Compiled CSS must come from the same Tailwind version the CDN served.');
for (const selector of ['.bg-primary-900 {', '.shadow-card {', '.text-accent-600 {', '.dark\\:bg-primary-950:is(.dark *) {']) {
  assert(css.includes(selector), `Compiled CSS must include ${selector} from the shared theme.`);
}
// Output stays unminified: the minifier rewrote opacity colors to rounded hsla() values
// (text-red-200/80 rendered as rgb 254,200,200 instead of the CDN's 254,202,202).
assert(css.includes('color: rgb(254 202 202 / 0.8);'), 'Opacity colors must keep the exact values the CDN produced.');
assert(!/hsla\(/.test(css), 'Compiled CSS must not contain minifier-rounded hsla() colors.');

const packageJson = JSON.parse(read('package.json'));
assert.strictEqual(packageJson.devDependencies.tailwindcss, '3.4.17', 'Tailwind compiler version must stay pinned.');

const sw = read('sw.js');
assert(sw.includes("'/tailwind.css',"), 'The service worker must precache /tailwind.css for offline styling.');
assert(!sw.includes('cdn.tailwindcss.com'), 'The service worker must not fetch the retired Tailwind CDN.');

console.log(`Tailwind build CSS tests passed: ${pages.length} pages use /tailwind.css.`);
