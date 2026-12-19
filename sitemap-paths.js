const sitemapPaths = [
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
  '/contact/'
];

const { loadIssues, issuePath } = require('./scripts/research-content');
module.exports = [...sitemapPaths, ...loadIssues().map(issuePath)];
