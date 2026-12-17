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

const MASTER_TABS = [
  ['produk', 'Produk & Varian'], ['sampel', 'Buku Sample'],
];
const LEGACY_TABS = {
  kategori: 'produk', produk: 'produk', varian: 'produk', part: 'produk', katalog: 'produk',
  sampel: 'sampel', 'buku-sample': 'sampel', buku: 'sampel',
};

let tab = 'produk';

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
    <button class="btn btn-primary" type="button" data-act="new-product">${icon('plus')} Tambah produk</button>` : '';
  return `
    <div class="page-head">
      <div>
        <div class="pay-head-row">
          <h1>Produk &amp; Varian</h1>
          <div class="tabs master-tabs" role="tablist" aria-label="Produk &amp; Varian">
            ${MASTER_TABS.map(([k, label]) => `<button class="tab" role="tab" aria-selected="${tab === k}" data-tab="${k}">${esc(label)}</button>`).join('')}
          </div>
        </div>
        <p class="sub">Identitas produk induk, varian/warna, dan buku sample per koleksi. Stok fisik roll ada di Stok & Roll.</p>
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

function renderProducts(ctx) {
  const { db, role } = ctx;
  const products = [...(db.products ?? [])].sort((a, b) => String(a.code).localeCompare(String(b.code), 'id', { sensitivity: 'base' }));
  const totalVariants = db.skus.length;
  const sampleTotal = (db.sampleStocks ?? []).reduce((a, s) => a + (Number(s.qty) || 0), 0);
  const unitTypes = [...new Set(products.map((p) => p.unit || 'm'))];
  return `
    <div class="pay-summary prod-summary">
      <div class="cell"><div class="label">Produk Induk</div><div class="value">${products.length}</div></div>
      <div class="cell"><div class="label">Total Varian</div><div class="value">${totalVariants}</div></div>
      <div class="cell"><div class="label">Satuan</div><div class="value">${esc(unitTypes.join(', ') || '—')}</div></div>
      <div class="cell"><div class="label">Buku Sampel</div><div class="value">${sampleTotal}</div></div>
    </div>
    <section class="card card-pad" style="margin-bottom:14px;padding:10px 12px">
      <div class="pay-filters" style="border:0;padding:0;margin:0;overflow:visible">
        <div class="pay-search-wrap">${icon('search')}<input class="input" type="search" data-product-search placeholder="Cari produk, kode, atau varian" aria-label="Cari produk atau varian" /></div>
        <select class="select" data-product-collection aria-label="Filter koleksi" style="min-width:155px"><option value="">Semua koleksi</option>${[...(db.collections ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'id')).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.archived ? ' (Arsip)' : ''}</option>`).join('')}</select>
        <select class="select" data-product-status aria-label="Filter status" style="min-width:135px"><option value="all">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select>
        ${role === 'manager' ? `<button class="btn" type="button" data-act="import-variants">${icon('upload')} Import varian</button>` : ''}
      </div>
    </section>
    <div class="stack prod-hier">${products.map((product) => {
      const variants = variantsOfProduct(db, product).sort((a, b) => String(a.code).localeCompare(String(b.code), 'id', { sensitivity: 'base' }));
      const collection = byId(db.collections, product.collectionId);
      const category = byId(db.categories, product.categoryId ?? collection?.categoryId);
      const productSearch = [product.code, product.name, product.brand, collection?.name, product.clothType, category?.name].filter(Boolean).join(' ').toLowerCase();
      return `<details class="card prod-hier-product" data-product-card data-collection="${esc(product.collectionId ?? '')}" data-status="${product.active === false ? 'inactive' : 'active'}" data-product-search="${esc(productSearch)}">
        <summary class="prod-hier-summary">
          <span class="prod-hier-main">
            <span class="prod-hier-title"><strong>${esc(product.name)}</strong><span class="xs muted">${esc(product.brand || 'Tanpa brand')} · ${esc(product.clothType || collection?.clothType || '—')}, ${variants.length} varian${collection?.archived ? ' · Arsip' : ''}</span></span>
          </span>
          ${product.active === false ? badge('Nonaktif', 'danger', { dot: false }) : badge('Aktif', 'ok', { dot: false })}
          <span class="prod-summary-actions">
            ${role === 'manager' ? `<button class="btn btn-sm" type="button" data-add-variant="${esc(product.id)}">${icon('plus')} Tambah varian</button>` : ''}
            <div class="menu-wrap">
              <button class="btn btn-sm btn-ghost prod-more-btn" type="button" data-prod-more aria-haspopup="true" aria-expanded="false" title="Aksi produk">${icon('more')}</button>
              <div class="menu-panel" data-prod-menu hidden>
                ${role === 'manager' ? `
                  <button class="menu-item" type="button" data-edit-product="${esc(product.id)}">${icon('pencil')} Edit produk</button>
                  <button class="menu-item" type="button" data-edit-collection-card="${esc(product.collectionId)}">${icon('layers')} Edit koleksi</button>
                  <button class="menu-item" type="button" data-duplicate-product="${esc(product.id)}">${icon('copy')} Duplikat produk</button>
                  <button class="menu-item" type="button" data-toggle-product="${esc(product.id)}" style="color:var(--danger)">${icon(product.active === false ? 'play' : 'pause')} ${product.active === false ? 'Aktifkan produk' : 'Nonaktifkan produk'}</button>` : ''}
              </div>
            </div>
          </span>
        </summary>
        <div class="prod-hier-body">
          <div class="prod-hier-toolbar">
            <span class="xs muted">Motif ${esc(collection?.motive || '—')} · Satuan ${esc(unitLabel(product.unit || 'm'))}</span>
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
                <td class="num">${fmt.money(s.buyPrice)}${latestPriceNote(db, { skuId: s.id })}</td>
                <td class="num">${fmt.money(s.sellPrice)}${age >= 90 ? `<div style="margin-top:3px">${badge(`Cek harga · ${age} hari`, 'warn', { dot: false })}</div>` : ''}</td>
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
                      <a class="menu-item" href="#/stok?sku=${encodeURIComponent(s.id)}">${icon('box')} Lihat stok & roll</a>
                      <button class="menu-item" type="button" data-toggle-sku="${s.id}" style="color:var(--danger)">${icon(s.active === false ? 'play' : 'pause')} ${s.active === false ? 'Aktifkan varian' : 'Nonaktifkan varian'}</button>
                    </div>
                  </div>` : `<a class="btn btn-sm" href="#/stok?sku=${encodeURIComponent(s.id)}">Lihat stok</a>`}
                </div></td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:18px">${icon('layers')}<strong>Belum ada varian</strong><p>Klik Tambah varian untuk menambah warna turunan produk ini.</p></div>`}
        </div>
      </details>`;
    }).join('') || `<section class="card card-pad"><div class="empty">${icon('layers')}<strong>Belum ada produk induk</strong><p>Klik Tambah produk untuk membuat produk induk dari koleksi.</p></div></section>`}</div>
    <div class="row-between" style="margin-top:10px">
      <span class="xs muted" data-product-count>Menampilkan ${products.length} dari ${products.length} produk</span>
      <a class="small strong" href="#/stok">Buka Stok &amp; Roll ↗</a>
    </div>`;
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
  return `<div class="row-between" style="margin-bottom:12px">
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
            <td><div class="row" style="gap:6px;flex-wrap:nowrap">${swatch(s)}<span>${esc(s.colourName || '—')} <span class="muted xs">(${esc(s.colourCode)})</span><div class="xs mono">${s.swatch ? esc(s.swatch) : 'hex belum diset'}</div></span></div></td>
            <td>${product ? `<span class="mono small">${esc(product.code)}</span><div class="xs muted">${esc(product.name)}</div>` : '<span class="muted">—</span>'}</td>
            <td>${esc(collection?.name ?? s.collectionName ?? '—')}</td>
            <td>${badge(s.clothType || collection?.clothType || '—', 'teal', { dot: false })}</td>
            <td>${esc(category?.name ?? '—')}</td>
            <td>${esc(s.unit || 'm')}</td>
            <td class="num">${fmt.money(s.buyPrice)}${latestPriceNote(db, { skuId: s.id })}</td>
            <td class="num">${fmt.money(s.sellPrice)}<div class="xs muted">${esc(s.sellPriceUpdatedAt ?? '—')}</div>${sellPriceAgeDays(db, { itemType: 'sku', itemId: s.id }) >= 90 ? badge(`Cek ${sellPriceAgeDays(db, { itemType: 'sku', itemId: s.id })} hari`, 'warn') : ''}</td>
            <td>${s.active === false ? badge('Nonaktif / dormant', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right"><div class="row" style="justify-content:flex-end">${role === 'manager' ? `<button class="btn btn-sm btn-ghost" data-price-sku="${s.id}">Harga beli</button><button class="btn btn-sm btn-ghost" data-sell-sku="${s.id}">Harga jual</button><button class="btn btn-sm" data-edit-sku="${s.id}">Edit</button>` : ''}</div></td>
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
      <td style="${depth ? `padding-left:${8 + depth * 20}px` : ''}">
        <div class="cell-main">${image}<div class="txt"><strong>${depth ? '<span class="muted" aria-hidden="true">↳ </span>' : ''}${esc(part.name)}</strong><span>${esc(part.sku)} · ${esc(part.brand || 'Tanpa brand')}${part.parentPartId ? ` · induk ${esc(byId(db.parts, part.parentPartId)?.sku ?? part.parentPartId)}` : ''}</span></div></div>
      </td>
      <td>${esc(byId(db.categories, part.categoryId)?.name ?? '—')}</td>
      <td class="hide-sm">${supplierNames(db, { partId: part.id })}</td>
      <td class="num">${fmt.money(part.buyPrice)}${latestPriceNote(db, { partId: part.id })}</td>
      <td class="num">${fmt.money(part.sellPrice)}<div class="xs muted">${esc(part.sellPriceUpdatedAt ?? '—')}</div>${sellPriceAgeDays(db, { itemType: 'part', itemId: part.id }) >= 90 ? badge(`Cek ${sellPriceAgeDays(db, { itemType: 'part', itemId: part.id })} hari`, 'warn') : ''}</td>
      <td class="num"><strong>${fmt.pcs(qty)} pcs</strong><div class="xs muted">tersedia ${fmt.pcs(avail)} pcs</div></td>
      <td class="small">${warehouses.length ? esc(warehouses.join(' · ')) : '<span class="muted">Belum ada stok</span>'}<div class="xs"><a href="#/stok">Detail Stok & Roll</a></div></td>
      <td>${part.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
      <td class="right"><div class="row" style="justify-content:flex-end">${role === 'manager' ? `<button class="btn btn-sm btn-ghost" data-price-part="${part.id}">Harga beli</button><button class="btn btn-sm btn-ghost" data-sell-part="${part.id}">Harga jual</button><button class="btn btn-sm" data-edit-part="${part.id}">Edit</button>` : ''}</div></td>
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
  return `<div class="row-between" style="margin-bottom:12px">
      <div><h2>Spare Part</h2><p class="xs muted">Brand, gambar, pemasok, harga terbaru, status aktif, dan stok pcs per gudang — induk/child per kategori. Detail lengkap ada di Stok & Roll.</p></div>
      ${role === 'manager' ? `<button class="btn btn-primary" type="button" data-act="new-part">${icon('plus')} Tambah spare part</button>` : ''}
    </div>
    <div class="grid grid-4" style="margin-bottom:16px">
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
  return `<div class="row-between" style="margin-bottom:12px">
      <div><h2>Buku Sample</h2><p class="xs muted">Dikelola per koleksi. Buku sample dari pabrik; tidak memotong roll. Distribusi tetap di halaman Buku Sample.</p></div>
      <div class="row">
        <a class="btn" href="#/penjualan?tab=sampel">${icon('book')} Buka Buku Sample</a>
      </div>
    </div>
    <div class="grid grid-4" style="margin-bottom:16px">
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

function renderDrivers(ctx) {
  const { db, role } = ctx;
  const drivers = db.drivers ?? [];
  const transports = db.transportCompanies ?? [];
  const fleet = db.fleetAssets ?? [];
  return `<div class="row-between" style="margin-bottom:12px">
      <div><h2>Driver & armada</h2><p class="xs muted">Driver dan kendaraan tidak terikat satu-satu: satu driver bisa memakai beberapa kendaraan, dan satu kendaraan bisa dipakai beberapa driver. Pihak ketiga dipilih sebagai kurir di surat jalan, bukan sebagai aset.</p></div>
      ${role === 'manager' ? `<div class="row"><button class="btn btn-primary" type="button" data-act="new-driver">${icon('plus')} Driver</button><button class="btn" type="button" data-act="new-transport">${icon('plus')} Transport</button><button class="btn" type="button" data-act="new-fleet">${icon('plus')} Kendaraan</button></div>` : ''}
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="card-head"><div><h2>Driver internal</h2><p>Master nama, telepon, dan kendaraan perusahaan. Driver tidak punya akun login; pilih di surat jalan.</p></div><span class="badge no-dot">${drivers.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Driver</th><th>PT</th><th>Telepon</th><th>Kendaraan perusahaan</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${drivers.map((d) => {
          const company = byId(db.companies, d.companyId ?? 'co-jkt');
          const assigned = fleetAssetsForDriver(db, d.id);
          return `<tr>
            <td><strong>${esc(d.name)}</strong><div class="xs muted">${esc(d.id)}</div></td>
            <td class="small">${esc(company?.name ?? 'PT Lavishome Jakarta')}</td>
            <td>${esc(d.phone || '—')}</td>
            <td>${assigned.length ? assigned.map((a) => `<div class="small"><strong>${esc(a.name)}</strong> <span class="xs muted mono">${esc(a.code)}</span></div>`).join('') : badge('Belum ditugaskan', 'danger')}</td>
            <td>${d.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-driver="${d.id}">Edit</button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="muted">Belum ada driver.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Transport & kurir</h2><p>Lavishome Fleet internal dan opsi pihak ketiga: Lalamove, GoSend, kargo Bali, J&T, JNE.</p></div><span class="badge no-dot">${transports.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Transport</th><th>Jenis</th><th>Kontak</th><th>Telepon</th><th>Alamat</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${transports.map((t) => `<tr>
          <td><strong>${esc(t.name)}</strong><div class="xs muted mono">${esc(t.code)} · ${esc(t.id)}</div></td>
          <td>${badge(TRANSPORT_TYPES[t.type]?.label ?? t.type, t.type === 'internal' ? 'teal' : 'copper')}</td>
          <td>${esc(t.contact || '—')}</td>
          <td>${esc(t.phone || '—')}</td>
          <td class="small muted">${esc(t.address || '—')}</td>
          <td>${t.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
          <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-transport="${t.id}">Edit</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada transport.</td></tr>'}</tbody>
      </table></div>
      <div class="card-pad"><p class="xs muted">Pihak ketiga hanya menjadi opsi kurir pada surat jalan dan tidak dihitung sebagai aset armada internal.</p></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Armada internal</h2><p>Motor, mobil, dan truk milik Lavishome Fleet beserta driver yang ditugaskan dan masa pajak.</p></div><span class="badge no-dot">${fleet.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Kendaraan</th><th>Driver ditugaskan</th><th class="num">Kapasitas</th><th>Pajak</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${fleet.map((a) => {
          const linked = driversForFleetAsset(db, a);
          return `<tr>
            <td><strong>${esc(a.name)}</strong><div class="xs muted mono">${esc(a.code)} · ${esc(a.id)}</div></td>
            <td class="small">${linked.length ? linked.map((d) => `<div><strong>${esc(d.name)}</strong>${a.driverId === d.id ? ' <span class="xs muted">default</span>' : ''}</div>`).join('') : badge('Belum ada driver', 'danger')}</td>
            <td class="num">${a.capacityKg ? `${a.capacityKg} kg` : '—'}</td>
            <td class="small">${esc(a.taxExpiry || '—')}</td>
            <td>${a.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-fleet="${a.id}">Edit</button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="muted">Belum ada kendaraan internal.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function renderCategories(ctx) {
  const { db, role } = ctx;
  return `<div class="grid grid-2">
    <section class="card">
      <div class="card-head"><div><h2>Kategori</h2><p>Nama dapat diubah; ID tetap.</p></div>${role === 'manager' ? `<button class="btn btn-sm" data-act="new-category">${icon('plus')} Tambah Kategori</button>` : ''}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>ID</th><th>Nama</th><th class="num">Produk</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${db.categories.map((c) => {
          const count = db.skus.filter((s) => db.collections.find((x) => x.id === s.collectionId)?.categoryId === c.id).length
            + db.parts.filter((p) => p.categoryId === c.id).length;
          return `<tr><td class="mono">${esc(c.id)}</td><td>${esc(c.name)}</td><td class="num">${count}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-rename-category="${c.id}">Ubah</button>` : ''}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Koleksi</h2><p>Tipe kain ditentukan sebelum warna. Default roll 60 m × 300 cm; nama dan ID tetap.</p></div>${role === 'manager' ? `<button class="btn btn-sm" data-act="new-collection">${icon('plus')} Tambah Koleksi</button>` : ''}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Koleksi</th><th>Tipe kain</th><th>Kategori</th><th class="num">Warna</th><th>Default roll</th><th>Buku sample</th><th class="num">Stok buku sample</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${db.collections.map((c) => {
          const stock = (db.sampleStocks ?? []).find((s) => s.collectionId === c.id);
          return `<tr>
          <td><strong>${esc(c.name)}</strong> ${c.archived ? badge('Arsip', 'muted') : ''}<div class="xs muted">Motif ${esc(c.motive || '—')} · dasar ${fmt.money(c.motivePrice || 0)}</div><div class="xs muted">${esc(c.description)}</div></td>
          <td>${badge(c.clothType || '—', 'teal')}</td>
          <td>${esc(byId(db.categories, c.categoryId)?.name ?? '—')}</td>
          <td class="num">${db.skus.filter((s) => s.collectionId === c.id).length}</td>
          <td class="small">${esc(c.defaultRollLengthM ?? 60)} m × ${esc(c.defaultWidthCm ?? 300)} cm</td>
          <td class="small">${fmt.money(stock?.samplePrice ?? c.samplePrice ?? 0)}<div class="xs muted">deposit ${fmt.money(stock?.sampleDeposit ?? c.sampleDeposit ?? 0)}</div></td>
          <td class="num">${stock?.qty ?? 0}</td>
          <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-collection="${c.id}">Ubah</button>` : ''}</td>
        </tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
  </div>`;
}

function renderWarehouses(ctx) {
  const { db, role } = ctx;
  if (role !== 'manager') {
    return `<div class="notice notice-info">${icon('alert')}<div>Hanya manajer yang dapat menambah atau mengubah gudang.</div></div>
      <div class="grid grid-3" style="margin-top:12px">${db.warehouses.map((w) => warehouseCard(ctx, w, false)).join('')}</div>`;
  }
  return `<div class="row-between" style="margin-bottom:12px">
      <div><h2>Gudang & lokasi</h2><p class="xs muted">Gudang nonaktif tetap menyimpan riwayat, tetapi tidak muncul di pemilih operasional.</p></div>
      <button class="btn btn-primary" type="button" data-act="new-warehouse">${icon('plus')} Tambah gudang</button>
    </div>
    <div class="grid grid-3">${db.warehouses.map((w) => warehouseCard(ctx, w, true)).join('')}</div>`;
}

function warehouseCard(ctx, w, editable) {
  const { db } = ctx;
  const active = w.active !== false;
  return `<section class="card card-pad" ${active ? '' : 'style="opacity:.82"'}>
    <div class="row-between">
      <h2>${esc(w.name)}</h2>
      ${active ? badge(w.code, 'teal') : badge('Nonaktif', 'muted')}
    </div>
    <p class="small muted" style="margin-top:6px">${esc(w.address || 'Alamat belum diisi')}</p>
    <hr class="divider" />
    <div class="stack-sm">
      <div class="row-between"><span class="small muted">Kode gudang</span><span class="small mono">${esc(w.code)}</span></div>
      <div class="row-between"><span class="small muted">Prefiks rak</span><span class="small mono">${esc(w.binPrefix)}</span></div>
      <div class="row-between"><span class="small muted">Telepon</span><span class="small">${esc(w.phone || '—')}</span></div>
      <div class="row-between"><span class="small muted">Roll fisik</span><span class="small">${db.rolls.filter((r) => r.warehouseId === w.id && !r.transit && ['available', 'quarantine'].includes(r.status)).length}</span></div>
    </div>
    <p class="xs muted" style="margin-top:10px">Format lokasi: ${esc(w.binPrefix)}-01-02 (gudang → zona → rak → posisi).</p>
    ${editable ? `<div class="row" style="margin-top:10px"><button class="btn btn-sm" type="button" data-edit-warehouse="${w.id}">${icon('settings')} Edit</button></div>` : ''}
  </section>`;
}

function renderData(ctx) {
  const { db, role, storage } = ctx;
  return `<div class="grid grid-2">
    <section class="card card-pad">
      <h2>Cadangan & pemulihan</h2>
      <p class="small muted" style="margin-top:6px">Ekspor seluruh dataset aktif ke JSON. Restore memvalidasi referensi sebelum mengganti data.</p>
      <div class="row" style="margin-top:12px">
        <button class="btn" type="button" data-act="export-json">${icon('download')} Ekspor JSON</button>
        <label class="btn" style="cursor:pointer">${icon('upload')} Impor JSON<input type="file" accept="application/json,.json" data-import hidden /></label>
      </div>
      <div class="notice notice-info" style="margin-top:12px">${icon('alert')}<div>Penyimpanan: ${storage.available ? 'localStorage perangkat ini' : 'memori sementara (localStorage diblokir)'}. Tidak ada sinkronisasi antar pengguna.</div></div>
      <hr class="divider" />
      <h3>Reset dataset</h3>
      <p class="xs muted" style="margin:4px 0 10px">Hanya untuk demo. Data operasional nyata tidak boleh dimasukkan.</p>
      <div class="row">
        <button class="btn btn-danger" type="button" data-act="reset-main">Reset data utama</button>
        <button class="btn btn-danger" type="button" data-act="reset-sim">Reset simulasi</button>
      </div>
    </section>

    <section class="card card-pad">
      <h2>Matriks peran (demo)</h2>
      <div class="table-wrap" style="margin-top:10px"><table class="data">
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
      <div class="notice notice-warn" style="margin-top:10px">${icon('alert')}<div><strong>Hiding a button is not authorization.</strong> Produksi wajib menegakkan izin di server untuk setiap mutasi, bukan hanya di UI.</div></div>
    </section>

    <section class="card card-pad">
      <h2>Informasi dataset</h2>
      <div class="stack-sm" style="margin-top:10px">
        <div class="row-between"><span class="small muted">Aplikasi</span><span class="small">v${esc(APP_VERSION)}</span></div>
        <div class="row-between"><span class="small muted">Skema data</span><span class="small">v${esc(SCHEMA_VERSION)}</span></div>
        <div class="row-between"><span class="small muted">Dataset</span><span class="small">${esc(db.meta.label)}</span></div>
        <div class="row-between"><span class="small muted">Perusahaan</span><span class="small">${esc(db.meta.company)}</span></div>
        <div class="row-between"><span class="small muted">Zona waktu</span><span class="small">${esc(db.meta.timezone)}</span></div>
        <div class="row-between"><span class="small muted">Roll / faktur / mutasi</span><span class="small">${db.rolls.length} / ${db.invoices.length} / ${db.movements.length}</span></div>
        <div class="row-between"><span class="small muted">Seed</span><span class="small">${esc(db.meta.seededAt?.slice(0, 16).replace('T', ' ') ?? '—')}</span></div>
      </div>
      <p class="xs muted" style="margin-top:10px">Backup memuat ${Object.keys(db).length} koleksi. Restore yang rusak ditolak dengan daftar referensi yang hilang.</p>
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
  const fabricCollections = db.collections.filter((c) => !['cat-part', 'cat-motor'].includes(c.categoryId));
  const collections = fabricCollections.filter((c) => (
    c.id === product?.collectionId
    || !(db.products ?? []).some((p) => p.collectionId === c.id && p.id !== product?.id)
  ));
  if (!collections.length) {
    toast(
      editing
        ? 'Tidak ada koleksi lain yang belum memiliki produk induk.'
        : 'Semua koleksi sudah memiliki produk induk. Edit produk yang ada atau tambah koleksi baru lewat menu Kelola → Tambah koleksi.',
      { tone: 'error' },
    );
    return;
  }
  const initialCollection = collections.find((c) => c.id === product?.collectionId) ?? collections[0];
  const trail = product ? auditTrail(db, 'product', product.id, 6) : [];
  openModal({
    title: editing ? `Edit produk ${product.code}` : 'Tambah produk',
    description: 'Satu produk induk per koleksi. Tambahkan varian setelah menyimpan.',
    wide: true,
    submitLabel: editing ? 'Simpan produk' : 'Simpan produk',
    extraFooter: editing ? '' : `<button class="btn" type="button" data-save-add-variant>Simpan &amp; tambah varian</button>`,
    body: `<div class="form-grid">
      ${field('Koleksi *', `<select class="select" name="collectionId">${collections.map((c) => `<option value="${c.id}" data-cloth="${esc(c.clothType ?? '')}" data-category="${esc(c.categoryId ?? '')}" data-width="${esc(c.defaultWidthCm ?? 300)}" ${c.id === initialCollection.id ? 'selected' : ''}>${esc(c.name)} · ${esc(c.clothType ?? '—')}</option>`).join('')}</select>`, { hint: 'Satu produk induk per koleksi.' })}
      ${field('Kode produk *', `<input class="input" name="code" value="${esc(product?.code ?? productCodePreview(db, initialCollection))}" placeholder="LUNA" required autocomplete="off" />`, { hint: 'Kode tampilan baru; dapat diedit tanpa mengubah ID internal.' })}
      ${field('Nama produk *', `<input class="input" name="name" value="${esc(product?.name ?? initialCollection.name)}" required autocomplete="off" />`)}
      ${field('Brand', `<input class="input" name="brand" value="${esc(product?.brand ?? 'Lavishome')}" placeholder="Brand / merk" />`)}
      ${field('Tipe kain *', `<input class="input" name="clothType" value="${esc(product?.clothType ?? initialCollection.clothType ?? '')}" placeholder="Blackout / Dimout" required />`)}
      ${field('Kategori', `<select class="select" name="categoryId">${db.categories.map((c) => `<option value="${c.id}" ${(product?.categoryId ?? initialCollection.categoryId) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('Satuan', `<select class="select" name="unit">${['m', 'roll', 'yd', 'cm', 'in', 'pcs'].map((u) => `<option value="${u}" ${(product?.unit ?? 'm') === u ? 'selected' : ''}>${esc(unitLabel(u))}</option>`).join('')}</select>`)}
      ${field('Status', `<select class="select" name="active"><option value="1" ${product?.active !== false ? 'selected' : ''}>● Aktif</option><option value="0" ${product?.active === false ? 'selected' : ''}>Nonaktif</option></select>`)}
      ${field('Catatan', `<textarea class="textarea" name="notes" placeholder="Deskripsi singkat produk atau koleksi">${esc(product?.notes ?? '')}</textarea>`, { full: true })}
    </div>
    ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline" style="margin-top:8px">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}`,
    onMount(form, close) {
      let lastCollectionId = form.collectionId.value;
      let lastAutoCode = form.code.value;
      let lastAutoName = form.name.value;
      form.collectionId.addEventListener('change', () => {
        const collection = byId(db.collections, form.collectionId.value);
        const option = form.collectionId.selectedOptions?.[0];
        if (!collection) return;
        if (form.code.value === lastAutoCode) {
          form.code.value = productCodePreview(db, collection);
          lastAutoCode = form.code.value;
        }
        if (form.name.value === lastAutoName) {
          form.name.value = collection.name;
          lastAutoName = form.name.value;
        }
        if (!editing || form.clothType.value === (byId(db.collections, lastCollectionId)?.clothType ?? '')) {
          form.clothType.value = collection.clothType ?? '';
        }
        const categoryOption = option?.dataset?.category;
        if (categoryOption && [...form.categoryId.options].some((o) => o.value === categoryOption)) {
          form.categoryId.value = categoryOption;
        }
        lastCollectionId = form.collectionId.value;
      });
      const saveProductFromForm = () => ctx.store.update((d) => saveProduct(d, {
        id: product?.id ?? null,
        collectionId: form.collectionId.value,
        code: form.code.value,
        name: form.name.value,
        brand: form.brand.value,
        clothType: form.clothType.value,
        categoryId: form.categoryId.value,
        unit: form.unit.value,
        active: form.active.value === '1',
        notes: form.notes.value,
        user: ctx.user,
      }));
      form.querySelector('[data-save-add-variant]')?.addEventListener('click', () => {
        try {
          const saved = saveProductFromForm();
          close();
          toast(`Produk ${saved.code} disimpan. Tambahkan varian sekarang.`, { tone: 'success' });
          openSku(ctx, null, { productId: saved.id });
        } catch (err) {
          const box = document.querySelector('[data-modal-error]');
          if (box) { box.innerHTML = `${icon('alert')}<div><strong>${esc(err.message)}</strong></div>`; box.hidden = false; }
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          const saved = saveProductFromForm();
          close();
          toast(editing ? 'Produk induk diperbarui.' : `Produk induk ${saved.code} dibuat. Tambahkan varian warna di bawahnya.`, { tone: 'success' });
        } catch (err) {
          const box = document.querySelector('[data-modal-error]');
          if (box) { box.innerHTML = `${icon('alert')}<div><strong>${esc(err.message)}</strong></div>`; box.hidden = false; }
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
    toast('Buat produk induk terlebih dahulu di tab Daftar Produk.', { tone: 'error' });
    return;
  }
  const initialProductId = sku?.productId
    ?? prefill.productId
    ?? products.find((p) => p.collectionId === sku?.collectionId)?.id
    ?? products.find((p) => p.collectionId === prefill.collectionId)?.id
    ?? products[0].id;
  const initialProduct = products.find((p) => p.id === initialProductId) ?? products[0];
  const defaultCollection = byId(db.collections, initialProduct?.collectionId);
  const defaultWidth = sku?.widthCm ?? defaultCollection?.defaultWidthCm ?? 300;
  const setSwatch = Boolean(sku?.swatch);
  const trail = sku ? auditTrail(db, 'sku', sku.id, 6) : [];
  openModal({
    title: isNew ? 'Varian baru' : `Edit ${sku.code}`,
    description: 'Varian/warna di bawah produk induk. ID internal dibuat sekali dan tidak berubah saat kode tampilan diedit.',
    wide: true,
    submitLabel: isNew ? 'Buat varian' : 'Simpan',
    body: `<div class="form-grid">
      ${field('Produk Induk *', `<select class="select" name="productId">${products.map((p) => {
        const col = byId(db.collections, p.collectionId);
        return `<option value="${esc(p.id)}" data-width="${esc(col?.defaultWidthCm ?? 300)}" ${p.id === initialProductId ? 'selected' : ''}>${esc(p.code)} · ${esc(p.name)} — ${esc(col?.name ?? '')} · ${esc(p.clothType ?? '')}</option>`;
      }).join('')}</select>`, { hint: 'Koleksi dan tipe kain varian mengikuti produk induk.' })}
      ${field('Kode tampilan *', `<input class="input" name="code" value="${esc(sku?.code ?? '')}" placeholder="Luna-03" required />`, { hint: 'Kode varian lama dipertahankan saat migrasi.' })}
      ${field('Kode warna', `<input class="input" name="colourCode" value="${esc(sku?.colourCode ?? '')}" placeholder="03" required />`)}
      ${field('Nama warna (opsional)', `<input class="input" name="colourName" value="${esc(sku?.colourName ?? '')}" placeholder="Dibiarkan kosong bila belum pasti" />`)}
      ${field('Lebar kain (cm)', `<input class="input" type="number" name="widthCm" value="${defaultWidth}" min="0" />`, { hint: `Default koleksi ${defaultCollection?.defaultWidthCm ?? 300} cm.` })}
      ${field('Harga beli / m', `<input class="input" name="buyPrice" inputmode="numeric" value="${sku?.buyPrice ?? ''}" />`)}
      ${isNew
        ? field('Harga jual / m', `<input class="input" name="sellPrice" inputmode="numeric" value="${sku?.sellPrice ?? ''}" />`)
        : `<input type="hidden" name="sellPrice" value="${sku.sellPrice}" />${field('Harga jual / m', `<div class="small strong">${fmt.money(sku.sellPrice)}</div><div class="xs muted">Update ${esc(sku.sellPriceUpdatedAt ?? '—')}</div>`, { hint: 'Ubah lewat tombol Harga jual agar riwayat dan konfirmasi 90 hari tercatat.' })}`}
      ${field('Status', `<select class="select" name="active"><option value="1" ${sku?.active !== false ? 'selected' : ''}>Aktif</option><option value="0" ${sku?.active === false ? 'selected' : ''}>Nonaktif / dormant</option></select>`)}
      <div class="span-2">
        <label class="checkline"><input type="checkbox" name="useSwatch" ${setSwatch ? 'checked' : ''} /> Set swatch visual</label>
        <div class="row" style="margin-top:8px">
          <input type="color" name="swatch" value="${esc(sku?.swatch ?? '#C9B79C')}" aria-label="Warna swatch" />
          <span class="xs muted">Swatch hanya referensi tampilan. Jangan menurunkan warna dari kode angka.</span>
        </div>
      </div>
      <div class="span-2">
        <div class="row-between"><span class="field-label">Foto produk (opsional)</span><img data-image-preview src="${esc(sku?.image ?? '')}" alt="" class="thumb-lg" ${sku?.image ? '' : 'hidden'} /></div>
        <input class="input" type="file" name="imageFile" accept="image/*" style="margin-top:6px" />
        <input type="hidden" name="image" value="${esc(sku?.image ?? '')}" />
        <span class="hint">Gambar disimpan sebagai data URL kecil di perangkat ini (maks. 250 KB).</span>
      </div>
      ${field('Catatan produk', `<textarea class="textarea" name="notes" placeholder="Komposisi, instruksi cuci, atau catatan QC.">${esc(sku?.notes ?? '')}</textarea>`, { full: true })}
    </div>
    ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline" style="margin-top:8px">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}`,
    onMount(form) {
      const checkbox = form.useSwatch;
      const color = form.swatch;
      const sync = () => { color.disabled = !checkbox.checked; };
      checkbox.addEventListener('change', sync);
      sync();
      form.productId.addEventListener('change', () => {
        const option = form.productId.selectedOptions?.[0];
        const width = Number(option?.dataset?.width || 0);
        if (isNew && width && form.widthCm) form.widthCm.value = width;
      });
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
      const useSwatch = form.useSwatch.checked;
      const selectedProduct = byId(ctx.db.products ?? [], form.productId.value);
      ctx.store.update((d) => saveSku(d, {
        id: sku?.id ?? null,
        productId: form.productId.value,
        collectionId: selectedProduct?.collectionId ?? null,
        code: form.code.value,
        colourCode: form.colourCode.value,
        colourName: form.colourName.value,
        swatch: useSwatch ? form.swatch.value : null,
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
        <input class="input" type="file" name="imageFile" accept="image/*" style="margin-top:6px" />
        <input type="hidden" name="image" value="${esc(part?.image ?? '')}" />
      </div>
      ${field('Catatan teknis', `<textarea class="textarea" name="notes" placeholder="Material, ukuran, kompatibilitas rel/motor.">${esc(part?.notes ?? '')}</textarea>`, { full: true })}
    </div>
    ${trail.length ? `<hr class="divider" /><div class="xs muted">Riwayat perubahan</div><ul class="timeline" style="margin-top:8px">${trail.map((a) => `<li><div class="t-head"><strong>${esc(a.action)}</strong><time>${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</time></div><div class="t-body">${esc(a.userName)} · ${esc(a.detail)}</div></li>`).join('')}</ul>` : ''}`,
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
      <div class="notice notice-info" style="margin-bottom:12px">${icon('wallet')}<div><strong>Harga beli master saat ini ${fmt.money(item.buyPrice)}.</strong> ${latest ? `Terakhir dari ${esc(byId(db.suppliers, latest.supplierId)?.name ?? '—')} · ${esc(latest.currency ?? 'IDR')} ${Number(latest.price).toLocaleString('id-ID')} · berlaku ${esc(latest.validFrom)}.` : 'Belum ada harga pemasok tercatat.'}</div></div>
      <div class="table-wrap" style="margin-bottom:14px"><table class="data">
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
        <div class="section-title" style="margin:4px 0 6px"><h3>Riwayat harga jual</h3><span class="xs muted">Update terakhir dan perubahan sebelumnya</span></div>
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
      <div class="grid grid-2" style="margin-bottom:12px">
        <div class="card card-pad" style="padding:12px"><div class="xs muted">Harga beli saat ini</div><strong class="num">${fmt.money(sku.buyPrice)}</strong></div>
        <div class="card card-pad" style="padding:12px"><div class="xs muted">Harga jual saat ini</div><strong class="num">${fmt.money(sku.sellPrice)}</strong><div class="xs muted">Update ${esc(sku.sellPriceUpdatedAt ?? '—')}</div></div>
      </div>
      <div class="section-title" style="margin:4px 0 6px"><h3>Riwayat harga jual</h3></div>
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
      ${buy.length ? `<div class="section-title" style="margin:14px 0 6px"><h3>Riwayat harga beli / pemasok</h3></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Berlaku</th><th>Pemasok</th><th class="num">Harga</th><th class="num">Setara IDR</th></tr></thead>
        <tbody>${buy.slice(0, 8).map((r) => `<tr><td class="small">${esc(r.validFrom ?? '—')}</td><td class="small">${esc(byId(db.suppliers, r.supplierId)?.name ?? r.supplierId ?? '—')}</td><td class="num">${esc(r.currency ?? 'IDR')} ${Number(r.price).toLocaleString('id-ID')}</td><td class="num">${fmt.money(r.priceIdr ?? r.price)}</td></tr>`).join('')}</tbody>
      </table></div>` : ''}
    `,
    onSubmit(form, close) { close(); },
  });
}

function openDriver(ctx, driver = null) {
  const editing = Boolean(driver);
  const linked = fleetAssetsForDriver(ctx.db, driver?.id);
  const linkedIds = new Set(linked.map((a) => a.id));
  const fleet = (ctx.db.fleetAssets ?? []).filter((a) => a.active !== false && (a.ownership ?? 'internal') === 'internal');
  openModal({
    title: editing ? `Edit driver ${driver.name}` : 'Driver baru',
    description: 'Pilih satu atau beberapa kendaraan internal. Driver boleh memakai kendaraan lain dan kendaraan boleh dipakai driver lain.',
    submitLabel: editing ? 'Simpan driver' : 'Buat driver',
    body: `<div class="form-grid">
      ${field('Nama driver', `<input class="input" name="name" value="${esc(driver?.name ?? '')}" required />`)}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(driver?.phone ?? '')}" />`)}
      ${field('Kendaraan yang dapat dipakai', `<select class="select" name="fleetAssets" multiple size="6">${fleet.map((a) => `<option value="${a.id}" ${linkedIds.has(a.id) ? 'selected' : ''}>${esc(a.name)} · ${esc(a.code)}</option>`).join('')}</select>`, { full: true, hint: 'Ctrl/Cmd + klik untuk memilih lebih dari satu. Kendaraan pertama menjadi default surat jalan, tetapi semua pilihan tetap bisa dipakai.' })}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${driver.active !== false ? 'checked' : ''} /> Driver aktif dan dapat dipilih</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(driver?.notes ?? '')}" placeholder="Area, kapasitas, atau catatan" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveDriver(db, {
        id: driver?.id ?? null,
        companyId: ctx.companyId,
        name: form.name.value,
        phone: form.phone.value,
        fleetAssetIds: Array.from(form.fleetAssets.selectedOptions).map((option) => option.value),
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Driver diperbarui.' : 'Driver dibuat.', { tone: 'success' });
    },
  });
}

function openTransport(ctx, transport = null) {
  const editing = Boolean(transport);
  openModal({
    title: editing ? `Edit ${transport.name}` : 'Transport baru',
    description: 'Transport internal atau pihak ketiga. Data ini dipakai pada driver dan surat jalan.',
    submitLabel: editing ? 'Simpan transport' : 'Buat transport',
    body: `<div class="form-grid">
      ${field('Kode', `<input class="input" name="code" value="${esc(transport?.code ?? '')}" placeholder="bali-kargo" required />`)}
      ${field('Nama', `<input class="input" name="name" value="${esc(transport?.name ?? '')}" required />`)}
      ${field('Jenis', `<select class="select" name="type">${Object.entries(TRANSPORT_TYPES).map(([k, v]) => `<option value="${k}" ${transport?.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Kontak', `<input class="input" name="contact" value="${esc(transport?.contact ?? '')}" />`)}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(transport?.phone ?? '')}" />`)}
      ${field('Alamat', `<input class="input" name="address" value="${esc(transport?.address ?? '')}" />`)}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${transport.active !== false ? 'checked' : ''} /> Transport aktif</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(transport?.notes ?? '')}" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveTransport(db, {
        id: transport?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        type: form.type.value,
        contact: form.contact.value,
        phone: form.phone.value,
        address: form.address.value,
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Transport diperbarui.' : 'Transport dibuat.', { tone: 'success' });
    },
  });
}

function openFleet(ctx, asset = null) {
  const editing = Boolean(asset);
  const drivers = (ctx.db.drivers ?? []).filter((d) => d.active !== false);
  const linked = driversForFleetAsset(ctx.db, asset);
  const linkedIds = new Set(linked.map((d) => d.id));
  openModal({
    title: editing ? `Edit ${asset.name}` : 'Kendaraan internal baru',
    description: 'Motor/mobil/truk Lavishome Fleet, driver yang dapat memakainya, kapasitas dan masa pajak.',
    submitLabel: editing ? 'Simpan kendaraan' : 'Buat kendaraan',
    body: `<div class="form-grid">
      ${field('Kode / plat', `<input class="input" name="code" value="${esc(asset?.code ?? '')}" placeholder="B 1234 CD" required />`)}
      ${field('Nama kendaraan', `<input class="input" name="name" value="${esc(asset?.name ?? '')}" placeholder="Honda Vario" required />`)}
      ${field('Jenis', `<select class="select" name="type">${Object.entries(FLEET_TYPES).map(([k, v]) => `<option value="${k}" ${asset?.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Driver yang dapat memakai', `<select class="select" name="drivers" multiple size="5">${drivers.map((d) => `<option value="${d.id}" ${linkedIds.has(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`, { full: true, hint: 'Ctrl/Cmd + klik untuk memilih beberapa driver. Tidak ada penguncian satu driver per kendaraan.' })}
      ${field('Kapasitas (kg)', `<input class="input" type="number" name="capacityKg" min="0" value="${asset?.capacityKg ?? 0}" />`)}
      ${field('Masa pajak', `<input class="input" type="date" name="taxExpiry" value="${esc(asset?.taxExpiry ?? '')}" />`)}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${asset.active !== false ? 'checked' : ''} /> Kendaraan aktif</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(asset?.notes ?? '')}" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveFleetAsset(db, {
        id: asset?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        type: form.type.value,
        driverIds: Array.from(form.drivers.selectedOptions).map((option) => option.value),
        capacityKg: Number(form.capacityKg.value || 0),
        taxExpiry: form.taxExpiry.value,
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Kendaraan internal diperbarui.' : 'Kendaraan internal dibuat.', { tone: 'success' });
    },
  });
}

function openCategory(ctx) {
  openModal({
    title: 'Kategori baru',
    submitLabel: 'Buat',
    body: field('Nama kategori', `<input class="input" name="name" required />`),
    onSubmit(form, close) {
      ctx.store.update((db) => {
        db.categories.push({ id: uid('cat'), name: form.name.value.trim() });
      });
      close();
      toast('Kategori dibuat.', { tone: 'success' });
    },
  });
}

function openRenameCategory(ctx, category) {
  openModal({
    title: 'Ubah nama kategori',
    description: `ID ${category.id} tetap.`,
    submitLabel: 'Simpan',
    body: field('Nama', `<input class="input" name="name" value="${esc(category.name)}" required />`),
    onSubmit(form, close) {
      ctx.store.update((db) => {
        const c = db.categories.find((x) => x.id === category.id);
        c.name = form.name.value.trim();
      });
      close();
      toast('Nama kategori diperbarui; referensi tidak berubah.', { tone: 'success' });
    },
  });
}

function openWarehouse(ctx, warehouse = null) {
  const editing = Boolean(warehouse);
  openModal({
    title: editing ? `Edit ${warehouse.name}` : 'Gudang baru',
    description: 'Kode tampilan boleh berubah; ID internal dan riwayat tetap. Nonaktifkan hanya jika stok sudah kosong.',
    sub: undefined,
    submitLabel: editing ? 'Simpan gudang' : 'Buat gudang',
    body: `<div class="form-grid">
      ${field('Kode gudang', `<input class="input" name="code" maxlength="6" value="${esc(warehouse?.code ?? '')}" placeholder="JKT" required />`, { hint: '2–6 huruf/angka, unik.' })}
      ${field('Nama gudang', `<input class="input" name="name" value="${esc(warehouse?.name ?? '')}" placeholder="Gudang Pusat Jakarta" required />`)}
      ${field('Prefiks rak', `<input class="input" name="binPrefix" maxlength="3" value="${esc(warehouse?.binPrefix ?? '')}" placeholder="A" required />`, { hint: 'Dipakai label lokasi, mis. A-01-02.' })}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(warehouse?.phone ?? '')}" />`)}
      ${field('Alamat', `<input class="input" name="address" value="${esc(warehouse?.address ?? '')}" />`, { full: true })}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${warehouse.active !== false ? 'checked' : ''} /> Gudang aktif dan dapat dipilih untuk transaksi</label>` : ''}
    </div>`,
    onSubmit(form, close) {
      const saved = ctx.store.update((db) => saveWarehouse(db, {
        id: warehouse?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        binPrefix: form.binPrefix.value,
        phone: form.phone.value,
        address: form.address.value,
        active: editing ? form.active.checked : true,
        user: ctx.user,
      }));
      close();
      if (ctx.ui.warehouseId === saved.id && saved.active === false) {
        const next = activeWarehouses(ctx.store.db).find((w) => w.id !== saved.id);
        if (next) ctx.store.setUi({ warehouseId: next.id });
      }
      toast(editing ? 'Gudang diperbarui.' : 'Gudang baru dibuat.', { tone: 'success' });
    },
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
      <div style="margin-top:12px">
        ${field('File Excel / CSV', `<input class="input" type="file" name="file" accept=".xlsx,.xls,.csv" />`, { full: true, hint: 'Maksimal 10 MB. Baris dengan kode duplikat atau produk tidak dikenal akan dilewati dan dilaporkan.' })}
      </div>
      <div class="row" style="margin-top:8px">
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

export function renderOperational(ctx) {
  return `<div class="stack" data-operational-master>
    ${renderDrivers(ctx)}
    ${renderWarehouses(ctx)}
  </div>`;
}

export function mountOperational(ctx) {
  document.querySelector('[data-act="new-driver"]')?.addEventListener('click', () => openDriver(ctx));
  document.querySelector('[data-act="new-transport"]')?.addEventListener('click', () => openTransport(ctx));
  document.querySelector('[data-act="new-fleet"]')?.addEventListener('click', () => openFleet(ctx));
  document.querySelectorAll('[data-edit-driver]').forEach((btn) => btn.addEventListener('click', () => {
    const driver = (ctx.db.drivers ?? []).find((d) => d.id === btn.dataset.editDriver);
    if (driver) openDriver(ctx, driver);
  }));
  document.querySelectorAll('[data-edit-transport]').forEach((btn) => btn.addEventListener('click', () => {
    const transport = (ctx.db.transportCompanies ?? []).find((t) => t.id === btn.dataset.editTransport);
    if (transport) openTransport(ctx, transport);
  }));
  document.querySelectorAll('[data-edit-fleet]').forEach((btn) => btn.addEventListener('click', () => {
    const asset = (ctx.db.fleetAssets ?? []).find((a) => a.id === btn.dataset.editFleet);
    if (asset) openFleet(ctx, asset);
  }));
  document.querySelector('[data-act="new-warehouse"]')?.addEventListener('click', () => openWarehouse(ctx));
  document.querySelectorAll('[data-edit-warehouse]').forEach((btn) => btn.addEventListener('click', () => {
    const wh = ctx.db.warehouses.find((w) => w.id === btn.dataset.editWarehouse);
    if (wh) openWarehouse(ctx, wh);
  }));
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
        const collectionOk = !collectionId || card.dataset.collection === collectionId;
        const statusOk = status === 'all' || card.dataset.status === status;
        const visible = collectionOk && statusOk && (metaMatch || variantMatch);
        card.hidden = !visible;
        if (visible) {
          shown += 1;
          if (q) card.open = true;
        }
      }
      const count = document.querySelector('[data-product-count]');
      if (count) count.textContent = `Menampilkan ${shown} dari ${cards.length} produk`;
    };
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
