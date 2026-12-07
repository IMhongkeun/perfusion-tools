'use strict';

// Writes the Home calculator directory into index.html as static HTML so the
// directory is readable without JavaScript (search engines, AdSense review).
// main.js stays the single source of truth: CALCULATOR_REGISTRY,
// FEATURED_CALCULATOR_ROUTES and HOME_COPY are read from it, and the markup
// mirrors createCalculatorRow()/renderCalculatorDirectory() so the runtime
// render replaces it with an identical DOM.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const featuredStart = '<!-- STATIC_FEATURED_CALCULATORS_START -->';
const featuredEnd = '<!-- STATIC_FEATURED_CALCULATORS_END -->';
const directoryStart = '<!-- STATIC_CALCULATOR_DIRECTORY_START -->';
const directoryEnd = '<!-- STATIC_CALCULATOR_DIRECTORY_END -->';

function loadHomeDirectoryData(mainJsSource) {
  const start = mainJsSource.indexOf('const CALCULATOR_REGISTRY = [');
  const end = mainJsSource.indexOf('function normalizeCalculatorPath(');
  if (start < 0 || end < 0 || end < start) {
    throw new Error('main.js must define CALCULATOR_REGISTRY, FEATURED_CALCULATOR_ROUTES and HOME_COPY before normalizeCalculatorPath().');
  }
  const block = mainJsSource.slice(start, end);
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${block}\nthis.data = { CALCULATOR_REGISTRY, FEATURED_CALCULATOR_ROUTES, HOME_COPY };`, context);
  return context.data;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Must stay in step with createCalculatorRow() in main.js.
function renderCalculatorRow(calculator, extraClass = '') {
  const className = extraClass ? `calculator-directory-row ${extraClass}` : 'calculator-directory-row';
  return `<a href="${escapeHtml(calculator.path)}" data-route="" class="${className}">`
    + '<span class="calculator-directory-icon rounded-lg bg-slate-100 dark:bg-primary-800 text-accent-600 dark:text-accent-400 inline-flex items-center justify-center text-xs font-bold" aria-hidden="true">'
    + `${escapeHtml(calculator.icon)}</span>`
    + '<span class="calculator-directory-copy">'
    + `<span class="block text-sm font-semibold text-primary-900 dark:text-white">${escapeHtml(calculator.title)}</span>`
    + `<span class="calculator-directory-description block text-xs leading-5 text-slate-600 dark:text-slate-300">${escapeHtml(calculator.description)}</span>`
    + '</span>'
    + '<span class="calculator-directory-chevron text-accent-500" aria-hidden="true">›</span>'
    + '</a>';
}

function renderFeaturedList(data) {
  const byPath = new Map(data.CALCULATOR_REGISTRY.map(calculator => [calculator.path, calculator]));
  return data.FEATURED_CALCULATOR_ROUTES
    .map(route => byPath.get(route))
    .filter(Boolean)
    .map(calculator => `            <li>${renderCalculatorRow(calculator, 'pt-tool-card')}</li>`)
    .join('\n');
}

// Must stay in step with renderCalculatorDirectory() in main.js.
function renderDirectory(data) {
  const sections = [];
  for (const [category, label] of Object.entries(data.HOME_COPY.categories)) {
    const calculators = data.CALCULATOR_REGISTRY.filter(calculator => calculator.category === category);
    if (!calculators.length) continue;
    const headingId = `calculator-category-${category}`;
    const items = calculators.map(calculator => `                <li>${renderCalculatorRow(calculator)}</li>`).join('\n');
    sections.push([
      '            <section>',
      `              <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400" id="${headingId}">${escapeHtml(label)}</h3>`,
      `              <ul class="calculator-category-grid grid gap-2" aria-labelledby="${headingId}">`,
      items,
      '              </ul>',
      '            </section>'
    ].join('\n'));
  }
  return sections.join('\n');
}

function replaceBetween(html, startMarker, endMarker, content, closingIndent) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker);
  if (start < 0 || end < 0 || end < start || html.indexOf(startMarker, start + 1) >= 0) {
    throw new Error(`index.html must contain ${startMarker} and ${endMarker} exactly once, in order.`);
  }
  return `${html.slice(0, start + startMarker.length)}\n${content}\n${closingIndent}${html.slice(end)}`;
}

function renderHomeDirectoryHtml(indexHtml, mainJsSource) {
  const data = loadHomeDirectoryData(mainJsSource);
  let html = replaceBetween(indexHtml, featuredStart, featuredEnd, renderFeaturedList(data), '            ');
  html = replaceBetween(html, directoryStart, directoryEnd, renderDirectory(data), '            ');
  return html;
}

function renderHomeDirectory(root) {
  const indexPath = path.join(root, 'index.html');
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  const mainJsSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const rendered = renderHomeDirectoryHtml(indexHtml, mainJsSource);
  if (rendered !== indexHtml) fs.writeFileSync(indexPath, rendered);
  return rendered;
}

module.exports = { renderHomeDirectory, renderHomeDirectoryHtml, loadHomeDirectoryData, renderCalculatorRow };

if (require.main === module) {
  renderHomeDirectory(path.resolve(__dirname, '..'));
}
