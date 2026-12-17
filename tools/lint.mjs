/** Lightweight static lint: dictionary integrity, stray debug code, unsafe handlers. */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const problems = [];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'public' || entry.name === 'vendor' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(m?js|jsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// 1. i18n dictionary: no duplicate keys, no empty values.
const i18nPath = path.join(root, 'src/ui/i18n.js');
const i18nSource = fs.readFileSync(i18nPath, 'utf8');
const start = i18nSource.indexOf('const EN = {') + 'const EN = {'.length;
const end = i18nSource.indexOf('\n};', start);
const body = i18nSource.slice(start, end);
const keys = new Map();
const entryRe = /^\s*'((?:[^'\\]|\\.)+)':\s*'((?:[^'\\]|\\.)*)',?\s*$/gm;
let match;
while ((match = entryRe.exec(body))) {
  keys.set(match[1], (keys.get(match[1]) ?? 0) + 1);
  if (!match[2].trim()) problems.push(`i18n empty translation: ${match[1]}`);
}
for (const [key, count] of keys) {
  if (count > 1) problems.push(`i18n duplicate key (${count}x): ${key}`);
}

// 2. Source hygiene (exclude vendored libraries and generated output).
const sourceFiles = [
  ...walk(path.join(root, 'src')),
  ...walk(path.join(root, 'api')),
  ...walk(path.join(root, 'server')),
];
const badPatterns = [
  [/\bdebugger\b/, 'debugger statement'],
  [/console\.log\(/, 'console.log'],
  [/\beval\s*\(/, 'eval()'],
  [/\bnew Function\s*\(/, 'new Function()'],
  [/<[^>]+\son(?:click|change|submit|input|keydown|load)\s*=/i, 'inline event handler'],
];
for (const file of sourceFiles) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (rel.startsWith('src/vendor/')) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const [pattern, label] of badPatterns) {
    if (rel === 'server/server.mjs' && label === 'console.log') continue;
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let m;
    while ((m = re.exec(text))) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(`${rel}:${line} ${label}`);
    }
  }
}

// 3. Test hygiene: no committed .only.
for (const file of [...walk(path.join(root, 'tests')), ...walk(path.join(root, 'e2e'))]) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const text = fs.readFileSync(file, 'utf8');
  if (/\b(?:test|it|describe)\.only\s*\(/.test(text)) problems.push(`${rel} contains .only()`);
}

if (problems.length) {
  console.error(`Lint failed with ${problems.length} problem(s):`);
  for (const p of problems.slice(0, 60)) console.error('  - ' + p);
  process.exit(1);
}
console.log(`Lint OK: ${keys.size} i18n entries unique, ${sourceFiles.length} source files clean.`);
