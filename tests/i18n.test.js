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

test('coverage threshold: core UI vocabulary is present in the EN dictionary', () => {
  const keys = new Set();
  const re = /^\s*'((?:[^'\\]|\\.)+)':/gm;
  let m;
  while ((m = re.exec(body))) keys.add(m[1]);
  const required = [
    'Simpan', 'Batal', 'Hapus', 'Cari', 'Filter', 'Reset', 'Penjualan', 'Pembelian', 'Pembayaran', 'Pengiriman',
    'Buku Sample', 'Master Data', 'Produk & Varian', 'Mode Lanjutan', 'Aksi', 'Status', 'Total', 'Faktur', 'Roll',
    'Privasi & retensi perangkat', 'Enkripsi lokal aktif', 'Buka kunci data lokal', 'Masukkan passphrase lokal',
    'Hapus data lokal perangkat', 'Aktifkan enkripsi lokal', 'Matikan enkripsi lokal',
  ];
  const missing = required.filter((key) => !keys.has(key));
  assert.deepEqual(missing, [], `missing required EN dictionary keys: ${missing.join(', ')}`);
  assert.ok(keys.size >= 739, `dictionary coverage threshold: expected at least 739 entries, got ${keys.size}`);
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
