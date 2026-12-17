/** Bulk variant import from Excel/CSV rows using saveSku invariants. */

import { byId } from './core.js';
import { ensureProductForCollection, saveSku } from './master.js';

const HEADER_ALIASES = {
  product: ['PRODUK', 'PRODUKINDUK', 'KODEPRODUK', 'KODEPRODUKINDUK', 'INDUK', 'PRODUCT', 'PRODUCTCODE'],
  collection: ['KOLEKSI', 'COLLECTION', 'NAMAKOLEKSI'],
  code: ['KODEVARIAN', 'KODETAMPILAN', 'KODE', 'CODE', 'VARIANTCODE', 'SKU'],
  colourCode: ['KODEWARNA', 'COLOURCODE', 'COLORCODE', 'WARNAKODE'],
  colourName: ['NAMAWARNA', 'NAMAVARIAN', 'WARNA', 'COLOUR', 'COLOR', 'COLOURNAME', 'COLORNAME'],
  widthCm: ['LEBAR', 'LEBARCM', 'WIDTH', 'WIDTHCM'],
  buyPrice: ['HARGABELI', 'HARGABELIM', 'BUY', 'BUYPRICE'],
  sellPrice: ['HARGAJUAL', 'HARGAJUALM', 'SELL', 'SELLPRICE'],
  active: ['STATUS', 'AKTIF', 'ACTIVE'],
  swatch: ['SWATCH', 'HEX', 'WARNAHEX'],
};

const normHeader = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const clean = (value) => String(value ?? '').trim();
const parseNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = clean(value).replace(/^Rp\s*/i, '');
  if (!text) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) return Number(text.replace(/\./g, '').replace(',', '.')) || 0;
  if (/^\d+([.,]\d+)?$/.test(text)) return Number(text.replace(',', '.')) || 0;
  return Number(text.replace(/[^\d]/g, '')) || 0;
};

export const VARIANT_IMPORT_HEADERS = [
  'Kode Produk Induk', 'Koleksi', 'Kode Varian', 'Kode Warna', 'Nama Warna',
  'Lebar (cm)', 'Harga Beli', 'Harga Jual', 'Status', 'Swatch',
];

export function variantImportTemplateRows() {
  return [
    VARIANT_IMPORT_HEADERS,
    ['LUNA', 'Luna', 'Luna-03', '03', 'Ivory', 280, 70000, 125000, 'Aktif', '#E8E2D6'],
  ];
}

function headerMap(headerRow) {
  const map = {};
  const normalized = headerRow.map(normHeader);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = normalized.findIndex((cell) => aliases.includes(cell));
    if (index >= 0) map[field] = index;
  }
  return map;
}

function findProduct(db, ref) {
  const text = clean(ref);
  if (!text) return null;
  const upper = text.toUpperCase();
  return (db.products ?? []).find((p) => p.id === text || String(p.code ?? '').toUpperCase() === upper || String(p.name ?? '').toUpperCase() === upper) ?? null;
}

function findCollection(db, ref) {
  const text = clean(ref);
  if (!text) return null;
  const upper = text.toUpperCase();
  return (db.collections ?? []).find((c) => c.id === text || String(c.name ?? '').toUpperCase() === upper) ?? null;
}

/**
 * Import new variants from a 2D spreadsheet row array.
 * Rows with errors are skipped with a friendly message; valid rows are saved.
 */
export function importVariants(db, rows, user) {
  const list = Array.isArray(rows) ? rows : [];
  const headerIndex = list.findIndex((row) => Array.isArray(row) && row.some((cell) => clean(cell)));
  if (headerIndex < 0) {
    return { created: [], errors: [{ row: 0, message: 'File kosong / header tidak ditemukan.' }] };
  }
  const map = headerMap(list[headerIndex]);
  if (map.code === undefined || (map.product === undefined && map.collection === undefined)) {
    return { created: [], errors: [{ row: headerIndex + 1, message: 'Header wajib: Kode Produk Induk/Koleksi dan Kode Varian.' }] };
  }
  const created = [];
  const errors = [];
  for (let i = headerIndex + 1; i < list.length; i += 1) {
    const row = list[i];
    if (!Array.isArray(row) || !row.some((cell) => clean(cell))) continue;
    const cell = (field) => (map[field] === undefined ? '' : row[map[field]]);
    const productRef = clean(cell('product'));
    const collectionRef = clean(cell('collection'));
    const code = clean(cell('code'));
    if (!code) { errors.push({ row: i + 1, message: 'Kode varian wajib diisi.' }); continue; }
    if ((db.skus ?? []).some((s) => String(s.code ?? '').toLowerCase() === code.toLowerCase())) {
      errors.push({ row: i + 1, message: `Kode varian ${code} sudah dipakai.` });
      continue;
    }
    let product = findProduct(db, productRef);
    let collection = product
      ? byId(db.collections, product.collectionId)
      : (findCollection(db, collectionRef) ?? findCollection(db, productRef));
    if (!product && collection) product = ensureProductForCollection(db, collection.id, { user });
    if (!product || !collection) {
      errors.push({ row: i + 1, message: `Produk/Koleksi "${productRef || collectionRef}" tidak ditemukan.` });
      continue;
    }
    const codeSuffix = code.match(/(\d+)$/)?.[1] ?? '01';
    const colourCode = clean(cell('colourCode')) || codeSuffix;
    const widthRaw = clean(cell('widthCm'));
    const statusText = clean(cell('active')).toLowerCase();
    const active = !['nonaktif', 'inactive', 'dormant', '0', 'tidak'].includes(statusText);
    const swatch = clean(cell('swatch'));
    try {
      const sku = saveSku(db, {
        productId: product.id,
        collectionId: collection.id,
        code,
        colourCode,
        colourName: clean(cell('colourName')),
        widthCm: widthRaw ? parseNumber(widthRaw) : (collection.defaultWidthCm ?? 300),
        buyPrice: parseNumber(cell('buyPrice')),
        sellPrice: parseNumber(cell('sellPrice')),
        active,
        swatch: /^#[0-9a-f]{6}$/i.test(swatch) ? swatch : null,
        user,
      });
      created.push(sku);
    } catch (err) {
      errors.push({ row: i + 1, message: err.message || 'Baris tidak valid.' });
    }
  }
  return { created, errors };
}
