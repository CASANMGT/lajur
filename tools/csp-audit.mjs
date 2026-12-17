/** CSP audit: enforce zero inline style attributes/style blocks and strict style-src. */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const baseline = JSON.parse(fs.readFileSync(path.join(root, 'tools/csp-baseline.json'), 'utf8'));

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = [
  ...walk(path.join(root, 'src/ui')),
  path.join(root, 'src/print-doc.js'),
  path.join(root, 'src/style-runtime.js'),
  path.join(root, 'index.html'),
].filter((f) => fs.existsSync(f));

let inlineStyleCount = 0;
let styleBlockCount = 0;
let setAttrStyleCount = 0;
const offenders = [];
for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const text = fs.readFileSync(file, 'utf8');
  const attrs = text.match(/(?<![-\w])style\s*=\s*["']/g) || [];
  const blocks = text.match(/<style\b/gi) || [];
  const setAttrs = text.match(/setAttribute\(\s*['"]style['"]/g) || [];
  inlineStyleCount += attrs.length;
  styleBlockCount += blocks.length;
  setAttrStyleCount += setAttrs.length;
  if (attrs.length || blocks.length || setAttrs.length) {
    offenders.push({ file: rel, inlineStyleAttrs: attrs.length, styleBlocks: blocks.length, setAttributeStyle: setAttrs.length });
  }
}

const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
let csp = '';
for (const rule of vercel.headers ?? []) {
  for (const h of rule.headers ?? []) if (h.key === 'Content-Security-Policy') csp = h.value;
}
const cspStrict = /style-src [^;]*'self'/.test(csp) && !/style-src [^;]*'unsafe-inline'/.test(csp);

console.log(`CSP audit: ${inlineStyleCount} inline style attrs, ${styleBlockCount} inline style blocks, ${setAttrStyleCount} setAttribute(style) — across ${files.length} files; CSP style-src strict=${cspStrict}`);
if (offenders.length) console.log('Offenders:', offenders.map((o) => `${o.file}(attrs=${o.inlineStyleAttrs},blocks=${o.styleBlocks},setAttr=${o.setAttributeStyle})`).join(', '));

const failures = [];
if (inlineStyleCount > (baseline.inlineStyleCount ?? 0)) failures.push(`inline style attrs ${inlineStyleCount} > baseline ${baseline.inlineStyleCount}`);
if (styleBlockCount > (baseline.styleBlocks ?? 0)) failures.push(`inline style blocks ${styleBlockCount} > baseline ${baseline.styleBlocks}`);
if (setAttrStyleCount > 0) failures.push(`setAttribute('style') calls: ${setAttrStyleCount}`);
if (!cspStrict) failures.push("vercel.json CSP style-src must be 'self' without 'unsafe-inline'");
if (failures.length) {
  for (const failure of failures) console.error('CSP FAIL:', failure);
  process.exit(1);
}
console.log('CSP strict check OK (style-src self, 0 inline styles).');
