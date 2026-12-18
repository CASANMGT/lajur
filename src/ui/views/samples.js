/** Buku Sample — one workspace for factory sample stock, variants, customer books, requests and deposits. */

import {
  esc, icon, fmt, badge, toast, openModal, openDrawer, field, imageToDataUrl, confirmAction, swatch,
} from '../dom.js';
import { byId, todayJakarta } from '../../domain/core.js';
import {
  SAMPLE_MODE, createSample, createSampleBook, createSampleRequest, decideSampleRequest, deleteSampleStock,
  depositBalance, giveSampleBook, linkSampleToInvoice, procureSampleStock, refundDeposit,
  sampleCustomerStats, sampleStockCompany, updateSampleStock,
} from '../../domain/crm.js';
import { pageHead, statCard, can, warehouseOf } from './common.js';

const SAMPLE_TABS = [
  ['katalog', 'Stok & Katalog'],
  ['pelanggan', 'Buku Pelanggan'],
  ['permintaan', 'Permintaan Antar-PT'],
  ['deposit', 'Deposit'],
];

const TAB_ALIASES = {
  katalog: 'katalog', stok: 'katalog', stock: 'katalog',
  pelanggan: 'pelanggan', buku: 'pelanggan', book: 'pelanggan',
  permintaan: 'permintaan', request: 'permintaan',
  deposit: 'deposit', deposits: 'deposit',
};

let filter = { tab: 'katalog', history: 'all', stock: 'all', search: '', category: 'all', warehouse: 'all' };
let sampleDocMenusBound = false;

function catalogRows(ctx) {
  const { db } = ctx;
  const collections = (db.collections ?? [])
    .filter((c) => (db.skus ?? []).some((s) => s.collectionId === c.id));
  const byCollection = new Map(collections.map((c) => [c.id, c]));
  const stocks = (db.sampleStocks ?? []).filter((s) => (
    !s.deletedAt && s.active !== false && byCollection.has(s.collectionId)
  ));
  const seenCollections = new Set(stocks.map((s) => s.collectionId));
  const rows = stocks.map((stock) => {
    const collection = byCollection.get(stock.collectionId);
    const qty = Number(stock.qty) || 0;
    const minQty = stock.minQty ?? collection.sampleMin ?? 0;
    return { key: stock.id, collection, stock, qty, minQty };
  });
  for (const collection of collections) {
    if (seenCollections.has(collection.id)) continue;
    rows.push({
      key: `virtual-${collection.id}`, collection, stock: null, qty: 0,
      minQty: collection.sampleMin ?? 0,
    });
  }
  return rows.sort((a, b) => (
    String(a.collection.name).localeCompare(String(b.collection.name), 'id', { sensitivity: 'base' })
    || String(a.stock?.id ?? '').localeCompare(String(b.stock?.id ?? ''))
  ));
}

function rowStatus(row) {
  if (row.qty <= 0) return { key: 'empty', label: 'Habis', tone: 'danger' };
  if (row.qty <= row.minQty) return { key: 'low', label: 'Perlu restock', tone: 'warn' };
  return { key: 'ok', label: 'Tersedia', tone: 'ok' };
}

function statusMatches(status, wanted) {
  if (wanted === 'all') return true;
  if (wanted === 'available') return status === 'ok';
  if (wanted === 'restock') return status === 'low' || status === 'empty';
  if (wanted === 'empty') return status === 'empty';
  return true;
}

function variantsOf(db, collectionId) {
  return (db.skus ?? [])
    .filter((s) => s.collectionId === collectionId)
    .sort((a, b) => String(a.code ?? '').localeCompare(String(b.code ?? ''), 'id', { sensitivity: 'base' }));
}

function variantLine(skus) {
  if (!skus.length) return 'Belum ada varian';
  const names = skus.slice(0, 4).map((s) => s.colourName || s.colourCode || s.code).filter(Boolean);
  return names.join(', ') + (skus.length > 4 ? ` +${skus.length - 4}` : '');
}

function rowActionsHtml(ctx, row) {
  const { role } = ctx;
  const { collection, stock } = row;
  const canStock = can(role, 'sample.stock');
  const canCreate = can(role, 'sample.create');
  const stockCompany = stock ? sampleStockCompany(ctx.db, stock) : null;
  const otherCompany = Boolean(stock) && stockCompany !== ctx.companyId;
  const canGive = Boolean(stock) && row.qty > 0 && canCreate;
  const canRequest = Boolean(stock) && row.qty > 0 && otherCompany && canCreate;
  const canManage = role === 'manager' && Boolean(stock);
  const menuItems = [
    stock ? `<button class="menu-item" type="button" data-procurement="${esc(stock.id)}">${icon('clock')} Riwayat procurement</button>` : '',
    canRequest ? `<button class="menu-item" type="button" data-request-sample="${esc(stock.id)}">${icon('transfer')} Minta sample ke PT ini</button>` : '',
    canManage ? `<button class="menu-item" type="button" data-edit-stock="${esc(stock.id)}">${icon('pencil')} Edit stok &amp; harga</button>` : '',
    canManage ? `<button class="menu-item u-497726e8" type="button" data-delete-stock="${esc(stock.id)}">${icon('trash')} Hapus dari katalog</button>` : '',
  ].filter(Boolean).join('');
  return `<div class="sample-row-actions">
    ${canGive ? `<button class="btn btn-sm btn-primary" type="button" data-give-stock="${esc(stock.id)}">Beri</button>` : ''}
    ${canStock ? `<button class="btn btn-sm" type="button" data-add-stock="${esc(collection.id)}" data-stock-warehouse="${esc(stock?.warehouseId ?? ctx.ui?.warehouseId ?? '')}">+ Stok</button>` : ''}
    <button class="btn btn-sm btn-ghost" type="button" data-sample-detail="${esc(collection.id)}" title="Lihat varian dan riwayat">Detail</button>
    ${menuItems ? `<div class="menu-wrap">
      <button class="btn btn-sm btn-ghost prod-more-btn" type="button" data-sample-more aria-haspopup="true" aria-expanded="false" aria-label="Aksi buku sample ${esc(collection.name)}">${icon('more')}</button>
      <div class="menu-panel" data-sample-menu hidden>${menuItems}</div>
    </div>` : ''}
  </div>`;
}

function rowAttrs(ctx, row) {
  const { db } = ctx;
  const { collection, stock } = row;
  const status = rowStatus(row);
  const category = byId(db.categories, collection.categoryId);
  const wh = stock ? byId(db.warehouses, stock.warehouseId) : null;
  const companyId = stock ? sampleStockCompany(db, stock) : '';
  const company = byId(db.companies, companyId);
  const skus = variantsOf(db, collection.id);
  const haystack = [
    collection.name, collection.code, collection.motive, collection.clothType,
    category?.name, stock?.location, wh?.code, wh?.name, company?.shortName, company?.name,
    ...skus.flatMap((s) => [s.code, s.colourName, s.colourCode]),
  ].filter(Boolean).join(' ').toLowerCase();
  return {
    status, category, wh, companyId, company, skus,
    html: `data-sample-row data-row-key="${esc(row.key)}" data-stock-status="${status.key}" data-company="${esc(companyId)}" data-warehouse="${esc(wh?.id ?? '')}" data-category="${esc(collection.categoryId ?? '')}" data-sample-text="${esc(haystack)}"`,
  };
}

function catalogRowHtml(ctx, row) {
  const { db } = ctx;
  const { collection, stock, qty, minQty } = row;
  const { status, category, wh, company, skus, html: attrs } = rowAttrs(ctx, row);
  const price = stock?.samplePrice ?? collection.samplePrice ?? 0;
  const deposit = stock?.sampleDeposit ?? collection.sampleDeposit ?? 0;
  const thumb = stock?.photo
    ? `<img src="${esc(stock.photo)}" alt="Foto buku sample ${esc(collection.name)}" class="thumb zoomable" data-zoom="${esc(stock.photo)}" data-zoom-title="Buku sample ${esc(collection.name)}" role="button" tabindex="0" aria-label="Perbesar foto buku sample ${esc(collection.name)}" />`
    : `<span class="thumb thumb-empty" aria-hidden="true">${icon('layers')}</span>`;
  return `<tr ${attrs}>
    <td>
      <div class="cell-main sample-collection-cell">
        ${thumb}
        <div class="txt">
          <strong class="small">${esc(collection.name)}</strong>
          <span class="xs muted">${esc(collection.motive || collection.clothType || '—')} · ${esc(category?.name ?? '—')}</span>
          <span class="xs muted">${esc(collection.clothType || 'Kain')}${collection.archived ? ' · Arsip' : ''}</span>
        </div>
      </div>
    </td>
    <td>
      <div class="sample-var-cell">
        <span class="sample-swatches">${skus.slice(0, 4).map((s) => swatch(s)).join('') || `<span class="xs muted">—</span>`}</span>
        <div><strong class="small">${skus.length} varian</strong><div class="xs muted">${esc(variantLine(skus))}</div></div>
      </div>
    </td>
    <td class="num">${fmt.money(price)}</td>
    <td class="num">${fmt.money(deposit)}</td>
    <td class="num"><strong class="sample-stock-qty">${fmt.pcs(qty)} pcs</strong><div class="xs muted">min ${fmt.pcs(minQty)}</div></td>
    <td class="small">
      ${wh ? `<strong>${esc(wh.code)} · ${esc(stock?.location || wh.name)}</strong>` : '<span class="muted">Belum ada stok</span>'}
      <div class="xs muted">${esc(company?.shortName ?? company?.name ?? '—')}</div>
    </td>
    <td>${badge(status.label, status.tone, { dot: false })}</td>
    <td class="right">${rowActionsHtml(ctx, row)}</td>
  </tr>`;
}

function catalogCardHtml(ctx, row) {
  const { collection, stock, qty, minQty } = row;
  const { status, category, wh, company, skus, html: attrs } = rowAttrs(ctx, row);
  const price = stock?.samplePrice ?? collection.samplePrice ?? 0;
  const deposit = stock?.sampleDeposit ?? collection.sampleDeposit ?? 0;
  const thumb = stock?.photo
    ? `<img src="${esc(stock.photo)}" alt="" class="thumb" />`
    : `<span class="thumb thumb-empty" aria-hidden="true">${icon('layers')}</span>`;
  return `<article class="card sample-card" ${attrs}>
    <div class="sample-card-head">
      ${thumb}
      <div class="sample-card-title">
        <strong>${esc(collection.name)}</strong>
        <span class="xs muted">${esc(collection.motive || collection.clothType || '—')} · ${esc(category?.name ?? '—')}</span>
      </div>
      ${badge(status.label, status.tone, { dot: false })}
    </div>
    <div class="sample-card-meta">
      <span class="sample-swatches">${skus.slice(0, 4).map((s) => swatch(s)).join('') || `<span class="xs muted">—</span>`}</span>
      <span class="small">${skus.length} varian</span>
      ${collection.clothType ? `<span class="prod-cat-pill">${esc(collection.clothType)}</span>` : ''}
    </div>
    <div class="sample-card-grid">
      <div class="sample-kv"><span>Stok</span><strong>${fmt.pcs(qty)} pcs</strong><small>min ${fmt.pcs(minQty)}</small></div>
      <div class="sample-kv"><span>Harga sample</span><strong>${fmt.money(price)}</strong><small>Deposit ${fmt.money(deposit)}</small></div>
      <div class="sample-kv sample-kv-wide"><span>Lokasi</span><strong>${wh ? `${esc(wh.code)} · ${esc(stock?.location || wh.name)}` : 'Belum ada stok'}</strong><small>${esc(company?.shortName ?? company?.name ?? '—')}</small></div>
    </div>
    ${rowActionsHtml(ctx, row)}
  </article>`;
}

function renderCatalogTab(ctx) {
  const { db, role } = ctx;
  const rows = catalogRows(ctx);
  const categories = [...new Map(rows
    .map((r) => byId(db.categories, r.collection.categoryId))
    .filter(Boolean)
    .map((c) => [c.id, c])).values()]
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'id', { sensitivity: 'base' }));
  const categoryIds = new Set(categories.map((c) => c.id));
  if (filter.category !== 'all' && !categoryIds.has(filter.category)) filter.category = 'all';
  const warehouses = (db.warehouses ?? [])
    .filter((w) => w.active !== false)
    .sort((a, b) => String(a.code).localeCompare(String(b.code), 'id'));
  const warehouseIds = new Set(warehouses.map((w) => w.id));
  if (filter.warehouse !== 'all' && !warehouseIds.has(filter.warehouse)) filter.warehouse = 'all';
  const restockCount = rows.filter((r) => ['low', 'empty'].includes(rowStatus(r).key)).length;
  const categoryOptions = categories.map((c) => `<option value="${esc(c.id)}" ${filter.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const warehouseSelectOptions = warehouses.map((wh) => {
    const company = byId(db.companies, wh.companyId);
    return `<option value="${esc(wh.id)}" ${filter.warehouse === wh.id ? 'selected' : ''}>${esc(company?.shortName ?? company?.name ?? '')} · ${esc(wh.code)} ${esc(wh.name)}</option>`;
  }).join('');
  return `
    ${restockCount ? `<div class="notice notice-warn sample-restock-alert">
      ${icon('alert')}
      <div><strong>${restockCount} baris stok perlu restock.</strong> Stok habis atau berada di bawah minimum.</div>
      <button class="btn btn-sm" type="button" data-sample-restock>Lihat daftar restock</button>
    </div>` : ''}
    <section class="card sample-filter-card">
      <div class="pay-filters sample-filter-row" role="search">
        <div class="pay-search-wrap">${icon('search')}<input class="input" type="search" data-sample-search value="${esc(filter.search)}" placeholder="Cari koleksi, motif, varian, atau lokasi..." aria-label="Cari buku sample" /></div>
        <select class="select sample-filter-select" data-sample-category aria-label="Filter kategori koleksi">
          <option value="all">Semua kategori</option>${categoryOptions}
        </select>
        <select class="select sample-filter-select" data-sample-warehouse aria-label="Filter PT dan gudang">
          <option value="all">Semua PT / gudang</option>${warehouseSelectOptions}
        </select>
      </div>
      <div class="sample-chip-row" role="group" aria-label="Filter status stok">
        <div class="row sample-chips">
          ${[['all', 'Semua'], ['available', 'Tersedia'], ['restock', 'Perlu restock'], ['empty', 'Habis']].map(([key, label]) => `<button class="chip" type="button" data-stock-filter="${key}" aria-pressed="${filter.stock === key}">${esc(label)}</button>`).join('')}
        </div>
        <span class="xs muted sample-count" data-sample-count>Menampilkan ${rows.length} dari ${rows.length} baris stok</span>
      </div>
    </section>
    <section class="card sample-catalog-card">
      ${rows.length ? `<div class="table-wrap desktop-table"><table class="data sample-catalog-table">
        <thead><tr><th>Koleksi</th><th>Varian</th><th class="num">Harga Sample</th><th class="num">Deposit</th><th class="num">Stok</th><th>Lokasi / PT</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${rows.map((row) => catalogRowHtml(ctx, row)).join('')}
          <tr data-sample-empty hidden><td colspan="8"><div class="empty">${icon('search')}<strong>Tidak ada buku sample yang cocok</strong><p>Ubah kata kunci atau filter untuk melihat koleksi lain.</p></div></td></tr>
        </tbody>
      </table></div>
      <div class="mobile-cards sample-mobile-list">
        ${rows.map((row) => catalogCardHtml(ctx, row)).join('')}
        <div class="empty" data-sample-empty hidden>${icon('search')}<strong>Tidak ada buku sample yang cocok</strong><p>Ubah kata kunci atau filter untuk melihat koleksi lain.</p></div>
      </div>` : `<div class="empty">${icon('book')}<strong>Belum ada koleksi fabric</strong><p>Tambahkan produk/koleksi terlebih dahulu di Produk &amp; Varian, lalu kembali ke Buku Sample.</p><a class="btn" href="#/master?tab=produk">${icon('layers')} Buka Produk &amp; Varian</a></div>`}
      <div class="row-between prod-table-foot">
        <span class="xs muted">Stok buku sample berasal dari pabrik dan tidak memotong roll. Klik Detail untuk melihat varian dan riwayat.</span>
        <span class="xs muted">${role === 'operator' ? 'Anda dapat menambah stok dan melihat detail.' : ''}</span>
      </div>
    </section>`;
}

function bookItemNames(db, book) {
  const names = (book.items ?? []).map((item) => {
    const sample = (db.samples ?? []).find((s) => s.id === item.sampleId);
    const sku = byId(db.skus, item.skuId ?? sample?.skuId);
    const collection = byId(db.collections, item.collectionId ?? sample?.collectionId ?? sku?.collectionId);
    return collection?.name ?? sku?.collectionName ?? '—';
  }).filter(Boolean);
  const unique = [...new Set(names)];
  return unique.slice(0, 4).join(', ') + (unique.length > 4 ? ` +${unique.length - 4}` : '');
}

function bookActionsHtml(ctx, book) {
  const { db, role } = ctx;
  const canCreate = can(role, 'sample.create');
  const canLink = canCreate && (book.items ?? []).some((item) => {
    const sample = (db.samples ?? []).find((s) => s.id === item.sampleId);
    return sample && !sample.linkedInvoiceId;
  });
  return `<div class="sample-row-actions">
    <button class="btn btn-sm btn-ghost" type="button" data-view-book="${esc(book.id)}">Detail</button>
    ${book.status !== 'given' && canCreate ? `<button class="btn btn-sm btn-primary" type="button" data-give-book="${esc(book.id)}">Tandai diberikan</button>` : ''}
    ${canLink ? `<button class="btn btn-sm" type="button" data-link-book="${esc(book.id)}">Kaitkan faktur</button>` : ''}
  </div>`;
}

function bookStatusHtml(book) {
  if (book.status === 'given') {
    return `${badge('Sudah diberikan', 'ok', { dot: false })}<div class="xs muted">${esc(book.givenTo || '—')}${book.givenDate ? ` · ${esc(book.givenDate)}` : ''}</div>`;
  }
  return `${badge('Siap diberikan', 'info', { dot: false })}<div class="xs muted">Belum diserahkan ke pelanggan</div>`;
}

function renderCustomerTab(ctx) {
  const { db, role } = ctx;
  const customerIds = new Set((db.customers ?? [])
    .filter((c) => !ctx.companyId || (c.companyId ?? 'co-jkt') === ctx.companyId)
    .map((c) => c.id));
  const books = (db.sampleBooks ?? [])
    .filter((b) => !ctx.companyId || customerIds.has(b.customerId))
    .slice()
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || String(b.id).localeCompare(String(a.id)));
  const companySamples = (db.samples ?? []).filter((s) => !ctx.companyId || customerIds.has(s.customerId));
  const samples = companySamples
    .filter((s) => filter.history === 'all'
      || (filter.history === 'converted' && s.linkedInvoiceId)
      || (filter.history === 'unconverted' && !s.linkedInvoiceId))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const customerStats = sampleCustomerStats(db)
    .filter((s) => s.total > 0 && (!ctx.companyId || customerIds.has(s.customerId)))
    .sort((a, b) => b.total - a.total || String(b.lastDate).localeCompare(String(a.lastDate)));
  const helper = (book) => {
    const customer = byId(db.customers, book.customerId);
    return `<tr data-book-row="${esc(book.id)}">
      <td><strong class="small">${esc(book.name)}</strong><div class="xs muted mono">${esc(book.id)} · ${esc(book.date)}</div></td>
      <td class="small">${esc(customer?.name ?? book.customerName ?? '—')}</td>
      <td class="small">${(book.items ?? []).length} koleksi<div class="xs muted">${esc(bookItemNames(db, book))}</div></td>
      <td>${bookStatusHtml(book)}</td>
      <td class="right">${bookActionsHtml(ctx, book)}</td>
    </tr>`;
  };
  return `
    <section class="card sample-section-card">
      <div class="card-head">
        <div><h2>Buku Sample Pelanggan</h2><p>Kit buku sample siap diberikan atau sudah diserahkan ke pelanggan. Setiap buku berisi sample koleksi yang dipilih.</p></div>
        <div class="row">
          <span class="badge no-dot">${books.length} buku</span>
          ${can(role, 'sample.create') ? `<button class="btn btn-sm btn-primary" type="button" data-act="new-sample-book">${icon('plus')} Buat Buku Sample</button>` : ''}
        </div>
      </div>
      ${books.length ? `<div class="table-wrap desktop-table"><table class="data sample-book-table">
        <thead><tr><th>Buku Sample</th><th>Pelanggan</th><th>Isi</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${books.map(helper).join('')}</tbody>
      </table></div>
      <div class="mobile-cards sample-mobile-list">
        ${books.map((book) => {
          const customer = byId(db.customers, book.customerId);
          return `<article class="card sample-card" data-book-card="${esc(book.id)}">
            <div class="sample-card-head">
              <div class="sample-card-title"><strong>${esc(book.name)}</strong><span class="xs muted mono">${esc(book.id)} · ${esc(book.date)}</span></div>
              ${book.status === 'given' ? badge('Sudah diberikan', 'ok', { dot: false }) : badge('Siap diberikan', 'info', { dot: false })}
            </div>
            <div class="sample-card-grid">
              <div class="sample-kv"><span>Pelanggan</span><strong>${esc(customer?.name ?? book.customerName ?? '—')}</strong></div>
              <div class="sample-kv"><span>Isi</span><strong>${(book.items ?? []).length} koleksi</strong><small>${esc(bookItemNames(db, book))}</small></div>
              <div class="sample-kv sample-kv-wide"><span>Status</span><strong>${book.status === 'given' ? esc(book.givenTo || 'Sudah diberikan') : 'Belum diserahkan'}</strong>${book.givenDate ? `<small>${esc(book.givenDate)}</small>` : ''}</div>
            </div>
            ${bookActionsHtml(ctx, book)}
          </article>`;
        }).join('')}
      </div>` : `<div class="empty">${icon('book')}<strong>Belum ada buku sample pelanggan</strong><p>Klik Buat Buku Sample untuk memilih koleksi dari stok tersedia dan menyiapkan kit untuk pelanggan.</p>${can(role, 'sample.create') ? `<button class="btn btn-primary" type="button" data-act="new-sample-book">${icon('plus')} Buat Buku Sample</button>` : ''}</div>`}
    </section>

    <section class="card sample-section-card">
      <div class="card-head"><div><h2>Riwayat distribusi buku sample</h2><p>Koleksi, pelanggan, jenis, nomor stok, dan hasil konversi ke faktur.</p></div><span class="badge no-dot" data-history-count>${samples.length}</span></div>
      <div class="card-pad u-4260ebea">
        <div class="row sample-chips" role="group" aria-label="Filter konversi buku sample">
          ${[['all', 'Semua'], ['converted', 'Terkonversi'], ['unconverted', 'Belum konversi']].map(([k, label]) => `<button class="chip" type="button" data-history-filter="${k}" aria-pressed="${filter.history === k}">${esc(label)}</button>`).join('')}
        </div>
      </div>
      <div class="table-wrap desktop-table">
        <table class="data sample-history-table">
          <thead><tr><th>Buku sample</th><th>Pelanggan</th><th>Koleksi</th><th class="num">Qty</th><th>Stok / sumber</th><th>Jenis</th><th>Hasil</th><th><span class="sr-only">Aksi</span></th></tr></thead>
          <tbody>${companySamples.map((s) => {
            const sku = byId(db.skus, s.skuId);
            const collection = byId(db.collections, s.collectionId ?? sku?.collectionId);
            const customer = byId(db.customers, s.customerId);
            const roll = (db.rolls ?? []).find((r) => r.id === s.rollId);
            const state = s.linkedInvoiceId ? 'converted' : 'unconverted';
            const visible = filter.history === 'all' || filter.history === state;
            return `<tr data-sample-history-row data-history-state="${state}" ${visible ? '' : 'hidden'}>
              <td class="mono">${esc(s.id)}<div class="xs muted">${esc(s.date)}</div></td>
              <td><a class="small" href="#/pelanggan/${s.customerId}">${esc(customer?.name ?? '—')}</a></td>
              <td><strong class="small">${esc(collection?.name ?? sku?.collectionName)} ${s.stockId ? '· buku sample koleksi' : esc(sku?.colourName || sku?.colourCode || '')}</strong><div class="xs muted">${esc(collection?.clothType ?? sku?.clothType ?? '')}${s.stockId ? '' : ` · ${esc(sku?.code ?? '')}`}</div></td>
              <td class="num">${s.stockId ? '1 pcs' : fmt.m(s.qtyMm)}</td>
              <td>${s.rollId ? `<a class="mono xs" href="#/stok/${s.rollId}">${esc(s.rollId)}</a>` : `<span class="mono xs">${esc(s.stockId ?? '—')}</span>`}<div class="xs muted">${esc(roll?.lot ?? (s.stockId ? 'stok buku sample pabrik' : 'stok buku sample'))}</div></td>
              <td>${badge(SAMPLE_MODE[s.mode].label, SAMPLE_MODE[s.mode].tone)}</td>
              <td>${s.linkedInvoiceId ? `<a class="xs strong" href="#/penjualan/${s.linkedInvoiceId}">${esc(s.linkedInvoiceId)}</a>` : badge('Belum beli', 'muted')}</td>
              <td class="right">${!s.linkedInvoiceId && can(role, 'sample.create') ? `<button class="btn btn-sm" type="button" data-link="${s.id}">Kaitkan</button>` : ''}</td>
            </tr>`;
          }).join('') || `<tr><td colspan="8"><div class="empty">${icon('spark')}<strong>Belum ada buku sample</strong></div></td></tr>`}</tbody>
        </table>
      </div>
      <div class="mobile-cards sample-mobile-list">
        ${companySamples.map((s) => {
          const sku = byId(db.skus, s.skuId);
          const collection = byId(db.collections, s.collectionId ?? sku?.collectionId);
          const customer = byId(db.customers, s.customerId);
          const state = s.linkedInvoiceId ? 'converted' : 'unconverted';
          const visible = filter.history === 'all' || filter.history === state;
            return `<article class="card sample-card" data-sample-history-row data-history-state="${state}" ${visible ? '' : 'hidden'}>
            <div class="sample-card-head">
              <div class="sample-card-title"><strong>${esc(customer?.name ?? '—')}</strong><span class="xs muted mono">${esc(s.id)} · ${esc(s.date)}</span></div>
              ${badge(SAMPLE_MODE[s.mode].label, SAMPLE_MODE[s.mode].tone)}
            </div>
            <div class="small">${esc(collection?.name ?? sku?.collectionName)} · ${s.stockId ? '1 pcs' : fmt.m(s.qtyMm)} · ${esc(s.stockId || s.rollId || '—')}</div>
            <div class="row u-96ad6099">${s.linkedInvoiceId ? badge(`Terkonversi ${s.linkedInvoiceId}`, 'ok') : badge('Belum beli', 'muted')} ${!s.linkedInvoiceId && can(role, 'sample.create') ? `<button class="btn btn-sm" type="button" data-link="${s.id}">Kaitkan</button>` : ''}</div>
          </article>`;
        }).join('') || `<div class="empty">${icon('spark')}<strong>Belum ada buku sample</strong></div>`}
      </div>
    </section>

    <section class="card sample-section-card">
      <div class="card-head"><div><h2>Ringkasan buku sample pelanggan</h2><p>Berapa buku sample yang diambil, berapa yang berujung pembelian, dan total pembelian pelanggan.</p></div><span class="badge no-dot">${customerStats.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Pelanggan</th><th class="num">Buku sample</th><th class="num">Belum beli</th><th class="num">Konversi</th><th class="num">Pembelian</th><th>Terakhir</th></tr></thead>
        <tbody>${customerStats.map((s) => `<tr data-href="#/pelanggan/${s.customer.id}" tabindex="0" role="link">
          <td><strong class="small">${esc(s.customer.name)}</strong><div class="xs muted">${esc(s.customer.company || s.customer.city || '')}</div></td>
          <td class="num">${s.total}<div class="xs muted">${s.pieces ? `${s.pieces} pcs` : fmt.m(s.qtyMm)}</div></td>
          <td class="num">${s.active}</td>
          <td class="num">${s.converted}</td>
          <td class="num">${fmt.money(s.purchases)}<div class="xs muted">${s.invoices} faktur</div></td>
          <td class="small">${esc(s.lastDate || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada distribusi buku sample.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function renderRequestsTab(ctx) {
  const { db, role } = ctx;
  const requests = (db.sampleRequests ?? [])
    .filter((r) => r.fromCompanyId === ctx.companyId || r.toCompanyId === ctx.companyId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return `<section class="card sample-section-card">
    <div class="card-head"><div><h2>Permintaan sample antar-PT</h2><p>Bali dapat meminta stok sample Jakarta, gratis atau berbayar. PT pemilik menyetujui, lalu stok berpindah ke PT peminta.</p></div><span class="badge no-dot">${requests.length}</span></div>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Tanggal</th><th>Dari</th><th>Ke</th><th>Koleksi</th><th class="num">Qty</th><th>Harga</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
      <tbody>${requests.map((r) => {
        const from = byId(db.companies, r.fromCompanyId);
        const to = byId(db.companies, r.toCompanyId);
        const collection = byId(db.collections, r.collectionId);
        return `<tr>
          <td class="small">${esc(r.date)}<div class="xs muted">${esc(r.requestedByName || '')}</div></td>
          <td class="small">${esc(from?.shortName ?? from?.name ?? r.fromCompanyId)}</td>
          <td class="small">${esc(to?.shortName ?? to?.name ?? r.toCompanyId)}</td>
          <td class="small">${esc(collection?.name ?? r.collectionId)}</td>
          <td class="num">${r.qty} pcs</td>
          <td class="small">${r.pricing === 'paid' ? fmt.money(r.amount) : 'Gratis'}<div class="xs muted">tanpa deposit</div></td>
          <td>${badge(r.status === 'approved' ? 'Disetujui' : r.status === 'rejected' ? 'Ditolak' : 'Menunggu', r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'danger' : 'warn')}<div class="xs muted">${esc(r.history?.at(-1)?.action ?? '')}</div></td>
          <td class="right">${r.status === 'requested' && r.fromCompanyId === ctx.companyId && role === 'manager' ? `<div class="row u-455f8cca"><button class="btn btn-sm btn-primary" data-approve-sample="${r.id}">Setujui</button><button class="btn btn-sm btn-danger" data-reject-sample="${r.id}">Tolak</button></div>` : ''}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="8"><div class="empty">${icon('transfer')}<strong>Belum ada permintaan sample</strong><p>Buka menu lainnya pada stok PT lain lalu pilih Minta sample ke PT ini.</p></div></td></tr>`}</tbody>
    </table></div>
  </section>`;
}

function renderDepositTab(ctx) {
  const { db, role } = ctx;
  const customerIds = new Set((db.customers ?? [])
    .filter((c) => !ctx.companyId || (c.companyId ?? 'co-jkt') === ctx.companyId)
    .map((c) => c.id));
  const deposits = (db.deposits ?? []).filter((d) => (d.kind === 'sample' || d.kind === 'indent')
    && (!ctx.companyId || customerIds.has(d.customerId)));
  return `<section class="card sample-section-card">
    <div class="card-head"><div><h2>Deposit pelanggan</h2><p>Saldo = nominal − dipakai − direfund. Deposit adalah kewajiban, bukan omzet.</p></div><span class="badge no-dot">${deposits.length}</span></div>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Deposit</th><th>Pelanggan</th><th>Jenis</th><th class="num">Nominal</th><th class="num">Saldo</th><th>Ledger</th><th><span class="sr-only">Aksi</span></th></tr></thead>
      <tbody>${deposits.map((d) => {
        const customer = byId(db.customers, d.customerId);
        const balance = depositBalance(d);
        return `<tr>
          <td class="mono">${esc(d.id)}<div class="xs muted">${esc(d.receivedAt)}</div></td>
          <td><a class="small" href="#/pelanggan/${d.customerId}">${esc(customer?.name ?? '—')}</a></td>
          <td>${badge(d.kind === 'sample' ? 'Buku sample' : 'Indent', d.kind === 'sample' ? 'copper' : 'info')}</td>
          <td class="num">${fmt.money(d.amount)}</td>
          <td class="num ${balance ? 'strong' : 'muted'}">${fmt.money(balance)}</td>
          <td class="xs muted">${(d.ledger ?? []).map((l) => `${l.type} ${fmt.money(l.amount)}`).join(' · ')}</td>
          <td class="right">${balance > 0 && (d.kind === 'sample' ? can(role, 'deposit.create') : role === 'manager') ? `<button class="btn btn-sm" type="button" data-refund="${d.id}">Refund</button>` : ''}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="7"><div class="empty">${icon('wallet')}<strong>Belum ada deposit</strong></div></td></tr>`}</tbody>
    </table></div>
    <div class="card-pad"><div class="notice notice-info">${icon('alert')}<div><strong>Aturan.</strong> Buku sample adalah stok pabrik per koleksi dan tidak memotong roll. Deposit buku sample hanya dapat direfund setelah ada pembelian terkait. Deposit indent memerlukan persetujuan manajer.</div></div></div>
  </section>`;
}

export function render(ctx) {
  const { db, role } = ctx;
  const requested = ctx.route.query?.tab;
  if (requested && TAB_ALIASES[requested]) filter.tab = TAB_ALIASES[requested];
  else if (!requested) filter.tab = 'katalog';
  if (!SAMPLE_TABS.some(([key]) => key === filter.tab)) filter.tab = 'katalog';

  const customerIds = new Set((db.customers ?? [])
    .filter((c) => !ctx.companyId || (c.companyId ?? 'co-jkt') === ctx.companyId)
    .map((c) => c.id));
  const companySamples = (db.samples ?? []).filter((s) => !ctx.companyId || customerIds.has(s.customerId));
  const active = companySamples.filter((s) => s.status === 'active').length;
  const converted = companySamples.filter((s) => s.status === 'converted').length;
  const rate = companySamples.length ? Math.round((converted / companySamples.length) * 100) : 0;
  const deposits = (db.deposits ?? []).filter((d) => (d.kind === 'sample' || d.kind === 'indent')
    && (!ctx.companyId || customerIds.has(d.customerId)));
  const openDeposit = deposits.reduce((a, d) => a + depositBalance(d), 0);
  const rows = catalogRows(ctx);
  const totalStock = rows.reduce((a, r) => a + r.qty, 0);
  const readyCollections = new Set(rows.filter((r) => r.qty > 0).map((r) => r.collection.id)).size;
  const restockCount = rows.filter((r) => ['low', 'empty'].includes(rowStatus(r).key)).length;
  const books = (db.sampleBooks ?? []).filter((b) => !ctx.companyId || customerIds.has(b.customerId));
  const readyBooks = books.filter((b) => b.status !== 'given').length;

  const actions = `
    ${can(role, 'sample.create') ? `<button class="btn" type="button" data-act="new-sample-book">${icon('book')} Buat Buku Sample</button>` : ''}
    ${can(role, 'sample.stock') ? `<button class="btn btn-primary" type="button" data-act="procure-sample">${icon('plus')} Tambah Stok</button>` : ''}`;
  return `
    ${pageHead({
      eyebrow: 'Operasional Gudang',
      title: 'Buku Sample',
      sub: 'Satu tempat untuk stok buku sample pabrik, varian, buku pelanggan, permintaan antar-PT, dan deposit.',
      actions,
    })}
    <div class="kpi-strip sample-kpi-strip">
      ${statCard({ label: 'Stok tersedia', value: fmt.pcs(totalStock), meta: `pcs · ${readyCollections} koleksi siap`, tone: 'accent', iconName: 'box' })}
      ${statCard({ label: 'Perlu restock', value: String(restockCount), meta: 'Stok habis atau ≤ minimum', tone: restockCount ? 'warn' : '', iconName: 'alert' })}
      ${statCard({ label: 'Buku sample aktif', value: String(active), meta: `${readyBooks} kit siap · ${books.length} total kit`, iconName: 'book' })}
      ${statCard({ label: 'Konversi', value: `${rate}%`, meta: `${converted} berujung pembelian` })}
      ${statCard({ label: 'Deposit terbuka', value: fmt.money(openDeposit), meta: `${deposits.filter((d) => depositBalance(d) > 0).length} saldo aktif`, tone: 'warn', iconName: 'wallet' })}
    </div>
    <div class="tabs sample-tabs" role="tablist" aria-label="Buku Sample">
      ${SAMPLE_TABS.map(([key, label]) => `<button class="tab" type="button" role="tab" data-sample-tab="${key}" aria-selected="${filter.tab === key}">${esc(label)}</button>`).join('')}
    </div>
    ${filter.tab === 'katalog' ? renderCatalogTab(ctx) : ''}
    ${filter.tab === 'pelanggan' ? renderCustomerTab(ctx) : ''}
    ${filter.tab === 'permintaan' ? renderRequestsTab(ctx) : ''}
    ${filter.tab === 'deposit' ? renderDepositTab(ctx) : ''}`;
}

/* -------------------------------------------------------------------------- */
/* Detail drawer                                                              */
/* -------------------------------------------------------------------------- */

function openCollectionDetail(ctx, collectionId) {
  const { db } = ctx;
  const collection = byId(db.collections, collectionId);
  if (!collection) return;
  const category = byId(db.categories, collection.categoryId);
  const skus = variantsOf(db, collectionId);
  const stocks = (db.sampleStocks ?? []).filter((s) => s.collectionId === collectionId && !s.deletedAt);
  const samples = (db.samples ?? [])
    .filter((s) => s.collectionId === collectionId || skus.some((k) => k.id === s.skuId))
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const procurements = stocks.flatMap((stock) => (stock.procurements ?? []).map((p) => ({ ...p, stockId: stock.id, warehouseId: stock.warehouseId })))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const body = `<div class="sample-detail">
    <div class="sample-detail-summary">
      <span class="prod-cat-pill">${esc(category?.name ?? '—')}</span>
      <span class="prod-cat-pill">${esc(collection.clothType || 'Kain')}</span>
      <span class="prod-cat-pill">${skus.length} varian</span>
      <span class="prod-cat-pill">${stocks.reduce((a, s) => a + (Number(s.qty) || 0), 0)} pcs stok</span>
    </div>
    <section class="sample-detail-section">
      <h3>Varian &amp; produk</h3>
      ${skus.length ? `<div class="sample-variant-list">${skus.map((s) => `<div class="sample-variant-row">
        ${swatch(s)}
        <div><strong class="small mono">${esc(s.code)}</strong><span class="xs muted">${esc(s.colourName || 'Warna belum diatur')}${s.colourCode ? ` · ${esc(s.colourCode)}` : ''}${s.widthCm ? ` · ${esc(s.widthCm)} cm` : ''}</span></div>
        ${s.active === false ? badge('Nonaktif', 'danger', { dot: false }) : badge('Aktif', 'ok', { dot: false })}
      </div>`).join('')}</div>` : '<p class="small muted">Belum ada varian untuk koleksi ini.</p>'}
      <div class="row"><a class="small strong" href="#/master?tab=produk">Buka Produk &amp; Varian ↗</a></div>
    </section>
    <section class="sample-detail-section">
      <h3>Stok per lokasi</h3>
      ${stocks.length ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>Lokasi</th><th class="num">Stok</th><th class="num">Min</th><th class="num">Harga</th><th class="num">Deposit</th></tr></thead>
        <tbody>${stocks.map((s) => {
          const wh = byId(db.warehouses, s.warehouseId);
          const company = byId(db.companies, sampleStockCompany(db, s));
          return `<tr><td class="small"><strong>${esc(wh?.code ?? '—')}</strong> · ${esc(s.location || wh?.name || '—')}<div class="xs muted">${esc(company?.shortName ?? company?.name ?? '—')}</div></td><td class="num">${fmt.pcs(s.qty ?? 0)} pcs</td><td class="num">${fmt.pcs(s.minQty ?? 0)}</td><td class="num">${fmt.money(s.samplePrice ?? 0)}</td><td class="num">${fmt.money(s.sampleDeposit ?? 0)}</td></tr>`;
        }).join('')}</tbody>
      </table></div>` : '<p class="small muted">Belum ada stok buku sample untuk koleksi ini.</p>'}
    </section>
    <section class="sample-detail-section">
      <h3>Riwayat procurement</h3>
      ${procurements.length ? `<ul class="timeline">${procurements.slice(0, 6).map((p) => {
        const wh = byId(db.warehouses, p.warehouseId);
        return `<li><div class="t-head"><strong>+${p.qty} pcs</strong><time>${esc(p.date)}</time></div><div class="t-body">${esc(wh?.code ?? '')} · ${fmt.money(p.unitCost)} / pcs · ${esc(p.notes || '—')}</div></li>`;
      }).join('')}</ul>` : '<p class="small muted">Belum ada procurement.</p>'}
    </section>
    <section class="sample-detail-section">
      <h3>Distribusi terbaru</h3>
      ${samples.length ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Jenis</th><th>Hasil</th></tr></thead>
        <tbody>${samples.slice(0, 6).map((s) => `<tr><td class="small">${esc(s.date)}<div class="xs muted mono">${esc(s.id)}</div></td><td class="small">${esc(byId(db.customers, s.customerId)?.name ?? '—')}</td><td>${badge(SAMPLE_MODE[s.mode].label, SAMPLE_MODE[s.mode].tone)}</td><td>${s.linkedInvoiceId ? `<a class="xs strong" href="#/penjualan/${s.linkedInvoiceId}">${esc(s.linkedInvoiceId)}</a>` : badge('Belum beli', 'muted')}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="small muted">Belum ada distribusi untuk koleksi ini.</p>'}
    </section>
  </div>`;
  openDrawer({
    title: collection.name,
    description: `${collection.motive || collection.clothType || 'Koleksi'} · ${category?.name ?? '—'} · detail stok, varian, procurement, dan distribusi`,
    body,
    submitLabel: 'Tutup',
    hideCancel: true,
    onSubmit(form, close) { close(); },
  });
}

/* -------------------------------------------------------------------------- */
/* Procurement / stock actions                                                */
/* -------------------------------------------------------------------------- */

function openProcureSample(ctx, prefill = {}) {
  const { db } = ctx;
  const collections = (db.collections ?? []).filter((c) => (db.skus ?? []).some((s) => s.collectionId === c.id));
  if (!collections.length) {
    toast('Belum ada koleksi kain. Tambahkan produk/koleksi terlebih dahulu.', { tone: 'error' });
    return;
  }
  const suppliers = db.suppliers ?? [];
  const activeWarehouses = (db.warehouses ?? []).filter((w) => w.active !== false);
  const selectedCollection = collections.some((c) => c.id === prefill.collectionId) ? prefill.collectionId : collections[0].id;
  const selectedWarehouse = activeWarehouses.some((w) => w.id === prefill.warehouseId)
    ? prefill.warehouseId
    : (activeWarehouses.some((w) => w.id === ctx.ui?.warehouseId) ? ctx.ui.warehouseId : activeWarehouses[0]?.id);
  openModal({
    title: 'Tambah Stok Buku Sample',
    description: 'Catat stok buku sample koleksi dari pabrik. Stok masuk showroom dan tidak memotong roll jual.',
    submitLabel: 'Simpan stok',
    body: `<div class="form-grid">
      ${field('Koleksi', `<select class="select" name="collection">${collections.map((c) => `<option value="${c.id}" ${c.id === selectedCollection ? 'selected' : ''}>${esc(c.name)} · ${esc(c.clothType)} · harga ${fmt.money(c.samplePrice || 0)} / deposit ${fmt.money(c.sampleDeposit || 0)}</option>`).join('')}</select>`, { full: true })}
      <div class="span-2"><div class="notice notice-info" data-procure-current></div></div>
      ${field('Jumlah buku sample (pcs)', `<input class="input" name="qty" inputmode="numeric" value="1" />`)}
      ${field('Harga pokok / buku sample (Rp)', `<input class="input" name="unitCost" inputmode="numeric" placeholder="0" />`)}
      ${field('Pemasok / pabrik', `<select class="select" name="supplier"><option value="">— Tanpa pemasok —</option>${suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`)}
      ${field('Tanggal terima', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Gudang lokasi', `<select class="select" name="warehouse">${activeWarehouses.map((w) => `<option value="${w.id}" ${w.id === selectedWarehouse ? 'selected' : ''}>${esc(w.code)} · ${esc(w.name)}</option>`).join('')}</select>`)}
      ${field('Detail lokasi / showroom', `<input class="input" name="location" placeholder="Showroom Jakarta" />`)}
      ${field('Catatan', `<input class="input" name="notes" placeholder="Nomor pengiriman, warna, batch pabrik" />`, { full: true })}
      ${field('Foto buku sample', `<input class="input" type="file" name="photo" accept="image/*" />`, { full: true, hint: 'Foto sampul/buku sample agar mudah dikenali. Maksimal 800 KB.' })}
    </div>`,
    onMount(form) {
      const info = form.querySelector('[data-procure-current]');
      const sync = () => {
        const collection = byId(db.collections, form.collection.value);
        const stock = (db.sampleStocks ?? []).find((s) => (
          s.collectionId === form.collection.value && s.warehouseId === form.warehouse.value && !s.deletedAt
        ));
        if (info) {
          info.textContent = stock
            ? `Stok saat ini ${stock.qty} pcs · harga sample ${fmt.money(stock.samplePrice ?? collection?.samplePrice ?? 0)} · minimum ${stock.minQty ?? collection?.sampleMin ?? 0} pcs.`
            : 'Belum ada stok di lokasi ini — stok baru akan dibuat memakai harga & minimum default koleksi.';
        }
      };
      form.collection.addEventListener('change', sync);
      form.warehouse.addEventListener('change', sync);
      sync();
    },
    async onSubmit(form, close) {
      const qty = Number(form.qty.value || 0);
      if (!(qty > 0)) throw new Error('Jumlah buku sample harus lebih dari 0 pcs.');
      const file = form.photo?.files?.[0];
      const photo = file ? await imageToDataUrl(file, { maxBytes: 800_000 }) : '';
      const collection = byId(db.collections, form.collection.value);
      ctx.store.update((db) => procureSampleStock(db, {
        collectionId: form.collection.value,
        qty,
        unitCost: Number(String(form.unitCost.value).replace(/\D/g, '')) || 0,
        supplierId: form.supplier.value || null,
        date: form.date.value,
        notes: form.notes.value,
        warehouseId: form.warehouse.value,
        location: form.location.value,
        photo,
        user: ctx.user,
      }));
      close();
      toast(`Stok buku sample ${collection?.name ?? ''} ditambah ${qty} pcs.`, { tone: 'success' });
    },
  });
}

function openProcurementHistory(ctx, stock) {
  const collection = byId(ctx.db.collections, stock.collectionId);
  const history = (stock.procurements ?? []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  openModal({
    title: `Riwayat procurement ${collection?.name ?? stock.collectionId}`,
    description: 'Semua buku sample koleksi ini berasal dari pabrik, bukan potongan roll.',
    submitLabel: 'Tutup',
    wide: true,
    body: `<div class="table-wrap"><table class="data">
      <thead><tr><th>Tanggal</th><th class="num">Qty</th><th class="num">Harga / pcs</th><th class="num">Total</th><th>Pemasok</th><th>Catatan</th></tr></thead>
      <tbody>${history.map((p) => `<tr>
        <td>${esc(p.date)}</td>
        <td class="num">${p.qty}</td>
        <td class="num">${fmt.money(p.unitCost)}</td>
        <td class="num">${fmt.money(p.totalCost)}</td>
        <td class="small">${esc(byId(ctx.db.suppliers, p.supplierId)?.name ?? '—')}</td>
        <td class="small">${esc(p.notes || '—')}<div class="xs muted">${esc(p.createdBy ?? '')}</div></td>
      </tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada procurement.</td></tr>'}</tbody>
    </table></div>`,
    onSubmit(form, close) { close(); },
  });
}

function openEditStock(ctx, stock) {
  const collection = byId(ctx.db.collections, stock.collectionId);
  const warehouses = ctx.db.warehouses.filter((w) => w.active !== false);
  openModal({
    title: `Edit buku sample ${collection?.name ?? ''}`,
    description: 'Koreksi stok, harga, deposit, minimum, dan lokasi gudang buku sample.',
    submitLabel: 'Simpan buku sample',
    body: `<div class="form-grid">
      ${field('Jumlah stok (pcs)', `<input class="input" name="qty" inputmode="numeric" value="${stock.qty}" />`)}
      ${field('Harga buku sample / pcs', `<input class="input" name="samplePrice" inputmode="numeric" value="${stock.samplePrice ?? collection?.samplePrice ?? 0}" />`)}
      ${field('Deposit refundable / pcs', `<input class="input" name="sampleDeposit" inputmode="numeric" value="${stock.sampleDeposit ?? collection?.sampleDeposit ?? 0}" />`)}
      ${field('Minimum stok', `<input class="input" name="sampleMin" inputmode="numeric" value="${stock.minQty ?? collection?.sampleMin ?? 1}" />`)}
      ${field('Gudang lokasi', `<select class="select" name="warehouse">${warehouses.map((w) => `<option value="${w.id}" ${(stock.warehouseId || warehouses[0]?.id) === w.id ? 'selected' : ''}>${esc(w.code)} · ${esc(w.name)}</option>`).join('')}</select>`)}
      ${field('Detail lokasi / showroom', `<input class="input" name="location" value="${esc(stock.location ?? '')}" placeholder="Showroom Jakarta" />`)}
      ${field('Foto buku sample (ganti)', `<input class="input" type="file" name="photo" accept="image/*" />`, { full: true, hint: 'Maksimal 800 KB. Foto saat ini tetap dipakai jika tidak memilih file baru.' })}
      ${stock.photo ? `<div class="span-2 row u-d57ae4c4"><img src="${esc(stock.photo)}" alt="Foto buku sample" class="thumb" data-zoom="${esc(stock.photo)}" data-zoom-title="Foto buku sample" role="button" tabindex="0" /><label class="checkline"><input type="checkbox" name="removePhoto" /> Hapus foto buku sample</label></div>` : ''}
    </div>`,
    async onSubmit(form, close) {
      const qty = Number(form.qty.value || 0);
      if (qty < 0) throw new Error('Stok tidak boleh negatif.');
      const file = form.photo?.files?.[0];
      const photo = file ? await imageToDataUrl(file, { maxBytes: 800_000 }) : '';
      ctx.store.update((db) => updateSampleStock(db, {
        id: stock.id,
        qty,
        samplePrice: Number(String(form.samplePrice.value).replace(/\D/g, '')) || 0,
        sampleDeposit: Number(String(form.sampleDeposit.value).replace(/\D/g, '')) || 0,
        minQty: Number(String(form.sampleMin.value).replace(/\D/g, '')) || 0,
        warehouseId: form.warehouse.value,
        location: form.location.value,
        photo,
        removePhoto: Boolean(form.removePhoto?.checked),
        user: ctx.user,
      }));
      close();
      toast('Stok dan harga buku sample diperbarui.', { tone: 'success' });
    },
  });
}

function openSampleRequest(ctx, stock) {
  const collection = byId(ctx.db.collections, stock.collectionId);
  const source = byId(ctx.db.companies, sampleStockCompany(ctx.db, stock));
  openModal({
    title: `Minta sample ${collection?.name ?? ''}`,
    description: `Stok ${source?.shortName ?? source?.name ?? 'PT lain'} akan dikirim ke gudang PT Anda setelah disetujui. Tanpa deposit — ini permintaan sample antar-PT.`,
    submitLabel: 'Kirim permintaan',
    body: `
      ${field('Jumlah (pcs)', `<input class="input" name="qty" inputmode="numeric" value="1" />`, { hint: `Tersedia ${stock.qty} pcs.` })}
      ${field('Harga', `<select class="select" name="pricing"><option value="free">Gratis</option><option value="paid">Berbayar</option></select>`)}
      ${field('Nominal berbayar (Rp)', `<input class="input" name="amount" inputmode="numeric" value="0" />`)}
      ${field('Catatan', `<input class="input" name="note" placeholder="Kebutuhan sample / customer" />`, { full: true })}
    `,
    onMount(form) {
      form.pricing.addEventListener('change', () => {
        form.amount.disabled = form.pricing.value !== 'paid';
      });
      form.amount.disabled = true;
    },
    onSubmit(form, close) {
      ctx.store.update((db) => createSampleRequest(db, {
        stockId: stock.id,
        qty: Number(form.qty.value || 0),
        pricing: form.pricing.value,
        amount: Number(String(form.amount.value).replace(/\D/g, '')) || 0,
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast('Permintaan sample dikirim ke PT pemilik stok.', { tone: 'success' });
    },
  });
}

function openGiveStock(ctx, stock) {
  const collection = byId(ctx.db.collections, stock.collectionId);
  const customers = (ctx.db.customers ?? []).filter((c) => c.stage !== 'dormant' && c.status !== 'inactive');
  if (!customers.length) {
    toast('Belum ada pelanggan untuk menerima buku sample.', { tone: 'error' });
    return;
  }
  const samplePrice = stock.samplePrice ?? collection?.samplePrice ?? 0;
  const sampleDeposit = stock.sampleDeposit ?? collection?.sampleDeposit ?? 0;
  openModal({
    title: `Beri buku sample ${collection?.name ?? ''}`,
    description: 'Buku sample koleksi dari pabrik. Stok berkurang satu pcs; free/deposit/refundable mengikuti aturan yang ada.',
    submitLabel: 'Beri buku sample',
    body: `<div class="form-grid">
      <div class="span-2 notice notice-info">${icon('spark')}<div><strong>${esc(collection?.name ?? '')} · ${esc(collection?.clothType ?? '')}</strong><div class="small">${esc(warehouseOf(ctx.db, stock.warehouseId)?.name ?? stock.location ?? '—')} · stok ${stock.qty} pcs · harga buku sample ${fmt.money(samplePrice)} · deposit refundable ${fmt.money(sampleDeposit)}</div></div></div>
      ${field('Pelanggan', `<select class="select" name="customer">${customers.map((c) => `<option value="${c.id}">${esc(c.name)}${c.company ? ` - ${esc(c.company)}` : ''}</option>`).join('')}</select>`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Jenis buku sample', `<select class="select" name="mode"><option value="free">Gratis</option><option value="paid">Berbayar</option><option value="deposit">Deposit refundable</option></select>`)}
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="0" />`, { hint: 'Kosongkan untuk memakai harga buku sample/deposit koleksi.' })}
      ${field('Catatan', `<input class="input" name="notes" placeholder="Permintaan customer, ruangan, follow-up" />`, { full: true })}
    </div>`,
    onMount(form) {
      const syncAmount = () => {
        form.amount.value = form.mode.value === 'paid' ? samplePrice : form.mode.value === 'deposit' ? sampleDeposit : 0;
      };
      form.mode.addEventListener('change', syncAmount);
    },
    onSubmit(form, close) {
      const mode = form.mode.value;
      const amount = Number(String(form.amount.value).replace(/\D/g, '')) || 0;
      ctx.store.update((db) => createSample(db, {
        customerId: form.customer.value,
        fromStockId: stock.id,
        mode,
        amount,
        date: form.date.value,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast('Buku sample diberikan; stok buku sample dan riwayat pelanggan diperbarui.', { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Buku Sample kits (sampleBooks)                                             */
/* -------------------------------------------------------------------------- */

function openCreateSampleBook(ctx) {
  const { db } = ctx;
  const customers = (db.customers ?? []).filter((c) => c.stage !== 'dormant' && c.status !== 'inactive');
  if (!customers.length) {
    toast('Belum ada pelanggan aktif untuk menerima buku sample.', { tone: 'error' });
    return;
  }
  const available = (db.sampleStocks ?? [])
    .filter((s) => !s.deletedAt && s.active !== false && (Number(s.qty) || 0) > 0
      && sampleStockCompany(db, s) === ctx.companyId)
    .map((stock) => ({ stock, collection: byId(db.collections, stock.collectionId), wh: byId(db.warehouses, stock.warehouseId) }))
    .filter((r) => r.collection)
    .sort((a, b) => String(a.collection.name).localeCompare(String(b.collection.name), 'id', { sensitivity: 'base' }));
  if (!available.length) {
    toast('Belum ada stok buku sample di PT Anda. Tambah stok terlebih dahulu.', { tone: 'error' });
    return;
  }
  openModal({
    title: 'Buat Buku Sample',
    description: 'Rakit satu buku sample berisi sample koleksi pilihan dari stok PT Anda untuk pelanggan.',
    submitLabel: 'Buat Buku Sample',
    wide: true,
    body: `<div class="prod-form-section">
      <div class="notice notice-info">${icon('book')}<div><strong>Kit buku sample.</strong> Setiap koleksi yang dipilih mengurangi 1 pcs stok buku sample PT Anda; tidak memotong roll. Kit dibuat sebagai sample gratis (free).</div></div>
      <div class="form-grid">
        ${field('Nama buku sample *', `<input class="input" name="name" placeholder="Contoh: Buku Sample Ibu Rina" required autocomplete="off" />`, { full: true })}
        ${field('Pelanggan *', `<select class="select" name="customer" required>${customers.map((c) => `<option value="${c.id}">${esc(c.name)}${c.company ? ` - ${esc(c.company)}` : ''}</option>`).join('')}</select>`)}
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
        ${field('Catatan (Opsional)', `<textarea class="textarea" name="notes" placeholder="Ruangan, kebutuhan customer, atau follow-up"></textarea>`, { full: true })}
      </div>
      <div class="sample-pick-head">
        <div><h3>Pilih koleksi sample</h3><p class="xs muted">Hanya stok PT Anda yang tersedia. Koleksi dengan stok 0 tidak ditampilkan.</p></div>
        <span class="badge badge-info no-dot" data-book-summary>0 koleksi dipilih</span>
      </div>
      <div class="sample-pick-list">${available.map(({ stock, collection, wh }) => {
        const skus = variantsOf(db, collection.id);
        return `<label class="sample-pick-row">
          <input type="checkbox" name="items" value="${esc(stock.id)}" />
          <span class="sample-pick-info">
            <strong>${esc(collection.name)}</strong>
            <span class="xs muted">${esc(collection.clothType || 'Kain')} · ${esc(collection.motive || '—')} · ${skus.length} varian</span>
          </span>
          <span class="sample-swatches">${skus.slice(0, 5).map((s) => swatch(s)).join('') || `<span class="xs muted">—</span>`}</span>
          <span class="sample-pick-meta">
            <strong>${fmt.pcs(stock.qty)} pcs</strong>
            <span class="xs muted">${esc(wh?.code ?? '')} · ${esc(stock.location || wh?.name || '')}</span>
          </span>
        </label>`;
      }).join('')}</div>
    </div>`,
    onMount(form) {
      const summary = form.querySelector('[data-book-summary]');
      const sync = () => {
        const count = form.querySelectorAll('input[name="items"]:checked').length;
        if (summary) summary.textContent = `${count} koleksi dipilih · ${count} pcs stok akan berkurang`;
      };
      form.querySelectorAll('input[name="items"]').forEach((input) => input.addEventListener('change', sync));
      let lastAuto = '';
      const syncName = () => {
        const customer = byId(ctx.db.customers, form.customer.value);
        const auto = customer ? `Buku Sample ${customer.name}` : '';
        if (!form.name.value.trim() || form.name.value === lastAuto) {
          form.name.value = auto;
          lastAuto = auto;
        }
      };
      form.customer.addEventListener('change', syncName);
      syncName();
      sync();
    },
    onSubmit(form, close) {
      const name = form.name.value.trim();
      if (name.length < 2) throw new Error('Nama buku sample minimal 2 karakter.');
      const selected = [...form.querySelectorAll('input[name="items"]:checked')].map((input) => input.value);
      if (!selected.length) throw new Error('Pilih minimal satu koleksi sample untuk buku ini.');
      filter.tab = 'pelanggan';
      history.replaceState(null, '', '#/buku-sample?tab=pelanggan');
      const created = ctx.store.update((db) => createSampleBook(db, {
        name,
        customerId: form.customer.value,
        date: form.date.value,
        notes: form.notes.value,
        items: selected.map((stockId) => ({ stockId })),
        user: ctx.user,
      }));
      close();
      toast(`Buku sample ${created.id} dibuat dengan ${created.items.length} koleksi.`, { tone: 'success' });
    },
  });
}

function openGiveSampleBook(ctx, book) {
  openModal({
    title: `Tandai ${book.name} diberikan`,
    description: 'Catat penerima dan tanggal penyerahan buku sample pelanggan.',
    submitLabel: 'Tandai diberikan',
    body: `<div class="form-grid">
      ${field('Diterima oleh *', `<input class="input" name="givenTo" value="${esc(book.customerName ?? '')}" required autocomplete="off" />`, { full: true, hint: 'Nama penerima buku sample di sisi pelanggan.' })}
      ${field('Tanggal diberikan', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Catatan', `<input class="input" name="note" placeholder="Opsional" />`)}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => giveSampleBook(db, {
        id: book.id,
        givenTo: form.givenTo.value,
        date: form.date.value,
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast(`Buku sample ${book.name} ditandai sudah diberikan.`, { tone: 'success' });
    },
  });
}

function openLinkBookInvoice(ctx, book) {
  const invoices = (ctx.db.invoices ?? []).filter((i) => i.status === 'posted'
    && i.customerId === book.customerId && i.date >= book.date);
  if (!invoices.length) {
    toast('Belum ada faktur terbit setelah tanggal buku sample.', { tone: 'error' });
    return;
  }
  openModal({
    title: `Kaitkan ${book.name} ke faktur`,
    description: 'Semua item buku sample yang belum terkait akan dihubungkan ke faktur pembelian ini.',
    submitLabel: 'Kaitkan faktur',
    body: field('Faktur', `<select class="select" name="invoice">${invoices.map((i) => `<option value="${i.id}">${esc(i.id)} · ${fmt.money(i.total)} · ${esc(i.date)}</option>`).join('')}</select>`),
    onSubmit(form, close) {
      const invoiceId = form.invoice.value;
      ctx.store.update((db) => {
        const bookRow = (db.sampleBooks ?? []).find((b) => b.id === book.id);
        if (!bookRow) throw new Error('Buku sample tidak ditemukan.');
        const ids = [...new Set((bookRow.items ?? []).map((item) => item.sampleId))].filter((sampleId) => {
          const sample = (db.samples ?? []).find((s) => s.id === sampleId);
          return sample && !sample.linkedInvoiceId;
        });
        if (!ids.length) throw new Error('Semua item buku sample sudah dikaitkan ke faktur.');
        for (const sampleId of ids) linkSampleToInvoice(db, { sampleId, invoiceId, user: ctx.user });
      });
      close();
      toast(`Buku sample ${book.name} dikaitkan ke ${invoiceId}.`, { tone: 'success' });
    },
  });
}

function openSampleBookDetail(ctx, book) {
  const { db } = ctx;
  const items = (book.items ?? []).map((item) => {
    const sample = (db.samples ?? []).find((s) => s.id === item.sampleId);
    const sku = byId(db.skus, item.skuId ?? sample?.skuId);
    const collection = byId(db.collections, item.collectionId ?? sample?.collectionId ?? sku?.collectionId);
    return { item, sample, sku, collection };
  });
  const body = `<div class="sample-detail">
    <div class="sample-detail-summary">
      ${book.status === 'given' ? badge('Sudah diberikan', 'ok', { dot: false }) : badge('Siap diberikan', 'info', { dot: false })}
      <span class="prod-cat-pill">${items.length} koleksi</span>
      <span class="prod-cat-pill">${esc(book.date)}</span>
    </div>
    <section class="sample-detail-section">
      <h3>Isi buku sample</h3>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Koleksi</th><th>Varian</th><th>Sample</th><th>Status</th></tr></thead>
        <tbody>${items.map(({ sample, sku, collection }) => `<tr>
          <td class="small"><strong>${esc(collection?.name ?? sku?.collectionName ?? '—')}</strong><div class="xs muted">${esc(collection?.clothType ?? sku?.clothType ?? '')}</div></td>
          <td class="small">${swatch(sku)} <span class="mono xs">${esc(sku?.code ?? '—')}</span><div class="xs muted">${esc(sku?.colourName || sku?.colourCode || '')}</div></td>
          <td class="small mono">${esc(sample?.id ?? '—')}</td>
          <td>${sample?.linkedInvoiceId ? `<a class="xs strong" href="#/penjualan/${sample.linkedInvoiceId}">${esc(sample.linkedInvoiceId)}</a>` : badge('Belum beli', 'muted')}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>
    <section class="sample-detail-section">
      <h3>Pelanggan &amp; penyerahan</h3>
      <p class="small"><strong>${esc(book.customerName || byId(db.customers, book.customerId)?.name || '—')}</strong></p>
      <p class="small muted">${book.givenTo ? `Diterima oleh ${esc(book.givenTo)} · ${esc(book.givenDate || book.givenAt || '')}` : 'Belum diserahkan ke pelanggan.'}</p>
      ${book.notes ? `<p class="small">${esc(book.notes)}</p>` : ''}
    </section>
    <section class="sample-detail-section">
      <h3>Riwayat buku</h3>
      <ul class="timeline">${(book.history ?? []).map((h) => `<li><div class="t-head"><strong>${esc(h.action)}</strong><time>${esc(String(h.at ?? '').slice(0, 16).replace('T', ' '))}</time></div><div class="t-body">${esc(h.by ?? '')} · ${esc(h.note ?? '')}</div></li>`).join('')}</ul>
    </section>
  </div>`;
  openDrawer({
    title: book.name,
    description: `${book.id} · ${book.customerName || byId(db.customers, book.customerId)?.name || '—'}`,
    body,
    submitLabel: 'Tutup',
    hideCancel: true,
    onSubmit(form, close) { close(); },
  });
}

/* -------------------------------------------------------------------------- */
/* Conversion & deposit                                                       */
/* -------------------------------------------------------------------------- */

function openLink(ctx, sample) {
  const invoices = (ctx.db.invoices ?? []).filter((i) => i.customerId === sample.customerId && i.status === 'posted' && i.date >= sample.date);
  if (!invoices.length) {
    toast('Belum ada faktur terbit setelah tanggal buku sample.', { tone: 'error' });
    return;
  }
  openModal({
    title: `Kaitkan ${sample.id}`,
    body: field('Faktur', `<select class="select" name="invoice">${invoices.map((i) => `<option value="${i.id}">${esc(i.id)} · ${fmt.money(i.total)} · ${esc(i.date)}</option>`).join('')}</select>`),
    onSubmit(form, close) {
      ctx.store.update((db) => linkSampleToInvoice(db, { sampleId: sample.id, invoiceId: form.invoice.value, user: ctx.user }));
      close();
      toast('Buku sample dikaitkan ke pembelian.', { tone: 'success' });
    },
  });
}

function openRefund(ctx, deposit) {
  const balance = depositBalance(deposit);
  openModal({
    title: `Refund ${deposit.id}`,
    description: `Saldo ${fmt.money(balance)} · ${deposit.kind}`,
    submitLabel: 'Proses refund',
    body: `
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${balance}" />`)}
      ${field('Alasan', `<input class="input" name="reason" placeholder="Wajib diisi" />`)}
      ${deposit.kind === 'sample' ? `<div class="notice notice-warn u-d2c171b1">${icon('alert')}<div>Refund buku sample memerlukan pembelian yang sudah dikaitkan.</div></div>` : ''}
    `,
    onSubmit(form, close) {
      ctx.store.update((db) => refundDeposit(db, {
        depositId: deposit.id,
        amount: Number(String(form.amount.value).replace(/\D/g, '')) || 0,
        reason: form.reason.value,
        user: ctx.user,
      }));
      close();
      toast('Refund dicatat pada ledger deposit.', { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Mount                                                                      */
/* -------------------------------------------------------------------------- */

export function mount(ctx) {
  const closeMenus = () => {
    document.querySelectorAll('[data-sample-menu]').forEach((menu) => { menu.hidden = true; });
    document.querySelectorAll('[data-sample-more]').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
  };

  document.querySelectorAll('[data-sample-tab]').forEach((btn) => btn.addEventListener('click', () => {
    const next = SAMPLE_TABS.some(([key]) => key === btn.dataset.sampleTab) ? btn.dataset.sampleTab : 'katalog';
    filter.tab = next;
    history.replaceState(null, '', next === 'katalog' ? '#/buku-sample' : `#/buku-sample?tab=${next}`);
    ctx.store.emit();
  }));

  document.querySelectorAll('[data-sample-more]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = btn.parentElement?.querySelector('[data-sample-menu]');
    if (!panel) return;
    const open = panel.hidden;
    closeMenus();
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }));
  document.querySelectorAll('.sample-row-actions').forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('.menu-item')) closeMenus();
  }));
  if (!sampleDocMenusBound) {
    sampleDocMenusBound = true;
    document.addEventListener('click', closeMenus);
  }

  const search = document.querySelector('[data-sample-search]');
  const categorySelect = document.querySelector('[data-sample-category]');
  const warehouseSelect = document.querySelector('[data-sample-warehouse]');
  const catalogRowsEls = [...document.querySelectorAll('[data-sample-row]')];
  if (search || catalogRowsEls.length) {
    const applyCatalogFilters = () => {
      const q = String(search?.value ?? filter.search ?? '').trim().toLowerCase();
      const category = categorySelect?.value ?? filter.category ?? 'all';
      const warehouse = warehouseSelect?.value ?? filter.warehouse ?? 'all';
      const stockFilter = filter.stock;
      const shown = new Set();
      const all = new Set();
      for (const row of catalogRowsEls) {
        all.add(row.dataset.rowKey);
        const qOk = !q || (row.dataset.sampleText ?? '').includes(q);
        const catOk = category === 'all' || row.dataset.category === category;
        const whOk = warehouse === 'all' || row.dataset.warehouse === warehouse;
        const statusOk = statusMatches(row.dataset.stockStatus, stockFilter);
        const visible = qOk && catOk && whOk && statusOk;
        row.hidden = !visible;
        if (visible) shown.add(row.dataset.rowKey);
      }
      document.querySelectorAll('[data-sample-empty]').forEach((el) => { el.hidden = shown.size > 0; });
      const count = document.querySelector('[data-sample-count]');
      if (count) count.textContent = `Menampilkan ${shown.size} dari ${all.size} baris stok`;
    };
    search?.addEventListener('input', () => {
      filter.search = search.value;
      applyCatalogFilters();
    });
    categorySelect?.addEventListener('change', () => {
      filter.category = categorySelect.value;
      applyCatalogFilters();
    });
    warehouseSelect?.addEventListener('change', () => {
      filter.warehouse = warehouseSelect.value;
      applyCatalogFilters();
    });
    document.querySelectorAll('[data-stock-filter]').forEach((btn) => btn.addEventListener('click', () => {
      filter.stock = btn.dataset.stockFilter;
      document.querySelectorAll('[data-stock-filter]').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === btn)));
      applyCatalogFilters();
    }));
    document.querySelector('[data-sample-restock]')?.addEventListener('click', () => {
      filter.stock = 'restock';
      document.querySelectorAll('[data-stock-filter]').forEach((chip) => chip.setAttribute('aria-pressed', String(chip.dataset.stockFilter === 'restock')));
      applyCatalogFilters();
    });
    applyCatalogFilters();
  }

  const applyHistoryFilter = () => {
    const rows = [...document.querySelectorAll('[data-sample-history-row]')];
    let shown = 0;
    for (const row of rows) {
      const visible = filter.history === 'all' || row.dataset.historyState === filter.history;
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    const badge = document.querySelector('[data-history-count]');
    if (badge) badge.textContent = String(rows.filter((row) => row.tagName === 'TR').length
      ? rows.filter((row) => row.tagName === 'TR' && !row.hidden).length
      : shown);
  };
  document.querySelectorAll('[data-history-filter]').forEach((btn) => btn.addEventListener('click', () => {
    filter.history = btn.dataset.historyFilter;
    document.querySelectorAll('[data-history-filter]').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === btn)));
    applyHistoryFilter();
  }));

  document.querySelectorAll('[data-act="procure-sample"]').forEach((btn) => btn.addEventListener('click', () => openProcureSample(ctx)));
  document.querySelectorAll('[data-add-stock]').forEach((btn) => btn.addEventListener('click', () => openProcureSample(ctx, {
    collectionId: btn.dataset.addStock, warehouseId: btn.dataset.stockWarehouse,
  })));
  document.querySelectorAll('[data-act="new-sample-book"]').forEach((btn) => btn.addEventListener('click', () => openCreateSampleBook(ctx)));
  document.querySelectorAll('[data-procurement]').forEach((btn) => btn.addEventListener('click', () => {
    const stock = (ctx.db.sampleStocks ?? []).find((s) => s.id === btn.dataset.procurement);
    if (stock) openProcurementHistory(ctx, stock);
  }));
  document.querySelectorAll('[data-edit-stock]').forEach((btn) => btn.addEventListener('click', () => {
    const stock = (ctx.db.sampleStocks ?? []).find((s) => s.id === btn.dataset.editStock);
    if (stock) openEditStock(ctx, stock);
  }));
  document.querySelectorAll('[data-delete-stock]').forEach((btn) => btn.addEventListener('click', async () => {
    const stock = (ctx.db.sampleStocks ?? []).find((s) => s.id === btn.dataset.deleteStock);
    if (!stock) return;
    const collection = byId(ctx.db.collections, stock.collectionId);
    const ok = await confirmAction({
      title: `Hapus buku sample ${collection?.name ?? ''}?`,
      message: 'Buku sample dihapus dari katalog stok. Riwayat distribusi ke pelanggan tetap tersimpan.',
      confirmLabel: 'Hapus buku sample',
      danger: true,
    });
    if (!ok) return;
    ctx.store.update((db) => deleteSampleStock(db, { id: stock.id, user: ctx.user }));
    toast('Buku sample dihapus dari katalog.', { tone: 'success' });
  }));
  document.querySelectorAll('[data-give-stock]').forEach((btn) => btn.addEventListener('click', () => {
    const stock = (ctx.db.sampleStocks ?? []).find((s) => s.id === btn.dataset.giveStock);
    if (stock) openGiveStock(ctx, stock);
  }));
  document.querySelectorAll('[data-sample-detail]').forEach((btn) => btn.addEventListener('click', () => {
    openCollectionDetail(ctx, btn.dataset.sampleDetail);
  }));
  document.querySelectorAll('[data-request-sample]').forEach((btn) => btn.addEventListener('click', () => {
    const stock = (ctx.db.sampleStocks ?? []).find((s) => s.id === btn.dataset.requestSample);
    if (stock) openSampleRequest(ctx, stock);
  }));
  document.querySelectorAll('[data-approve-sample]').forEach((btn) => btn.addEventListener('click', () => {
    ctx.store.update((db) => decideSampleRequest(db, { id: btn.dataset.approveSample, approve: true, user: ctx.user }));
    toast('Permintaan sample disetujui; stok berpindah ke PT peminta.', { tone: 'success' });
  }));
  document.querySelectorAll('[data-reject-sample]').forEach((btn) => btn.addEventListener('click', () => {
    ctx.store.update((db) => decideSampleRequest(db, { id: btn.dataset.rejectSample, approve: false, user: ctx.user }));
    toast('Permintaan sample ditolak.', { tone: 'success' });
  }));
  document.querySelectorAll('[data-give-book]').forEach((btn) => btn.addEventListener('click', () => {
    const book = (ctx.db.sampleBooks ?? []).find((b) => b.id === btn.dataset.giveBook);
    if (book) openGiveSampleBook(ctx, book);
  }));
  document.querySelectorAll('[data-link-book]').forEach((btn) => btn.addEventListener('click', () => {
    const book = (ctx.db.sampleBooks ?? []).find((b) => b.id === btn.dataset.linkBook);
    if (book) openLinkBookInvoice(ctx, book);
  }));
  document.querySelectorAll('[data-view-book]').forEach((btn) => btn.addEventListener('click', () => {
    const book = (ctx.db.sampleBooks ?? []).find((b) => b.id === btn.dataset.viewBook);
    if (book) openSampleBookDetail(ctx, book);
  }));
  document.querySelectorAll('[data-link]').forEach((btn) => btn.addEventListener('click', () => {
    const sample = (ctx.db.samples ?? []).find((s) => s.id === btn.dataset.link);
    if (sample) openLink(ctx, sample);
  }));
  document.querySelectorAll('[data-refund]').forEach((btn) => btn.addEventListener('click', () => {
    const dep = (ctx.db.deposits ?? []).find((d) => d.id === btn.dataset.refund);
    if (dep) openRefund(ctx, dep);
  }));
  document.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => {
    window.location.hash = tr.dataset.href.replace('#', '');
  }));
}
