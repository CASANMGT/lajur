/** Supplier: master supplier (shared for both PTs), contacts, bank accounts, performance. */

import {
  esc, icon, fmt, badge, toast, openModal, openDrawer, field, confirmAction, downloadFile, toCsv,
} from '../dom.js';
import { byId, todayJakarta } from '../../domain/core.js';
import {
  PO_STATUS, SUPPLIER_CATEGORIES, SUPPLIER_STATUS, SUPPLIER_TYPES, isSupplierActive, peekSupplierId,
  saveSupplier, setSupplierStatus, supplierPerformance,
} from '../../domain/purchasing.js';
import { auditTrail } from '../../domain/master.js';
import { buildSupplierPlanFromRows, importSupplierPlan } from '../../domain/supplier-plan.js';
import { readSpreadsheetRows } from '../excel.js';
import { BANKS } from '../../data/banks.js';
import { pageHead, statCard, can } from './common.js';

const PAGE_SIZE = 10;
const listState = { q: '', status: 'all', origin: 'all', category: 'all', page: 1, filterOpen: false };

const TEMPLATE_HEADERS = [
  'Kode Supplier', 'Nama Supplier', 'Tipe', 'Kategori', 'Status', 'Asal', 'Negara', 'Mata Uang', 'Kurs',
  'Termin', 'Lead Time', 'Buyer PIC', 'Kontak Person', 'Jabatan', 'No. Telp', 'Email', 'Alamat', 'Kota',
  'Provinsi', 'Kode Pos', 'NPWP', 'NIB', 'PKP', 'Bank Utama', 'No Rekening', 'Atas Nama', 'Catatan',
];
const TEMPLATE_SAMPLE = [
  'SINAR2', 'PT Sinar Contoh', 'PT', 'Kain', 'Aktif', 'Lokal', 'ID', 'IDR', '1', '30', '14',
  'Budi', 'Budi Santoso', 'PIC Pembelian', '021-555-0000', 'sales@contoh.co.id', 'Jl. Contoh No. 1',
  'Jakarta', 'DKI Jakarta', '10110', '01.234.567.8-001.000', '8120101234567', 'Ya',
  'BCA', '1234567890', 'PT Sinar Contoh', 'Supplier contoh dari template',
];

const supplierCode = (supplier) => String(supplier.code || supplier.id);
const categoryOf = (supplier) => String(supplier.category || 'Lainnya').trim() || 'Lainnya';
const typeLabel = (supplier) => SUPPLIER_TYPES[supplier.supplierType] ?? supplier.supplierType ?? 'Lainnya';

function primaryContact(supplier) {
  const contacts = Array.isArray(supplier.contacts) ? supplier.contacts : [];
  const primary = contacts.find((row) => row.primary) ?? contacts[0];
  if (primary) return primary;
  if (supplier.contact || supplier.phone || supplier.email) {
    return { name: supplier.contact ?? '', role: 'PIC Utama', phone: supplier.phone ?? '', email: supplier.email ?? '', primary: true };
  }
  return null;
}

function primaryBank(supplier) {
  const banks = Array.isArray(supplier.banks) ? supplier.banks : [];
  return banks.find((row) => row.primary) ?? banks[0] ?? null;
}

function performanceIndex(db) {
  const map = new Map();
  for (const row of supplierPerformance(db)) map.set(row.supplier.id, row);
  return map;
}

function activityIndex(db) {
  const map = new Map();
  const touch = (supplierId, item) => {
    if (!supplierId) return;
    const previous = map.get(supplierId);
    if (!previous || `${item.date ?? ''}|${item.at ?? ''}` > `${previous.date ?? ''}|${previous.at ?? ''}`) {
      map.set(supplierId, item);
    }
  };
  for (const po of db.purchaseOrders ?? []) {
    touch(po.supplierId, { label: `PO ${po.id}`, date: po.date ?? '', at: po.createdAt ?? po.date ?? '' });
  }
  for (const receipt of db.goodsReceipts ?? []) {
    if (receipt.supplierId) {
      touch(receipt.supplierId, {
        label: `Penerimaan ${receipt.ref ?? receipt.id}`, date: receipt.date ?? '', at: receipt.createdAt ?? receipt.date ?? '',
      });
    }
  }
  for (const bill of db.supplierInvoices ?? []) {
    for (const payment of bill.payments ?? []) {
      touch(bill.supplierId, {
        label: `Pembayaran ${bill.id}`, date: payment.date ?? '', at: payment.at ?? payment.date ?? '',
      });
    }
  }
  for (const ret of db.returns ?? []) {
    if (ret.type === 'supplier' && ret.supplierId) {
      touch(ret.supplierId, { label: `Retur ${ret.id}`, date: ret.date ?? '', at: ret.createdAt ?? ret.date ?? '' });
    }
  }
  return map;
}

function categoryOptions(db) {
  const values = new Set(SUPPLIER_CATEGORIES);
  for (const supplier of db.suppliers ?? []) if (supplier.category) values.add(supplier.category);
  return [...values];
}

function searchHaystack(supplier) {
  const contacts = (supplier.contacts ?? []).map((c) => [c.name, c.role, c.phone, c.email].filter(Boolean).join(' ')).join(' ');
  const banks = (supplier.banks ?? []).map((b) => [b.bankName, b.accountNumber, b.accountHolder, b.branch].filter(Boolean).join(' ')).join(' ');
  return [
    supplier.id, supplier.code, supplier.name, supplier.supplierType, typeLabel(supplier), supplier.category,
    supplier.origin, supplier.contact, supplier.phone, supplier.email, supplier.address, supplier.city,
    supplier.province, supplier.postalCode, supplier.country, supplier.buyerPic, supplier.npwp, supplier.nib,
    supplier.notes, contacts, banks,
  ].filter(Boolean).join(' ').toLowerCase();
}

function filteredSuppliers(ctx) {
  const q = listState.q.trim().toLowerCase();
  return [...(ctx.db.suppliers ?? [])]
    .filter((supplier) => {
      if (listState.status === 'active' && !isSupplierActive(supplier)) return false;
      if (listState.status === 'inactive' && isSupplierActive(supplier)) return false;
      const origin = supplier.origin === 'import' ? 'import' : 'local';
      if (listState.origin !== 'all' && origin !== listState.origin) return false;
      if (listState.category !== 'all' && categoryOf(supplier) !== listState.category) return false;
      if (!q) return true;
      return searchHaystack(supplier).includes(q);
    })
    .sort((a, b) => {
      const activeOrder = Number(!isSupplierActive(a)) - Number(!isSupplierActive(b));
      if (activeOrder) return activeOrder;
      return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'id', { sensitivity: 'base' })
        || String(a.id).localeCompare(String(b.id));
    });
}

function filterCount() {
  return Number(listState.status !== 'all')
    + Number(listState.origin !== 'all')
    + Number(listState.category !== 'all');
}

function pageData(rows) {
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  listState.page = Math.min(Math.max(1, listState.page), totalPages);
  const startIndex = (listState.page - 1) * PAGE_SIZE;
  const pageRows = rows.slice(startIndex, startIndex + PAGE_SIZE);
  const total = rows.length;
  return {
    total,
    totalPages,
    page: listState.page,
    pageRows,
    start: total ? startIndex + 1 : 0,
    end: total ? startIndex + pageRows.length : 0,
  };
}

function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current, current - 1, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((n) => pages.add(n));
  if (current >= total - 2) [total - 1, total - 2, total - 3].forEach((n) => pages.add(n));
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out = [];
  let previous = 0;
  for (const n of sorted) {
    if (previous && n - previous > 1) out.push('gap');
    out.push(n);
    previous = n;
  }
  return out;
}

function actionsHtml(role, supplier) {
  const active = isSupplierActive(supplier);
  const buttons = [];
  buttons.push(`<a class="icon-btn" href="#/pemasok/${esc(supplier.id)}" aria-label="Lihat ${esc(supplier.name)}" title="Lihat detail">${icon('eye')}</a>`);
  if (can(role, 'supplier.edit')) {
    buttons.push(`<button class="icon-btn" type="button" data-supp-act="edit" data-id="${esc(supplier.id)}" aria-label="Edit ${esc(supplier.name)}" title="Edit">${icon('pencil')}</button>`);
    buttons.push(active
      ? `<button class="icon-btn cust-act-danger" type="button" data-supp-act="deactivate" data-id="${esc(supplier.id)}" aria-label="Nonaktifkan ${esc(supplier.name)}" title="Nonaktifkan">${icon('trash')}</button>`
      : `<button class="icon-btn" type="button" data-supp-act="activate" data-id="${esc(supplier.id)}" aria-label="Aktifkan ${esc(supplier.name)}" title="Aktifkan kembali">${icon('refresh')}</button>`);
  }
  return `<div class="cust-actions">${buttons.join('')}</div>`;
}

function performanceHtml(perf) {
  if (!perf || perf.score === null || perf.score === undefined) {
    return '<span class="xs muted" title="Belum ada penerimaan barang">—</span>';
  }
  const title = `Tepat waktu ${perf.onTimeReceipts}/${perf.receiptCount} · Terlambat ${perf.lateReceipts} · Retur ${perf.returnCount}`;
  return `<span title="${esc(title)}">${badge(String(perf.score), perf.band.tone, { dot: false })}</span><div class="xs muted">${esc(perf.band.label)}</div>`;
}

function rowsHtml(role, rows, perfMap, activityMap) {
  if (!rows.length) {
    return `<tr><td colspan="12"><div class="empty">${icon('truck')}<strong>Belum ada supplier</strong><p>Ubah kata kunci/filter atau tambah supplier baru.</p></div></td></tr>`;
  }
  return rows.map((supplier) => {
    const active = isSupplierActive(supplier);
    const status = SUPPLIER_STATUS[active ? 'active' : 'inactive'];
    const contact = primaryContact(supplier);
    const activity = activityMap.get(supplier.id);
    const originImport = supplier.origin === 'import';
    return `<tr data-href="#/pemasok/${esc(supplier.id)}" tabindex="0" role="link">
      <td>${badge(originImport ? 'Impor' : 'Lokal', originImport ? 'copper' : 'teal', { dot: false })}<div class="xs muted">${esc(categoryOf(supplier))}</div></td>
      <td><span class="mono small strong">${esc(supplierCode(supplier))}</span></td>
      <td><strong>${esc(supplier.name)}</strong><div class="xs muted">${esc([typeLabel(supplier), supplier.city].filter(Boolean).join(' · '))}</div></td>
      <td class="small">${supplier.address ? esc(supplier.address) : '<span class="muted">—</span>'}${supplier.city ? `<div class="xs muted">${esc(supplier.city)}</div>` : ''}</td>
      <td class="small">${contact?.name ? esc(contact.name) : '—'}${contact?.role ? `<div class="xs muted">${esc(contact.role)}</div>` : ''}</td>
      <td class="small nowrap">${esc(contact?.phone || supplier.phone || '—')}</td>
      <td>${badge(status.label, status.tone, { dot: false })}</td>
      <td class="supp-perf">${performanceHtml(perfMap.get(supplier.id))}</td>
      <td class="cust-activity">${activity
        ? `<span class="act-text small" title="${esc(activity.label)}">${esc(activity.label)}</span><div class="xs muted">${esc(activity.date || '')}</div>`
        : '<span class="xs muted">Belum ada transaksi</span>'}</td>
      <td class="small">${esc(supplier.createdByName || 'Sistem')}</td>
      <td class="small nowrap">${supplier.updatedAt ? esc(fmt.datetime(supplier.updatedAt)) : '<span class="muted">—</span>'}</td>
      <td class="right">${actionsHtml(role, supplier)}</td>
    </tr>`;
  }).join('');
}

function cardsHtml(role, rows, perfMap, activityMap) {
  if (!rows.length) {
    return `<div class="empty">${icon('truck')}<strong>Belum ada supplier</strong><p>Ubah kata kunci/filter atau tambah supplier baru.</p></div>`;
  }
  return rows.map((supplier) => {
    const active = isSupplierActive(supplier);
    const status = SUPPLIER_STATUS[active ? 'active' : 'inactive'];
    const contact = primaryContact(supplier);
    const activity = activityMap.get(supplier.id);
    const perf = perfMap.get(supplier.id);
    const originImport = supplier.origin === 'import';
    return `<div class="roll-card cust-card" data-href="#/pemasok/${esc(supplier.id)}" role="link" tabindex="0">
      <div class="top">
        <span class="id">${esc(supplierCode(supplier))}</span>
        <span class="row" style="gap:4px">${badge(originImport ? 'Impor' : 'Lokal', originImport ? 'copper' : 'teal', { dot: false })}${badge(status.label, status.tone, { dot: false })}</span>
      </div>
      <div class="small strong">${esc(supplier.name)}</div>
      <div class="xs muted">${esc([typeLabel(supplier), categoryOf(supplier), contact?.name, contact?.phone || supplier.phone].filter(Boolean).join(' · ') || '—')}</div>
      <div class="xs muted">${esc([supplier.address, supplier.city].filter(Boolean).join(' · ') || 'Alamat belum diisi')}</div>
      <div class="cust-card-meta">
        <div class="kv"><span>Performa</span><strong class="xs">${perf?.score === null || perf?.score === undefined ? 'Belum ada data' : `${perf.score} · ${perf.band.label}`}</strong></div>
        <div class="kv"><span>Aktivitas terakhir</span><strong class="xs">${activity ? esc(activity.label) : 'Belum ada transaksi'}</strong>${activity?.date ? `<span class="xs muted">${esc(activity.date)}</span>` : ''}</div>
      </div>
      <div class="cust-card-actions">${actionsHtml(role, supplier)}</div>
    </div>`;
  }).join('');
}

function pagerHtml(data) {
  const info = `Menampilkan ${data.start.toLocaleString('id-ID')}–${data.end.toLocaleString('id-ID')} dari ${data.total.toLocaleString('id-ID')} data`;
  if (data.totalPages <= 1) return `<div class="cust-pagination"><span class="xs muted">${info}</span></div>`;
  const pages = pageNumbers(data.page, data.totalPages).map((item) => (
    item === 'gap'
      ? '<span class="pager-gap" aria-hidden="true">…</span>'
      : `<button class="pager-btn ${item === data.page ? 'active' : ''}" type="button" data-sup-page="${item}" ${item === data.page ? 'aria-current="page"' : ''} aria-label="Halaman ${item}">${item}</button>`
  )).join('');
  return `<div class="cust-pagination">
    <span class="xs muted">${info}</span>
    <div class="pager" aria-label="Navigasi halaman supplier">
      <button class="pager-btn" type="button" data-sup-page="${data.page - 1}" ${data.page === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">‹</button>
      ${pages}
      <button class="pager-btn" type="button" data-sup-page="${data.page + 1}" ${data.page === data.totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">›</button>
    </div>
  </div>`;
}

function renderListBody(ctx) {
  const data = pageData(filteredSuppliers(ctx));
  const perfMap = performanceIndex(ctx.db);
  const activityMap = activityIndex(ctx.db);
  const rows = document.getElementById('supplier-rows');
  if (rows) rows.innerHTML = rowsHtml(ctx.role, data.pageRows, perfMap, activityMap);
  const cards = document.getElementById('supplier-cards');
  if (cards) cards.innerHTML = cardsHtml(ctx.role, data.pageRows, perfMap, activityMap);
  const pager = document.getElementById('supplier-pagination');
  if (pager) pager.innerHTML = pagerHtml(data);
  const count = document.getElementById('supplier-filter-count');
  if (count) count.textContent = filterCount() ? ` (${filterCount()})` : '';
}

export function render(ctx) {
  if (ctx.route.id) return renderDetail(ctx);

  const { db, role } = ctx;
  const all = db.suppliers ?? [];
  const activeCount = all.filter(isSupplierActive).length;
  const inactiveCount = all.length - activeCount;
  const perfMap = performanceIndex(db);
  const activityMap = activityIndex(db);
  const data = pageData(filteredSuppliers(ctx));
  const activeFilters = filterCount();

  return `
    <div class="page-head cust-head">
      <div>
        <h1>Master Supplier</h1>
        <nav class="cust-crumb" aria-label="Breadcrumb">
          <a href="#/master">${icon('home')} Master Data</a>
          <span aria-hidden="true">›</span>
          <span>Supplier</span>
        </nav>
      </div>
      <div class="page-actions">
        ${can(role, 'supplier.create') ? `<button class="btn" type="button" data-act="import-suppliers">${icon('upload')} Import</button>` : ''}
        <button class="btn" type="button" data-act="export-suppliers">${icon('download')} Export</button>
        ${can(role, 'supplier.create') ? `<button class="btn btn-primary" type="button" data-act="new-supplier">${icon('plus')} Tambah Supplier</button>` : ''}
      </div>
    </div>

    <div class="cust-kpis">
      <div class="cust-kpi total">
        <span class="cust-kpi-icon">${icon('truck')}</span>
        <div><div class="label">Total Supplier</div><div class="value">${all.length.toLocaleString('id-ID')}</div></div>
      </div>
      <div class="cust-kpi active">
        <span class="cust-kpi-icon">${icon('checkCircle')}</span>
        <div><div class="label">Aktif</div><div class="value">${activeCount.toLocaleString('id-ID')}</div></div>
      </div>
      <div class="cust-kpi inactive">
        <span class="cust-kpi-icon">${icon('pause')}</span>
        <div><div class="label">Nonaktif</div><div class="value">${inactiveCount.toLocaleString('id-ID')}</div></div>
      </div>
    </div>

    <section class="card cust-card-wrap" id="supplier-table-card">
      <div class="cust-toolbar">
        <div class="search cust-search">
          ${icon('search')}
          <input class="input" id="supplier-search" type="search" placeholder="Cari kode, nama, alamat, atau kontak..." value="${esc(listState.q)}" aria-label="Cari supplier" />
        </div>
        <button class="btn cust-filter-btn" type="button" data-act="toggle-filter" aria-expanded="${listState.filterOpen ? 'true' : 'false'}" aria-controls="supplier-filter-panel">${icon('filter')} Filter<span class="cust-filter-count" id="supplier-filter-count">${activeFilters ? ` (${activeFilters})` : ''}</span></button>
      </div>
      <div class="cust-filter-panel" id="supplier-filter-panel" ${listState.filterOpen ? '' : 'hidden'}>
        <div class="field">
          <label for="supplier-filter-status">Status</label>
          <select class="select" id="supplier-filter-status">
            <option value="all" ${listState.status === 'all' ? 'selected' : ''}>Semua status</option>
            <option value="active" ${listState.status === 'active' ? 'selected' : ''}>Aktif</option>
            <option value="inactive" ${listState.status === 'inactive' ? 'selected' : ''}>Nonaktif</option>
          </select>
        </div>
        <div class="field">
          <label for="supplier-filter-origin">Asal</label>
          <select class="select" id="supplier-filter-origin">
            <option value="all" ${listState.origin === 'all' ? 'selected' : ''}>Semua asal</option>
            <option value="local" ${listState.origin === 'local' ? 'selected' : ''}>Lokal</option>
            <option value="import" ${listState.origin === 'import' ? 'selected' : ''}>Impor</option>
          </select>
        </div>
        <div class="field">
          <label for="supplier-filter-category">Kategori</label>
          <select class="select" id="supplier-filter-category">
            <option value="all" ${listState.category === 'all' ? 'selected' : ''}>Semua kategori</option>
            ${categoryOptions(db).map((category) => `<option value="${esc(category)}" ${listState.category === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-ghost" type="button" data-act="reset-supplier-filter">Reset</button>
      </div>
      <div class="table-wrap desktop-table">
        <table class="data cust-table supp-table">
          <thead><tr>
            <th>Tipe</th><th>Kode Supplier</th><th>Nama Supplier</th><th>Alamat</th><th>Kontak Person</th><th>No. Telp</th><th>Status</th><th>Performa</th><th>Aktivitas Terakhir</th><th>Dibuat Oleh</th><th>Diedit Pada</th><th class="right">Aksi</th>
          </tr></thead>
          <tbody id="supplier-rows">${rowsHtml(role, data.pageRows, perfMap, activityMap)}</tbody>
        </table>
      </div>
      <div class="mobile-cards" id="supplier-cards">${cardsHtml(role, data.pageRows, perfMap, activityMap)}</div>
      <div id="supplier-pagination">${pagerHtml(data)}</div>
    </section>`;
}

function renderDetail(ctx) {
  const { db, role, route } = ctx;
  const supplier = (db.suppliers ?? []).find((item) => item.id === route.id);
  if (!supplier) {
    return `${pageHead({ title: 'Tidak ditemukan' })}<div class="notice notice-danger">${icon('alert')}<div>Supplier ${esc(route.id)} tidak ada.</div></div>`;
  }

  const active = isSupplierActive(supplier);
  const statusInfo = SUPPLIER_STATUS[active ? 'active' : 'inactive'];
  const originImport = supplier.origin === 'import';
  const perf = supplierPerformance(db).find((row) => row.supplier.id === supplier.id) ?? null;
  const pos = (db.purchaseOrders ?? []).filter((po) => po.supplierId === supplier.id)
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const bills = (db.supplierInvoices ?? []).filter((bill) => bill.supplierId === supplier.id)
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const returns = (db.returns ?? []).filter((ret) => ret.type === 'supplier' && ret.supplierId === supplier.id);
  const contacts = Array.isArray(supplier.contacts) ? supplier.contacts : [];
  const banks = Array.isArray(supplier.banks) ? supplier.banks : [];
  const prices = (db.supplierPrices ?? []).filter((price) => price.supplierId === supplier.id);
  const trail = auditTrail(db, 'supplier', supplier.id, 10);
  const showMoney = role === 'manager';

  const actions = [];
  if (can(role, 'supplier.edit')) {
    actions.push(`<button class="btn" type="button" data-act="edit">${icon('settings')} Edit</button>`);
    actions.push(active
      ? `<button class="btn btn-danger" type="button" data-act="toggle-status">${icon('trash')} Nonaktifkan</button>`
      : `<button class="btn btn-primary" type="button" data-act="toggle-status">${icon('refresh')} Aktifkan</button>`);
  }
  if (active) actions.push(`<a class="btn" href="#/pembelian">${icon('receipt')} Purchase order</a>`);

  const infoRow = (label, value) => `<div class="row-between"><span class="small muted">${esc(label)}</span><span class="small right">${value}</span></div>`;

  return `
    <div class="page-head">
      <div>
        <a class="small strong" href="#/pemasok">← Semua supplier</a>
        <div class="row" style="margin-top:6px"><h1>${esc(supplier.name)}</h1>${badge(statusInfo.label, statusInfo.tone, { dot: false })} ${badge(originImport ? 'Impor' : 'Lokal', originImport ? 'copper' : 'teal', { dot: false })} ${badge(categoryOf(supplier), 'muted', { dot: false })}</div>
        <p class="sub">${esc(supplierCode(supplier))}${supplier.address ? ` · ${esc(supplier.address)}` : ''}${supplier.city ? ` · ${esc(supplier.city)}` : ''}</p>
      </div>
      <div class="page-actions">${actions.join('')}</div>
    </div>
    ${!active ? `<div class="notice notice-warn" style="margin-bottom:14px">${icon('alert')}<div><strong>Supplier nonaktif.</strong> Riwayat PO, tagihan, harga, dan performa tetap tersimpan, tetapi supplier tidak dapat dipilih untuk PO baru. Aktifkan kembali melalui tombol Aktifkan.</div></div>` : ''}

    <div class="grid grid-main">
      <div class="stack">
        <section class="card card-pad">
          <div class="row-between">
            <div><h2>Performa pemasok</h2><p class="xs muted">Skor dari ketepatan penerimaan dan retur pemasok.</p></div>
            ${perf?.score === null || perf?.score === undefined
              ? badge('Belum ada data', 'muted', { dot: false })
              : badge(`${perf.score} / 100 · ${perf.band.label}`, perf.band.tone, { dot: false })}
          </div>
          <div class="kpi-strip supp-perf-strip" style="margin-top:12px">
            ${statCard({ label: 'PO terbit', value: String(perf?.poCount ?? 0), meta: 'Termasuk draf & selesai' })}
            ${statCard({ label: 'Penerimaan', value: String(perf?.receiptCount ?? 0), meta: 'Dokumen GR' })}
            ${statCard({ label: 'Tepat waktu', value: String(perf?.onTimeReceipts ?? 0), meta: 'Sesuai estimasi tiba' })}
            ${statCard({ label: 'Terlambat', value: String(perf?.lateReceipts ?? 0), meta: 'Lewat estimasi', tone: perf?.lateReceipts ? 'warn' : '' })}
            ${statCard({ label: 'Retur', value: String(perf?.returnCount ?? 0), meta: 'Retur pemasok', tone: perf?.returnCount ? 'warn' : '' })}
          </div>
          <p class="xs muted" style="margin-top:10px">Rumus skor: 100 − (60 × porsi penerimaan terlambat) − (10 × retur, maksimal 30). Tanpa penerimaan, skor belum dihitung.</p>
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Purchase order</h2><p>Riwayat PO ke supplier ini.</p></div><span class="badge no-dot">${pos.length}</span></div>
          ${pos.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>PO</th><th>Tanggal</th><th>Estimasi tiba</th>${showMoney ? '<th class="num">Total</th>' : ''}<th>Status</th></tr></thead>
            <tbody>${pos.map((po) => `<tr data-href="#/pembelian/${esc(po.id)}" tabindex="0" role="link">
              <td class="mono">${esc(po.id)}</td>
              <td>${esc(po.date ?? '—')}</td>
              <td>${esc(po.expectedDate ?? '—')}</td>
              ${showMoney ? `<td class="num">${fmt.money(po.total ?? 0)}</td>` : ''}
              <td>${badge(PO_STATUS[po.status]?.label ?? po.status, PO_STATUS[po.status]?.tone ?? 'muted')}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('receipt')}<strong>Belum ada purchase order</strong></div>`}
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Tagihan & pembayaran</h2><p>Sisa utang dan riwayat pembayaran ke supplier.</p></div><span class="badge no-dot">${bills.length}</span></div>
          ${bills.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Tagihan</th><th>Jatuh tempo</th><th class="num">Total</th><th class="num">Dibayar</th><th class="num">Sisa</th><th>Status</th></tr></thead>
            <tbody>${bills.map((bill) => {
              const outstanding = Math.max(0, (bill.amount ?? 0) - (bill.paid ?? 0));
              const status = bill.status === 'paid' || outstanding === 0
                ? { label: 'Lunas', tone: 'ok' }
                : bill.paid > 0 ? { label: 'Sebagian', tone: 'warn' } : { label: 'Terbuka', tone: 'info' };
              return `<tr>
                <td><span class="mono small">${esc(bill.id)}</span><div class="xs muted">${esc(bill.currency ?? 'IDR')}${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div></td>
                <td>${esc(bill.dueDate ?? '—')}</td>
                <td class="num">${fmt.money(bill.amount ?? 0)}</td>
                <td class="num">${fmt.money(bill.paid ?? 0)}</td>
                <td class="num">${fmt.money(outstanding)}</td>
                <td>${badge(status.label, status.tone)}</td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('receipt')}<strong>Belum ada tagihan</strong></div>`}
        </section>

        ${returns.length ? `<section class="card">
          <div class="card-head"><div><h2>Retur pemasok</h2><p>Retur terhadap penerimaan dan pengurang tagihan.</p></div><span class="badge no-dot">${returns.length}</span></div>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Retur</th><th>Tanggal</th><th>Alasan</th><th class="num">Kredit</th></tr></thead>
            <tbody>${returns.map((ret) => `<tr>
              <td class="mono small">${esc(ret.id)}</td><td>${esc(ret.date ?? '—')}</td>
              <td class="small">${esc(ret.reason ?? '—')}</td><td class="num">${fmt.money(ret.credit ?? 0)}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        </section>` : ''}

        ${prices.length ? `<section class="card">
          <div class="card-head"><div><h2>Harga pemasok</h2><p>Harga beli yang pernah dikutip supplier ini.</p></div><span class="badge no-dot">${prices.length}</span></div>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Barang</th><th class="num">Harga</th><th>MOQ</th><th>Berlaku</th></tr></thead>
            <tbody>${prices.map((price) => {
              const sku = price.skuId ? byId(db.skus, price.skuId) : null;
              const part = price.partId ? byId(db.parts, price.partId) : null;
              const name = sku ? `${sku.code} — ${sku.colourName || sku.colourCode}` : part?.name ?? price.skuId ?? price.partId ?? '—';
              const moq = price.moqMm ? fmt.m(price.moqMm) : price.moqPcs ? `${price.moqPcs} pcs` : '—';
              const unit = price.unit ? ` / ${price.unit}` : '';
              return `<tr>
                <td class="small strong">${esc(name)}</td>
                <td class="num">${esc(price.currency ?? supplier.currency ?? 'IDR')} ${Number(price.price ?? 0).toLocaleString('id-ID')}${esc(unit)}</td>
                <td>${esc(moq)}</td>
                <td class="small">${esc(price.validFrom ?? '—')}${price.validTo ? ` → ${esc(price.validTo)}` : ''}</td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>
        </section>` : ''}

        <section class="card card-pad">
          <h2>Jejak perubahan</h2>
          <ul class="timeline" style="margin-top:10px">
            ${trail.length ? trail.map((entry) => `<li>
              <div class="t-head"><strong>${esc(entry.action)}</strong><time>${esc(fmt.datetime(entry.at))}</time></div>
              <div class="t-body">${esc(entry.userName)} · ${esc(entry.detail)}</div>
            </li>`).join('') : '<li class="muted small">Belum ada perubahan tercatat.</li>'}
          </ul>
        </section>
      </div>

      <div class="stack">
        <section class="card card-pad">
          <h2>Informasi supplier</h2>
          <div class="stack-sm" style="margin-top:10px">
            ${infoRow('Kode supplier', `<span class="mono">${esc(supplierCode(supplier))}</span>`)}
            ${infoRow('Tipe badan usaha', esc(typeLabel(supplier)))}
            ${infoRow('Kategori', esc(categoryOf(supplier)))}
            ${infoRow('Status', badge(statusInfo.label, statusInfo.tone, { dot: false }))}
            ${infoRow('Asal', originImport ? `Impor · ${esc(supplier.country || 'CN')}` : 'Lokal (Indonesia)')}
            ${infoRow('Mata uang', esc(supplier.currency ?? 'IDR'))}
            ${infoRow('Kurs ke IDR', supplier.currency === 'IDR' ? '1' : fmt.money(supplier.fxRate ?? 1))}
            ${infoRow('Termin', `${esc(supplier.termsDays ?? 0)} hari`)}
            ${infoRow('Lead time', `${esc(supplier.leadTimeDays ?? 0)} hari`)}
            ${infoRow('Buyer PIC', esc(supplier.buyerPic || '—'))}
            ${infoRow('NPWP', `<span class="mono">${esc(supplier.npwp || '—')}</span>`)}
            ${infoRow('NIB', `<span class="mono">${esc(supplier.nib || '—')}</span>`)}
            ${infoRow('Status PKP', supplier.isPkp ? 'PKP' : 'Non-PKP')}
            ${originImport ? infoRow('Incoterm', esc(supplier.incoterm || '—')) : ''}
            ${originImport ? infoRow('Pelabuhan', esc(supplier.port || '—')) : ''}
            ${infoRow('Dibuat oleh', esc(supplier.createdByName || 'Sistem'))}
            ${infoRow('Diedit pada', supplier.updatedAt ? `${esc(fmt.datetime(supplier.updatedAt))}${supplier.updatedByName ? ` · ${esc(supplier.updatedByName)}` : ''}` : '—')}
            ${infoRow('Alamat', esc(supplier.address || '—'))}
            ${infoRow('Kota', esc(supplier.city || '—'))}
            ${infoRow('Provinsi', esc(supplier.province || '—'))}
            ${infoRow('Kode pos', esc(supplier.postalCode || '—'))}
          </div>
          ${supplier.notes ? `<hr class="divider" /><p class="small muted">${esc(supplier.notes)}</p>` : ''}
        </section>

        <section class="card card-pad">
          <div class="row-between"><h2>Kontak</h2><span class="badge no-dot">${contacts.length}</span></div>
          ${contacts.length ? `<div class="stack-sm" style="margin-top:10px">
            ${contacts.map((contact) => `<div>
              <div class="row" style="gap:6px;flex-wrap:wrap"><strong class="small">${esc(contact.name || 'Tanpa nama')}</strong>${contact.primary ? badge('Utama', 'teal', { dot: false }) : ''}${contact.role ? `<span class="xs muted">${esc(contact.role)}</span>` : ''}</div>
              <div class="xs muted">${esc([contact.phone, contact.email].filter(Boolean).join(' · ') || '—')}</div>
            </div>`).join('')}
          </div>` : '<p class="small muted" style="margin-top:8px">Belum ada kontak.</p>'}
        </section>

        <section class="card card-pad">
          <div class="row-between"><h2>Rekening bank</h2><span class="badge no-dot">${banks.length}</span></div>
          ${banks.length ? `<div class="stack-sm" style="margin-top:10px">
            ${banks.map((bank) => `<div>
              <div class="row" style="gap:6px;flex-wrap:wrap"><strong class="small">${esc(bank.bankName || bank.bank || 'Bank')}</strong>${bank.primary ? badge('Utama', 'teal', { dot: false }) : ''}${bank.currency ? badge(bank.currency, 'muted', { dot: false }) : ''}</div>
              <div class="small mono">${esc(bank.accountNumber || '—')}</div>
              <div class="xs muted">${esc([bank.accountHolder, bank.branch].filter(Boolean).join(' · ') || '—')}</div>
            </div>`).join('')}
          </div>` : '<p class="small muted" style="margin-top:8px">Belum ada rekening bank.</p>'}
        </section>

        <section class="card card-pad">
          <h2>Kebijakan supplier</h2>
          <ul class="small muted" style="padding-left:16px;margin:8px 0 0;line-height:1.6">
            <li>Master supplier dipakai bersama oleh kedua PT.</li>
            <li>Supplier Nonaktif tetap menyimpan riwayat, tetapi tidak dapat dipilih untuk PO baru.</li>
            <li>Skor performa berasal dari penerimaan tepat waktu dan retur pemasok.</li>
          </ul>
        </section>
      </div>
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Drawer                                                                     */
/* -------------------------------------------------------------------------- */

function contactRowHtml(contact = {}, primary = false) {
  return `<div class="repeat-row" data-contact-row>
    <div class="repeat-grid">
      <input class="input c-name" placeholder="Nama kontak" value="${esc(contact.name ?? '')}" aria-label="Nama kontak" />
      <input class="input c-role" placeholder="Jabatan / peran" value="${esc(contact.role ?? '')}" aria-label="Jabatan kontak" />
      <input class="input c-phone" placeholder="Telepon" inputmode="tel" value="${esc(contact.phone ?? '')}" aria-label="Telepon kontak" />
      <input class="input c-email" type="email" placeholder="Email" value="${esc(contact.email ?? '')}" aria-label="Email kontak" />
    </div>
    <div class="repeat-foot">
      <label class="checkline"><input type="radio" name="primaryContact" class="c-primary" ${primary ? 'checked' : ''} /> Kontak utama</label>
      <button class="icon-btn" type="button" data-remove-contact aria-label="Hapus kontak">${icon('x')}</button>
    </div>
  </div>`;
}

function bankRowHtml(bank = {}, primary = false, defaultCurrency = 'IDR') {
  const currency = bank.currency ?? defaultCurrency;
  return `<div class="repeat-row" data-bank-row>
    <div class="repeat-grid">
      <input class="input b-bank" list="supplier-bank-list" placeholder="Nama bank" value="${esc(bank.bankName ?? bank.bank ?? '')}" aria-label="Nama bank" />
      <input class="input b-account" placeholder="Nomor rekening" value="${esc(bank.accountNumber ?? '')}" aria-label="Nomor rekening" />
      <input class="input b-holder" placeholder="Atas nama" value="${esc(bank.accountHolder ?? '')}" aria-label="Atas nama rekening" />
      <input class="input b-branch" placeholder="Cabang (opsional)" value="${esc(bank.branch ?? '')}" aria-label="Cabang bank" />
    </div>
    <div class="repeat-foot">
      <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
        <label class="checkline"><input type="radio" name="primaryBank" class="b-primary" ${primary ? 'checked' : ''} /> Rekening utama</label>
        <select class="select b-currency" aria-label="Mata uang rekening" style="width:auto;min-height:30px;padding:0 24px 0 8px">
          ${['IDR', 'CNY', 'USD'].map((code) => `<option value="${code}" ${currency === code ? 'selected' : ''}>${code}</option>`).join('')}
        </select>
      </div>
      <button class="icon-btn" type="button" data-remove-bank aria-label="Hapus rekening">${icon('x')}</button>
    </div>
  </div>`;
}

function openSupplierDrawer(ctx, supplier = null, prefill = {}) {
  const editing = Boolean(supplier);
  const code = editing ? supplierCode(supplier) : (prefill.code ?? peekSupplierId(ctx.db));
  const val = (key, fallback = '') => esc(supplier?.[key] ?? prefill[key] ?? fallback);
  const active = supplier ? isSupplierActive(supplier) : true;
  const origin = supplier?.origin ?? prefill.origin ?? 'local';
  const currency = supplier?.currency ?? prefill.currency ?? 'IDR';
  const initialContacts = editing && Array.isArray(supplier.contacts) && supplier.contacts.length
    ? supplier.contacts
    : (editing && (supplier.contact || supplier.phone || supplier.email)
      ? [{ name: supplier.contact ?? '', role: 'PIC Utama', phone: supplier.phone ?? '', email: supplier.email ?? '', primary: true }]
      : []);
  const initialBanks = editing && Array.isArray(supplier.banks) ? supplier.banks : [];
  const contactsHtml = initialContacts.length
    ? initialContacts.map((contact) => contactRowHtml(contact, Boolean(contact.primary))).join('')
    : contactRowHtml({}, true);
  const banksHtml = initialBanks.length
    ? initialBanks.map((bank) => bankRowHtml(bank, Boolean(bank.primary), currency)).join('')
    : bankRowHtml({}, true, currency);
  const categories = [...new Set([...SUPPLIER_CATEGORIES, supplier?.category].filter(Boolean))];

  openDrawer({
    title: editing ? 'Edit Supplier' : 'Tambah Supplier',
    description: editing
      ? 'Perbarui data master supplier. Status Nonaktif menyimpan riwayat tanpa mengizinkan PO baru.'
      : 'Lengkapi data supplier. Kode supplier dibuat otomatis dan dapat diubah.',
    submitLabel: 'Simpan',
    cancelLabel: 'Batal',
    body: `<div class="form-grid drawer-form">
      ${field('Kode Supplier *', `<input class="input" name="code" value="${esc(code)}" required autocomplete="off" />`, { hint: editing ? 'Kode unik supplier.' : 'Otomatis oleh sistem; dapat diubah.' })}
      ${field('Nama Supplier *', `<input class="input" name="name" value="${val('name')}" required autocomplete="off" />`)}
      ${field('Tipe Badan Usaha', `<select class="select" name="supplierType">${Object.entries(SUPPLIER_TYPES).map(([key, label]) => `<option value="${key}" ${(supplier?.supplierType ?? 'lainnya') === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`)}
      ${field('Kategori', `<select class="select" name="category">${categories.map((category) => `<option value="${esc(category)}" ${(supplier?.category ?? prefill.category ?? 'Lainnya') === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}</select>`)}
      ${field('Status *', `<select class="select" name="status"><option value="active" ${active ? 'selected' : ''}>Aktif</option><option value="inactive" ${!active ? 'selected' : ''}>Nonaktif</option></select>`)}
      ${field('Asal', `<select class="select" name="origin"><option value="local" ${origin !== 'import' ? 'selected' : ''}>Lokal (Indonesia)</option><option value="import" ${origin === 'import' ? 'selected' : ''}>Impor</option></select>`)}
      ${field('Negara', `<input class="input" name="country" value="${val('country', origin === 'import' ? 'CN' : 'ID')}" maxlength="56" />`)}
      ${field('Mata uang', `<select class="select" name="currency">${['IDR', 'CNY', 'USD'].map((codeCur) => `<option value="${codeCur}" ${currency === codeCur ? 'selected' : ''}>${codeCur}</option>`).join('')}</select>`)}
      ${field('Kurs ke IDR', `<input class="input" name="fxRate" inputmode="decimal" value="${esc(supplier?.fxRate ?? prefill.fxRate ?? 1)}" />`, { hint: 'Wajib untuk mata uang asing; IDR selalu 1.' })}
      ${field('Buyer PIC', `<input class="input" name="buyerPic" value="${val('buyerPic')}" placeholder="Nama PIC pembelian" />`)}
      ${field('Termin (hari)', `<input class="input" type="number" min="0" name="termsDays" value="${esc(supplier?.termsDays ?? prefill.termsDays ?? 30)}" />`)}
      ${field('Lead time (hari)', `<input class="input" type="number" min="0" name="leadTimeDays" value="${esc(supplier?.leadTimeDays ?? prefill.leadTimeDays ?? 7)}" />`)}
      ${field('NPWP', `<input class="input" name="npwp" value="${val('npwp')}" placeholder="00.000.000.0-000.000" maxlength="24" />`)}
      ${field('NIB', `<input class="input" name="nib" value="${val('nib')}" placeholder="Nomor Induk Berusaha" maxlength="24" />`)}
      <div class="field">
        <span class="field-label">Status PKP</span>
        <label class="checkline" style="min-height:38px"><input type="checkbox" name="isPkp" ${supplier?.isPkp ? 'checked' : ''} /> Wajib pungut PPN (PKP)</label>
      </div>
      ${field('Incoterm', `<input class="input" name="incoterm" value="${val('incoterm')}" placeholder="FOB Ningbo" />`)}
      ${field('Pelabuhan', `<input class="input" name="port" value="${val('port')}" placeholder="Ningbo → Tanjung Priok" />`)}
      ${field('Alamat', `<textarea class="textarea" name="address" rows="3" placeholder="Alamat lengkap supplier">${val('address')}</textarea>`, { full: true })}
      ${field('Kota', `<input class="input" name="city" value="${val('city')}" />`)}
      ${field('Provinsi', `<input class="input" name="province" value="${val('province')}" />`)}
      ${field('Kode Pos', `<input class="input" name="postalCode" value="${val('postalCode')}" inputmode="numeric" />`)}
      ${field('Catatan', `<input class="input" name="notes" value="${val('notes')}" />`)}

      <div class="supp-section span-2">
        <div class="row-between" style="margin-bottom:8px">
          <div><h3>Kontak</h3><p class="xs muted">PIC utama dipakai di kolom Kontak Person. Tambah kontak sales, finance, atau logistik bila perlu.</p></div>
          <button class="btn btn-sm" type="button" data-add-contact>${icon('plus')} Tambah kontak</button>
        </div>
        <div data-contacts>${contactsHtml}</div>
      </div>

      <div class="supp-section span-2">
        <div class="row-between" style="margin-bottom:8px">
          <div><h3>Rekening bank</h3><p class="xs muted">Rekening utama dipakai untuk pembayaran; rekening lain disimpan sebagai referensi.</p></div>
          <button class="btn btn-sm" type="button" data-add-bank>${icon('plus')} Tambah rekening</button>
        </div>
        <div data-banks>${banksHtml}</div>
        <datalist id="supplier-bank-list">${BANKS.map((bank) => `<option value="${esc(bank.name)}"></option>`).join('')}</datalist>
      </div>
    </div>`,
    onMount(form) {
      const contactsBox = form.querySelector('[data-contacts]');
      const banksBox = form.querySelector('[data-banks]');
      const syncPrimary = (box) => {
        const rows = [...box.querySelectorAll('.repeat-row')];
        if (rows.length && !rows.some((row) => row.querySelector('input[type=radio]')?.checked)) {
          const radio = rows[0].querySelector('input[type=radio]');
          if (radio) radio.checked = true;
        }
      };
      const removeRow = (box, button) => {
        const row = button.closest('.repeat-row');
        if (!row) return;
        const rows = [...box.querySelectorAll('.repeat-row')];
        if (rows.length > 1) row.remove();
        else {
          row.querySelectorAll('input:not([type=radio])').forEach((input) => { input.value = ''; });
          const radio = row.querySelector('input[type=radio]');
          if (radio) radio.checked = true;
        }
        syncPrimary(box);
      };
      form.querySelector('[data-add-contact]')?.addEventListener('click', () => {
        contactsBox.insertAdjacentHTML('beforeend', contactRowHtml());
      });
      form.querySelector('[data-add-bank]')?.addEventListener('click', () => {
        banksBox.insertAdjacentHTML('beforeend', bankRowHtml({}, false, form.currency.value));
      });
      contactsBox?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-remove-contact]');
        if (button) removeRow(contactsBox, button);
      });
      banksBox?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-remove-bank]');
        if (button) removeRow(banksBox, button);
      });

      const syncCurrency = () => {
        const foreign = form.currency.value !== 'IDR';
        form.fxRate.readOnly = !foreign;
        if (!foreign) form.fxRate.value = '1';
        else if (form.fxRate.value === '1') form.fxRate.value = '';
      };
      form.currency.addEventListener('change', syncCurrency);
      syncCurrency();
    },
    onSubmit(form, close) {
      const collectContacts = () => {
        const rows = [...form.querySelectorAll('[data-contact-row]')].map((row) => ({
          name: row.querySelector('.c-name').value.trim(),
          role: row.querySelector('.c-role').value.trim(),
          phone: row.querySelector('.c-phone').value.trim(),
          email: row.querySelector('.c-email').value.trim(),
          primary: row.querySelector('.c-primary').checked,
        })).filter((row) => row.name || row.role || row.phone || row.email);
        if (rows.length && !rows.some((row) => row.primary)) rows[0].primary = true;
        return rows;
      };
      const collectBanks = () => {
        const rows = [...form.querySelectorAll('[data-bank-row]')].map((row) => ({
          bankName: row.querySelector('.b-bank').value.trim(),
          accountNumber: row.querySelector('.b-account').value.trim(),
          accountHolder: row.querySelector('.b-holder').value.trim(),
          branch: row.querySelector('.b-branch').value.trim(),
          currency: row.querySelector('.b-currency').value,
          primary: row.querySelector('.b-primary').checked,
        })).filter((row) => row.bankName || row.accountNumber || row.accountHolder || row.branch);
        if (rows.length && !rows.some((row) => row.primary)) rows[0].primary = true;
        return rows;
      };
      const payload = {
        id: editing ? supplier.id : null,
        code: form.code.value.trim(),
        name: form.name.value.trim(),
        supplierType: form.supplierType.value,
        category: form.category.value,
        status: form.status.value === 'inactive' ? 'inactive' : 'active',
        origin: form.origin.value,
        country: form.country.value.trim(),
        currency: form.currency.value,
        fxRate: Number(String(form.fxRate.value ?? '').replace(',', '.')) || (form.currency.value === 'IDR' ? 1 : 0),
        buyerPic: form.buyerPic.value.trim(),
        termsDays: Number(form.termsDays.value || 0),
        leadTimeDays: Number(form.leadTimeDays.value || 0),
        npwp: form.npwp.value.trim(),
        nib: form.nib.value.trim(),
        isPkp: form.isPkp.checked,
        incoterm: form.incoterm.value.trim(),
        port: form.port.value.trim(),
        address: form.address.value.trim(),
        city: form.city.value.trim(),
        province: form.province.value.trim(),
        postalCode: form.postalCode.value.trim(),
        notes: form.notes.value.trim(),
        contacts: collectContacts(),
        banks: collectBanks(),
        user: ctx.user,
      };
      ctx.store.update((db) => saveSupplier(db, payload));
      close();
      toast(editing ? 'Data supplier diperbarui.' : 'Supplier dibuat.', { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Export & import                                                            */
/* -------------------------------------------------------------------------- */

function exportSuppliers(ctx) {
  const rows = filteredSuppliers(ctx);
  const perfMap = performanceIndex(ctx.db);
  const activityMap = activityIndex(ctx.db);
  const data = [
    ['Kode Supplier', 'Nama Supplier', 'Tipe', 'Kategori', 'Status', 'Asal', 'Negara', 'Mata Uang', 'Kurs',
      'Termin (hari)', 'Lead Time (hari)', 'Kontak Person', 'Jabatan', 'No. Telepon', 'Email', 'Buyer PIC',
      'NPWP', 'NIB', 'PKP', 'Alamat', 'Kota', 'Provinsi', 'Kode Pos', 'Bank Utama', 'No Rekening', 'Atas Nama',
      'Skor Performa', 'PO', 'Penerimaan', 'Terlambat', 'Retur', 'Aktivitas Terakhir', 'Dibuat Oleh', 'Diedit Pada'],
    ...rows.map((supplier) => {
      const contact = primaryContact(supplier);
      const bank = primaryBank(supplier);
      const perf = perfMap.get(supplier.id);
      const activity = activityMap.get(supplier.id);
      return [
        supplierCode(supplier), supplier.name ?? '', typeLabel(supplier), categoryOf(supplier),
        isSupplierActive(supplier) ? 'Aktif' : 'Nonaktif',
        supplier.origin === 'import' ? 'Impor' : 'Lokal',
        supplier.country ?? '', supplier.currency ?? 'IDR', supplier.fxRate ?? 1,
        supplier.termsDays ?? 0, supplier.leadTimeDays ?? 0,
        contact?.name ?? supplier.contact ?? '', contact?.role ?? '', contact?.phone ?? supplier.phone ?? '',
        contact?.email ?? supplier.email ?? '', supplier.buyerPic ?? '',
        supplier.npwp ?? '', supplier.nib ?? '', supplier.isPkp ? 'Ya' : 'Tidak',
        supplier.address ?? '', supplier.city ?? '', supplier.province ?? '', supplier.postalCode ?? '',
        bank?.bankName ?? bank?.bank ?? '', bank?.accountNumber ?? '', bank?.accountHolder ?? '',
        perf?.score ?? '', perf?.poCount ?? 0, perf?.receiptCount ?? 0, perf?.lateReceipts ?? 0, perf?.returnCount ?? 0,
        activity ? `${activity.label}${activity.date ? ` (${activity.date})` : ''}` : '',
        supplier.createdByName ?? 'Sistem',
        supplier.updatedAt ? fmt.datetime(supplier.updatedAt) : '',
      ];
    }),
  ];
  downloadFile(`lavishome-supplier-${todayJakarta()}.csv`, toCsv(data), 'text/csv');
}

function downloadSupplierTemplate() {
  downloadFile('template-import-supplier.csv', toCsv([TEMPLATE_HEADERS, TEMPLATE_SAMPLE]), 'text/csv');
}

function openSupplierImport(ctx) {
  let rows = null;
  let plan = null;
  openModal({
    title: 'Impor supplier dari Excel / CSV',
    description: 'Upload file supplier, baca, periksa pratinjau, lalu simpan. Supplier duplikat (kode atau nama) dilewati.',
    submitLabel: 'Impor supplier',
    wide: true,
    body: `<div class="form-grid">
      ${field('File Excel / CSV', `<input class="input" type="file" name="file" accept=".xlsx,.xls,.csv" />`, { hint: 'Header wajib: NAMA SUPPLIER atau KODE SUPPLIER. Maksimal 10 MB.' })}
      <div class="span-2 row" style="margin:4px 0">
        <button class="btn btn-sm" type="button" data-read-suppliers>${icon('upload')} Baca file</button>
        <button class="btn btn-sm" type="button" data-download-supplier-template>${icon('download')} Unduh template CSV</button>
      </div>
      <div class="span-2" data-supplier-status></div>
      <div class="span-2" data-supplier-summary></div>
      <label class="checkline span-2"><input type="checkbox" name="confirm" /> Saya sudah memeriksa pratinjau supplier.</label>
    </div>`,
    onMount(form) {
      const status = form.querySelector('[data-supplier-status]');
      const summary = form.querySelector('[data-supplier-summary]');
      const show = (html, tone = 'info') => {
        status.className = `notice notice-${tone}`;
        status.innerHTML = `${icon(tone === 'warn' ? 'alert' : tone === 'teal' ? 'checkCircle' : 'upload')}<div>${html}</div>`;
      };
      const duplicatesOf = (candidatePlan) => candidatePlan.suppliers.filter((item) => (
        (ctx.db.suppliers ?? []).some((supplier) => (
          String(supplier.name ?? '').trim().toLowerCase() === item.name.trim().toLowerCase()
          || String(supplier.code ?? '').trim().toUpperCase() === String(item.code ?? '').trim().toUpperCase()
        ))
      )).length;
      const draw = () => {
        if (!plan) {
          summary.innerHTML = '';
          return;
        }
        const duplicates = duplicatesOf(plan);
        summary.innerHTML = `<div class="grid grid-3" style="margin:8px 0">
          ${statCard({ label: 'Supplier', value: String(plan.suppliers.length), meta: `${plan.suppliers.length - duplicates} baru` })}
          ${statCard({ label: 'Duplikat', value: String(duplicates), meta: 'Akan dilewati' })}
          ${statCard({ label: 'Sumber', value: /\.csv$/i.test(plan.source) ? 'CSV' : 'Excel', meta: esc(plan.source) })}
        </div>
        <div class="xs muted">Contoh: ${plan.suppliers.slice(0, 5).map((item) => esc(item.name)).join(' · ')}</div>`;
      };
      const read = async () => {
        const file = form.file.files?.[0];
        if (!file) {
          show('Pilih file Excel atau CSV terlebih dahulu.', 'warn');
          return;
        }
        show('Membaca file supplier…', 'info');
        try {
          rows = await readSpreadsheetRows(file);
          plan = buildSupplierPlanFromRows(rows, {
            date: todayJakarta(),
            source: file.name,
            existingCodes: (ctx.db.suppliers ?? []).map((supplier) => supplier.code),
          });
          draw();
          show(`File terbaca: ${plan.suppliers.length} supplier siap diimpor.`, 'teal');
        } catch (err) {
          rows = null;
          plan = null;
          draw();
          show(`Gagal membaca file: ${esc(err.message)}`, 'warn');
        }
      };
      form.file.addEventListener('change', read);
      form.querySelector('[data-read-suppliers]').addEventListener('click', read);
      form.querySelector('[data-download-supplier-template]').addEventListener('click', downloadSupplierTemplate);
      show('Pilih file Excel/CSV lalu klik “Baca file”. Kolom opsional: KODE, TIPE, KATEGORI, KONTAK, TELEPON, EMAIL, ALAMAT, KOTA, PROVINSI, KODE POS, NEGARA, ASAL, MATA UANG, KURS, TERMIN, LEAD TIME, NPWP, NIB, PKP, BUYER PIC, STATUS, BANK, NO REKENING, ATAS NAMA.', 'info');
    },
    onSubmit(form, close) {
      if (!plan) throw new Error('Baca file Excel/CSV dan periksa pratinjau terlebih dahulu.');
      if (!form.confirm.checked) throw new Error('Centang konfirmasi sebelum impor.');
      const result = ctx.store.update((db) => importSupplierPlan(db, { plan, user: ctx.user }));
      close();
      toast(`Impor supplier selesai: ${result.created} baru · ${result.skipped} duplikat dilewati.`, { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Mount                                                                      */
/* -------------------------------------------------------------------------- */

export function mount(ctx) {
  if (ctx.route.id) {
    const supplier = (ctx.db.suppliers ?? []).find((item) => item.id === ctx.route.id);
    if (!supplier) return;
    document.querySelector('[data-act="edit"]')?.addEventListener('click', () => openSupplierDrawer(ctx, supplier));
    document.querySelector('[data-act="toggle-status"]')?.addEventListener('click', async () => {
      const nextStatus = isSupplierActive(supplier) ? 'inactive' : 'active';
      if (nextStatus === 'inactive') {
        const ok = await confirmAction({
          title: 'Nonaktifkan supplier?',
          message: `${supplier.name} akan berstatus Nonaktif. Riwayat PO, tagihan, dan performa tetap tersimpan, tetapi supplier tidak dapat dipilih untuk PO baru.`,
          confirmLabel: 'Nonaktifkan',
          tone: 'danger',
        });
        if (!ok) return;
      }
      ctx.store.update((db) => setSupplierStatus(db, { id: supplier.id, status: nextStatus, user: ctx.user }));
      toast(nextStatus === 'inactive' ? 'Supplier dinonaktifkan.' : 'Supplier diaktifkan kembali.', { tone: 'success' });
    });
    document.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => {
      window.location.hash = tr.dataset.href.replace('#', '');
    }));
    return;
  }

  mountList(ctx);
}

function mountList(ctx) {
  const search = document.getElementById('supplier-search');
  let searchTimer = 0;
  search?.addEventListener('input', () => {
    listState.q = search.value;
    listState.page = 1;
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => renderListBody(ctx), 100);
  });

  document.querySelector('[data-act="toggle-filter"]')?.addEventListener('click', (event) => {
    const panel = document.getElementById('supplier-filter-panel');
    if (!panel) return;
    listState.filterOpen = panel.hidden;
    panel.hidden = !listState.filterOpen;
    event.currentTarget.setAttribute('aria-expanded', listState.filterOpen ? 'true' : 'false');
  });

  document.getElementById('supplier-filter-status')?.addEventListener('change', (event) => {
    listState.status = event.target.value;
    listState.page = 1;
    renderListBody(ctx);
  });
  document.getElementById('supplier-filter-origin')?.addEventListener('change', (event) => {
    listState.origin = event.target.value;
    listState.page = 1;
    renderListBody(ctx);
  });
  document.getElementById('supplier-filter-category')?.addEventListener('change', (event) => {
    listState.category = event.target.value;
    listState.page = 1;
    renderListBody(ctx);
  });
  document.querySelector('[data-act="reset-supplier-filter"]')?.addEventListener('click', () => {
    Object.assign(listState, { q: '', status: 'all', origin: 'all', category: 'all', page: 1 });
    if (search) search.value = '';
    const status = document.getElementById('supplier-filter-status');
    if (status) status.value = 'all';
    const origin = document.getElementById('supplier-filter-origin');
    if (origin) origin.value = 'all';
    const category = document.getElementById('supplier-filter-category');
    if (category) category.value = 'all';
    renderListBody(ctx);
  });

  document.querySelector('[data-act="new-supplier"]')?.addEventListener('click', () => openSupplierDrawer(ctx));
  document.querySelector('[data-act="import-suppliers"]')?.addEventListener('click', () => openSupplierImport(ctx));
  document.querySelector('[data-act="export-suppliers"]')?.addEventListener('click', () => exportSuppliers(ctx));

  const card = document.getElementById('supplier-table-card');
  card?.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-supp-act]');
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      const supplier = (ctx.db.suppliers ?? []).find((item) => item.id === action.dataset.id);
      if (!supplier) return;
      if (action.dataset.suppAct === 'edit') {
        openSupplierDrawer(ctx, supplier);
        return;
      }
      if (action.dataset.suppAct === 'deactivate') {
        const ok = await confirmAction({
          title: 'Nonaktifkan supplier?',
          message: `${supplier.name} akan berstatus Nonaktif. Riwayat PO, tagihan, dan performa tetap tersimpan, tetapi supplier tidak dapat dipilih untuk PO baru.`,
          confirmLabel: 'Nonaktifkan',
          tone: 'danger',
        });
        if (!ok) return;
        ctx.store.update((db) => setSupplierStatus(db, { id: supplier.id, status: 'inactive', user: ctx.user }));
        toast('Supplier dinonaktifkan.', { tone: 'success' });
        return;
      }
      if (action.dataset.suppAct === 'activate') {
        ctx.store.update((db) => setSupplierStatus(db, { id: supplier.id, status: 'active', user: ctx.user }));
        toast('Supplier diaktifkan kembali.', { tone: 'success' });
      }
      return;
    }
    const pageBtn = event.target.closest('[data-sup-page]');
    if (pageBtn) {
      event.preventDefault();
      const page = Number(pageBtn.dataset.supPage);
      if (!Number.isFinite(page)) return;
      listState.page = page;
      renderListBody(ctx);
      document.getElementById('supplier-table-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (event.target.closest('a[href]')) return;
    const target = event.target.closest('[data-href]');
    if (target) window.location.hash = target.dataset.href.replace('#', '');
  });
  card?.addEventListener('keydown', (event) => {
    if (!['Enter', ' '].includes(event.key)) return;
    if (event.target.closest('button, a, input, select, textarea')) return;
    const target = event.target.closest('[data-href]');
    if (!target) return;
    event.preventDefault();
    window.location.hash = target.dataset.href.replace('#', '');
  });
}
