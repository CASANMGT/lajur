/** Production static build for Vercel: esbuild bundle + hashed route chunks + minified assets. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copyFile = (rel, { required = true } = {}) => {
  const from = path.join(root, rel);
  if (!fs.existsSync(from)) {
    if (required) throw new Error(`Build input tidak ditemukan: ${rel}`);
    return;
  }
  const to = path.join(out, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
const copyDir = (rel, { required = true } = {}) => {
  const from = path.join(root, rel);
  if (!fs.existsSync(from)) {
    if (required) throw new Error(`Build input tidak ditemukan: ${rel}`);
    return;
  }
  fs.cpSync(from, path.join(out, rel), { recursive: true });
};

// Static public assets and files loaded dynamically at runtime.
copyFile('index.html');
copyDir('assets');
copyFile('src/print-doc.js');
copyFile('src/style-runtime.js');
copyFile('src/version.js');
copyFile('src/data/stock-13nov2026.json');
copyDir('src/vendor');
copyDir('src/styles');

// Minify static styles needed by the print popup / utility classes (served from stable URLs).
for (const rel of ['src/styles/utilities.css', 'src/styles/print.css']) {
  const source = fs.readFileSync(path.join(root, rel), 'utf8');
  const minified = await transform(source, { loader: 'css', minify: true, target: 'es2020' });
  fs.writeFileSync(path.join(out, rel), minified.code);
}

// Bundle JS with route-level code splitting (dynamic imports in src/ui/router.js).
let result;
try {
  result = await build({
    absWorkingDir: root,
    entryPoints: ['src/main.js'],
    outdir: 'public/assets/build',
    bundle: true,
    format: 'esm',
    splitting: true,
    minify: true,
    sourcemap: false,
    target: ['es2020'],
    entryNames: '[name].[hash]',
    chunkNames: 'chunks/[name].[hash]',
    metafile: true,
    logLevel: 'warning',
    external: [],
  });
} catch (err) {
  throw new Error(`esbuild gagal: ${err.message}`);
}

// Determine hashed entry from metafile.
const outputs = Object.keys(result.metafile.outputs);
const entryOutput = outputs.find((file) => /assets[\\/]build[\\/]main\.[A-Za-z0-9]+\.js$/.test(file) && !file.includes('chunks'));
if (!entryOutput) throw new Error('Output bundle main.*.js tidak ditemukan.');
const entryUrl = `/${entryOutput.replace(/\\/g, '/').replace(/^public\//, '')}`;

// Minify CSS and write hashed styles.
let cssHtml = '';
for (const [name, file] of [['tokens', 'src/styles/tokens.css'], ['app', 'src/styles/app.css']]) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const minified = await transform(source, { loader: 'css', minify: true, target: 'es2020' });
  const hash = result.metafile && (await import('node:crypto')).createHash('sha256').update(minified.code).digest('hex').slice(0, 10);
  const outRel = `assets/build/${name}.${hash}.css`;
  fs.mkdirSync(path.join(out, 'assets/build'), { recursive: true });
  fs.writeFileSync(path.join(out, outRel), minified.code);
  cssHtml += `<link rel="stylesheet" href="/${outRel}" />\n  `;
}
// Write hashed combined fonts css? Keep asset fonts.css as is (small) to preserve relative font URLs.
fs.copyFileSync(path.join(root, 'assets/fonts.css'), path.join(out, 'assets/fonts.css'));

// Rewrite index.html to use hashed bundle + hashed CSS.
const indexPath = path.join(out, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(/\s*<link rel="stylesheet" href="\/src\/styles\/tokens\.css" \/>\s*/, `\n  ${cssHtml}`);
html = html.replace(/\s*<link rel="stylesheet" href="\/src\/styles\/app\.css" \/>\s*/, '\n  ');
// Remove the local fonts.css duplicate? keep only one before tokens: html above leaves original link intact; fine.
html = html.replace(/<script type="module" src="\/src\/main\.js"><\/script>/, `<script type="module" src="${entryUrl}"></script>`);
if (/\/src\/main\.js/.test(html)) throw new Error('index.html belum memakai bundle hashed.');
fs.writeFileSync(indexPath, html);

// Security: never embed secrets or shared sync keys into client files.
if (/__LAJUR_CLOUD_DEFAULT__|x-lajur-key/i.test(html)) {
  throw new Error('Client build must not contain embedded cloud sync keys.');
}

// Write asset manifest for bundle-budget checks/debug.
const manifest = {
  generatedAt: new Date().toISOString(),
  entry: entryUrl,
  outputs: outputs.map((f) => {
    const rel = f.replace(/\\/g, '/').replace(/^public\//, '');
    return { file: `/${rel}`, bytes: fs.statSync(path.join(out, rel)).size };
  }),
};
fs.writeFileSync(path.join(out, 'assets/build/manifest.json'), JSON.stringify(manifest, null, 2));

const files = fs.readdirSync(out, { recursive: true }).length;
const entrySize = fs.statSync(path.join(out, entryOutput.replace(/^public\//, ''))).size;
console.log(`Static build ready: public/ (${files} entries, entry ${Math.round(entrySize / 1024)} KB)`);
