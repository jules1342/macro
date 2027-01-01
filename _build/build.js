const fs = require('fs');
const path = require('path');
// Babel resolves preset names against the working directory, not against this
// script, so the preset is required by absolute path above and the build works
// from any cwd. This guard is the second half: if node_modules is genuinely
// absent, install it rather than failing with a stack trace. Deps are in
// package.json.
function ensureBabel() {
  try { require.resolve('@babel/preset-react'); require.resolve('@babel/core'); return; }
  catch (_) {}
  console.log('Babel missing from node_modules, installing...');
  require('child_process').execSync('npm install --no-save @babel/core @babel/preset-react',
    { cwd: __dirname, stdio: 'inherit' });
}
ensureBabel();
const babel = require('@babel/core');

// Paths resolve from this script, so the build runs from any working directory
// and on any machine. Layout: Macro/macro.html, Macro/_build/, Macro/app/.
const BUILD_DIR = __dirname;
const PROJECT = path.join(BUILD_DIR, '..');
const SRC = path.join(PROJECT, 'macro.html');
const OUT = path.join(PROJECT, 'app', 'index.html');

let html = fs.readFileSync(SRC, 'utf8');
const react = fs.readFileSync(path.join(BUILD_DIR, 'vendor', 'react.js'), 'utf8');
const reactDom = fs.readFileSync(path.join(BUILD_DIR, 'vendor', 'react-dom.js'), 'utf8');

// 1. Extract + precompile the JSX (strip Babel, no runtime transpile needed)
const m = html.match(/<script type="text\/babel"[^>]*>([\s\S]*?)<\/script>/);
if (!m) throw new Error('babel script block not found');
// Minified: whitespace and comments only, no renaming. The app code is about
// two thirds of the page, and the phone downloads and parses all of it.
const compiled = babel.transformSync(m[1], { presets: [[require.resolve('@babel/preset-react'), { runtime: 'classic', development: false }]], minified: true, comments: false }).code;

// The build string, read from the source before minifying changes its quotes.
const bv = m[1].match(/const BUILD_VERSION = '([^']+)'/);
if (!bv) throw new Error('BUILD_VERSION not found in macro.html');

// Sanity: compiled output must be valid JS and not contain a closing-script seq
if (/<\/script/i.test(compiled)) throw new Error('compiled code contains </script');
new Function(compiled); // throws if not parseable

// Every name the app uses must be defined. A component that a refactor removed
// still parses, and only crashes the screen that uses it: on 2026-12-29 the API
// key prompt shipped missing that way. Add a new browser API here when it is real.
const BROWSER = new Set(('arguments AbortSignal Blob File FileReader Image ImageCapture MessageChannel React ReactDOM ResizeObserver TextDecoder TextEncoder URL ' +
  'alert atob caches clearInterval clearTimeout console createImageBitmap crypto document fetch indexedDB localStorage navigator performance setInterval setTimeout window').split(' '));
const builtIn = new Set(require('vm').runInNewContext('Object.getOwnPropertyNames(globalThis)'));
babel.traverse(babel.parseSync(compiled, { sourceType: 'script', configFile: false, babelrc: false }), {
  Program(p) {
    const lost = Object.keys(p.scope.globals).filter(n => !BROWSER.has(n) && !builtIn.has(n));
    if (lost.length) throw new Error('used but not defined: ' + lost.join(', '));
  }
});

// 2. Remove the three unpkg <script src> tags
html = html.replace(/\s*<script crossorigin src="https:\/\/unpkg\.com\/react@[^"]*"><\/script>/, '');
html = html.replace(/\s*<script crossorigin src="https:\/\/unpkg\.com\/react-dom@[^"]*"><\/script>/, '');
html = html.replace(/\s*<script src="https:\/\/unpkg\.com\/@babel\/standalone[^"]*"><\/script>/, '');

// 3. Replace the babel script block with inlined React + ReactDOM + compiled app
const inlined =
  '<script>/* React 18.3.1 (inlined, no CDN) */\n' + react + '\n</script>\n' +
  '  <script>/* ReactDOM 18.3.1 (inlined, no CDN) */\n' + reactDom + '\n</script>\n' +
  '  <script>/* Macro app (precompiled, no Babel) */\n' + compiled + '\n</script>';
html = html.replace(/<script type="text\/babel"[^>]*>[\s\S]*?<\/script>/, () => inlined);

if (/unpkg\.com/.test(html)) throw new Error('unpkg reference still present after build');
if (/—/.test(html)) throw new Error('em dash found in source; remove it before shipping');

// Stamp the build into the <head>. The service worker refuses to cache a page
// without this tag, and the app compares it with its own build to offer an
// update, so a build without it must not ship.
if (!/<meta name="macro-build" content="dev" \/>/.test(html)) throw new Error('macro-build meta tag not found in macro.html');
html = html.replace(/<meta name="macro-build" content="dev" \/>/, () => '<meta name="macro-build" content="' + bv[1] + '" />');

fs.writeFileSync(OUT, html);
console.log('built', OUT);
console.log('  bytes:', html.length);
console.log('  BUILD_VERSION:', bv[1]);
