#!/usr/bin/env node
/* Gives every Studio file a new cache tag, and lists every module in the page's import map.

   node web/scripts/studio-version.js 20270115a   stamp playground.html with a new version
   node web/scripts/studio-version.js --check     fail if a module is missing or versions differ

   The import map is what lets one tag reach every module: the modules import each other by plain
   path, and the map turns each path into its tagged address. Run this after changing any file under
   assets/js/studio or assets/css/studio, or after syncing the WorkSpec package. */
'use strict';
const fs = require('node:fs'),
  path = require('node:path');

const web = path.resolve(__dirname, '..'),
  page = path.join(web, 'playground.html');
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

function modules() {
  return walk(path.join(web, 'assets/js/studio'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `/${path.relative(web, f).split(path.sep).join('/')}`)
    .sort();
}
function importMap(html) {
  const found = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (!found) throw new Error('playground.html has no import map.');
  return JSON.parse(found[1]).imports;
}
function check(html = fs.readFileSync(page, 'utf8')) {
  const map = importMap(html),
    problems = [],
    versions = new Set([...html.matchAll(/\?v=([\w.-]+)"/g)].map((m) => m[1]));
  for (const m of modules()) if (!map[m]) problems.push(`${m} is not in the import map.`);
  for (const [m, address] of Object.entries(map)) {
    if (!fs.existsSync(path.join(web, m))) problems.push(`${m} is in the import map but does not exist.`);
    if (address.split('?')[0] !== m) problems.push(`${m} points to another file, ${address}.`);
  }
  if (versions.size !== 1)
    problems.push(`The page uses ${versions.size} versions: ${[...versions].join(', ')}.`);
  return problems;
}
function stamp(version) {
  if (!/^[\w.-]+$/.test(version)) throw new Error('A version is letters, digits, dots and dashes.');
  const lines = modules()
    .map((m) => `      "${m}": "${m}?v=${version}"`)
    .join(',\n');
  const html = fs
    .readFileSync(page, 'utf8')
    .replace(
      /(<script type="importmap">)[\s\S]*?(<\/script>)/,
      `$1\n  {\n    "imports": {\n${lines}\n    }\n  }\n  $2`
    )
    .replace(/\?v=[\w.-]+"/g, `?v=${version}"`);
  fs.writeFileSync(page, html);
}

if (require.main === module) {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Give a version, such as 20270115a, or --check.');
    process.exit(2);
  }
  if (arg !== '--check') stamp(arg);
  const problems = check();
  problems.forEach((p) => console.error(p));
  console.log(
    problems.length
      ? 'Studio’s page needs attention.'
      : `Studio’s page lists all ${modules().length} modules.`
  );
  process.exit(problems.length ? 1 : 0);
}
module.exports = { modules, importMap, check };
