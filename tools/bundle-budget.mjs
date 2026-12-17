/** Bundle budget check: fail CI if entry or route chunks grow past agreed raw/compressed limits. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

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
const cssFiles = [
  ...indexHtml.matchAll(/href="(\/assets\/build\/[^"]+\.css)"/g),
  ...indexHtml.matchAll(/href="(\/src\/styles\/utilities\.css)"/g),
].map((m) => m[1]);

const readAsset = (file) => fs.readFileSync(path.join(publicDir, String(file).replace(/^\//, '')));
const entryBuf = readAsset(entry.file);
const maxChunkBuf = maxChunk.file === '-' ? Buffer.alloc(0) : readAsset(maxChunk.file);
const cssBuffers = cssFiles.map(readAsset);
const cssRawBytes = cssBuffers.reduce((sum, buf) => sum + buf.length, 0);
const initialBuf = Buffer.concat([entryBuf, ...cssBuffers]);

const gzipBytes = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const brotliBytes = (buf) => zlib.brotliCompressSync(buf).length;
const kb = (n) => Math.round(n / 1024);

const raw = {
  entry: entry.bytes,
  css: cssRawBytes,
  initial: initialBuf.length,
  maxChunk: maxChunkBuf.length,
};
const gz = {
  entry: gzipBytes(entryBuf),
  css: cssBuffers.reduce((sum, buf) => sum + gzipBytes(buf), 0),
  initial: gzipBytes(initialBuf),
  maxChunk: maxChunkBuf.length ? gzipBytes(maxChunkBuf) : 0,
};
const br = {
  entry: brotliBytes(entryBuf),
  css: cssBuffers.reduce((sum, buf) => sum + brotliBytes(buf), 0),
  initial: brotliBytes(initialBuf),
  maxChunk: maxChunkBuf.length ? brotliBytes(maxChunkBuf) : 0,
};

const budgets = {
  entryKb: 140,
  cssKb: 140,
  initialJsCssKb: 320,
  maxChunkKb: 200,
  entryGzipKb: 45,
  cssGzipKb: 30,
  initialGzipKb: 70,
  maxChunkGzipKb: 60,
  entryBrotliKb: 40,
  cssBrotliKb: 25,
  initialBrotliKb: 60,
  maxChunkBrotliKb: 50,
};
const failures = [];
const check = (valueBytes, budgetKb, label) => {
  if (kb(valueBytes) > budgetKb) failures.push(`${label} ${kb(valueBytes)} KB > ${budgetKb} KB`);
};
check(raw.entry, budgets.entryKb, 'Entry JS');
check(raw.css, budgets.cssKb, 'Initial CSS');
check(raw.initial, budgets.initialJsCssKb, 'Initial JS+CSS');
check(raw.maxChunk, budgets.maxChunkKb, `Largest lazy chunk (${maxChunk.file})`);
check(gz.entry, budgets.entryGzipKb, 'Entry JS gzip');
check(gz.css, budgets.cssGzipKb, 'Initial CSS gzip');
check(gz.initial, budgets.initialGzipKb, 'Initial JS+CSS gzip');
check(gz.maxChunk, budgets.maxChunkGzipKb, 'Largest lazy chunk gzip');
check(br.entry, budgets.entryBrotliKb, 'Entry JS brotli');
check(br.css, budgets.cssBrotliKb, 'Initial CSS brotli');
check(br.initial, budgets.initialBrotliKb, 'Initial JS+CSS brotli');
check(br.maxChunk, budgets.maxChunkBrotliKb, 'Largest lazy chunk brotli');

console.log(`Bundle budget raw: entry ${kb(raw.entry)} KB, CSS ${kb(raw.css)} KB, initial ${kb(raw.initial)} KB, chunks ${chunks.length}, max chunk ${kb(raw.maxChunk)} KB (${maxChunk.file})`);
console.log(`Bundle budget gzip: entry ${kb(gz.entry)} KB, CSS ${kb(gz.css)} KB, initial ${kb(gz.initial)} KB, max chunk ${kb(gz.maxChunk)} KB`);
console.log(`Bundle budget brotli: entry ${kb(br.entry)} KB, CSS ${kb(br.css)} KB, initial ${kb(br.initial)} KB, max chunk ${kb(br.maxChunk)} KB`);
if (failures.length) {
  for (const failure of failures) console.error('BUDGET FAIL:', failure);
  process.exit(1);
}
console.log('Bundle budget OK.');
