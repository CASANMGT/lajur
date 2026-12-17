/** CSP phase-1 guard: track inline style attribute usage; fail if it grows past baseline. */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const baselinePath = path.join(root, 'tools/csp-baseline.json');
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')).inlineStyleCount;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.js$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(path.join(root, 'src/ui'));
let total = 0;
const perFile = [];
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const matches = text.match(/\bstyle="/g);
  const count = matches ? matches.length : 0;
  if (count) {
    total += count;
    perFile.push({ file: path.relative(root, file).replace(/\\/g, '/'), count });
  }
}
perFile.sort((a, b) => b.count - a.count);
console.log(`CSP inline-style audit: ${total} inline style attributes in ${perFile.length} files (baseline ${baseline}).`);
console.log('Top files:', perFile.slice(0, 5).map((f) => `${f.file}=${f.count}`).join(', '));
if (total > baseline) {
  console.error(`CSP REGRESSION: inline style count ${total} exceeds baseline ${baseline}. Use CSS classes instead of adding inline styles; lower tools/csp-baseline.json when refactoring.`);
  process.exit(1);
}
console.log('CSP phase-1 baseline OK (full unsafe-inline removal still tracked as SEC-03).');
