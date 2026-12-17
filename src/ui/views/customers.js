/** Pelanggan: master customer, CRM, sample, deposit, riwayat. */

import {
  esc, icon, fmt, badge, toast, openModal, openDrawer, field, confirmAction, downloadFile, toCsv,
} from '../dom.js';
import { byId, peekId, todayJakarta } from '../../domain/core.js';
import {
  CRM_STAGE, CUSTOMER_STATUS, SAMPLE_MODE, createCustomer, createDeposit, createSample, customerReceivable,
  customersForCompany, depositBalance, isCustomerActive, linkSampleToInvoice, logActivity, refundDeposit, updateCustomer,
} from '../../domain/crm.js';
import { invoiceOutstanding, invoiceStatusLabel } from '../../domain/sales.js';
import { openStockShare } from './inventory.js';
import { PROJECT_STATUS } from '../../domain/projects.js';
import { settingsOf } from '../../domain/settings.js';
import { buildCustomerPlanFromRows, importCustomerPlan } from '../../domain/customer-plan.js';
import { readExcelRows } from '../excel.js';
import { pageHead, statCard, can } from './common.js';

const PAGE_SIZE = 10;
const listState = { q: '', status: 'all', type: 'all', page: 1, filterOpen: false };
const ACTIVITY_LABELS = {
  telepon: 'Telepon',
  kunjungan: 'Kunjungan',
  whatsapp: 'WhatsApp',
  catatan: 'Catatan',
  sample: 'Sample',
  deposit: 'Deposit',
  refund: 'Refund',
  konversi: 'Konversi',
  pembelian: 'Pembelian',
  penjualan: 'Penjualan',
};

function customerType(c) {
  if (c.internal) return { key: 'internal', label: 'Internal', tone: 'navy' };
  const name = String(c.name ?? '').trim();
  const company = String(c.company ?? '').trim();
  const personalCompany = /^(rumah pribadi|pribadi|individu|perorangan|perumahan)$/i.test(company);
  const companyLike = company && company.toLowerCase() !== name.toLowerCase() && !personalCompany;
  const businessName = /^(pt|cv|ud|pd|fa|tbk|toko|hotel|butik|klinik|graha|yayasan|restoran|kafe|apartemen|mall|ruko|toserba|minimarket|kantor|perusahaan|pabrik|showroom)\b/i.test(name);
  if (companyLike || businessName) return { key: 'perusahaan', label: 'Perusahaan', tone: 'ok' };
  return { key: 'individu', label: 'Individu', tone: 'warn' };
}

function customerCode(c) {
  return String(c.externalCode || c.id);
}

function lastActivity(c) {
  const activities = Array.isArray(c.activities) ? c.activities : [];
  const latest = activities.reduce((best, item) => {
    if (!best) return item;
    const a = `${item.at ?? ''}|${item.date ?? ''}`;
    const b = `${best.at ?? ''}|${best.date ?? ''}`;
    return a > b ? item : best;
  }, null);
  if (latest) {
    const label = ACTIVITY_LABELS[latest.type] ?? latest.type ?? 'Aktivitas';
    const note = String(latest.note ?? '').trim();
    const date = latest.date || (latest.at ? String(latest.at).slice(0, 10) : '');
    return { label: note ? `${label}: ${note}` : label, date };
  }
  if (c.followUpDate || c.nextAction) {
    return {
      label: c.nextAction ? `Follow-up: ${c.nextAction}` : 'Follow-up direncanakan',
      date: c.followUpDate || '',
    };
  }
  return null;
}

function filteredCustomers(ctx) {
  const visible = customersForCompany(ctx.db, ctx.companyId);
  const q = listState.q.trim().toLowerCase();
  return visible
    .filter((c) => {
      if (listState.status === 'active' && !isCustomerActive(c)) return false;
      if (listState.status === 'inactive' && isCustomerActive(c)) return false;
      if (listState.type !== 'all' && customerType(c).key !== listState.type) return false;
      if (!q) return true;
      const haystack = [
        c.id, c.externalCode, c.name, c.company, c.contactName, c.phone, c.whatsapp, c.email, c.address, c.city, c.notes,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const activeOrder = Number(!isCustomerActive(a)) - Number(!isCustomerActive(b));
      if (activeOrder) return activeOrder;
      return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'id', { sensitivity: 'base' })
        || String(a.id).localeCompare(String(b.id));
    });
}

function filterCount() {
  return Number(listState.status !== 'all') + Number(listState.type !== 'all');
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

function actionsHtml(role, c) {
  const active = isCustomerActive(c);
  const buttons = [];
  buttons.push(`<a class="icon-btn" href="#/pelanggan/${esc(c.id)}" aria-label="Lihat ${esc(c.name)}" title="Lihat detail">${icon('eye')}</a>`);
  if (can(role, 'customer.edit')) {
    buttons.push(`<button class="icon-btn" type="button" data-cust-act="edit" data-id="${esc(c.id)}" aria-label="Edit ${esc(c.name)}" title="Edit">${icon('pencil')}</button>`);
    if (!c.internal) {
      buttons.push(active
        ? `<button class="icon-btn cust-act-danger" type="button" data-cust-act="deactivate" data-id="${esc(c.id)}" aria-label="Nonaktifkan ${esc(c.name)}" title="Nonaktifkan">${icon('trash')}</button>`
        : `<button class="icon-btn" type="button" data-cust-act="activate" data-id="${esc(c.id)}" aria-label="Aktifkan ${esc(c.name)}" title="Aktifkan kembali">${icon('refresh')}</button>`);
    }
  }
  return `<div class="cust-actions">${buttons.join('')}</div>`;
}

function rowsHtml(role, rows) {
  if (!rows.length) {
    return `<tr><td colspan="11"><div class="empty">${icon('users')}<strong>Belum ada customer</strong><p>Ubah kata kunci/filter atau tambah customer baru.</p></div></td></tr>`;
  }
  return rows.map((c) => {
    const type = customerType(c);
    const status = CUSTOMER_STATUS[isCustomerActive(c) ? 'active' : 'inactive'];
    const activity = lastActivity(c);
    const meta = [c.company && c.company !== c.name ? c.company : '', c.shared ? 'Dibagi antar-PT' : ''].filter(Boolean).join(' · ');
    return `<tr data-href="#/pelanggan/${esc(c.id)}" tabindex="0" role="link">
      <td>${badge(type.label, type.tone, { dot: false })}</td>
      <td><span class="mono small strong">${esc(customerCode(c))}</span></td>
      <td><strong>${esc(c.name)}</strong>${meta ? `<div class="xs muted">${esc(meta)}</div>` : ''}</td>
      <td class="small">${c.address ? esc(c.address) : '<span class="muted">—</span>'}${c.city ? `<div class="xs muted">${esc(c.city)}</div>` : ''}</td>
      <td class="small">${esc(c.contactName || '—')}</td>
      <td class="small nowrap">${esc(c.phone || c.whatsapp || '—')}</td>
      <td>${badge(status.label, status.tone, { dot: false })}</td>
      <td class="cust-activity">${activity
        ? `<span class="act-text small" title="${esc(activity.label)}">${esc(activity.label)}</span><div class="xs muted">${esc(activity.date || '')}</div>`
        : '<span class="xs muted">Belum ada aktivitas</span>'}</td>
      <td class="small">${esc(c.createdByName || 'Sistem')}</td>
      <td class="small nowrap">${c.updatedAt ? esc(fmt.datetime(c.updatedAt)) : '<span class="muted">—</span>'}</td>
      <td class="right">${actionsHtml(role, c)}</td>
    </tr>`;
  }).join('');
}

function cardsHtml(role, rows) {
  if (!rows.length) {
    return `<div class="empty">${icon('users')}<strong>Belum ada customer</strong><p>Ubah kata kunci/filter atau tambah customer baru.</p></div>`;
  }
  return rows.map((c) => {
    const type = customerType(c);
    const status = CUSTOMER_STATUS[isCustomerActive(c) ? 'active' : 'inactive'];
    const activity = lastActivity(c);
    return `<div class="roll-card cust-card" data-href="#/pelanggan/${esc(c.id)}" role="link" tabindex="0">
      <div class="top">
        <span class="id">${esc(customerCode(c))}</span>
        <span class="row" style="gap:4px">${badge(type.label, type.tone, { dot: false })}${badge(status.label, status.tone, { dot: false })}</span>
      </div>
      <div class="small strong">${esc(c.name)}</div>
      <div class="xs muted">${esc([c.company && c.company !== c.name ? c.company : '', c.contactName, c.phone || c.whatsapp].filter(Boolean).join(' · ') || '—')}</div>
      <div class="xs muted">${esc([c.address, c.city].filter(Boolean).join(' · ') || 'Alamat belum diisi')}</div>
      <div class="cust-card-meta">
        <div class="kv"><span>Aktivitas terakhir</span><strong class="xs">${activity ? esc(activity.label) : 'Belum ada aktivitas'}</strong>${activity?.date ? `<span class="xs muted">${esc(activity.date)}</span>` : ''}</div>
        <div class="kv"><span>Diedit pada</span><strong class="xs">${c.updatedAt ? esc(fmt.datetime(c.updatedAt)) : '—'}</strong></div>
      </div>
      <div class="cust-card-actions">${actionsHtml(role, c)}</div>
    </div>`;
  }).join('');
}

function pagerHtml(data) {
  const info = `Menampilkan ${data.start.toLocaleString('id-ID')}–${data.end.toLocaleString('id-ID')} dari ${data.total.toLocaleString('id-ID')} data`;
  if (data.totalPages <= 1) return `<div class="cust-pagination"><span class="xs muted">${info}</span></div>`;
  const pages = pageNumbers(data.page, data.totalPages).map((item) => (
    item === 'gap'
      ? '<span class="pager-gap" aria-hidden="true">…</span>'
      : `<button class="pager-btn ${item === data.page ? 'active' : ''}" type="button" data-cust-page="${item}" ${item === data.page ? 'aria-current="page"' : ''} aria-label="Halaman ${item}">${item}</button>`
  )).join('');
  return `<div class="cust-pagination">
    <span class="xs muted">${info}</span>
    <div class="pager" aria-label="Navigasi halaman customer">
      <button class="pager-btn" type="button" data-cust-page="${data.page - 1}" ${data.page === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">‹</button>
      ${pages}
      <button class="pager-btn" type="button" data-cust-page="${data.page + 1}" ${data.page === data.totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">›</button>
    </div>
  </div>`;
}

function renderListBody(ctx) {
  const data = pageData(filteredCustomers(ctx));
  const rows = document.getElementById('cust-rows');
  if (rows) rows.innerHTML = rowsHtml(ctx.role, data.pageRows);
  const cards = document.getElementById('cust-cards');
  if (cards) cards.innerHTML = cardsHtml(ctx.role, data.pageRows);
  const pager = document.getElementById('cust-pagination');
  if (pager) pager.innerHTML = pagerHtml(data);
  const count = document.getElementById('cust-filter-count');
  if (count) count.textContent = filterCount() ? ` (${filterCount()})` : '';
}

export function render(ctx) {
  if (ctx.route.id) return renderDetail(ctx);

  const { db, role } = ctx;
  const visible = customersForCompany(db, ctx.companyId);
  const activeCount = visible.filter(isCustomerActive).length;
  const inactiveCount = visible.length - activeCount;
  const data = pageData(filteredCustomers(ctx));
  const activeFilters = filterCount();

  return `
    <div class="page-head cust-head">
      <div>
        <h1>Master Customer</h1>
        <nav class="cust-crumb" aria-label="Breadcrumb">
          <a href="#/master">${icon('home')} Master Data</a>
          <span aria-hidden="true">›</span>
          <span>Customer</span>
        </nav>
      </div>
      <div class="page-actions">
        ${can(role, 'customer.create') ? `<button class="btn" type="button" data-act="import-customers">${icon('upload')} Import</button>` : ''}
        <button class="btn" type="button" data-act="export-customers">${icon('download')} Export</button>
        ${can(role, 'customer.create') ? `<button class="btn btn-primary" type="button" data-act="new-customer">${icon('plus')} Tambah Customer</button>` : ''}
      </div>
    </div>

    <div class="cust-kpis">
      <div class="cust-kpi total">
        <span class="cust-kpi-icon">${icon('users')}</span>
        <div><div class="label">Total Customer</div><div class="value">${visible.length.toLocaleString('id-ID')}</div></div>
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

    <section class="card cust-card-wrap" id="cust-table-card">
      <div class="cust-toolbar">
        <div class="search cust-search">
          ${icon('search')}
          <input class="input" id="cust-search" type="search" placeholder="Cari kode, nama, alamat, atau kontak..." value="${esc(listState.q)}" aria-label="Cari customer" />
        </div>
        <button class="btn cust-filter-btn" type="button" data-act="toggle-filter" aria-expanded="${listState.filterOpen ? 'true' : 'false'}" aria-controls="cust-filter-panel">${icon('filter')} Filter<span class="cust-filter-count" id="cust-filter-count">${activeFilters ? ` (${activeFilters})` : ''}</span></button>
      </div>
      <div class="cust-filter-panel" id="cust-filter-panel" ${listState.filterOpen ? '' : 'hidden'}>
        <div class="field">
          <label for="cust-filter-status">Status</label>
          <select class="select" id="cust-filter-status">
            <option value="all" ${listState.status === 'all' ? 'selected' : ''}>Semua status</option>
            <option value="active" ${listState.status === 'active' ? 'selected' : ''}>Aktif</option>
            <option value="inactive" ${listState.status === 'inactive' ? 'selected' : ''}>Nonaktif</option>
          </select>
        </div>
        <div class="field">
          <label for="cust-filter-type">Tipe</label>
          <select class="select" id="cust-filter-type">
            <option value="all" ${listState.type === 'all' ? 'selected' : ''}>Semua tipe</option>
            <option value="perusahaan" ${listState.type === 'perusahaan' ? 'selected' : ''}>Perusahaan</option>
            <option value="individu" ${listState.type === 'individu' ? 'selected' : ''}>Individu</option>
            <option value="internal" ${listState.type === 'internal' ? 'selected' : ''}>Internal</option>
          </select>
        </div>
        <button class="btn btn-ghost" type="button" data-act="reset-customer-filter">Reset</button>
      </div>
      <div class="table-wrap desktop-table">
        <table class="data cust-table">
          <thead><tr>
            <th>Tipe</th><th>Kode Customer</th><th>Nama Customer</th><th>Alamat</th><th>Kontak Person</th><th>No. Telp</th><th>Status</th><th>Aktivitas Terakhir</th><th>Dibuat Oleh</th><th>Diedit Pada</th><th class="right">Aksi</th>
          </tr></thead>
          <tbody id="cust-rows">${rowsHtml(role, data.pageRows)}</tbody>
        </table>
      </div>
      <div class="mobile-cards" id="cust-cards">${cardsHtml(role, data.pageRows)}</div>
      <div id="cust-pagination">${pagerHtml(data)}</div>
    </section>`;
}

function renderDetail(ctx) {
  const { db, role, route } = ctx;
  const c = customersForCompany(db, ctx.companyId).find((x) => x.id === route.id);
  if (!c) return `${pageHead({ title: 'Tidak ditemukan' })}<div class="notice notice-danger">${icon('alert')}<div>Pelanggan ${esc(route.id)} tidak ada.</div></div>`;

  const projects = db.projects.filter((p) => p.customerId === c.id);
  const invoices = db.invoices.filter((i) => i.customerId === c.id);
  const samples = db.samples.filter((s) => s.customerId === c.id);
  const deposits = db.deposits.filter((d) => d.customerId === c.id);
  const sampleQtyMm = samples.reduce((a, s) => a + (Number(s.qtyMm) || 0), 0);
  const samplePieces = samples.reduce((a, s) => a + (Number(s.pieces) || 0), 0);
  const sampleConverted = samples.filter((s) => s.linkedInvoiceId).length;
  const purchaseTotal = invoices.filter((i) => i.status === 'posted').reduce((a, i) => a + i.total, 0);
  const receivable = customerReceivable(db, c.id);
  const openDeposit = deposits.reduce((a, d) => a + depositBalance(d), 0);

  const active = isCustomerActive(c);
  const statusInfo = CUSTOMER_STATUS[active ? 'active' : 'inactive'];
  const actions = [];
  if (can(role, 'customer.edit')) actions.push(`<button class="btn" data-act="edit">${icon('settings')} Edit</button>`);
  if (active && can(role, 'sample.create')) actions.push(`<button class="btn" data-act="new-sample">${icon('spark')} Beri buku sample</button>`);
  if (can(role, 'stock.view')) actions.push(`<button class="btn" data-act="share-stock">${icon('phone')} Info stok WA</button>`);
  if (active && can(role, 'deposit.create')) actions.push(`<button class="btn btn-primary" data-act="new-deposit">${icon('wallet')} Terima deposit</button>`);
  if (can(role, 'customer.edit')) actions.push(`<button class="btn" data-act="log">${icon('plus')} Catat aktivitas</button>`);

  return `
    <div class="page-head">
      <div>
        <a class="small strong" href="#/pelanggan">← Semua pelanggan</a>
        <div class="row" style="margin-top:6px"><h1>${esc(c.name)}</h1>${badge(statusInfo.label, statusInfo.tone, { dot: false })} ${badge(CRM_STAGE[c.stage]?.label ?? c.stage, CRM_STAGE[c.stage]?.tone ?? 'muted')}</div>
        <p class="sub">${esc(c.company || '')} ${c.city ? `· ${esc(c.city)}` : ''} · PIC sales ${esc(byId(db.users, c.salespersonId)?.name ?? '—')}${c.contactName ? ` · PIC terima ${esc(c.contactName)}` : ''}</p>
      </div>
      <div class="page-actions">${actions.join('')}</div>
    </div>
    ${!isCustomerActive(c) ? `<div class="notice notice-warn" style="margin-bottom:14px">${icon('alert')}<div><strong>Pelanggan nonaktif.</strong> Riwayat, piutang, dan deposit tetap tersimpan. Aktifkan kembali melalui Edit atau tombol aktifkan di daftar customer untuk membuat transaksi baru.</div></div>` : ''}

    <div class="grid grid-main">
      <div class="stack">
        <section class="card">
          <div class="card-head"><div><h2>Proyek</h2><p>Riwayat proyek dan status material.</p></div><span class="badge no-dot">${projects.length}</span></div>
          ${projects.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Proyek</th><th>Target</th><th>Status</th></tr></thead>
            <tbody>${projects.map((p) => `<tr data-href="#/proyek/${p.id}" tabindex="0" role="link">
              <td><strong>${esc(p.name)}</strong><div class="xs muted">${esc(p.id)} · ${esc(p.location)}</div></td>
              <td>${esc(p.targetDate)}</td>
              <td>${badge(PROJECT_STATUS[p.status]?.label ?? p.status, PROJECT_STATUS[p.status]?.tone ?? 'muted')}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('layers')}<strong>Belum ada proyek</strong></div>`}
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Faktur & pembayaran</h2><p>Saldo dihitung dari pembayaran dan kredit.</p></div><span class="badge no-dot">${invoices.length}</span></div>
          ${invoices.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Faktur</th><th>Tanggal</th><th class="num">Total</th><th class="num">Sisa</th><th>Status</th></tr></thead>
            <tbody>${invoices.map((inv) => `<tr data-href="#/penjualan/${inv.id}" tabindex="0" role="link">
              <td class="mono">${esc(inv.id)}</td><td>${esc(inv.date)}</td>
              <td class="num">${fmt.money(inv.total)}</td><td class="num">${fmt.money(invoiceOutstanding(inv))}</td>
              <td>${badge(invoiceStatusLabel(inv), invoiceOutstanding(inv) ? 'warn' : 'ok')}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('receipt')}<strong>Belum ada faktur</strong></div>`}
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Buku sample</h2><p>${samples.length} buku sample · ${samplePieces ? `${samplePieces} pcs` : fmt.m(sampleQtyMm)} · ${sampleConverted} berujung pembelian · total pembelian ${fmt.money(purchaseTotal)}.</p></div><span class="badge no-dot">${samples.length}</span></div>
          ${samples.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Buku sample</th><th>Koleksi / stok</th><th class="num">Qty</th><th>Jenis</th><th>Hasil</th><th><span class="sr-only">Aksi</span></th></tr></thead>
            <tbody>${samples.map((s) => {
              const sku = byId(db.skus, s.skuId);
              const collection = byId(db.collections, s.collectionId ?? sku?.collectionId);
              const roll = db.rolls.find((r) => r.id === s.rollId);
              const linked = s.linkedInvoiceId;
              return `<tr>
                <td><strong>${esc(collection?.name ?? sku?.collectionName)} ${s.stockId ? '· buku sample' : ''}</strong><div class="xs muted">${esc(s.id)} · ${esc(s.date)}</div></td>
                <td>${s.stockId ? `<span class="mono xs">${esc(s.stockId)}</span><div class="xs muted">stok pabrik</div>` : `<a class="mono xs" href="#/stok/${s.rollId}">${esc(s.rollId)}</a><div class="xs muted">${esc(roll?.lot ?? '')}</div>`}</td>
                <td class="num">${s.stockId ? '1 pcs' : fmt.m(s.qtyMm)}</td>
                <td>${badge(SAMPLE_MODE[s.mode].label, SAMPLE_MODE[s.mode].tone)}</td>
                <td>${linked ? `<a class="xs strong" href="#/penjualan/${linked}">${esc(linked)}</a>` : badge('Belum beli', 'muted')}</td>
                <td class="right">${!linked && can(role, 'sample.create') ? `<button class="btn btn-sm" data-act="link-sample" data-id="${s.id}">Kaitkan</button>` : ''}</td>
              </tr>`;
            }).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('spark')}<strong>Belum ada buku sample</strong></div>`}
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Deposit</h2><p>Kewajiban, bukan pendapatan. Refund dan pemakaian tidak boleh dobel.</p></div></div>
          <div class="card-pad">
            ${deposits.length ? `<div class="stack">
              ${deposits.map((d) => `<div>
                <div class="row-between">
                  <div><strong class="small">${esc(d.id)}</strong> · ${badge(d.kind === 'sample' ? 'Buku sample' : 'Indent', d.kind === 'sample' ? 'copper' : 'info')}
                    <div class="xs muted">${esc(d.note)} · diterima ${esc(d.receivedAt)}</div>
                  </div>
                  <div class="right">
                    <div class="strong num">${fmt.money(depositBalance(d))}</div>
                    <div class="xs muted">dari ${fmt.money(d.amount)}</div>
                  </div>
                </div>
                <div class="row" style="margin-top:6px">
                  ${depositBalance(d) > 0 && can(role, 'deposit.create') ? `<button class="btn btn-sm" data-act="refund" data-id="${d.id}">Refund</button>` : ''}
                  <span class="xs muted">${d.ledger.map((l) => `${l.type} ${fmt.money(l.amount)}`).join(' · ')}</span>
                </div>
              </div>`).join('')}
            </div>` : '<p class="small muted">Belum ada deposit.</p>'}
          </div>
        </section>

        <section class="card card-pad">
          <h2>Aktivitas</h2>
          <ul class="timeline" style="margin-top:10px">
            ${(c.activities ?? []).map((a) => `<li><div class="t-head"><strong>${esc(ACTIVITY_LABELS[a.type] ?? a.type)}</strong><time>${esc(a.date)}</time></div><div class="t-body">${esc(a.note)} · ${esc(a.by)}</div></li>`).join('') || '<li class="muted small">Belum ada aktivitas.</li>'}
          </ul>
        </section>
      </div>

      <div class="stack">
        <section class="card card-pad">
          <div class="row">
            <div class="stat" style="flex:1;border:0;padding:0;box-shadow:none"><div class="label">Piutang</div><div class="value" style="font-size:1.25rem">${fmt.money(receivable)}</div></div>
            <div class="stat" style="flex:1;border:0;padding:0;box-shadow:none"><div class="label">Deposit</div><div class="value" style="font-size:1.25rem">${fmt.money(openDeposit)}</div></div>
          </div>
          <hr class="divider" />
          <div class="stack-sm">
            <div class="row-between"><span class="small muted">PIC penerimaan</span><span class="small">${esc(c.contactName || '—')}</span></div>
            <div class="row-between"><span class="small muted">Kode pelanggan</span><span class="small mono">${esc(c.externalCode || c.id)}</span></div>
            <div class="row-between"><span class="small muted">Tipe</span><span class="small">${esc(customerType(c).label)}</span></div>
            <div class="row-between"><span class="small muted">Status</span><span class="small">${badge(statusInfo.label, statusInfo.tone, { dot: false })}</span></div>
            <div class="row-between"><span class="small muted">Dibuat oleh</span><span class="small">${esc(c.createdByName || 'Sistem')}</span></div>
            <div class="row-between"><span class="small muted">Diedit pada</span><span class="small">${c.updatedAt ? esc(fmt.datetime(c.updatedAt)) : '—'}</span></div>
            <div class="row-between"><span class="small muted">NPWP</span><span class="small mono">${esc(c.npwp || '-')}</span></div>
            <div class="row-between"><span class="small muted">Telepon</span><span class="small">${esc(c.phone || '-')}</span></div>
            <div class="row-between"><span class="small muted">WhatsApp</span><span class="small">${esc(c.whatsapp || c.phone || '—')}</span></div>
            <div class="row-between"><span class="small muted">Email</span><span class="small">${esc(c.email || '—')}</span></div>
            <div class="row-between"><span class="small muted">Alamat</span><span class="small right">${esc(c.address || '—')}</span></div>
            <div class="row-between"><span class="small muted">Kota</span><span class="small">${esc(c.city || '—')}</span></div>
            <div class="row-between"><span class="small muted">Aksi berikutnya</span><span class="small">${esc(c.nextAction || '—')}</span></div>
            <div class="row-between"><span class="small muted">Follow-up</span><span class="small">${esc(c.followUpDate || '—')}</span></div>
          </div>
          ${c.notes ? `<hr class="divider" /><p class="small muted">${esc(c.notes)}</p>` : ''}
        </section>

        <section class="card card-pad">
          <div class="row-between">
            <div><h2>Lokasi pengiriman</h2><p class="xs muted">${esc(c.address || 'Alamat belum diisi')}${c.city ? ` · ${esc(c.city)}` : ''}</p></div>
            ${c.address ? `<a class="btn btn-sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}" target="_blank" rel="noopener">${icon('pin')} Buka Maps</a>` : ''}
          </div>
          ${c.address ? `<iframe class="customer-map" title="Peta lokasi pengiriman ${esc(c.name)}" loading="lazy" src="https://www.google.com/maps?q=${encodeURIComponent(c.address)}&output=embed"></iframe>` : '<p class="small muted" style="margin-top:10px">Tambahkan alamat untuk menampilkan peta.</p>'}
          <div class="row-between" style="margin-top:10px"><span class="small muted">PIC penerimaan</span><span class="small strong">${esc(c.contactName || '—')}</span></div>
        </section>

        <section class="card card-pad">
          <h2>Kebijakan deposit</h2>
          <ul class="small muted" style="padding-left:16px;margin:8px 0 0;line-height:1.6">
            <li>Deposit masuk sebagai kewajiban, bukan omzet.</li>
            <li>Refund buku sample butuh pembelian yang dikaitkan.</li>
            <li>Nilai yang sudah dipakai tidak bisa direfund lagi.</li>
          </ul>
        </section>
      </div>
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function openCustomerDrawer(ctx, c = null) {
  const editing = Boolean(c);
  const code = editing ? customerCode(c) : peekId(ctx.db, 'customer', 'CUS', 4);
  const val = (key, fallback = '') => esc(c?.[key] ?? fallback);
  const active = isCustomerActive(c);
  openDrawer({
    title: editing ? 'Edit Customer' : 'Tambah Customer',
    description: editing
      ? 'Perbarui data master customer. Status Nonaktif menyimpan riwayat tanpa mengizinkan transaksi baru.'
      : 'Lengkapi data customer. Kode customer dibuat otomatis oleh sistem.',
    submitLabel: 'Simpan',
    cancelLabel: 'Batal',
    body: `<div class="form-grid drawer-form">
      ${field('Kode Customer', `<input class="input" value="${esc(code)}" readonly />`, { hint: editing ? 'Kode sistem / kode eksternal customer.' : 'Otomatis oleh sistem.' })}
      ${field('Nama Customer *', `<input class="input" name="name" value="${val('name')}" required autocomplete="off" />`)}
      ${field('Perusahaan', `<input class="input" name="company" value="${val('company')}" />`)}
      ${field('Kontak Person', `<input class="input" name="contactName" value="${val('contactName')}" placeholder="Nama PIC" />`)}
      ${field('No. Telepon', `<input class="input" name="phone" value="${val('phone')}" inputmode="tel" />`)}
      ${field('WhatsApp', `<input class="input" name="whatsapp" value="${val('whatsapp', c?.phone ?? '')}" placeholder="08xx-xxxx-xxxx" inputmode="tel" />`)}
      ${field('Email', `<input class="input" type="email" name="email" value="${val('email')}" />`)}
      ${field('Kota', `<input class="input" name="city" value="${val('city')}" />`)}
      ${field('Status *', `<select class="select" name="status"><option value="active" ${active ? 'selected' : ''}>Aktif</option><option value="inactive" ${!active ? 'selected' : ''}>Nonaktif</option></select>`)}
      ${field('Stage CRM', `<select class="select" name="stage">${Object.entries(CRM_STAGE).map(([k, stage]) => `<option value="${k}" ${(c?.stage ?? 'prospek') === k ? 'selected' : ''}>${esc(stage.label)}</option>`).join('')}</select>`)}
      ${field('NPWP (opsional)', `<input class="input" name="npwp" value="${val('npwp')}" placeholder="00.000.000.0-000.000" maxlength="24" />`, { hint: 'Dipakai untuk faktur pajak. Boleh dikosongkan.' })}
      ${field('Alamat', `<textarea class="textarea" name="address" rows="3" placeholder="Alamat lengkap pengiriman">${val('address')}</textarea>`, { full: true })}
      ${field('Aksi berikutnya', `<input class="input" name="nextAction" value="${val('nextAction')}" />`, { full: true })}
      ${field('Tanggal follow-up', `<input class="input" type="date" name="followUpDate" value="${val('followUpDate')}" />`)}
      ${field('Catatan', `<input class="input" name="notes" value="${val('notes')}" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      const payload = {
        name: form.name.value.trim(),
        company: form.company.value.trim(),
        contactName: form.contactName.value.trim(),
        phone: form.phone.value.trim(),
        whatsapp: form.whatsapp.value.trim(),
        email: form.email.value.trim(),
        city: form.city.value.trim(),
        status: form.status.value === 'inactive' ? 'inactive' : 'active',
        stage: form.stage.value,
        npwp: form.npwp.value,
        address: form.address.value.trim(),
        nextAction: form.nextAction.value.trim(),
        followUpDate: form.followUpDate.value,
        notes: form.notes.value.trim(),
      };
      if (!payload.name) throw new Error('Nama customer wajib diisi.');
      if (!payload.whatsapp && payload.phone) payload.whatsapp = payload.phone;
      if (editing) {
        ctx.store.update((db) => updateCustomer(db, { id: c.id, user: ctx.user, patch: payload }));
        close();
        toast('Profil customer diperbarui.', { tone: 'success' });
        return;
      }
      const created = ctx.store.update((db) => createCustomer(db, {
        ...payload,
        companyId: ctx.companyId,
        salespersonId: ctx.user.id,
      }, ctx.user));
      close();
      window.location.hash = `#/pelanggan/${created.id}`;
      toast('Customer dibuat.', { tone: 'success' });
    },
  });
}

function exportCustomers(ctx) {
  const rows = filteredCustomers(ctx);
  const data = [
    ['Kode Customer', 'Nama Customer', 'Perusahaan', 'Tipe', 'Kontak Person', 'No. Telepon', 'WhatsApp', 'Email', 'Alamat', 'Kota', 'Status', 'Stage', 'Aktivitas Terakhir', 'Dibuat Oleh', 'Diedit Pada'],
    ...rows.map((c) => {
      const activity = lastActivity(c);
      return [
        customerCode(c), c.name ?? '', c.company ?? '', customerType(c).label, c.contactName ?? '',
        c.phone ?? '', c.whatsapp ?? '', c.email ?? '', c.address ?? '', c.city ?? '',
        isCustomerActive(c) ? 'Aktif' : 'Nonaktif',
        CRM_STAGE[c.stage]?.label ?? c.stage ?? '',
        activity ? `${activity.label}${activity.date ? ` (${activity.date})` : ''}` : '',
        c.createdByName ?? 'Sistem',
        c.updatedAt ? fmt.datetime(c.updatedAt) : '',
      ];
    }),
  ];
  downloadFile(`lavishome-customer-${todayJakarta()}.csv`, toCsv(data), 'text/csv');
  toast(`${rows.length.toLocaleString('id-ID')} data customer diekspor.`, { tone: 'success' });
}

function openSample(ctx, c) {
  const { db } = ctx;
  const stocks = (db.sampleStocks ?? []).filter((s) => s.qty > 0);
  if (!stocks.length) {
    toast('Belum ada stok buku sample dari pabrik.', { tone: 'error' });
    return;
  }
  const stockOptions = stocks.map((s) => {
    const collection = byId(db.collections, s.collectionId);
    return `<option value="${s.id}">${esc(collection?.name)} · ${esc(collection?.clothType)} · stok ${s.qty} pcs</option>`;
  }).join('');

  openModal({
    title: 'Beri buku sample',
    description: 'Buku sample dari pabrik per koleksi. Stok buku sample berkurang; roll tidak dipotong.',
    body: `
      ${field('Buku sample koleksi', `<select class="select" name="stock">${stockOptions}</select>`)}
      ${field('Jenis buku sample', `<select class="select" name="mode"><option value="free">Gratis</option><option value="paid">Berbayar</option><option value="deposit" ${settingsOf(db).sampleDepositRequired ? 'selected' : ''}>Deposit refundable</option></select>`)}
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="0" />`, { hint: 'Kosongkan untuk memakai harga buku sample / deposit koleksi.' })}
      ${field('Catatan', `<input class="input" name="notes" placeholder="Permintaan customer, ruangan, follow-up" />`)}
    `,
    onMount(form) {
      const selected = () => stocks.find((s) => s.id === form.stock.value) ?? stocks[0];
      const syncAmount = () => {
        const stock = selected();
        form.amount.value = form.mode.value === 'paid'
          ? (stock.samplePrice ?? 0)
          : form.mode.value === 'deposit' ? (stock.sampleDeposit ?? 0) : 0;
      };
      form.stock.addEventListener('change', syncAmount);
      form.mode.addEventListener('change', syncAmount);
    },
    onSubmit(form, close) {
      const mode = form.mode.value;
      const amount = Number(String(form.amount.value).replace(/\D/g, '')) || 0;
      ctx.store.update((db) => createSample(db, {
        customerId: c.id,
        fromStockId: form.stock.value,
        mode,
        amount,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast('Buku sample diberikan; stok dan riwayat pelanggan diperbarui.', { tone: 'success' });
    },
  });
}

function openDeposit(ctx, c) {
  openModal({
    title: 'Terima deposit',
    description: 'Deposit dicatat sebagai kewajiban dan dialokasikan ke faktur saat tersedia.',
    body: `
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" placeholder="0" />`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Catatan', `<input class="input" name="note" placeholder="Contoh: DP indent Luna-02" />`)}
    `,
    onSubmit(form, close) {
      const amount = Number(String(form.amount.value).replace(/\D/g, ''));
      ctx.store.update((db) => createDeposit(db, {
        customerId: c.id,
        kind: 'indent',
        amount,
        date: form.date.value,
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast('Deposit dicatat sebagai kewajiban.', { tone: 'success' });
    },
  });
}

function openRefund(ctx, c, deposit) {
  const balance = depositBalance(deposit);
  const sample = deposit.sampleId ? ctx.db.samples.find((s) => s.id === deposit.sampleId) : null;
  const linked = sample?.linkedInvoiceId;
  openModal({
    title: `Refund ${deposit.id}`,
    description: `Saldo deposit ${fmt.money(balance)}.`,
    submitLabel: 'Proses refund',
    body: `
      ${deposit.kind === 'sample' && !linked ? `<div class="notice notice-danger" style="margin-bottom:10px">${icon('alert')}<div>Belum ada pembelian terkait. Refund buku sample diblokir sampai buku sample dikaitkan ke faktur.</div></div>` : ''}
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${String(balance)}" />`)}
      ${field('Alasan', `<input class="input" name="reason" placeholder="Wajib diisi" />`)}
      <div class="notice notice-info" style="margin-top:10px">${icon('alert')}<div>Refund tidak boleh melebihi saldo dan tidak boleh tumpang tindih dengan pemakaian deposit.</div></div>
    `,
    onSubmit(form, close) {
      const amount = Number(String(form.amount.value).replace(/\D/g, ''));
      ctx.store.update((db) => refundDeposit(db, {
        depositId: deposit.id,
        amount,
        reason: form.reason.value,
        user: ctx.user,
      }));
      close();
      toast('Refund dicatat pada ledger deposit.', { tone: 'success' });
    },
  });
}

function openLinkSample(ctx, c, sample) {
  const invoices = ctx.db.invoices.filter((i) => i.customerId === c.id && i.status === 'posted' && i.date >= sample.date);
  if (!invoices.length) {
    toast('Belum ada faktur terbit setelah tanggal buku sample untuk dikaitkan.', { tone: 'error' });
    return;
  }
  openModal({
    title: `Kaitkan buku sample ${sample.id}`,
    description: 'Konversi buku sample ke pembelian yang benar-benar terjadi.',
    body: field('Faktur', `<select class="select" name="invoice">${invoices.map((i) => `<option value="${i.id}">${esc(i.id)} · ${esc(i.date)} · ${fmt.money(i.total)}</option>`).join('')}</select>`),
    onSubmit(form, close) {
      ctx.store.update((db) => linkSampleToInvoice(db, { sampleId: sample.id, invoiceId: form.invoice.value, user: ctx.user }));
      close();
      toast('Buku sample dikaitkan ke faktur; konversi tercatat.', { tone: 'success' });
    },
  });
}

function openActivity(ctx, c) {
  openModal({
    title: 'Catat aktivitas',
    body: `
      ${field('Jenis', `<select class="select" name="type"><option value="telepon">Telepon</option><option value="kunjungan">Kunjungan</option><option value="whatsapp">WhatsApp</option><option value="catatan">Catatan</option></select>`)}
      ${field('Catatan', `<textarea class="textarea" name="note" placeholder="Ringkasan percakapan dan kesepakatan"></textarea>`)}
    `,
    onSubmit(form, close) {
      ctx.store.update((db) => logActivity(db, { customerId: c.id, type: form.type.value, note: form.note.value, user: ctx.user }));
      close();
      toast('Aktivitas dicatat.', { tone: 'success' });
    },
  });
}

export function openCreate(ctx) {
  openCustomerDrawer(ctx);
}

function openCustomerImport(ctx) {
  let rows = null;
  let plan = null;
  openModal({
    title: 'Impor pelanggan dari Excel',
    description: 'Upload file customer, pilih tanggal import, baca, lalu simpan. Pelanggan duplikat (nama/telepon) dilewati.',
    submitLabel: 'Impor pelanggan',
    wide: true,
    body: `<div class="form-grid">
      ${field('Tanggal import', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('File Excel', `<input class="input" type="file" name="file" accept=".xlsx,.xls" />`, { hint: 'Header wajib: NAMA LENGKAP KONTAK. Maksimal 10 MB.' })}
      <div class="span-2 row" style="margin:4px 0"><button class="btn btn-sm" type="button" data-read-customers>${icon('upload')} Baca Excel</button></div>
      <div class="span-2" data-customer-status></div>
      <div class="span-2" data-customer-summary></div>
      <label class="checkline span-2"><input type="checkbox" name="confirm" /> Saya sudah memeriksa pratinjau pelanggan.</label>
    </div>`,
    onMount(form) {
      const status = form.querySelector('[data-customer-status]');
      const summary = form.querySelector('[data-customer-summary]');
      const show = (html, tone = 'info') => {
        status.className = `notice notice-${tone}`;
        status.innerHTML = `${icon(tone === 'warn' ? 'alert' : tone === 'teal' ? 'checkCircle' : 'upload')}<div>${html}</div>`;
      };
      const draw = () => {
        if (!plan) {
          summary.innerHTML = '';
          return;
        }
        const duplicates = plan.customers.filter((item) => ctx.db.customers.some((customer) => (
          (customer.companyId ?? 'co-jkt') === ctx.companyId
          && ((item.phone && String(customer.phone ?? '').replace(/\D/g, '') === item.phone)
            || String(customer.name).trim().toLowerCase() === item.name.toLowerCase())
        ))).length;
        summary.innerHTML = `<div class="grid grid-3" style="margin:8px 0">
          ${statCard({ label: 'Pelanggan', value: String(plan.customers.length), meta: `${plan.customers.length - duplicates} baru` })}
          ${statCard({ label: 'Duplikat', value: String(duplicates), meta: 'Akan dilewati' })}
          ${statCard({ label: 'Sumber', value: 'Excel', meta: esc(plan.source) })}
        </div>
        <div class="xs muted">Contoh: ${plan.customers.slice(0, 5).map((item) => esc(item.name)).join(' · ')}</div>`;
      };
      const read = async () => {
        const file = form.file.files?.[0];
        if (!file) {
          show('Pilih file Excel terlebih dahulu.', 'warn');
          return;
        }
        show('Membaca file pelanggan…', 'info');
        try {
          rows = await readExcelRows(file);
          plan = buildCustomerPlanFromRows(rows, { date: form.date.value, source: file.name });
          draw();
          show(`File terbaca: ${plan.customers.length} pelanggan siap diimpor.`, 'teal');
        } catch (err) {
          rows = null;
          plan = null;
          draw();
          show(`Gagal membaca Excel: ${esc(err.message)}`, 'warn');
        }
      };
      form.file.addEventListener('change', read);
      form.date.addEventListener('change', () => {
        if (!rows) return;
        try {
          plan = buildCustomerPlanFromRows(rows, { date: form.date.value, source: form.file.files?.[0]?.name ?? 'Upload Excel' });
          draw();
        } catch (err) {
          plan = null;
          draw();
          show(esc(err.message), 'warn');
        }
      });
      form.querySelector('[data-read-customers]').addEventListener('click', read);
      show('Pilih file Excel lalu klik “Baca Excel”.', 'info');
    },
    onSubmit(form, close) {
      if (!plan) throw new Error('Baca file Excel dan periksa pratinjau terlebih dahulu.');
      if (!form.confirm.checked) throw new Error('Centang konfirmasi sebelum impor.');
      const result = ctx.store.update((db) => importCustomerPlan(db, { plan, user: ctx.user }));
      close();
      toast(`Impor pelanggan selesai: ${result.created} baru · ${result.skipped} duplikat dilewati.`, { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */

export function mount(ctx) {
  if (ctx.route.id) {
    const c = ctx.db.customers.find((x) => x.id === ctx.route.id);
    if (!c) return;
    document.querySelector('[data-act="edit"]')?.addEventListener('click', () => openCustomerDrawer(ctx, c));
    document.querySelector('[data-act="new-sample"]')?.addEventListener('click', () => openSample(ctx, c));
    document.querySelector('[data-act="share-stock"]')?.addEventListener('click', () => openStockShare(ctx, { customerId: c.id }));
    document.querySelector('[data-act="new-deposit"]')?.addEventListener('click', () => openDeposit(ctx, c));
    document.querySelector('[data-act="log"]')?.addEventListener('click', () => openActivity(ctx, c));
    document.querySelectorAll('[data-act="refund"]').forEach((btn) => btn.addEventListener('click', () => {
      const deposit = ctx.db.deposits.find((d) => d.id === btn.dataset.id);
      if (deposit) openRefund(ctx, c, deposit);
    }));
    document.querySelectorAll('[data-act="link-sample"]').forEach((btn) => btn.addEventListener('click', () => {
      const sample = ctx.db.samples.find((s) => s.id === btn.dataset.id);
      if (sample) openLinkSample(ctx, c, sample);
    }));
    document.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => {
      window.location.hash = tr.dataset.href.replace('#', '');
    }));
    return;
  }

  mountList(ctx);
}

function mountList(ctx) {
  const search = document.getElementById('cust-search');
  let searchTimer = 0;
  search?.addEventListener('input', () => {
    listState.q = search.value;
    listState.page = 1;
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => renderListBody(ctx), 100);
  });

  document.querySelector('[data-act="toggle-filter"]')?.addEventListener('click', (e) => {
    const panel = document.getElementById('cust-filter-panel');
    if (!panel) return;
    listState.filterOpen = panel.hidden;
    panel.hidden = !listState.filterOpen;
    e.currentTarget.setAttribute('aria-expanded', listState.filterOpen ? 'true' : 'false');
  });

  document.getElementById('cust-filter-status')?.addEventListener('change', (e) => {
    listState.status = e.target.value;
    listState.page = 1;
    renderListBody(ctx);
  });
  document.getElementById('cust-filter-type')?.addEventListener('change', (e) => {
    listState.type = e.target.value;
    listState.page = 1;
    renderListBody(ctx);
  });
  document.querySelector('[data-act="reset-customer-filter"]')?.addEventListener('click', () => {
    Object.assign(listState, { q: '', status: 'all', type: 'all', page: 1 });
    if (search) search.value = '';
    const status = document.getElementById('cust-filter-status');
    if (status) status.value = 'all';
    const type = document.getElementById('cust-filter-type');
    if (type) type.value = 'all';
    renderListBody(ctx);
  });

  document.querySelector('[data-act="new-customer"]')?.addEventListener('click', () => openCustomerDrawer(ctx));
  document.querySelector('[data-act="import-customers"]')?.addEventListener('click', () => openCustomerImport(ctx));
  document.querySelector('[data-act="export-customers"]')?.addEventListener('click', () => exportCustomers(ctx));

  const card = document.getElementById('cust-table-card');
  card?.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-cust-act]');
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      const c = ctx.db.customers.find((x) => x.id === action.dataset.id);
      if (!c) return;
      if (action.dataset.custAct === 'edit') {
        openCustomerDrawer(ctx, c);
        return;
      }
      if (action.dataset.custAct === 'deactivate') {
        const ok = await confirmAction({
          title: 'Nonaktifkan pelanggan?',
          message: `${c.name} akan berstatus Nonaktif. Riwayat transaksi tetap tersimpan, tetapi pelanggan tidak dapat dipilih untuk transaksi baru.`,
          confirmLabel: 'Nonaktifkan',
          tone: 'danger',
        });
        if (!ok) return;
        ctx.store.update((db) => updateCustomer(db, { id: c.id, user: ctx.user, patch: { status: 'inactive' } }));
        toast('Pelanggan dinonaktifkan.', { tone: 'success' });
        return;
      }
      if (action.dataset.custAct === 'activate') {
        ctx.store.update((db) => updateCustomer(db, { id: c.id, user: ctx.user, patch: { status: 'active' } }));
        toast('Pelanggan diaktifkan kembali.', { tone: 'success' });
      }
      return;
    }
    const pageBtn = e.target.closest('[data-cust-page]');
    if (pageBtn) {
      e.preventDefault();
      const page = Number(pageBtn.dataset.custPage);
      if (!Number.isFinite(page)) return;
      listState.page = page;
      renderListBody(ctx);
      document.getElementById('cust-table-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (e.target.closest('a[href]')) return;
    const target = e.target.closest('[data-href]');
    if (target) window.location.hash = target.dataset.href.replace('#', '');
  });
  card?.addEventListener('keydown', (e) => {
    if (!['Enter', ' '].includes(e.key)) return;
    if (e.target.closest('button, a, input, select, textarea')) return;
    const target = e.target.closest('[data-href]');
    if (!target) return;
    e.preventDefault();
    window.location.hash = target.dataset.href.replace('#', '');
  });
}
