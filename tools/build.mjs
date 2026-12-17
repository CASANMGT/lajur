/** Static build output for Vercel: copy the app shell, assets and ES modules. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (name) => {
  const from = path.join(root, name);
  const to = path.join(out, name);
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, to, { recursive: true });
};

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const result = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[match[1]] = value;
  }
  return result;
}

copy('index.html');
copy('assets');
copy('src');

// Embed the shared cloud workspace config at build time so browsers do not need
// manual localStorage setup. The key is already browser-side per the API design.
const localEnv = readEnvFile(path.join(root, '.env.local'));
const syncKey = process.env.LAJUR_SYNC_KEY || localEnv.LAJUR_SYNC_KEY || '';
const workspace = process.env.LAJUR_CLOUD_WORKSPACE || 'lavishome';
if (syncKey && workspace) {
  const indexPath = path.join(out, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  const config = JSON.stringify({ url: '', workspace, key: syncKey, auto: true }).replace(/</g, '\\u003c');
  html = html.replace('<script type="module"', `<script>window.__LAJUR_CLOUD_DEFAULT__=${config};</script>\n  <script type="module"`);
  fs.writeFileSync(indexPath, html);
}

const files = fs.readdirSync(out, { recursive: true }).length;
console.log(`Static build ready: public/ (${files} entries)`);
