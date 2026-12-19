'use strict';

// Build-time Tailwind configuration.
// Pages used to load the Tailwind Play CDN (v3.4.17) with an inline `tailwind.config`
// that compiled CSS in the browser on every page view. `npm run build` now compiles the
// same configuration once into /tailwind.css (see scripts/build.js).
// The theme below is the union of the inline configs the pages used; every page used the
// same primary/accent palette and font stack, and boxShadow card/glow only add utilities.
module.exports = {
  content: [
    './*.html',
    './*/index.html',
    './*/*/index.html',
    './research/template.html',
    './main.js',
    './oxygen-extraction-ratio/calculator.js',
    './tool-workspace.js',
    './pwa.js',
    './analytics.js',
    './scripts/**/*.js',
    '!./dist/**',
    '!./node_modules/**',
    '!./next-examples/**'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Deep Navy Theme
        primary: {
          50: '#f0f4f8',
          100: '#d9e2ec',
          200: '#bcccdc',
          300: '#9fb3c8',
          400: '#829ab1',
          500: '#627d98',
          600: '#486581',
          700: '#334e68',
          800: '#243b53',
          900: '#0f172a', // Main Deep Navy
          950: '#020617'
        },
        // Aqua / Teal Accent
        accent: {
          400: '#22d3ee', // Cyan-400
          500: '#06b6d4', // Cyan-500
          600: '#0891b2'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif']
      },
      boxShadow: {
        card: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
        glow: '0 0 15px rgba(34, 211, 238, 0.3)'
      }
    }
  }
};
