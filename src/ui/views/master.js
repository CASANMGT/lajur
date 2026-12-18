/** Master data, kategori, gudang, cadangan data, dan matriks peran. */

import {
  esc, icon, fmt, badge, swatch, toast, openModal, field, confirmAction, downloadFile, imageToDataUrl, toCsv,
} from '../dom.js';
import { byId, uid, todayJakarta } from '../../domain/core.js';
import {
  activeWarehouses, auditTrail, createCollection, deleteCollection, driversForFleetAsset, duplicateProduct, FLEET_TYPES,
  fleetAssetsForDriver, nextProductId, renameCollection, saveDriver, saveFleetAsset, savePart, saveProduct,
  saveSku, saveTransport, saveWarehouse, setCollectionArchived, TRANSPORT_TYPES,
} from '../../domain/master.js';
import { importVariants, variantImportTemplateRows } from '../../domain/variant-import.js';
import { readSpreadsheetRows } from '../excel.js';
import {
  changeSellPrice, latestSupplierPrice, saveSupplierPrice, sellPriceAgeDays, sellPriceHistory,
  supplierPriceHistory, suppliersOfItem,
} from '../../domain/pricing.js';
import { procureSampleStock } from '../../domain/crm.js';
import { isSupplierActive } from '../../domain/purchasing.js';
import { APP_VERSION, SCHEMA_VERSION } from '../../version.js';
import { pageHead, statCard, can, warehouseOf, warehouseOptions } from './common.js';

import {
  openCategory, openDriver, openFleet, openRenameCategory, openTransport, openWarehouse, renderCategories,
  renderDrivers, renderWarehouses,
} from './master-ops.js';
export { renderOperational, mountOperational } from './master-ops.js';
const MASTER_TABS = [
  ['produk', 'Produk & Varian'], ['sampel', 'Buku Sample'],
];
const LEGACY_TABS = {
  kategori: 'produk', produk: 'produk', varian: 'produk', part: 'produk', katalog: 'produk',
  sampel: 'sampel', 'buku-sample': 'sampel', buku: 'sampel',
};

let tab = 'produk';
let productGroupFilter = 'all';

const PRODUCT_CATEGORY_TABS = [
  ['all', 'Semua Produk'],
  ['kain-utuh', 'Kain Utuh'],
  ['buku-sample', 'Buku Sample'],
  ['lainnya', 'Lainnya'],
];

export function render(ctx) {
  const { db, role } = ctx;
  const requested = ctx.route.query?.tab;
  if (requested) {
    const mapped = LEGACY_TABS[requested];
    tab = mapped && MASTER_TABS.some(([k]) => k === mapped) ? mapped : 'produk';
  } else {
    tab = 'produk';
  }
  const actions = role === 'manager' ? `
    <div class="menu-wrap" data-master-kelola-wrap>
      <button class="btn" type="button" data-act="master-kelola" aria-haspopup="true" aria-expanded="false">Kelola ${icon('chevron')}</button>
      <div class="menu-panel" data-master-kelola-menu hidden>
        <button class="menu-item" type="button" data-act="new-collection">${icon('folder')} Tambah koleksi</button>
        <button class="menu-item" type="button" data-act="manage-collections">${icon('settings')} Kelola koleksi</button>
        <button class="menu-item" type="button" data-act="manage-types">${icon('layers')} Tipe &amp; satuan</button>
      </div>
    </div>
    <button class="btn btn-primary" type="button" data-act="new-product">${icon('plus')} Tambah Produk</button>` : '';
  return `
    <div class="page-head">
      <div>
        <div class="pay-head-row">
          <h1>Produk &amp; Varian</h1>
          <div class="tabs master-tabs" role="tablist" aria-label="Produk &amp; Varian">
            ${MASTER_TABS.map(([k, label]) => `<button class="tab" role="tab" aria-selected="${tab === k}" data-tab="${k}">${esc(label)}</button>`).join('')}
          </div>
        </div>
        <p class="sub">Kelola produk utama dan varian produk Lavishome. Varian selalu dikelola di bawah produk induknya.</p>
      </div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ''}
    </div>
    ${tab === 'produk' ? renderProducts(ctx) : ''}
    ${tab === 'sampel' ? renderSampleStock(ctx) : ''}`;
}

function supplierNames(db, item) {
  const list = suppliersOfItem(db, item);
  if (!list.length) return '<span class="muted">—</span>';
  return list.slice(0, 3).map((s) => `<div class="small">${esc(s.code)} · ${esc(s.name)}</div>`).join('')
    + (list.length > 3 ? `<div class="xs muted">+${list.length - 3} pemasok</div>` : '');
}

function latestPriceNote(db, item) {
  const latest = latestSupplierPrice(db, item);
  if (!latest) return '';
  const supplier = byId(db.suppliers, latest.supplierId);
  return `<div class="xs muted">${esc(supplier?.code ?? '')} · ${esc(latest.currency ?? 'IDR')} ${Number(latest.price).toLocaleString('id-ID')} · ${esc(latest.validFrom ?? '')}</div>`;
}

function variantsOfProduct(db, product) {
  return db.skus.filter((s) => s.productId === product.id || (!s.productId && s.collectionId === product.collectionId));
}

function productOfSku(db, sku) {
  return (db.products ?? []).find((p) => p.id === sku.productId)
    ?? (db.products ?? []).find((p) => p.collectionId === sku.collectionId)
    ?? null;
}

function unitLabel(unit) {
  const labels = {
    m: 'Meter (m)',
    roll: 'Roll',
    yd: 'Yard (yd)',
    cm: 'Centimeter (cm)',
    in: 'Inci (in)',
    pcs: 'Pcs',
  };
  return labels[unit] ?? unit ?? 'm';
}

function clothTypeForCategory(category) {
  const name = String(category?.name ?? '').trim();
  if (!name) return '';
  if (/rel|aksesori|accessor/i.test(name)) return 'Aksesori';
  if (/motor|otomasi|automation/i.test(name)) return 'Otomasi';
  return name;
}

function productGroupKey(product, collection, category) {
  const haystack = `${category?.name ?? ''} ${product.clothType ?? ''} ${collection?.clothType ?? ''}`.toLowerCase();
  if (/sample|sampel/.test(haystack)) return 'buku-sample';
  if (/rel|aksesori|motor|otomasi|part|spare/.test(haystack)
    || ['cat-part', 'cat-motor'].includes(product.categoryId ?? collection?.categoryId)) return 'lainnya';
  return 'kain-utuh';
}

function nextVariantCode(db, product) {
  const base = String(product?.code || product?.name || 'VAR')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 16) || 'VAR';
  const used = new Set((db.skus ?? []).map((s) => String(s.code ?? '').toLowerCase()));
  const suffixFor = (index) => {
    let n = index;
    let out = '';
    do {
      out = String.fromCharCode(65 + (n % 26)) + out;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return out;
  };
  let index = 0;
  let suffix;
  let code;
  do {
    suffix = suffixFor(index);
    code = `${base}-${suffix}`;
    index += 1;
  } while (used.has(code.toLowerCase()));
  return { code, colourCode: suffix };
}

function renderProducts(ctx) {
  const { db, role } = ctx;
  const products = [...(db.products ?? [])].sort((a, b) => String(a.code).localeCompare(String(b.code), 'id', { sensitivity: 'base' }));
  const groupCounts = { 'kain-utuh': 0, 'buku-sample': 0, lainnya: 0 };
  const groupsByProduct = new Map();
  for (const product of products) {
    const collection = byId(db.collections, product.collectionId);
    const category = byId(db.categories, product.categoryId ?? collection?.categoryId);
    const key = productGroupKey(product, collection, category);
    groupsByProduct.set(product.id, key);
    groupCounts[key] = (groupCounts[key] ?? 0) + 1;
  }
  const tableBody = products.map((product) => {
    const variants = variantsOfProduct(db, product).sort((a, b) => String(a.code).localeCompare(String(b.code), 'id', { sensitivity: 'base' }));
    const collection = byId(db.collections, product.collectionId);
    const category = byId(db.categories, product.categoryId ?? collection?.categoryId);
    const groupKey = groupsByProduct.get(product.id) ?? 'kain-utuh';
    const groupLabel = PRODUCT_CATEGORY_TABS.find(([key]) => key === groupKey)?.[1] ?? 'Lainnya';
    const productSearch = [product.code, product.name, product.brand, collection?.name, product.clothType, category?.name].filter(Boolean).join(' ').toLowerCase();
    const firstImage = variants.find((v) => v.image)?.image;
    const thumb = firstImage
      ? `<img src="${esc(firstImage)}" alt="" class="prod-thumb prod-thumb-img" />`
      : `<span class="prod-thumb" aria-hidden="true">${icon('layers')}</span>`;
    return `<tbody class="prod-hier-product" data-product-card data-prod-group="${groupKey}" data-collection="${esc(product.collectionId ?? '')}" data-status="${product.active === false ? 'inactive' : 'active'}" data-product-search="${esc(productSearch)}">
      <tr class="prod-row">
        <td>
          <div class="cell-main prod-name-cell">
            ${thumb}
            <div class="txt">
              <button class="prod-expand-btn" type="button" data-toggle-product-row aria-expanded="false" aria-controls="prod-detail-${esc(product.id)}">
                <span class="prod-chev" aria-hidden="true">▸</span>
                <strong>${esc(product.name)}</strong>
              </button>
              <span class="xs muted">${esc(product.brand || 'Tanpa brand')} · ${esc(product.clothType || collection?.clothType || '—')}${collection?.archived ? ' · Arsip' : ''}</span>
            </div>
          </div>
        </td>
        <td><span class="mono prod-code">${esc(product.code)}</span></td>
        <td><span class="prod-cat-pill">${esc(category?.name ?? groupLabel)}</span></td>
        <td class="num"><span class="prod-var-count">${variants.length}</span> <span class="xs muted">varian</span></td>
        <td>${product.active === false ? badge('Nonaktif', 'danger', { dot: false }) : badge('Aktif', 'ok', { dot: false })}</td>
        <td class="right">
          <div class="pay-actions-cell prod-summary-actions">
            ${role === 'manager' ? `<button class="btn btn-sm" type="button" data-add-variant="${esc(product.id)}">${icon('plus')} Tambah varian</button>
            <div class="menu-wrap">
              <button class="btn btn-sm btn-ghost prod-more-btn" type="button" data-prod-more aria-haspopup="true" aria-expanded="false" title="Aksi produk">${icon('more')}</button>
              <div class="menu-panel" data-prod-menu hidden>
                <button class="menu-item" type="button" data-edit-product="${esc(product.id)}">${icon('pencil')} Edit produk</button>
                <button class="menu-item" type="button" data-edit-collection-card="${esc(product.collectionId)}">${icon('layers')} Edit koleksi</button>
                <button class="menu-item" type="button" data-duplicate-product="${esc(product.id)}">${icon('copy')} Duplikat produk</button>
                <button class="menu-item u-497726e8" type="button" data-toggle-product="${esc(product.id)}">${icon(product.active === false ? 'play' : 'pause')} ${product.active === false ? 'Aktifkan produk' : 'Nonaktifkan produk'}</button>
              </div>
            </div>` : `<a class="btn btn-sm" href="#/stok?collection=${encodeURIComponent(product.collectionId ?? '')}">Lihat stok</a>`}
          </div>
        </td>
      </tr>
      <tr class="prod-detail-row" id="prod-detail-${esc(product.id)}" data-product-detail hidden>
        <td colspan="6">
          <div class="prod-hier-body">
            <div class="prod-hier-toolbar">
              <span class="xs muted">Motif ${esc(collection?.motive || '—')} · Satuan ${esc(unitLabel(product.unit || 'm'))} · ${esc(category?.name ?? groupLabel)}</span>
              <span class="xs muted">${variants.length} varian terdaftar</span>
            </div>
            ${variants.length ? `<div class="table-wrap"><table class="data prod-variant-table">
              <thead><tr><th>Varian / SKU</th><th class="num">Lebar</th><th class="num">Beli / m</th><th class="num">Jual / m</th><th class="num">Stok</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
              <tbody>${variants.map((s) => {
                const stockRolls = (db.rolls ?? []).filter((r) => r.skuId === s.id && !r.transit && ['available', 'quarantine'].includes(r.status) && (Number(r.currentMm) || 0) > 0);
                const stockMm = stockRolls.reduce((a, r) => a + (Number(r.currentMm) || 0), 0);
                const variantSearch = [s.code, s.colourName, s.colourCode, s.id].filter(Boolean).join(' ').toLowerCase();
                const age = sellPriceAgeDays(db, { itemType: 'sku', itemId: s.id });
                return `<tr data-variant-row data-variant-search="${esc(variantSearch)}">
                  <td><div class="cell-main">${s.image ? `<img src="${esc(s.image)}" alt="Foto ${esc(s.code)}" class="thumb zoomable" data-zoom="${esc(s.image)}" data-zoom-title="Foto ${esc(s.code)}" role="button" tabindex="0" aria-label="Perbesar foto ${esc(s.code)}" />` : `<span class="thumb thumb-empty">${swatch(s)}</span>`}<div class="txt"><strong class="mono">${esc(s.code)}</strong><span>${esc(s.id)}</span><span>${esc(s.colourName ? `${s.colourName} (${s.colourCode})` : 'Warna belum diatur')}</span></div></div></td>
                  <td class="num">${s.widthCm ? `${s.widthCm} cm` : '—'}</td>
                  <td class="num"><div class="prod-price-cell"><span class="nowrap">${fmt.money(s.buyPrice)}</span>${latestPriceNote(db, { skuId: s.id })}</div></td>
                  <td class="num"><div class="prod-price-cell"><span class="nowrap">${fmt.money(s.sellPrice)}</span>${age >= 90 ? `<div class="u-c00d3912">${badge(`Cek harga · ${age} hari`, 'warn', { dot: false })}</div>` : ''}</div></td>
                  <td class="num"><a href="#/stok?sku=${encodeURIComponent(s.id)}" class="prod-stock-link" title="Buka Stok & Roll untuk ${esc(s.code)}"><strong>${stockRolls.length} roll</strong><span class="xs muted">${fmt.m(stockMm)}</span></a></td>
                  <td>${s.active === false ? badge('Nonaktif / dormant', 'danger') : badge('Aktif', 'ok')}</td>
                  <td class="right"><div class="pay-actions-cell">
                    ${role === 'manager' ? `<button class="btn btn-sm" data-edit-sku="${s.id}">Edit</button>
                    <div class="menu-wrap">
                      <button class="btn btn-sm btn-ghost prod-more-btn" type="button" data-prod-more aria-haspopup="true" aria-expanded="false" title="Aksi varian">${icon('more')}</button>
                      <div class="menu-panel" data-prod-menu hidden>
                        <button class="menu-item" type="button" data-price-sku="${s.id}">${icon('wallet')} Ubah harga beli</button>
                        <button class="menu-item" type="button" data-sell-sku="${s.id}">${icon('wallet')} Ubah harga jual</button>
                        <button class="menu-item" type="button" data-history-sku="${s.id}">${icon('clock')} Riwayat harga</button>
                        <a class="menu-item" href="#/stok?sku=${encodeURIComponent(s.id)}">${icon('box')} Lihat stok &amp; roll</a>
                        <button class="menu-item u-497726e8" type="button" data-toggle-sku="${s.id}">${icon(s.active === false ? 'play' : 'pause')} ${s.active === false ? 'Aktifkan varian' : 'Nonaktifkan varian'}</button>
                      </div>
                    </div>` : `<a class="btn btn-sm" href="#/stok?sku=${encodeURIComponent(s.id)}">Lihat stok</a>`}
                  </div></td>
                </tr>`;
              }).join('')}</tbody>
            </table></div>` : `<div class="empty u-8e11ed66">${icon('layers')}<strong>Belum ada varian</strong><p>Klik Tambah varian untuk menambah warna turunan produk ini.</p></div>`}
          </div>
        </td>
      </tr>
    </tbody>`;
  }).join('');
  return `
    <div class="kpi-strip prod-kpi-strip">
      ${statCard({ label: 'Total Produk', value: String(products.length), meta: 'Semua kategori', tone: 'accent', iconName: 'layers' })}
      ${statCard({ label: 'Kain Utuh', value: String(groupCounts['kain-utuh'] ?? 0), meta: 'Produk induk', iconName: 'spool' })}
      ${statCard({ label: 'Buku Sample', value: String(groupCounts['buku-sample'] ?? 0), meta: 'Produk induk', iconName: 'book' })}
      ${statCard({ label: 'Lainnya', value: String(groupCounts.lainnya ?? 0), meta: 'Produk induk', iconName: 'box' })}
    </div>
    <section class="card master-prod-toolbar">
      <div class="prod-toolbar-head">
        <div class="prod-cat-tabs" role="group" aria-label="Kategori produk">
          ${PRODUCT_CATEGORY_TABS.map(([key, label]) => `<button class="prod-cat-tab${productGroupFilter === key ? ' active' : ''}" type="button" data-prod-group="${key}" aria-pressed="${productGroupFilter === key}">${esc(label)}</button>`).join('')}
        </div>
        <span class="xs muted prod-count" data-product-count>Menampilkan ${products.length} dari ${products.length} produk</span>
      </div>
      <div class="pay-filters prod-filter-row u-26e9004c">
        <div class="pay-search-wrap">${icon('search')}<input class="input" type="search" data-product-search placeholder="Cari nama atau kode produk..." aria-label="Cari produk atau varian" /></div>
        <select class="select u-af90f2be" data-product-collection aria-label="Filter koleksi"><option value="">Semua koleksi</option>${[...(db.collections ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'id')).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.archived ? ' (Arsip)' : ''}</option>`).join('')}</select>
        <select class="select u-e5b42c8b" data-product-status aria-label="Filter status"><option value="all">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select>
        ${role === 'manager' ? `<button class="btn" type="button" data-act="import-variants">${icon('upload')} Import varian</button>` : ''}
      </div>
    </section>
    <section class="card prod-table-card">
      ${products.length ? `<div class="table-wrap prod-table-wrap"><table class="data prod-list-table" data-no-cards>
        <thead><tr><th>Produk</th><th>Kode Produk</th><th>Kategori</th><th class="num">Jumlah Varian</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        ${tableBody}
      </table></div>` : `<div class="empty"><strong>Belum ada produk induk</strong><p>Klik Tambah Produk untuk membuat produk induk dari koleksi.</p></div>`}
      <div class="row-between prod-table-foot">
        <span class="xs muted">Klik nama produk untuk membuka daftar varian dan harga.</span>
        <a class="small strong" href="#/stok">Buka Stok &amp; Roll ↗</a>
      </div>
    </section>`;
}

function renderVariants(ctx) {
  const { db, role } = ctx;
  const skus = [...db.skus].sort((a, b) => {
    const coll = String(a.collectionName ?? '').localeCompare(String(b.collectionName ?? ''), 'id', { sensitivity: 'base' });
    if (coll) return coll;
    const type = String(a.clothType ?? '').localeCompare(String(b.clothType ?? ''), 'id', { sensitivity: 'base' });
    if (type) return type;
    return String(a.code ?? '').localeCompare(String(b.code ?? ''), 'id', { sensitivity: 'base' });
  });
  return `<div class="row-between u-da12f285">
      <div><h2>Daftar Varian</h2><p class="xs muted">Varian/warna di bawah produk induk. Kode varian lama tetap dipakai agar riwayat roll, QR, dan dokumen tidak berubah.</p></div>
      ${role === 'manager' ? `<button class="btn btn-primary" type="button" data-act="new-variant">${icon('plus')} Tambah Varian</button>` : ''}
    </div>
    <section class="card">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Kode Varian</th><th>Nama Varian / Warna</th><th>Produk Induk</th><th>Koleksi</th><th>Tipe Kain</th><th>Kategori</th><th>Satuan</th><th class="num">Beli / m</th><th class="num">Jual / m</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${skus.map((s) => {
          const product = productOfSku(db, s);
          const collection = byId(db.collections, s.collectionId);
          const category = byId(db.categories, collection?.categoryId);
          return `<tr>
            <td><div class="cell-main">${s.image ? `<img src="${esc(s.image)}" alt="Foto ${esc(s.code)}" class="thumb zoomable" data-zoom="${esc(s.image)}" data-zoom-title="Foto ${esc(s.code)}" role="button" tabindex="0" aria-label="Perbesar foto ${esc(s.code)}" />` : `<span class="thumb thumb-empty">${swatch(s)}</span>`}<div class="txt"><strong class="mono">${esc(s.code)}</strong><span>${esc(s.id)}</span></div></div></td>
            <td><div class="row u-408b446d">${swatch(s)}<span>${esc(s.colourName || '—')} <span class="muted xs">(${esc(s.colourCode)})</span><div class="xs mono">${s.swatch ? esc(s.swatch) : 'hex belum diset'}</div></span></div></td>
            <td>${product ? `<span class="mono small">${esc(product.code)}</span><div class="xs muted">${esc(product.name)}</div>` : '<span class="muted">—</span>'}</td>
            <td>${esc(collection?.name ?? s.collectionName ?? '—')}</td>
            <td>${badge(s.clothType || collection?.clothType || '—', 'teal', { dot: false })}</td>
            <td>${esc(category?.name ?? '—')}</td>
            <td>${esc(s.unit || 'm')}</td>
            <td class="num">${fmt.money(s.buyPrice)}${latestPriceNote(db, { skuId: s.id })}</td>
            <td class="num">${fmt.money(s.sellPrice)}<div class="xs muted">${esc(s.sellPriceUpdatedAt ?? '—')}</div>${sellPriceAgeDays(db, { itemType: 'sku', itemId: s.id }) >= 90 ? badge(`Cek ${sellPriceAgeDays(db, { itemType: 'sku', itemId: s.id })} hari`, 'warn') : ''}</td>
            <td>${s.active === false ? badge('Nonaktif / dormant', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right"><div class="row u-455f8cca">${role === 'manager' ? `<button class="btn btn-sm btn-ghost" data-price-sku="${s.id}">Harga beli</button><button class="btn btn-sm btn-ghost" data-sell-sku="${s.id}">Harga jual</button><button class="btn btn-sm" data-edit-sku="${s.id}">Edit</button>` : ''}</div></td>
          </tr>`;
        }).join('') || '<tr><td colspan="11" class="muted">Belum ada varian.</td></tr>'}</tbody>
      </table></div>
      <div class="card-pad"><p class="xs muted">Harga beli master mengikuti harga pemasok terbaru. Swatch tidak pernah diturunkan dari kode warna; bila belum diset, operator mencocokkan kode + lot secara fisik.</p></div>
    </section>`;
}

function renderParts(ctx) {
  const { db, role } = ctx;
  const items = db.parts.map((part) => {
    const rows = db.partStock.filter((s) => s.partId === part.id);
    const qty = rows.reduce((a, s) => a + (Number(s.qty) || 0), 0);
    const avail = rows.reduce((a, s) => a + ((Number(s.qty) || 0) - (Number(s.reserved) || 0)), 0);
    return { part, rows, qty, avail };
  });
  const renderPartRows = (item, groupItems, depth = 0) => {
    const { part, rows, qty, avail } = item;
    const children = groupItems
      .filter((x) => x.part.parentPartId === part.id)
      .sort((a, b) => a.part.sku.localeCompare(b.part.sku));
    const warehouses = rows.filter((r) => r.qty > 0).map((r) => `${warehouseOf(db, r.warehouseId)?.code ?? r.warehouseId}: ${fmt.pcs(r.qty)}`);
    const image = part.image
      ? `<img src="${esc(part.image)}" alt="Foto ${esc(part.name)}" class="thumb zoomable" data-zoom="${esc(part.image)}" data-zoom-title="${esc(part.sku)} · ${esc(part.name)}" role="button" tabindex="0" aria-label="Perbesar foto ${esc(part.name)}" />`
      : `<span class="thumb thumb-empty">${icon('box')}</span>`;
    return `<tr>
      <td data-dyn-style="${depth ? `padding-left:${8 + depth * 20}px` : ''}">
        <div class="cell-main">${image}<div class="txt"><strong>${depth ? '<span class="muted" aria-hidden="true">↳ </span>' : ''}${esc(part.name)}</strong><span>${esc(part.sku)} · ${esc(part.brand || 'Tanpa brand')}${part.parentPartId ? ` · induk ${esc(byId(db.parts, part.parentPartId)?.sku ?? part.parentPartId)}` : ''}</span></div></div>
      </td>
      <td>${esc(byId(db.categories, part.categoryId)?.name ?? '—')}</td>
      <td class="hide-sm">${supplierNames(db, { partId: part.id })}</td>
      <td class="num">${fmt.money(part.buyPrice)}${latestPriceNote(db, { partId: part.id })}</td>
      <td class="num">${fmt.money(part.sellPrice)}<div class="xs muted">${esc(part.sellPriceUpdatedAt ?? '—')}</div>${sellPriceAgeDays(db, { itemType: 'part', itemId: part.id }) >= 90 ? badge(`Cek ${sellPriceAgeDays(db, { itemType: 'part', itemId: part.id })} hari`, 'warn') : ''}</td>
      <td class="num"><strong>${fmt.pcs(qty)} pcs</strong><div class="xs muted">tersedia ${fmt.pcs(avail)} pcs</div></td>
      <td class="small">${warehouses.length ? esc(warehouses.join(' · ')) : '<span class="muted">Belum ada stok</span>'}<div class="xs"><a href="#/stok">Detail Stok & Roll</a></div></td>
      <td>${part.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
      <td class="right"><div class="row u-455f8cca">${role === 'manager' ? `<button class="btn btn-sm btn-ghost" data-price-part="${part.id}">Harga beli</button><button class="btn btn-sm btn-ghost" data-sell-part="${part.id}">Harga jual</button><button class="btn btn-sm" data-edit-part="${part.id}">Edit</button>` : ''}</div></td>
    </tr>${children.map((child) => renderPartRows(child, groupItems, depth + 1)).join('')}`;
  };
  const groups = new Map();
  for (const item of items) {
    const key = item.part.categoryId ?? '__none';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const groupEntries = [...groups.entries()].sort((a, b) => String(byId(db.categories, a[0])?.name ?? '').localeCompare(String(byId(db.categories, b[0])?.name ?? ''), 'id'));
  const totalQty = items.reduce((a, x) => a + x.qty, 0);
  return `<div class="row-between u-da12f285">
      <div><h2>Spare Part</h2><p class="xs muted">Brand, gambar, pemasok, harga terbaru, status aktif, dan stok pcs per gudang — induk/child per kategori. Detail lengkap ada di Stok & Roll.</p></div>
      ${role === 'manager' ? `<button class="btn btn-primary" type="button" data-act="new-part">${icon('plus')} Tambah spare part</button>` : ''}
    </div>
    <div class="kpi-strip">
      ${statCard({ label: 'Spare Part', value: String(items.length), meta: `${items.filter((i) => i.part.active !== false).length} aktif` })}
      ${statCard({ label: 'Stok Pcs', value: fmt.pcs(totalQty), meta: 'Tidak dijumlahkan dengan meter kain' })}
      ${statCard({ label: 'Induk / Child', value: `${items.filter((i) => !i.part.parentPartId).length} / ${items.filter((i) => i.part.parentPartId).length}`, meta: 'Parent-child per kategori' })}
      ${statCard({ label: 'Gudang', value: String(db.warehouses.filter((w) => w.active !== false).length), meta: 'Rincian stok per gudang' })}
    </div>
    ${groupEntries.map(([categoryId, groupItems]) => {
      const ids = new Set(groupItems.map((x) => x.part.id));
      const roots = groupItems
        .filter((x) => !x.part.parentPartId || !ids.has(x.part.parentPartId))
        .sort((a, b) => a.part.sku.localeCompare(b.part.sku));
      const groupQty = groupItems.reduce((a, x) => a + x.qty, 0);
      return `<section class="card">
        <div class="card-head"><div><h2>${esc(byId(db.categories, categoryId)?.name ?? 'Tanpa kategori')}</h2><p>${roots.length} induk · ${groupItems.length - roots.length} child · satuan pcs</p></div><span class="badge no-dot">${fmt.pcs(groupQty)} pcs</span></div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Part / SKU</th><th>Kategori</th><th class="hide-sm">Pemasok</th><th class="num">Beli</th><th class="num">Jual</th><th class="num">Stok</th><th>Detail gudang</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
          <tbody>${roots.map((item) => renderPartRows(item, groupItems)).join('') || '<tr><td colspan="9" class="muted">Belum ada spare part.</td></tr>'}</tbody>
        </table></div>
      </section>`;
    }).join('')}
    <div class="card-pad"><p class="xs muted">Harga beli master mengikuti harga pemasok terbaru. Spare part selalu bilangan bulat pcs; tidak pernah diubah menjadi roll atau meter.</p></div>`;
}

function renderSampleStock(ctx) {
  const { db, role } = ctx;
  const rows = (db.collections ?? [])
    .filter((c) => !['cat-part', 'cat-motor'].includes(c.categoryId))
    .map((collection) => {
      const stock = (db.sampleStocks ?? []).find((s) => s.collectionId === collection.id && !s.deletedAt);
      const qty = Number(stock?.qty) || 0;
      const minQty = stock?.minQty ?? collection.sampleMin ?? 0;
      return { collection, stock, qty, minQty };
    });
  const totalQty = rows.reduce((a, r) => a + r.qty, 0);
  const totalValue = rows.reduce((a, r) => a + r.qty * (r.stock?.samplePrice ?? r.collection.samplePrice ?? 0), 0);
  return `<div class="row-between u-da12f285">
      <div><h2>Buku Sample</h2><p class="xs muted">Dikelola per koleksi. Buku sample dari pabrik; tidak memotong roll. Distribusi tetap di halaman Buku Sample.</p></div>
      <div class="row">
        <a class="btn" href="#/penjualan?tab=sampel">${icon('book')} Buka Buku Sample</a>
      </div>
    </div>
    <div class="kpi-strip">
      ${statCard({ label: 'Koleksi Sample', value: String(rows.length), meta: 'Satu stok per koleksi', iconName: 'layers' })}
      ${statCard({ label: 'Total Buku Sample', value: fmt.pcs(totalQty), meta: 'pcs', tone: 'accent', iconName: 'book' })}
      ${statCard({ label: 'Nilai Sample', value: fmt.money(totalValue), meta: 'Harga sample × qty' })}
      ${statCard({ label: 'Perlu Restock', value: String(rows.filter((r) => r.qty <= r.minQty).length), meta: 'Stok ≤ minimum', tone: rows.some((r) => r.qty <= r.minQty) ? 'warn' : '' })}
    </div>
    <section class="card">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Koleksi</th><th>Tipe Kain</th><th>Kategori</th><th class="num">Stok</th><th class="num">Harga Sample</th><th class="num">Deposit</th><th>Gudang / Lokasi</th><th class="num">Minimum</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${rows.map(({ collection, stock, qty, minQty }) => {
          const wh = stock ? byId(db.warehouses, stock.warehouseId) : null;
          const price = stock?.samplePrice ?? collection.samplePrice ?? 0;
          const deposit = stock?.sampleDeposit ?? collection.sampleDeposit ?? 0;
          const status = qty <= 0 ? badge('Habis', 'danger', { dot: false }) : qty <= minQty ? badge('Perlu restock', 'warn', { dot: false }) : badge('Tersedia', 'ok', { dot: false });
          return `<tr>
            <td><strong>${esc(collection.name)}</strong><div class="xs muted">${esc(collection.motive || collection.clothType || '—')}</div></td>
            <td>${badge(collection.clothType || '—', 'teal', { dot: false })}</td>
            <td>${esc(byId(db.categories, collection.categoryId)?.name ?? '—')}</td>
            <td class="num strong">${fmt.pcs(qty)} pcs</td>
            <td class="num">${fmt.money(price)}</td>
            <td class="num">${fmt.money(deposit)}</td>
            <td class="small">${wh ? `${esc(wh.code)} · ${esc(stock?.location || wh.name)}` : '<span class="muted">—</span>'}</td>
            <td class="num">${fmt.pcs(minQty)} pcs</td>
            <td>${status}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-collection="${esc(collection.id)}">Kelola</button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="10" class="muted">Belum ada koleksi sample.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function renderData(ctx) {
  const { db, role, storage } = ctx;
  return `<div class="grid grid-2">
    <section class="card card-pad">
      <h2>Cadangan & pemulihan</h2>
      <p class="small muted u-fe7b4979">Ekspor seluruh dataset aktif ke JSON. Restore memvalidasi referensi sebelum mengganti data.</p>
      <div class="row u-56f43562">
        <button class="btn" type="button" data-act="export-json">${icon('download')} Ekspor JSON</button>
        <label class="btn u-3b6a3a65">${icon('upload')} Impor JSON<input type="file" accept="application/json,.json" data-import hidden /></label>
      </div>
      <div class="notice notice-info u-56f43562">${icon('alert')}<div>Penyimpanan: ${storage.available ? 'localStorage perangkat ini' : 'memori sementara (localStorage diblokir)'}. Tidak ada sinkronisasi antar pengguna.</div></div>
      <hr class="divider" />
      <h3>Reset dataset</h3>
      <p class="xs muted u-af1d237b">Hanya untuk demo. Data operasional nyata tidak boleh dimasukkan.</p>
      <div class="row">
        <button class="btn btn-danger" type="button" data-act="reset-main">Reset data utama</button>
        <button class="btn btn-danger" type="button" data-act="reset-sim">Reset simulasi</button>
      </div>
    </section>

    <section class="card card-pad">
      <h2>Matriks peran (demo)</h2>
      <div class="table-wrap u-d2c171b1"><table class="data">
        <thead><tr><th>Aksi</th><th>Operator</th><th>Sales</th><th>Manajer</th></tr></thead>
        <tbody>${[
          ['Lihat stok & roll', true, true, true],
          ['Buat permintaan gudang', true, false, true],
          ['Kirim / terima transfer', true, false, true],
          ['Setujui transfer & opname', false, false, true],
          ['Hitung opname', true, false, true],
          ['Buat faktur & pembayaran', false, true, true],
          ['Buat proyek & sample', false, true, true],
          ['Refund deposit indent', false, false, true],
          ['Edit master & pemasok', false, false, true],
        ].map(([label, a, b, c]) => `<tr><td>${esc(label)}</td><td>${a ? '✓' : '—'}</td><td>${b ? '✓' : '—'}</td><td>${c ? '✓' : '—'}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="notice notice-warn u-d2c171b1">${icon('alert')}<div><strong>Hiding a button is not authorization.</strong> Produksi wajib menegakkan izin di server untuk setiap mutasi, bukan hanya di UI.</div></div>
    </section>

    <section class="card card-pad">
      <h2>Informasi dataset</h2>
      <div class="stack-sm u-d2c171b1">
        <div class="row-between"><span class="small muted">Aplikasi</span><span class="small">v${esc(APP_VERSION)}</span></div>
        <div class="row-between"><span class="small muted">Skema data</span><span class="small">v${esc(SCHEMA_VERSION)}</span></div>
        <div class="row-between"><span class="small muted">Dataset</span><span class="small">${esc(db.meta.label)}</span></div>
        <div class="row-between"><span class="small muted">Perusahaan</span><span class="small">${esc(db.meta.company)}</span></div>
        <div class="row-between"><span class="small muted">Zona waktu</span><span class="small">${esc(db.meta.timezone)}</span></div>
        <div class="row-between"><span class="small muted">Roll / faktur / mutasi</span><span class="small">${db.rolls.length} / ${db.invoices.length} / ${db.movements.length}</span></div>
        <div class="row-between"><span class="small muted">Seed</span><span class="small">${esc(db.meta.seededAt?.slice(0, 16).replace('T', ' ') ?? '—')}</span></div>
      </div>
      <p class="xs muted u-d2c171b1">Backup memuat ${Object.keys(db).length} koleksi. Restore yang rusak ditolak dengan daftar referensi yang hilang.</p>
    </section>
  </div>`;
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function productCodePreview(db, collection) {
  const base = String(collection?.name ?? 'PRODUK').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'PRODUK';
  const used = new Set((db.products ?? []).map((p) => String(p.code ?? '').toUpperCase()));
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 8)}${counter}`;
    counter += 1;
  }
  return candidate;
}

function openProduct(ctx, product = null) {
  const { db } = ctx;
  const editing = Boolean(product);
  const categories = [...(db.categories ?? [])];
  const initialCategory = editing
    ? byId(categories, product.categoryId ?? byId(db.collections, product.collectionId)?.categoryId)
    : null;
  const editingCollection = editing ? byId(db.collections, product.collectionId) : null;
  const trail = editing ? auditTrail(db, 'product', product.id, 6) : [];
  const initialName = editing ? product.name : '';
  const previewProductCode = (name) => {
    const clean = String(name ?? '').trim();
    return clean.length >= 2 ? productCodePreview(db, { name: clean }) : '';
  };
  openModal({
    title: editing ? `Edit produk ${product.code}` : 'Tambah Produk',
    description: editing
      ? 'Perbarui informasi produk induk. Varian tetap mengikuti koleksi produk ini.'
      : 'Tambahkan produk atau koleksi baru ke dalam master data Lavishome. Varian dapat ditambahkan setelah produk disimpan.',
    wide: true,
    submitLabel: 'Simpan Produk',
    extraFooter: editing ? '' : `<button class="btn" type="button" data-save-add-variant>Simpan &amp; Tambah Varian</button>`,
    body: `<div class="prod-form-section">
      <div class="prod-form-head">
        <h3>Informasi Produk</h3>
        <p class="xs muted">Lengkapi informasi utama produk. Varian dapat ditambahkan setelah produk disimpan.</p>
      </div>
      <div class="form-grid">
        ${editing ? `<div class="span-2">
          <div class="field-label">Koleksi</div>
          <div class="prod-parent-card">
            <div><strong>${esc(editingCollection?.name ?? '—')}</strong><span class="xs muted">${esc(product.code)} · ${esc(product.clothType ?? editingCollection?.clothType ?? '—')}</span></div>
            <span class="badge badge-info no-dot">Terkunci</span>
          </div>
          <span class="hint">Koleksi produk induk tidak dapat dipindahkan dari form edit. Varian mengikuti koleksi ini.</span>
        </div>` : ''}
        ${field('Nama Produk / Koleksi *', `<input class="input" name="name" value="${esc(initialName)}" placeholder="Contoh: ALHAMBRA" required autocomplete="off" />`, { full: true })}
        ${field('Kategori *', `<select class="select" name="categoryId" required><option value="">Pilih kategori</option>${categories.map((c) => `<option value="${esc(c.id)}" ${initialCategory?.id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`, { hint: 'Kategori membantu pengelompokan produk dan tab produk.' })}
        ${field('Satuan *', `<select class="select" name="unit">${['m', 'roll', 'yd', 'cm', 'in', 'pcs'].map((u) => `<option value="${u}" ${(product?.unit ?? 'm') === u ? 'selected' : ''}>${esc(unitLabel(u))}</option>`).join('')}</select>`)}
        <div class="span-2">
          <div class="field-label">Kode Produk</div>
          <div class="auto-code-box">
            <input class="input auto-code-input" name="code" value="${esc(editing ? product.code : previewProductCode(initialName))}" placeholder="Otomatis saat disimpan" ${editing ? '' : 'readonly'} autocomplete="off" />
            <span class="badge badge-ok no-dot">${editing ? 'Kode tampilan' : 'Otomatis'}</span>
          </div>
          <span class="hint">${editing ? 'Kode tampilan dapat diedit tanpa mengubah ID internal.' : 'Kode dibuat otomatis oleh sistem saat produk disimpan.'}</span>
        </div>
        <div class="span-2">
          <div class="field-label">Status *</div>
          <div class="status-toggle" role="radiogroup" aria-label="Status produk">
            <label class="status-chip"><input type="radio" name="active" value="1" ${product?.active !== false ? 'checked' : ''} /> Aktif</label>
            <label class="status-chip"><input type="radio" name="active" value="0" ${product?.active === false ? 'checked' : ''} /> Nonaktif</label>
          </div>
        </div>
        ${field('Catatan (Opsional)', `<textarea class="textarea" name="notes" placeholder="Tambahkan keterangan jika diperlukan...">${esc(product?.notes ?? '')}</textarea>`, { full: true })}
      </div>
      <details class="prod-form-extra">
        <summary>Detail produk (opsional)</summary>
        <div class="form-grid prod-extra-grid">
          ${field('Brand', `<input class="input" name="brand" value="${esc(product?.brand ?? 'Lavishome')}" placeholder="Brand / merk" />`)}
          ${field('Tipe kain *', `<input class="input" name="clothType" value="${esc(product?.clothType ?? clothTypeForCategory(initialCategory))}" placeholder="Blackout / Dimout" required />`, { hint: 'Mengikuti kategori terpilih; dapat disesuaikan.' })}
        </div>
      </details>
      ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline u-8a77e5a3">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}
    </div>`,
    onMount(form, close) {
      if (!editing) {
        form.name.addEventListener('input', () => {
          form.code.value = previewProductCode(form.name.value);
        });
      }
      let lastAutoType = form.clothType.value;
      form.categoryId.addEventListener('change', () => {
        const category = byId(db.categories, form.categoryId.value);
        const autoType = clothTypeForCategory(category);
        if (autoType && (!form.clothType.value || form.clothType.value === lastAutoType)) {
          form.clothType.value = autoType;
          lastAutoType = autoType;
        }
      });
      const showError = (err) => {
        const box = document.querySelector('[data-modal-error]');
        if (box) {
          box.innerHTML = `${icon('alert')}<div><strong>${esc(err.message ?? 'Terjadi kesalahan')}</strong></div>`;
          box.hidden = false;
          box.focus?.({ preventScroll: true });
        }
      };
      const saveProductFromForm = () => ctx.store.update((d) => {
        const name = form.name.value.trim();
        if (name.length < 2) throw new Error('Nama produk/koleksi minimal 2 karakter.');
        const category = byId(d.categories, form.categoryId.value);
        if (!category) throw new Error('Pilih kategori terlebih dahulu.');
        const clothType = String(form.clothType.value || clothTypeForCategory(category)).trim();
        if (clothType.length < 2) throw new Error('Tipe kain minimal 2 karakter.');
        const shared = {
          code: form.code.value.trim(),
          name,
          brand: form.brand.value,
          clothType,
          categoryId: category.id,
          unit: form.unit.value,
          active: form.active.value === '1',
          notes: form.notes.value,
          user: ctx.user,
        };
        if (editing) {
          return saveProduct(d, { id: product.id, collectionId: product.collectionId, ...shared });
        }
        const collection = createCollection(d, {
          name,
          categoryId: category.id,
          clothType,
          description: form.notes.value.trim(),
          motive: name,
          motivePrice: 0,
          user: ctx.user,
        });
        const createdProduct = (d.products ?? []).find((p) => p.collectionId === collection.id);
        return saveProduct(d, { id: createdProduct?.id ?? null, collectionId: collection.id, ...shared });
      });
      form.querySelector('[data-save-add-variant]')?.addEventListener('click', () => {
        try {
          const saved = saveProductFromForm();
          close();
          toast(`Produk ${saved.code} disimpan. Tambahkan varian sekarang.`, { tone: 'success' });
          openSku(ctx, null, { productId: saved.id });
        } catch (err) {
          showError(err);
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          const saved = saveProductFromForm();
          close();
          toast(editing ? 'Produk induk diperbarui.' : `Produk induk ${saved.code} dibuat. Tambahkan varian warna di bawahnya.`, { tone: 'success' });
        } catch (err) {
          showError(err);
        }
      });
    },
    onSubmit: null,
  });
}

function openSku(ctx, sku = null, prefill = {}) {
  const { db } = ctx;
  const isNew = !sku;
  const products = [...(db.products ?? [])].sort((a, b) => String(a.code).localeCompare(String(b.code), 'id', { sensitivity: 'base' }));
  if (!products.length) {
    toast('Buat produk induk terlebih dahulu di tab Produk & Varian.', { tone: 'error' });
    return;
  }
  const pinnedId = sku?.productId ?? prefill.productId ?? null;
  const fallbackProduct = sku?.collectionId ? products.find((p) => p.collectionId === sku.collectionId) : null;
  const initialProduct = (pinnedId ? products.find((p) => p.id === pinnedId) : null) ?? fallbackProduct;
  if (!initialProduct) {
    toast('Buka produk induk terlebih dahulu, lalu pilih Tambah varian.', { tone: 'error' });
    return;
  }
  const defaultCollection = byId(db.collections, initialProduct.collectionId);
  const defaultCategory = byId(db.categories, initialProduct.categoryId ?? defaultCollection?.categoryId);
  const defaultWidth = sku?.widthCm ?? defaultCollection?.defaultWidthCm ?? 300;
  const autoVariant = nextVariantCode(db, initialProduct);
  const autoCode = sku?.code ?? autoVariant.code;
  const autoColourCode = sku?.colourCode ?? autoVariant.colourCode;
  const setSwatch = Boolean(sku?.swatch);
  const trail = sku ? auditTrail(db, 'sku', sku.id, 6) : [];
  openModal({
    title: isNew ? 'Tambah Varian' : `Edit Varian ${sku.code}`,
    description: isNew ? 'Tambahkan varian pada produk induk yang dipilih.' : 'Perbarui varian. Produk induk dan koleksi terkunci agar riwayat roll, QR, dan dokumen tidak berubah.',
    wide: true,
    submitLabel: isNew ? 'Simpan Varian' : 'Simpan Perubahan',
    body: `<div class="prod-form-section">
      <div class="prod-parent-lock">
        <span class="field-label">Produk Induk</span>
        <input type="hidden" name="productId" value="${esc(initialProduct.id)}" />
        <div class="prod-parent-card">
          <div>
            <strong>${esc(initialProduct.name)}</strong>
            <span class="xs muted">${esc(initialProduct.code)} · ${esc(defaultCategory?.name ?? '—')} · ${esc(initialProduct.clothType ?? defaultCollection?.clothType ?? '—')}</span>
          </div>
          <span class="badge badge-info no-dot">Terkunci</span>
        </div>
        <span class="hint">Koleksi dan tipe kain mengikuti produk induk. Untuk memindahkan varian, pilih produk induk lain lewat tombol Tambah varian di produk tersebut.</span>
      </div>
      <div class="form-grid">
        ${field('Nama Varian *', `<input class="input" name="colourName" value="${esc(sku?.colourName ?? '')}" placeholder="Contoh: ${esc(initialProduct.name)} 1" required autocomplete="off" />`, { full: true, hint: isNew ? 'Nama warna/varian yang tampil di daftar dan dokumen.' : '' })}
        <div class="span-2">
          <div class="field-label">Kode Varian</div>
          <div class="auto-code-box">
            <input class="input auto-code-input" name="code" value="${esc(autoCode)}" placeholder="Otomatis" ${isNew ? 'readonly' : ''} required autocomplete="off" />
            <span class="badge badge-ok no-dot">${isNew ? 'Otomatis' : 'Kode lama'}</span>
          </div>
          <span class="hint">${isNew ? `Dibuat otomatis dari kode produk ${esc(initialProduct.code)}.` : 'Kode varian lama dipertahankan agar riwayat roll, QR, dan dokumen tidak berubah.'}</span>
          <input type="hidden" name="colourCode" value="${esc(autoColourCode)}" />
        </div>
        <div class="span-2">
          <div class="field-label">Foto Varian (Opsional)</div>
          <label class="variant-upload" for="variant-image-file">
            ${icon('upload')}
            <strong>Upload Foto</strong>
            <span class="xs muted">JPG, PNG atau WEBP · maks. 250 KB</span>
            <input id="variant-image-file" class="sr-only" type="file" name="imageFile" accept="image/*" />
          </label>
          <div class="variant-photo-preview" data-image-wrap ${sku?.image ? '' : 'hidden'}>
            <img data-image-preview src="${esc(sku?.image ?? '')}" alt="Pratinjau foto varian" class="thumb-lg" />
            <button class="btn btn-sm btn-ghost" type="button" data-remove-image>Hapus foto</button>
          </div>
          <input type="hidden" name="image" value="${esc(sku?.image ?? '')}" />
          <span class="hint">Gambar disimpan sebagai data URL kecil di perangkat ini (maks. 250 KB).</span>
        </div>
        <div class="span-2">
          <div class="field-label">Status</div>
          <div class="status-toggle" role="radiogroup" aria-label="Status varian">
            <label class="status-chip"><input type="radio" name="active" value="1" ${sku?.active !== false ? 'checked' : ''} /> Aktif</label>
            <label class="status-chip"><input type="radio" name="active" value="0" ${sku?.active === false ? 'checked' : ''} /> Nonaktif</label>
          </div>
        </div>
        ${field('Catatan (Opsional)', `<textarea class="textarea" name="notes" placeholder="Tambahkan catatan...">${esc(sku?.notes ?? '')}</textarea>`, { full: true })}
      </div>
      <details class="prod-form-extra">
        <summary>Detail harga &amp; teknis (opsional)</summary>
        <div class="form-grid prod-extra-grid">
          ${field('Lebar kain (cm)', `<input class="input" type="number" name="widthCm" value="${defaultWidth}" min="0" />`, { hint: `Default koleksi ${defaultCollection?.defaultWidthCm ?? 300} cm.` })}
          ${field('Harga beli / m', `<input class="input" name="buyPrice" inputmode="numeric" value="${sku?.buyPrice ?? ''}" />`)}
          ${isNew
            ? field('Harga jual / m', `<input class="input" name="sellPrice" inputmode="numeric" value="${sku?.sellPrice ?? ''}" />`)
            : `<input type="hidden" name="sellPrice" value="${sku.sellPrice}" />${field('Harga jual / m', `<div class="small strong">${fmt.money(sku.sellPrice)}</div><div class="xs muted">Update ${esc(sku.sellPriceUpdatedAt ?? '—')}</div>`, { hint: 'Ubah lewat tombol Harga jual agar riwayat dan konfirmasi 90 hari tercatat.' })}`}
          <div class="span-2">
            <label class="checkline"><input type="checkbox" name="useSwatch" ${setSwatch ? 'checked' : ''} /> Set swatch visual</label>
            <div class="row u-8a77e5a3">
              <input type="color" name="swatch" value="${esc(sku?.swatch ?? '#C9B79C')}" aria-label="Warna swatch" />
              <span class="xs muted">Swatch hanya referensi tampilan. Jangan menurunkan warna dari kode angka.</span>
            </div>
          </div>
        </div>
      </details>
      ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline u-8a77e5a3">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}
    </div>`,
    onMount(form) {
      const checkbox = form.useSwatch;
      const color = form.swatch;
      if (checkbox && color) {
        const sync = () => { color.disabled = !checkbox.checked; };
        checkbox.addEventListener('change', sync);
        sync();
      }
      const fileInput = form.imageFile;
      const preview = form.querySelector('[data-image-preview]');
      const wrap = form.querySelector('[data-image-wrap]');
      fileInput?.addEventListener('change', async () => {
        try {
          const data = await imageToDataUrl(fileInput.files?.[0]);
          if (data) {
            form.image.value = data;
            preview.src = data;
            preview.hidden = false;
            if (wrap) wrap.hidden = false;
          }
        } catch (err) {
          toast(err.message, { tone: 'error' });
          fileInput.value = '';
        }
      });
      form.querySelector('[data-remove-image]')?.addEventListener('click', () => {
        form.image.value = '';
        if (preview) { preview.src = ''; preview.hidden = true; }
        if (wrap) wrap.hidden = true;
        if (fileInput) fileInput.value = '';
      });
    },
    onSubmit(form, close) {
      const name = form.colourName.value.trim();
      if (isNew && !name) throw new Error('Nama varian wajib diisi.');
      const selectedProduct = byId(ctx.db.products ?? [], form.productId.value);
      if (!selectedProduct) throw new Error('Produk induk tidak ditemukan.');
      ctx.store.update((d) => saveSku(d, {
        id: sku?.id ?? null,
        productId: selectedProduct.id,
        collectionId: selectedProduct.collectionId,
        code: form.code.value,
        colourCode: form.colourCode.value,
        colourName: name,
        swatch: form.useSwatch?.checked ? form.swatch.value : null,
        widthCm: Number(form.widthCm.value || 0),
        buyPrice: Number(String(form.buyPrice.value).replace(/\D/g, '')) || 0,
        sellPrice: Number(String(form.sellPrice.value).replace(/\D/g, '')) || 0,
        active: form.active.value === '1',
        image: form.image.value,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(isNew ? 'Varian dibuat di bawah produk induk.' : 'Varian diperbarui; ID dan riwayat tetap.', { tone: 'success' });
    },
  });
}

function openPart(ctx, part = null) {
  const isNew = !part;
  const trail = part ? auditTrail(ctx.db, 'part', part.id, 6) : [];
  openModal({
    title: isNew ? 'Spare part baru' : `Edit ${part.name}`,
    description: 'Brand, gambar, harga, dan status aktif. SKU adalah identitas tampilan; ID internal tetap.',
    wide: true,
    submitLabel: isNew ? 'Buat spare part' : 'Simpan',
    body: `<div class="form-grid">
      ${field('SKU', `<input class="input" name="sku" value="${esc(part?.sku ?? '')}" placeholder="REL-300" required />`)}
      ${field('Nama', `<input class="input" name="name" value="${esc(part?.name ?? '')}" required />`)}
      ${field('Brand', `<input class="input" name="brand" value="${esc(part?.brand ?? '')}" placeholder="Contoh: Somfy / lokal" />`)}
      ${field('Kategori', `<select class="select" name="category">${ctx.db.categories.map((c) => `<option value="${c.id}" ${part?.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('Part induk (opsional)', `<select class="select" name="parent"><option value="">— Tanpa induk —</option>${ctx.db.parts.filter((p) => p.id !== part?.id).map((p) => `<option value="${p.id}" ${part?.parentPartId === p.id ? 'selected' : ''}>${esc(p.sku)} · ${esc(p.name)} — ${esc(byId(ctx.db.categories, p.categoryId)?.name ?? '')}</option>`).join('')}</select>`, { hint: 'Child harus satu kategori dengan induk.' })}
      ${field('Harga beli / pcs', `<input class="input" name="buyPrice" inputmode="numeric" value="${part?.buyPrice ?? ''}" />`)}
      ${isNew
        ? field('Harga jual / pcs', `<input class="input" name="sellPrice" inputmode="numeric" value="${part?.sellPrice ?? ''}" />`)
        : `<input type="hidden" name="sellPrice" value="${part.sellPrice}" />${field('Harga jual / pcs', `<div class="small strong">${fmt.money(part.sellPrice)}</div><div class="xs muted">Update ${esc(part.sellPriceUpdatedAt ?? '—')}</div>`, { hint: 'Ubah lewat tombol Harga jual agar riwayat dan konfirmasi 90 hari tercatat.' })}`}
      ${field('Status', `<select class="select" name="active"><option value="1" ${part?.active !== false ? 'selected' : ''}>Aktif</option><option value="0" ${part?.active === false ? 'selected' : ''}>Nonaktif</option></select>`)}
      <div class="span-2">
        <div class="row-between"><span class="field-label">Foto part (opsional)</span><img data-image-preview src="${esc(part?.image ?? '')}" alt="" class="thumb-lg" ${part?.image ? '' : 'hidden'} /></div>
        <input class="input u-fe7b4979" type="file" name="imageFile" accept="image/*" />
        <input type="hidden" name="image" value="${esc(part?.image ?? '')}" />
      </div>
      ${field('Catatan teknis', `<textarea class="textarea" name="notes" placeholder="Material, ukuran, kompatibilitas rel/motor.">${esc(part?.notes ?? '')}</textarea>`, { full: true })}
    </div>
    ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline u-8a77e5a3">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}`,
    onMount(form) {
      form.imageFile.addEventListener('change', async () => {
        try {
          const data = await imageToDataUrl(form.imageFile.files?.[0]);
          if (data) {
            form.image.value = data;
            form.querySelector('[data-image-preview]').src = data;
            form.querySelector('[data-image-preview]').hidden = false;
          }
        } catch (err) {
          toast(err.message, { tone: 'error' });
        }
      });
    },
    onSubmit(form, close) {
      ctx.store.update((db) => savePart(db, {
        id: part?.id ?? null,
        sku: form.sku.value,
        name: form.name.value,
        brand: form.brand.value,
        categoryId: form.category.value,
        parentPartId: form.parent.value || null,
        buyPrice: Number(String(form.buyPrice.value).replace(/\D/g, '')) || 0,
        sellPrice: Number(String(form.sellPrice.value).replace(/\D/g, '')) || 0,
        active: form.active.value === '1',
        image: form.image.value,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(isNew ? 'Spare part dibuat.' : 'Spare part diperbarui.', { tone: 'success' });
    },
  });
}

function openPriceModal(ctx, { kind, item }) {
  const { db } = ctx;
  const isFabric = kind === 'sku';
  const filter = isFabric ? { skuId: item.id } : { partId: item.id };
  const history = supplierPriceHistory(db, filter);
  const latest = latestSupplierPrice(db, filter);
  const activeSuppliers = (db.suppliers ?? []).filter(isSupplierActive);
  if (!activeSuppliers.length) {
    toast('Tidak ada supplier aktif. Aktifkan supplier di Master Supplier terlebih dahulu.', { tone: 'error' });
    return;
  }
  const defaultSupplier = activeSuppliers.find((s) => s.id === latest?.supplierId)?.id ?? activeSuppliers[0]?.id ?? '';
  const label = isFabric ? `${item.code}` : `${item.sku} · ${item.name}`;

  openModal({
    title: `Harga pemasok · ${label}`,
    description: 'Harga baru langsung dipakai sebagai default saat membuat PO dan memperbarui harga beli master.',
    wide: true,
    submitLabel: 'Simpan harga',
    body: `
      <div class="notice notice-info u-da12f285">${icon('wallet')}<div><strong>Harga beli master saat ini ${fmt.money(item.buyPrice)}.</strong> ${latest ? `Terakhir dari ${esc(byId(db.suppliers, latest.supplierId)?.name ?? '—')} · ${esc(latest.currency ?? 'IDR')} ${Number(latest.price).toLocaleString('id-ID')} · berlaku ${esc(latest.validFrom)}.` : 'Belum ada harga pemasok tercatat.'}</div></div>
      <div class="table-wrap u-2b583d73"><table class="data">
        <thead><tr><th>Pemasok</th><th class="num">Harga</th><th class="num">IDR</th><th>MOQ</th><th>Berlaku</th></tr></thead>
        <tbody>${history.map((r) => `<tr>
          <td>${esc(byId(db.suppliers, r.supplierId)?.name ?? r.supplierId)}</td>
          <td class="num">${esc(r.currency ?? 'IDR')} ${Number(r.price).toLocaleString('id-ID')}</td>
          <td class="num">${fmt.money(r.priceIdr ?? r.price)}</td>
          <td class="num">${isFabric ? (r.moqMm ? fmt.m(r.moqMm) : '—') : (r.moqPcs ? `${r.moqPcs} pcs` : '—')}</td>
          <td class="small">${esc(r.validFrom ?? '—')}${r.validTo ? ` → ${esc(r.validTo)}` : ''}</td>
        </tr>`).join('') || `<tr><td colspan="5" class="muted">Belum ada riwayat harga.</td></tr>`}</tbody>
      </table></div>
      <div class="form-grid">
        ${field('Pemasok', `<select class="select" name="supplier">${activeSuppliers.map((s) => `<option value="${s.id}" data-currency="${esc(s.currency ?? 'IDR')}" ${s.id === defaultSupplier ? 'selected' : ''}>${esc(s.name)} · ${esc(s.currency ?? 'IDR')}</option>`).join('')}</select>`, { hint: 'Hanya supplier Aktif yang dapat dipilih.' })}
        ${field(isFabric ? 'Harga / m' : 'Harga / pcs', `<input class="input" name="price" inputmode="decimal" placeholder="${isFabric ? '69500' : '90000'}" required />`, { hint: 'Masukkan dalam mata uang pemasok.' })}
        ${field(isFabric ? 'MOQ (m)' : 'MOQ (pcs)', `<input class="input" name="moq" inputmode="numeric" placeholder="${isFabric ? '60' : '12'}" />`)}
        ${field('Berlaku dari', `<input class="input" type="date" name="validFrom" value="${todayJakarta()}" />`)}
        ${field('Berlaku sampai', `<input class="input" type="date" name="validTo" />`)}
        ${field('Catatan', `<input class="input" name="notes" placeholder="Kenaikan harga, promosi, syarat kirim" />`, { full: true })}
      </div>
      <div class="notice" data-currency-hint>${icon('globe')}<div>Harga disimpan dalam mata uang pemasok dan dikonversi ke IDR dengan kurs terbaru.</div></div>
    `,
    onMount(form) {
      const hint = form.querySelector('[data-currency-hint]');
      const sync = () => {
        const sup = db.suppliers.find((s) => s.id === form.supplier.value);
        hint.innerHTML = `${icon('globe')}<div>Harga dalam <strong>${esc(sup?.currency ?? 'IDR')}</strong>. ${sup?.currency === 'IDR' ? 'Tanpa konversi kurs.' : 'Dikonversi ke IDR memakai kurs CNY terbaru saat disimpan.'}</div>`;
      };
      form.supplier.addEventListener('change', sync);
      sync();
    },
    onSubmit(form, close) {
      const supplier = db.suppliers.find((s) => s.id === form.supplier.value);
      const raw = String(form.price.value ?? '').trim();
      const price = supplier?.currency === 'IDR'
        ? Number(raw.replace(/\D/g, ''))
        : Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''));
      const moq = Number(String(form.moq.value ?? '').replace(/\D/g, '')) || 0;
      const saved = ctx.store.update((db2) => saveSupplierPrice(db2, {
        supplierId: form.supplier.value,
        skuId: isFabric ? item.id : null,
        partId: isFabric ? null : item.id,
        price,
        moqMm: isFabric ? moq * 1000 : null,
        moqPcs: isFabric ? null : moq,
        validFrom: form.validFrom.value,
        validTo: form.validTo.value || null,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(`Harga ${label} diperbarui: ${saved.record.currency} ${Number(saved.record.price).toLocaleString('id-ID')} → ${fmt.money(saved.priceIdr)}.`, { tone: 'success' });
    },
  });
}

function openSellPriceModal(ctx, { kind, item }) {
  const db = ctx.db;
  const itemType = kind;
  const label = kind === 'sku' ? item.code : item.sku;
  const age = sellPriceAgeDays(db, { itemType, itemId: item.id });
  const stale = age >= 90;
  const history = sellPriceHistory(db, { itemType, itemId: item.id });
  const unit = kind === 'sku' ? '/ m' : '/ pcs';
  openModal({
    title: `Harga jual — ${label}`,
    description: 'Harga jual dikunci pada update terakhir. Riwayat tersimpan; harga yang tidak berubah ≥90 hari perlu dikonfirmasi.',
    submitLabel: 'Simpan harga jual',
    wide: true,
    body: `<div class="form-grid">
      <div class="span-2 notice ${stale ? 'notice-warn' : 'notice-info'}">${icon('wallet')}<div><strong>Harga jual saat ini ${fmt.money(item.sellPrice)} ${unit}.</strong><div class="small">Update terakhir ${esc(item.sellPriceUpdatedAt ?? '—')} · ${age} hari lalu.</div>${stale ? '<div class="small strong">Harga belum berubah ≥90 hari. Konfirmasi bahwa harga lama masih berlaku, atau simpan harga baru di bawah.</div>' : ''}</div></div>
      ${field(`Harga jual baru (Rp ${unit})`, `<input class="input" name="price" inputmode="numeric" value="${item.sellPrice}" required />`)}
      ${field('Catatan perubahan', `<input class="input" name="note" placeholder="Alasan kenaikan, promo, atau konfirmasi harga" />`)}
      ${stale ? `<label class="checkline span-2"><input type="checkbox" name="confirmStale" /> Saya konfirmasi harga lama masih dapat dipertahankan / perubahan ini disetujui</label>` : ''}
      <div class="span-2">
        <div class="section-title u-d4531212"><h3>Riwayat harga jual</h3><span class="xs muted">Update terakhir dan perubahan sebelumnya</span></div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Tanggal</th><th class="num">Harga lama</th><th class="num">Harga baru</th><th>Oleh</th><th>Catatan</th></tr></thead>
          <tbody>${history.slice(0, 8).map((h) => `<tr>
            <td class="small">${esc(String(h.changedAt ?? '').slice(0, 10))}${h.staleDays >= 90 ? `<div class="xs muted">review ${h.staleDays} hari</div>` : ''}</td>
            <td class="num">${fmt.money(h.oldPrice)}</td>
            <td class="num strong">${fmt.money(h.newPrice)}</td>
            <td class="small">${esc(h.changedBy ?? '—')}</td>
            <td class="small">${esc(h.note || '—')}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada riwayat harga.</td></tr>'}</tbody>
        </table></div>
      </div>
    </div>`,
    onSubmit(form, close) {
      const price = Number(String(form.price.value).replace(/\D/g, ''));
      if (!price) throw new Error('Harga jual harus lebih dari 0.');
      const saved = ctx.store.update((db2) => changeSellPrice(db2, {
        itemType,
        itemId: item.id,
        price,
        confirmStale: Boolean(form.confirmStale?.checked),
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast(saved.unchanged
        ? 'Harga jual tidak berubah.'
        : `Harga jual ${label} diperbarui menjadi ${fmt.money(saved.item.sellPrice)} ${unit}.`, { tone: 'success' });
    },
  });
}

function openSkuPriceHistory(ctx, sku) {
  const db = ctx.db;
  const sell = sellPriceHistory(db, { itemType: 'sku', itemId: sku.id });
  const buy = supplierPriceHistory(db, { skuId: sku.id });
  openModal({
    title: `Riwayat harga ${sku.code}`,
    description: `${sku.collectionName ?? ''} · ${sku.colourName || sku.colourCode}`,
    submitLabel: 'Tutup',
    cancelLabel: 'Tutup',
    wide: true,
    body: `
      <div class="grid grid-2 u-da12f285">
        <div class="card card-pad u-cc781baa"><div class="xs muted">Harga beli saat ini</div><strong class="num">${fmt.money(sku.buyPrice)}</strong></div>
        <div class="card card-pad u-cc781baa"><div class="xs muted">Harga jual saat ini</div><strong class="num">${fmt.money(sku.sellPrice)}</strong><div class="xs muted">Update ${esc(sku.sellPriceUpdatedAt ?? '—')}</div></div>
      </div>
      <div class="section-title u-d4531212"><h3>Riwayat harga jual</h3></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Tanggal</th><th class="num">Harga lama</th><th class="num">Harga baru</th><th>Oleh</th><th>Catatan</th></tr></thead>
        <tbody>${sell.slice(0, 12).map((h) => `<tr>
          <td class="small">${esc(String(h.changedAt ?? '').slice(0, 10))}</td>
          <td class="num">${fmt.money(h.oldPrice)}</td>
          <td class="num strong">${fmt.money(h.newPrice)}</td>
          <td class="small">${esc(h.changedBy ?? '—')}</td>
          <td class="small">${esc(h.note || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada riwayat harga jual.</td></tr>'}</tbody>
      </table></div>
      ${buy.length ? `<div class="section-title u-96d03541"><h3>Riwayat harga beli / pemasok</h3></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Berlaku</th><th>Pemasok</th><th class="num">Harga</th><th class="num">Setara IDR</th></tr></thead>
        <tbody>${buy.slice(0, 8).map((r) => `<tr><td class="small">${esc(r.validFrom ?? '—')}</td><td class="small">${esc(byId(db.suppliers, r.supplierId)?.name ?? r.supplierId ?? '—')}</td><td class="num">${esc(r.currency ?? 'IDR')} ${Number(r.price).toLocaleString('id-ID')}</td><td class="num">${fmt.money(r.priceIdr ?? r.price)}</td></tr>`).join('')}</tbody>
      </table></div>` : ''}
    `,
    onSubmit(form, close) { close(); },
  });
}

function openCollection(ctx, collection = null, { reopenManager = false } = {}) {
  const editing = Boolean(collection);
  openModal({
    title: editing ? `Edit ${collection.name}` : 'Koleksi baru',
    submitLabel: editing ? 'Simpan' : 'Buat koleksi',
    extraFooter: editing ? `
      <button class="btn" type="button" data-archive-collection="${collection.id}">${icon('layers')} ${collection.archived ? 'Aktifkan Kembali' : 'Arsipkan Koleksi'}</button>
      <button class="btn btn-danger" type="button" data-delete-collection="${collection.id}">${icon('trash')} Hapus Koleksi</button>` : '',
    body: `<div class="form-grid">
      ${field('Nama koleksi', `<input class="input" name="name" value="${esc(collection?.name ?? '')}" required />`)}
      ${field('Tipe kain', `<input class="input" name="clothType" value="${esc(collection?.clothType ?? '')}" placeholder="Blackout / Dimout" required />`, { hint: 'Tipe kain ditentukan sebelum warna.' })}
      ${field('Motif', `<input class="input" name="motive" value="${esc(collection?.motive ?? '')}" placeholder="Nama motif koleksi" />`, { hint: 'Setiap koleksi dapat memiliki motif berbeda.' })}
      ${field('Harga dasar motif / m', `<input class="input" name="motivePrice" inputmode="numeric" value="${esc(collection?.motivePrice ?? 0)}" />`, { hint: 'Harga default motif; harga per warna dapat berbeda.' })}
      ${field('Kategori', `<select class="select" name="category">${ctx.db.categories.map((c) => `<option value="${c.id}" ${collection?.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('Panjang roll default (m)', `<input class="input" type="number" min="1" step="0.5" name="defaultRollLengthM" value="${esc(collection?.defaultRollLengthM ?? 60)}" />`)}
      ${field('Lebar kain default (cm)', `<input class="input" type="number" min="1" name="defaultWidthCm" value="${esc(collection?.defaultWidthCm ?? 300)}" />`)}
      ${field('Harga buku sample / pcs', `<input class="input" name="samplePrice" inputmode="numeric" value="${esc(collection?.samplePrice ?? 0)}" />`, { hint: 'Harga buku sample koleksi yang tampil di katalog buku sample.' })}
      ${field('Deposit refundable / pcs', `<input class="input" name="sampleDeposit" inputmode="numeric" value="${esc(collection?.sampleDeposit ?? 0)}" />`)}
      ${field('Minimum stok buku sample', `<input class="input" name="sampleMin" inputmode="numeric" value="${esc(collection?.sampleMin ?? 1)}" />`)}
      ${field(editing ? 'Tambah buku sample pabrik (pcs)' : 'Buku sample awal dari pabrik (pcs)', `<input class="input" name="sampleQty" inputmode="numeric" value="${editing ? 0 : 1}" />`, { hint: 'Buku sample diprocure dari pabrik; tidak memotong roll.' })}
      ${field('Harga pokok buku sample / pcs', `<input class="input" name="sampleUnitCost" inputmode="numeric" value="0" />`)}
      ${field('Gudang buku sample', `<select class="select" name="sampleWarehouse">${warehouseOptions(ctx.db, 'wh-jkt')}</select>`)}
      ${field('Pemasok buku sample', `<select class="select" name="sampleSupplier"><option value="">- Tanpa pemasok -</option>${(ctx.db.suppliers ?? []).filter(isSupplierActive).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`, { hint: 'Hanya supplier Aktif yang dapat dipilih.' })}
      ${field('Deskripsi', `<input class="input" name="description" value="${esc(collection?.description ?? '')}" />`, { full: true })}
    </div>`,
    onMount(form, close) {
      form.querySelector('[data-archive-collection]')?.addEventListener('click', () => {
        try {
          const nextArchived = !collection.archived;
          ctx.store.update((db) => setCollectionArchived(db, { id: collection.id, archived: nextArchived, user: ctx.user }));
          close();
          if (reopenManager) openCollectionsManager(ctx);
          toast(nextArchived
            ? `Koleksi ${collection.name} diarsipkan; produk & varian dinonaktifkan.`
            : `Koleksi ${collection.name} diaktifkan kembali.`, { tone: 'success' });
        } catch (err) {
          toast(err.message, { tone: 'error' });
        }
      });
      form.querySelector('[data-delete-collection]')?.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Hapus koleksi?',
          message: `Koleksi ${collection.name} hanya dapat dihapus jika tidak ada varian, roll, atau stok buku sample. Jika masih dipakai, gunakan Arsipkan Koleksi.`,
          confirmLabel: 'Hapus koleksi',
          tone: 'danger',
        });
        if (!ok) return;
        try {
          ctx.store.update((db) => deleteCollection(db, { id: collection.id, user: ctx.user }));
          close();
          if (reopenManager) openCollectionsManager(ctx);
          toast(`Koleksi ${collection.name} dihapus.`, { tone: 'success' });
        } catch (err) {
          toast(err.message, { tone: 'error' });
        }
      });
    },
    onSubmit(form, close) {
      const sampleQty = Number(form.sampleQty.value || 0);
      const saved = ctx.store.update((db) => {
        const payload = {
          name: form.name.value,
          categoryId: form.category.value,
          description: form.description.value,
          clothType: form.clothType.value,
          motive: form.motive.value,
          motivePrice: Number(String(form.motivePrice.value).replace(/\D/g, '')) || 0,
          defaultRollLengthM: Number(form.defaultRollLengthM.value || 60),
          defaultWidthCm: Number(form.defaultWidthCm.value || 300),
          samplePrice: Number(String(form.samplePrice.value).replace(/\D/g, '')) || 0,
          sampleDeposit: Number(String(form.sampleDeposit.value).replace(/\D/g, '')) || 0,
          sampleMin: Number(String(form.sampleMin.value).replace(/\D/g, '')) || 0,
          user: ctx.user,
        };
        const collectionRow = editing
          ? renameCollection(db, { id: collection.id, ...payload })
          : createCollection(db, payload);
        if (sampleQty > 0) {
          procureSampleStock(db, {
            collectionId: collectionRow.id,
            qty: sampleQty,
            unitCost: Number(String(form.sampleUnitCost.value).replace(/\D/g, '')) || 0,
            supplierId: form.sampleSupplier.value || null,
            date: todayJakarta(),
            warehouseId: form.sampleWarehouse.value,
            notes: editing ? 'Tambah buku sample pabrik.' : 'Buku sample awal koleksi dari pabrik.',
            user: ctx.user,
          });
        }
        return collectionRow;
      });
      close();
      if (reopenManager) openCollectionsManager(ctx);
      toast(editing
        ? `Koleksi diperbarui${sampleQty ? ` + ${sampleQty} buku sample pabrik` : ''}.`
        : `Koleksi ${saved.name} dibuat. Produk induk otomatis disiapkan${sampleQty ? ` + ${sampleQty} buku sample pabrik` : ''}.`, { tone: 'success' });
    },
  });
}

function openImportVariants(ctx) {
  openModal({
    title: 'Import Varian Massal',
    description: 'Unggah file Excel/CSV untuk menambah varian ke produk induk atau koleksi yang sudah ada.',
    wide: true,
    submitLabel: 'Import varian',
    body: `
      <div class="notice notice-info">${icon('upload')}<div><strong>Format header:</strong> <span class="mono">Kode Produk Induk</span> (atau <span class="mono">Koleksi</span>) dan <span class="mono">Kode Varian</span> wajib. Opsional: Kode Warna, Nama Warna, Lebar (cm), Harga Beli, Harga Jual, Status, Swatch.</div></div>
      <div class="u-56f43562">
        ${field('File Excel / CSV', `<input class="input" type="file" name="file" accept=".xlsx,.xls,.csv" />`, { full: true, hint: 'Maksimal 10 MB. Baris dengan kode duplikat atau produk tidak dikenal akan dilewati dan dilaporkan.' })}
      </div>
      <div class="row u-8a77e5a3">
        <button class="btn btn-sm" type="button" data-template-variants>${icon('download')} Unduh template CSV</button>
      </div>
    `,
    onMount(form) {
      form.querySelector('[data-template-variants]')?.addEventListener('click', () => {
        downloadFile(`template-import-varian-${todayJakarta()}.csv`, toCsv(variantImportTemplateRows()), 'text/csv');
      });
    },
    async onSubmit(form, close) {
      const file = form.file?.files?.[0];
      if (!file) throw new Error('Pilih file Excel/CSV terlebih dahulu.');
      const rows = await readSpreadsheetRows(file);
      const result = ctx.store.update((db) => importVariants(db, rows, ctx.user));
      if (!result.created.length) {
        const detail = result.errors.slice(0, 5).map((e) => `Baris ${e.row}: ${e.message}`).join(' · ');
        throw new Error(detail || 'Tidak ada varian yang dapat diimpor.');
      }
      close();
      toast(`${result.created.length} varian diimpor${result.errors.length ? `, ${result.errors.length} baris dilewati` : ''}.`, {
        tone: result.errors.length ? 'info' : 'success',
      });
    },
  });
}

function openCollectionsManager(ctx) {
  const bind = (root) => {
    root.querySelector('[data-act="new-collection"]')?.addEventListener('click', () => openCollection(ctx, null, { reopenManager: true }));
    root.querySelector('[data-act="new-category"]')?.addEventListener('click', () => openCategory(ctx));
    root.querySelectorAll('[data-edit-collection]').forEach((btn) => btn.addEventListener('click', () => {
      const col = ctx.db.collections.find((c) => c.id === btn.dataset.editCollection);
      if (col) openCollection(ctx, col);
    }));
    root.querySelectorAll('[data-rename-category]').forEach((btn) => btn.addEventListener('click', () => {
      const cat = ctx.db.categories.find((c) => c.id === btn.dataset.renameCategory);
      if (cat) openRenameCategory(ctx, cat);
    }));
  };
  openModal({
    title: 'Kelola Koleksi & Tipe',
    description: 'Kelola koleksi, tipe kain, motif, kategori, default roll, dan buku sample per koleksi.',
    wide: true,
    submitLabel: 'Selesai',
    cancelLabel: 'Tutup',
    body: `<div data-collections-manager>${renderCategories(ctx)}</div>`,
    onMount(form) { bind(form); },
    onSubmit(form, close) { close(); },
  });
}

let masterDocMenusBound = false;

export function mount(ctx) {
  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    history.replaceState(null, '', `#/master?tab=${encodeURIComponent(tab)}`);
    ctx.store.emit();
  }));
  const closeMasterMenus = () => {
    document.querySelectorAll('[data-master-kelola-menu], [data-prod-menu]').forEach((menu) => { menu.hidden = true; });
    document.querySelectorAll('[data-act="master-kelola"], [data-prod-more]').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
  };
  document.querySelector('[data-act="master-kelola"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = document.querySelector('[data-master-kelola-menu]');
    if (!panel) return;
    const open = panel.hidden;
    closeMasterMenus();
    panel.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('[data-prod-more]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = btn.parentElement?.querySelector('[data-prod-menu]');
    if (!panel) return;
    const open = panel.hidden;
    closeMasterMenus();
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }));
  document.querySelectorAll('.prod-summary-actions').forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!e.target.closest('a')) e.preventDefault();
    if (e.target.closest('.menu-item')) closeMasterMenus();
  }));
  if (!masterDocMenusBound) {
    masterDocMenusBound = true;
    document.addEventListener('click', () => {
      document.querySelectorAll('[data-master-kelola-menu], [data-prod-menu]').forEach((menu) => { menu.hidden = true; });
      document.querySelectorAll('[data-act="master-kelola"], [data-prod-more]').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
    });
  }
  document.querySelector('[data-act="new-product"]')?.addEventListener('click', () => openProduct(ctx));
  document.querySelector('[data-act="new-variant"]')?.addEventListener('click', () => openSku(ctx));
  document.querySelectorAll('[data-act="manage-collections"]').forEach((btn) => btn.addEventListener('click', () => openCollectionsManager(ctx)));
  document.querySelectorAll('[data-act="manage-types"]').forEach((btn) => btn.addEventListener('click', () => openCollectionsManager(ctx)));
  document.querySelectorAll('[data-duplicate-product]').forEach((btn) => btn.addEventListener('click', () => {
    try {
      const created = ctx.store.update((db) => duplicateProduct(db, { productId: btn.dataset.duplicateProduct, user: ctx.user }));
      closeMasterMenus();
      toast(`Produk ${created.code} diduplikasi dari koleksi (tanpa varian). Tambahkan varian di produk baru.`, { tone: 'success' });
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  }));
  document.querySelectorAll('[data-toggle-product]').forEach((btn) => btn.addEventListener('click', () => {
    const product = (ctx.db.products ?? []).find((p) => p.id === btn.dataset.toggleProduct);
    if (!product) return;
    try {
      const nextActive = product.active === false;
      ctx.store.update((db) => saveProduct(db, {
        id: product.id, code: product.code, name: product.name, brand: product.brand ?? '',
        collectionId: product.collectionId, clothType: product.clothType, categoryId: product.categoryId,
        unit: product.unit ?? 'm', active: nextActive, notes: product.notes ?? '', user: ctx.user,
      }));
      closeMasterMenus();
      toast(nextActive ? `Produk ${product.code} diaktifkan.` : `Produk ${product.code} dinonaktifkan.`, { tone: 'success' });
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  }));
  document.querySelectorAll('[data-toggle-sku]').forEach((btn) => btn.addEventListener('click', () => {
    const sku = ctx.db.skus.find((s) => s.id === btn.dataset.toggleSku);
    if (!sku) return;
    try {
      const nextActive = sku.active === false;
      ctx.store.update((db) => saveSku(db, {
        id: sku.id, productId: sku.productId, collectionId: sku.collectionId, code: sku.code,
        colourCode: sku.colourCode, colourName: sku.colourName ?? '', swatch: sku.swatch ?? null,
        widthCm: sku.widthCm, buyPrice: sku.buyPrice, sellPrice: sku.sellPrice, active: nextActive,
        image: sku.image ?? '', notes: sku.notes ?? '', user: ctx.user,
      }));
      closeMasterMenus();
      toast(nextActive ? `Varian ${sku.code} diaktifkan.` : `Varian ${sku.code} dinonaktifkan.`, { tone: 'success' });
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  }));
  document.querySelectorAll('[data-history-sku]').forEach((btn) => btn.addEventListener('click', () => {
    const sku = ctx.db.skus.find((s) => s.id === btn.dataset.historySku);
    if (sku) { closeMasterMenus(); openSkuPriceHistory(ctx, sku); }
  }));
  document.querySelectorAll('[data-edit-product]').forEach((btn) => btn.addEventListener('click', () => {
    const product = (ctx.db.products ?? []).find((p) => p.id === btn.dataset.editProduct);
    if (product) openProduct(ctx, product);
  }));
  document.querySelectorAll('[data-add-variant]').forEach((btn) => btn.addEventListener('click', () => {
    openSku(ctx, null, { productId: btn.dataset.addVariant });
  }));
  document.querySelector('[data-act="new-part"]')?.addEventListener('click', () => openPart(ctx));
  document.querySelectorAll('[data-edit-sku]').forEach((btn) => btn.addEventListener('click', () => {
    const sku = ctx.db.skus.find((s) => s.id === btn.dataset.editSku);
    if (sku) openSku(ctx, sku);
  }));
  document.querySelectorAll('[data-edit-part]').forEach((btn) => btn.addEventListener('click', () => {
    const part = ctx.db.parts.find((p) => p.id === btn.dataset.editPart);
    if (part) openPart(ctx, part);
  }));
  document.querySelectorAll('[data-price-sku]').forEach((btn) => btn.addEventListener('click', () => {
    const sku = ctx.db.skus.find((s) => s.id === btn.dataset.priceSku);
    if (sku) openPriceModal(ctx, { kind: 'sku', item: sku });
  }));
  document.querySelectorAll('[data-sell-sku]').forEach((btn) => btn.addEventListener('click', () => {
    const sku = ctx.db.skus.find((s) => s.id === btn.dataset.sellSku);
    if (sku) openSellPriceModal(ctx, { kind: 'sku', item: sku });
  }));
  document.querySelectorAll('[data-price-part]').forEach((btn) => btn.addEventListener('click', () => {
    const part = ctx.db.parts.find((p) => p.id === btn.dataset.pricePart);
    if (part) openPriceModal(ctx, { kind: 'part', item: part });
  }));
  document.querySelectorAll('[data-sell-part]').forEach((btn) => btn.addEventListener('click', () => {
    const part = ctx.db.parts.find((p) => p.id === btn.dataset.sellPart);
    if (part) openSellPriceModal(ctx, { kind: 'part', item: part });
  }));
  document.querySelector('[data-act="new-category"]')?.addEventListener('click', () => openCategory(ctx));
  document.querySelectorAll('[data-act="new-collection"]').forEach((btn) => btn.addEventListener('click', () => openCollection(ctx)));
  document.querySelector('[data-act="import-variants"]')?.addEventListener('click', () => openImportVariants(ctx));
  document.querySelectorAll('[data-edit-collection]').forEach((btn) => btn.addEventListener('click', () => {
    const col = ctx.db.collections.find((c) => c.id === btn.dataset.editCollection);
    if (col) openCollection(ctx, col);
  }));
  document.querySelectorAll('[data-edit-collection-card]').forEach((btn) => btn.addEventListener('click', () => {
    const col = ctx.db.collections.find((c) => c.id === btn.dataset.editCollectionCard);
    if (col) openCollection(ctx, col);
  }));
  const productSearch = document.querySelector('[data-product-search]');
  if (productSearch) {
    let activeGroup = document.querySelector('[data-prod-group][aria-pressed="true"]')?.dataset.prodGroup ?? 'all';
    const setProductExpanded = (card, open) => {
      const detail = card.querySelector('[data-product-detail]');
      const toggle = card.querySelector('[data-toggle-product-row]');
      if (!detail) return;
      detail.hidden = !open;
      card.classList.toggle('is-open', open);
      toggle?.setAttribute('aria-expanded', String(open));
    };
    const applyProductFilters = () => {
      const q = productSearch.value.trim().toLowerCase();
      const collectionId = document.querySelector('[data-product-collection]')?.value ?? '';
      const status = document.querySelector('[data-product-status]')?.value ?? 'all';
      const cards = [...document.querySelectorAll('[data-product-card]')];
      let shown = 0;
      for (const card of cards) {
        const metaMatch = !q || (card.dataset.productSearch ?? '').includes(q);
        const rows = [...card.querySelectorAll('[data-variant-row]')];
        let variantMatch = false;
        for (const row of rows) {
          const match = !q || (row.dataset.variantSearch ?? '').includes(q);
          row.hidden = Boolean(q) && !(metaMatch || match);
          if (!row.hidden) variantMatch = true;
        }
        const groupOk = activeGroup === 'all' || card.dataset.prodGroup === activeGroup;
        const collectionOk = !collectionId || card.dataset.collection === collectionId;
        const statusOk = status === 'all' || card.dataset.status === status;
        const visible = groupOk && collectionOk && statusOk && (metaMatch || variantMatch);
        card.hidden = !visible;
        if (visible) shown += 1;
        setProductExpanded(card, visible && (Boolean(q) || card.dataset.userOpen === '1'));
      }
      const count = document.querySelector('[data-product-count]');
      if (count) count.textContent = `Menampilkan ${shown} dari ${cards.length} produk`;
    };
    document.querySelectorAll('[data-toggle-product-row]').forEach((btn) => btn.addEventListener('click', () => {
      const card = btn.closest('[data-product-card]');
      if (!card) return;
      const nextOpen = btn.getAttribute('aria-expanded') !== 'true';
      card.dataset.userOpen = nextOpen ? '1' : '0';
      setProductExpanded(card, nextOpen);
    }));
    document.querySelectorAll('[data-prod-group]').forEach((btn) => btn.addEventListener('click', () => {
      activeGroup = btn.dataset.prodGroup;
      productGroupFilter = activeGroup;
      document.querySelectorAll('[data-prod-group]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      applyProductFilters();
    }));
    productSearch.addEventListener('input', applyProductFilters);
    document.querySelector('[data-product-collection]')?.addEventListener('change', applyProductFilters);
    document.querySelector('[data-product-status]')?.addEventListener('change', applyProductFilters);
    applyProductFilters();
  }
  document.querySelectorAll('[data-rename-category]').forEach((btn) => btn.addEventListener('click', () => {
    const cat = ctx.db.categories.find((c) => c.id === btn.dataset.renameCategory);
    if (cat) openRenameCategory(ctx, cat);
  }));

  document.querySelector('[data-act="export-json"]')?.addEventListener('click', () => {
    const backup = ctx.store.exportCurrent();
    downloadFile(`lavishome-backup-${backup.dataset}-${todayJakarta()}.json`, JSON.stringify(backup, null, 2));
  });
  document.querySelector('[data-import]')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const dataset = ctx.store.restore(payload);
      toast(`Backup dipulihkan ke dataset ${dataset}. Referensi valid.`, { tone: 'success' });
    } catch (err) {
      toast(err.message ?? 'Berkas backup tidak valid.', { tone: 'error' });
    }
  });
  document.querySelector('[data-act="reset-main"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({ title: 'Reset data utama?', message: 'Semua perubahan lokal pada dataset utama akan hilang dan diganti data contoh.', confirmLabel: 'Reset', tone: 'danger' });
    if (!ok) return;
    ctx.store.resetMain();
    toast('Data utama direset ke contoh.', { tone: 'success' });
  });
  document.querySelector('[data-act="reset-sim"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({ title: 'Reset simulasi?', message: 'Dataset simulasi akan dibuat ulang. Data utama tidak berubah.', confirmLabel: 'Reset simulasi', tone: 'danger' });
    if (!ok) return;
    ctx.store.resetSimulation();
    toast('Simulasi direset.', { tone: 'success' });
  });
}
