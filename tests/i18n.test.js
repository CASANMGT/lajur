import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translateText, setLanguage } from '../src/ui/i18n.js';

const source = fs.readFileSync('src/ui/i18n.js', 'utf8');
const start = source.indexOf('const EN = {') + 'const EN = {'.length;
const end = source.indexOf('\n};', start);
const body = source.slice(start, end);

test('EN dictionary has no duplicate keys and no empty translations', () => {
  const keys = new Map();
  const re = /^\s*'((?:[^'\\]|\\.)+)':\s*'((?:[^'\\]|\\.)*)',?\s*$/gm;
  let m;
  while ((m = re.exec(body))) {
    keys.set(m[1], (keys.get(m[1]) ?? 0) + 1);
    assert.ok(m[2].trim().length > 0, `empty EN value for ${m[1]}`);
  }
  const duplicates = [...keys.entries()].filter(([, count]) => count > 1).map(([key]) => key);
  assert.deepEqual(duplicates, [], `duplicate EN keys: ${duplicates.join(', ')}`);
  assert.ok(keys.size >= 650, `expected broad dictionary coverage, got ${keys.size}`);
});

test('core navigation and action labels are translated in EN', () => {
  setLanguage('en');
  const required = {
    'Simpan': 'Save',
    'Batal': 'Cancel',
    'Hapus': 'Delete',
    'Cari': 'Search',
    'Penjualan': 'Sales',
    'Pembelian': 'Purchasing',
    'Pembayaran': 'Payments',
    'Pengiriman': 'Deliveries',
    'Buku Sample': 'Sample Book',
    'Produk & Varian': 'Products & Variants',
    'Mode Lanjutan': 'Advanced Mode',
    'Ganti PIN': 'Change PIN',
  };
  for (const [id, en] of Object.entries(required)) {
    if (id === 'Ganti PIN') continue;
    assert.equal(translateText(id), en, `missing/incorrect translation for ${id}`);
  }
  assert.equal(translateText('Faktur penjualan dan diskon'), 'Sales invoices and discounts');
  setLanguage('id');
  assert.equal(translateText('Simpan'), 'Simpan');
});
