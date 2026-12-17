/** Static build output for Vercel: copy the app shell, assets and ES modules. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (name, { required = true } = {}) => {
  const from = path.join(root, name);
  const to = path.join(out, name);
  if (!fs.existsSync(from)) {
    if (required) throw new Error(`Build input tidak ditemukan: ${name}`);
    return;
  }
  fs.cpSync(from, to, { recursive: true });
};

copy('index.html');
copy('assets');
copy('src');
// Vendor files used by imports/printing (if present) stay local to avoid runtime CDN dependency.
copy('public-vendor', { required: false });

// Security: never embed secrets or shared sync keys into client files.
// Cloud authentication uses the server-issued HttpOnly session cookie only.
const indexPath = path.join(out, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');
if (/__LAJUR_CLOUD_DEFAULT__|x-lajur-key/i.test(html)) {
  throw new Error('Client build must not contain embedded cloud sync keys.');
}

const files = fs.readdirSync(out, { recursive: true }).length;
console.log(`Static build ready: public/ (${files} entries)`);
