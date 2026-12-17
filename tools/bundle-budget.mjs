/** Bundle budget check: fail CI if entry or route chunks grow past agreed limits. */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const publicDir = path.join(root, 'public');
const manifestPath = path.join(publicDir, 'assets/build/manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error('Manifest build tidak ditemukan. Jalankan npm run build terlebih dahulu.');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const outputs = manifest.outputs ?? [];
const entry = outputs.find((o) => o.file === manifest.entry);
if (!entry) {
  console.error('Entry bundle tidak ditemukan di manifest.');
  process.exit(1);
}
const chunks = outputs.filter((o) => o.file.includes('/chunks/'));
const maxChunk = chunks.reduce((max, o) => (o.bytes > max.bytes ? o : max), { bytes: 0, file: '-' });
const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const cssFiles = [...indexHtml.matchAll(/href="(\/assets\/build\/[^"]+\.css)"/g)].map((m) => m[1]);
const cssBytes = cssFiles.reduce((sum, file) => sum + fs.statSync(path.join(publicDir, file)).size, 0);
const initialBytes = entry.bytes + cssBytes;

const budgets = {
  entryKb: 140,
  cssKb: 140,
  initialJsCssKb: 320,
  maxChunkKb: 200,
};
const kb = (n) => Math.round(n / 1024);
const failures = [];
if (kb(entry.bytes) > budgets.entryKb) failures.push(`Entry JS ${kb(entry.bytes)} KB > ${budgets.entryKb} KB`);
if (kb(cssBytes) > budgets.cssKb) failures.push(`Initial CSS ${kb(cssBytes)} KB > ${budgets.cssKb} KB`);
if (kb(initialBytes) > budgets.initialJsCssKb) failures.push(`Initial JS+CSS ${kb(initialBytes)} KB > ${budgets.initialJsCssKb} KB`);
if (kb(maxChunk.bytes) > budgets.maxChunkKb) failures.push(`Largest lazy chunk ${kb(maxChunk.bytes)} KB (${maxChunk.file}) > ${budgets.maxChunkKb} KB`);

console.log(`Bundle budget: entry ${kb(entry.bytes)} KB, CSS ${kb(cssBytes)} KB, initial ${kb(initialBytes)} KB, chunks ${chunks.length}, max chunk ${kb(maxChunk.bytes)} KB (${maxChunk.file})`);
if (failures.length) {
  for (const failure of failures) console.error('BUDGET FAIL:', failure);
  process.exit(1);
}
console.log('Bundle budget OK.');
