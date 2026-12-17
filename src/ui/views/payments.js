/** Pembayaran: Pembayaran Masuk (piutang customer) dan Pembayaran Keluar (hutang supplier). */

import { esc, icon, fmt, badge, toast, openModal, field, imageToDataUrl, confirmAction, downloadFile, toCsv, promptText, printDocument } from '../dom.js';
import { byId, daysBetween, todayJakarta } from '../../domain/core.js';
import {
  PAYMENT_KIND, deletePayment, invoiceOutstanding, invoicePaid, invoicesForCompany, recordPayment, updatePayment,
} from '../../domain/sales.js';
import { paySupplierInvoice } from '../../domain/purchasing.js';
import { buildPaymentReminderMessage, whatsappReminderUrl } from '../../domain/notifications.js';
import { pageHead, statCard, can } from './common.js';
import { BANKS, bankById, bankMarkHtml } from '../../data/banks.js';

const TABS = [
  ['masuk', 'Pembayaran Masuk'],
  ['keluar', 'Pembayaran Keluar'],
];
const TAB_ALIASES = {
  piutang: 'masuk', receivable: 'masuk', in: 'masuk',
  hutang: 'keluar', payable: 'keluar', tagihan: 'keluar', out: 'keluar',
};
const SUB_TABS = {
  masuk: [['daftar', 'Daftar Piutang'], ['riwayat', 'Riwayat Masuk']],
  keluar: [['daftar', 'Daftar Hutang'], ['riwayat', 'Riwayat Keluar']],
};
let tab = 'masuk';
const subState = { masuk: 'daftar', keluar: 'daftar' };
const state = {
  masuk: { q: '', status: 'all', period: 'all', date: todayJakarta(), sort: 'latest' },
  keluar: { q: '', status: 'all', period: 'all', date: todayJakarta(), sort: 'latest' },
};

function periodRange(period, dateStr) {
  if (!period || period === 'all') return { from: null, to: null };
  const baseIso = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr ?? '')) ? dateStr : todayJakarta();
  const [y, m, d] = baseIso.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  if (period === 'day') return { from: baseIso, to: baseIso };
  if (period === 'week') {
    const offset = (base.getUTCDay() + 6) % 7;
    const from = new Date(Date.UTC(y, m - 1, d - offset));
    const to = new Date(Date.UTC(y, m - 1, d - offset + 6));
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  }
  if (period === 'month') {
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 0));
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  }
  if (period === 'quarter') {
    const startMonth = Math.floor((m - 1) / 3) * 3;
    const from = new Date(Date.UTC(y, startMonth, 1));
    const to = new Date(Date.UTC(y, startMonth + 3, 0));
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  }
  return { from: null, to: null };
}

function periodOptions(active) {
  return [
    ['all', 'Semua tanggal'],
    ['day', 'Harian'],
    ['week', 'Mingguan'],
    ['month', 'Bulanan'],
    ['quarter', 'Kuartalan'],
  ].map(([k, label]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function paySwitchHtml(active) {
  return `<div class="pay-switch" role="tablist" aria-label="Pembayaran">
    ${TABS.map(([k, label]) => `<button type="button" role="tab" data-pay-tab="${k}" aria-label="${esc(label)}" aria-selected="${active === k}">${k === 'masuk' ? '↙' : '↗'} ${k === 'masuk' ? 'Masuk' : 'Keluar'}</button>`).join('')}
  </div>`;
}

function tempoMeta(startDate, dueDate) {
  const termDays = startDate && dueDate ? daysBetween(startDate, dueDate) : null;
  const daysLeft = dueDate ? daysBetween(todayJakarta(), dueDate) : null;
  let leftLabel = '—';
  let leftTone = 'muted';
  if (daysLeft !== null && Number.isFinite(daysLeft)) {
    if (daysLeft < 0) { leftLabel = `Lewat ${Math.abs(daysLeft)} hari`; leftTone = 'danger'; }
    else if (daysLeft === 0) { leftLabel = 'Jatuh tempo hari ini'; leftTone = 'danger'; }
    else { leftLabel = `Sisa ${daysLeft} hari`; leftTone = daysLeft <= 3 ? 'warn' : 'info'; }
  }
  return {
    termLabel: termDays !== null && Number.isFinite(termDays) ? `${Math.max(0, termDays)} hari` : '—',
    termDays,
    daysLeft,
    leftLabel,
    leftTone,
  };
}

function sortOptions(active) {
  return [
    ['latest', 'Terbaru'],
    ['dueAsc', 'Jatuh Tempo Terdekat'],
    ['outstanding', 'Sisa Terbesar'],
  ].map(([k, label]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function agingBuckets(rows) {
  const buckets = { current: 0, d1: 0, d31: 0, d61: 0, over90: 0 };
  const today = todayJakarta();
  for (const row of rows) {
    const out = Number(row.outstanding || 0);
    if (out <= 0) continue;
    if (!row.dueDate) { buckets.current += out; continue; }
    const overdue = daysBetween(row.dueDate, today);
    if (overdue <= 0) buckets.current += out;
    else if (overdue <= 30) buckets.d1 += out;
    else if (overdue <= 60) buckets.d31 += out;
    else if (overdue <= 90) buckets.d61 += out;
    else buckets.over90 += out;
  }
  return buckets;
}

function agingHtml(buckets, title) {
  const cells = [
    ['Belum jatuh tempo', buckets.current],
    ['1–30 hari', buckets.d1],
    ['31–60 hari', buckets.d31],
    ['61–90 hari', buckets.d61],
    ['> 90 hari', buckets.over90],
  ];
  return `<div class="pay-aging-row" data-aging aria-label="${esc(title)}">
    ${cells.map(([label, value]) => `<div class="bucket" data-aging-bucket="${esc(label)}">
      <span>${esc(label)}</span>
      <strong class="num">${fmt.money(value)}</strong>
    </div>`).join('')}
  </div>`;
}

function totalsHtml(rows, noun, totalCount = rows.length) {
  const total = rows.reduce((a, r) => a + Number(r.total || 0), 0);
  const paid = rows.reduce((a, r) => a + Number(r.paid || 0), 0);
  const outstanding = rows.reduce((a, r) => a + Number(r.outstanding || 0), 0);
  return `<div class="row-between" style="gap:10px;flex-wrap:wrap;padding:10px 14px;border-top:1px solid var(--line)" data-pay-totals data-pay-summary="${esc(noun)}">
    <span class="xs muted" data-pay-count data-pay-total="${totalCount}">Menampilkan ${rows.length} dari ${totalCount} tagihan</span>
    <div class="row" style="gap:14px;flex-wrap:wrap">
      <span class="small muted">Total ${esc(noun)} <strong class="num" data-pay-sum-total>${fmt.money(total)}</strong></span>
      <span class="small muted">Total Terbayar <strong class="num" data-pay-sum-paid>${fmt.money(paid)}</strong></span>
      <span class="small muted">Total Sisa <strong class="num" data-pay-sum-outstanding>${fmt.money(outstanding)}</strong></span>
    </div>
  </div>`;
}

const FILTER_KEY = 'lavishome_payment_saved_filters_v1';

function readSavedFilters() {
  try {
    if (typeof localStorage === 'undefined') return { masuk: [], keluar: [] };
    const raw = localStorage.getItem(FILTER_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      masuk: Array.isArray(parsed?.masuk) ? parsed.masuk : [],
      keluar: Array.isArray(parsed?.keluar) ? parsed.keluar : [],
    };
  } catch {
    return { masuk: [], keluar: [] };
  }
}

function writeSavedFilters(data) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(FILTER_KEY, JSON.stringify(data));
  } catch { /* storage unavailable */ }
}

function savedFilterControls(which) {
  const saved = readSavedFilters()[which] ?? [];
  return `<div class="row" style="gap:8px;flex-wrap:wrap;width:100%">
    <select class="select" data-pay-saved="${which}" aria-label="Filter tersimpan" style="min-width:190px"><option value="">Filter tersimpan…</option>${saved.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select>
    <button class="btn btn-sm" type="button" data-save-filter="${which}">${icon('filter')} Simpan Filter</button>
    <button class="btn btn-sm btn-ghost" type="button" data-delete-filter="${which}">Hapus Filter</button>
  </div>`;
}

function billDueDate(bill) {
  return bill.dueDate ?? bill.date ?? bill.createdAt?.slice(0, 10) ?? '';
}

function billDate(bill) {
  return bill.date ?? bill.createdAt?.slice(0, 10) ?? '—';
}

function invoicePayState(inv) {
  const out = invoiceOutstanding(inv);
  const paid = invoicePaid(inv);
  if (out <= 0) return { key: 'paid', label: 'Lunas', tone: 'ok' };
  if (inv.dueDate && inv.dueDate < todayJakarta()) return { key: 'overdue', label: 'Jatuh Tempo', tone: 'danger' };
  if (paid <= 0) return { key: 'unpaid', label: 'Belum Dibayar', tone: 'danger' };
  return { key: 'partial', label: 'Dibayar Sebagian', tone: 'warn' };
}

function billPayState(bill) {
  const out = Number(bill.amount || 0) - Number(bill.paid || 0);
  const paid = Number(bill.paid || 0);
  if (out <= 0) return { key: 'paid', label: 'Lunas', tone: 'ok' };
  const due = billDueDate(bill);
  if (due && due < todayJakarta()) return { key: 'overdue', label: 'Jatuh Tempo', tone: 'danger' };
  if (paid <= 0) return { key: 'unpaid', label: 'Belum Dibayar', tone: 'danger' };
  return { key: 'partial', label: 'Dibayar Sebagian', tone: 'warn' };
}

function paymentRows(ctx) {
  const invoices = invoicesForCompany(ctx.db, ctx.companyId).filter((inv) => inv.status === 'posted');
  const rows = [];
  for (const inv of invoices) {
    for (const payment of inv.payments ?? []) rows.push({ payment, invoice: inv });
  }
  for (const payment of ctx.db.payments ?? []) {
    const invoice = byId(ctx.db.invoices, payment.invoiceId);
    if (!invoice || !invoices.some((inv) => inv.id === invoice.id)) continue;
    if (!rows.some((row) => row.payment.id === payment.id)) rows.push({ payment, invoice });
  }
  return rows.sort((a, b) => String(b.payment.at ?? b.payment.date).localeCompare(String(a.payment.at ?? a.payment.date)));
}

function supplierPaymentRows(db) {
  const rows = [];
  for (const bill of db.supplierInvoices ?? []) {
    for (const payment of bill.payments ?? []) rows.push({ bill, payment });
  }
  return rows.sort((a, b) => String(b.payment.at ?? b.payment.date).localeCompare(String(a.payment.at ?? a.payment.date)));
}

export function render(ctx) {
  const requestedRaw = ctx.route?.query?.tab;
  const requested = requestedRaw && TAB_ALIASES[requestedRaw] ? TAB_ALIASES[requestedRaw] : requestedRaw;
  if (requested && TABS.some(([k]) => k === requested)) tab = requested;
  else if (!requested) tab = 'masuk';
  if (!TABS.some(([k]) => k === tab)) tab = 'masuk';
  const requestedSub = ctx.route?.query?.sub;
  if (requestedSub && SUB_TABS[tab].some(([k]) => k === requestedSub)) subState[tab] = requestedSub;
  else if (!requestedSub) subState[tab] = 'daftar';
  return tab === 'keluar' ? renderOutgoing(ctx) : renderIncoming(ctx);
}

function pageActions(ctx) {
  if (!can(ctx.role, 'invoice.pay') && ctx.role !== 'manager') return '';
  const combined = tab === 'masuk' ? `<button class="btn" type="button" data-act="combined-payment">${icon('layers')} Pembayaran Gabungan</button>` : '';
  const label = tab === 'masuk' ? 'Catat penerimaan' : 'Catat pembayaran';
  return `${combined}<button class="btn btn-primary" type="button" data-act="record-payment">${icon('plus')} ${label}</button>`;
}

function pageHeadFor(ctx) {
  return `<div class="page-head">
    <div>
      <div class="pay-head-row">
        <h1>Pembayaran</h1>
        ${paySwitchHtml(tab)}
      </div>
      <p class="sub">Kelola penerimaan dari customer dan pembayaran kepada supplier.</p>
    </div>
    ${pageActions(ctx) ? `<div class="page-actions">${pageActions(ctx)}</div>` : ''}
  </div>`;
}

function statusOptions(active) {
  return [
    ['all', 'Semua status'],
    ['unpaid', 'Belum Dibayar'],
    ['partial', 'Dibayar Sebagian'],
    ['overdue', 'Jatuh Tempo'],
    ['paid', 'Lunas'],
  ].map(([k, label]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function searchControls(which, placeholder) {
  const s = state[which];
  const saved = readSavedFilters()[which] ?? [];
  const dateHidden = s.period === 'all';
  return `<div class="pay-filters">
    <div class="pay-search-wrap">${icon('search')}<input class="input" type="search" data-pay-search="${which}" value="${esc(s.q)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" /></div>
    <select class="select" data-pay-status="${which}" aria-label="Filter status" style="min-width:135px">${statusOptions(s.status)}</select>
    <div class="pay-select-wrap">${icon('calendar')}<select class="select" data-pay-period="${which}" aria-label="Filter periode" style="min-width:150px">${periodOptions(s.period)}</select></div>
    <input class="input" type="date" data-pay-date="${which}" value="${esc(s.date)}" aria-label="Tanggal filter" ${dateHidden ? 'disabled hidden' : ''} style="width:140px" />
    <select class="select" data-pay-sort="${which}" aria-label="Urutkan" style="min-width:120px">${sortOptions(s.sort)}</select>
    <button class="btn" type="button" data-export-pay="${which}">${icon('download')} Ekspor</button>
  </div>
  <div class="pay-filter-extra" data-pay-filter-extra hidden>
    <select class="select" data-pay-saved="${which}" aria-label="Filter tersimpan" style="min-width:190px"><option value="">Filter tersimpan…</option>${saved.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select>
    <button class="btn btn-sm" type="button" data-save-filter="${which}">${icon('plus')} Simpan Filter</button>
    <button class="btn btn-sm btn-ghost" type="button" data-delete-filter="${which}">Hapus Filter</button>
    <span class="xs muted" data-pay-range="${which}" style="display:${dateHidden ? 'none' : 'inline'}"></span>
  </div>`;
}

function sortRows(rows, sort = 'latest') {
  const sorted = [...rows];
  if (sort === 'dueAsc') {
    sorted.sort((a, b) => String(a.dueDate ?? '').localeCompare(String(b.dueDate ?? ''))
      || String(b.date ?? '').localeCompare(String(a.date ?? '')));
  } else if (sort === 'outstanding') {
    sorted.sort((a, b) => Number(b.outstanding || 0) - Number(a.outstanding || 0)
      || String(b.date ?? '').localeCompare(String(a.date ?? '')));
  } else {
    sorted.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))
      || String(b.id ?? '').localeCompare(String(a.id ?? '')));
  }
  return sorted;
}

function filterByState(rows, s) {
  const q = String(s.q ?? '').trim().toLowerCase();
  const range = periodRange(s.period, s.date);
  const filtered = rows.filter((row) => {
    if (s.status !== 'all' && row.state.key !== s.status && !(s.status === 'unpaid' && row.state.key === 'overdue' && row.paid <= 0)) return false;
    if (range.from && (!row.date || row.date < range.from || row.date > range.to)) return false;
    if (!q) return true;
    return row.search.includes(q);
  });
  return sortRows(filtered, s.sort);
}

function renderIncoming(ctx) {
  const { db, role } = ctx;
  const rows = invoicesForCompany(db, ctx.companyId)
    .filter((inv) => inv.status === 'posted')
    .map((inv) => {
      const stateOf = invoicePayState(inv);
      const paid = invoicePaid(inv);
      const outstanding = invoiceOutstanding(inv);
      return {
        id: inv.id,
        invoice: inv,
        state: stateOf,
        paid,
        outstanding,
        total: Number(inv.total || 0),
        date: inv.date,
        dueDate: inv.dueDate,
        ...tempoMeta(inv.date, inv.dueDate),
        search: `${inv.id} ${inv.customerName} ${inv.customerId ?? ''}`.toLowerCase(),
      };
    });
  const totalPiutang = rows.reduce((a, row) => a + Number(row.invoice.total || 0), 0);
  const totalReceived = rows.reduce((a, row) => a + row.paid, 0);
  const totalOutstanding = rows.reduce((a, row) => a + row.outstanding, 0);
  const overdueCount = rows.filter((row) => row.state.key === 'overdue' && row.outstanding > 0).length;
  const filtered = sortRows(rows, state.masuk.sort);
  const visibleRows = filterByState(rows, state.masuk);
  const visibleCount = visibleRows.length;
  const aging = agingBuckets(rows);
  const receipts = paymentRows(ctx);
  const canPay = can(role, 'invoice.pay');
  const head = pageHeadFor(ctx);
  if (subState.masuk === 'riwayat') return `${head}${renderIncomingHistory(ctx, receipts)}`;

  return `
    ${head}
    <div class="kpi-strip cols-3">
      ${statCard({ label: 'Total piutang', value: fmt.money(totalPiutang), meta: `${rows.length} faktur`, iconName: 'receipt' })}
      ${statCard({ label: 'Sudah diterima', value: fmt.money(totalReceived), meta: `${receipts.length} penerimaan`, tone: 'accent', iconName: 'checkCircle' })}
      ${statCard({ label: 'Sisa piutang', value: fmt.money(totalOutstanding), meta: overdueCount ? `${overdueCount} faktur lewat tempo` : 'Belum lewat tempo', tone: totalOutstanding > 0 ? 'warn' : '', iconName: 'clock' })}
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="pay-card-head">
        <div class="pay-title">
          <h2>Piutang Pelanggan</h2>
          <span class="pay-count">${rows.length}</span>
          ${overdueCount ? `<span class="pay-dot">•</span><span class="pay-overdue-chip">${overdueCount} lewat tempo</span>` : ''}
        </div>
        <div class="row" style="gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap">
          <button class="btn btn-sm btn-ghost pay-filter-toggle" type="button" data-pay-filter-toggle aria-label="Filter tersimpan" aria-expanded="false" title="Filter tersimpan">${icon('filter')}</button>
          <button class="pay-history-link" type="button" data-pay-sub="riwayat">${icon('clock')} Riwayat penerimaan ${icon('chevron')}</button>
        </div>
      </div>
      ${searchControls('masuk', 'Cari faktur atau pelanggan')}
      ${agingHtml(aging, 'Aging Piutang')}
      <div class="table-wrap desktop-table"><table class="data">
        <thead><tr><th>Pelanggan / Faktur</th><th>Jatuh tempo</th><th class="num">Total faktur</th><th class="num">Diterima</th><th class="num">Sisa piutang</th><th>Aksi</th></tr></thead>
        <tbody>${filtered.map(({ invoice, state: payState, paid, outstanding, total, date, termLabel, leftLabel, leftTone, search }) => {
          const customer = byId(db.customers, invoice.customerId);
          const phone = customer?.whatsapp || customer?.phone || '';
          const waUrl = phone ? whatsappReminderUrl(phone, buildPaymentReminderMessage(db, invoice, customer)) : '';
          return `<tr data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}" data-total="${Number(invoice.total || 0)}" data-paid="${Number(paid || 0)}" data-outstanding="${Number(outstanding || 0)}">
          <td><strong class="small">${esc(invoice.customerName)}</strong><div class="xs muted mono"><a href="#/penjualan/${esc(invoice.id)}">${esc(invoice.id)}</a></div></td>
          <td class="pay-due-cell"><div class="small ${payState.key === 'overdue' ? 'strong' : ''}">${esc(fmt.date(invoice.dueDate))}</div><div>${outstanding > 0 ? badge(leftLabel, leftTone) : badge('Lunas', 'ok')}</div><div class="xs muted">Tempo ${esc(termLabel)}</div></td>
          <td class="num">${fmt.money(invoice.total)}</td>
          <td class="num">${fmt.money(paid)}</td>
          <td class="num strong">${outstanding ? fmt.money(outstanding) : '—'}</td>
          <td class="right"><div class="pay-actions-cell">
            ${outstanding > 0 && canPay ? `<button class="btn btn-sm" type="button" data-pay-invoice="${esc(invoice.id)}">Terima</button>` : `<a class="btn btn-sm" href="#/penjualan/${esc(invoice.id)}">Detail</a>`}
            <div class="menu-wrap">
              <button class="btn btn-sm btn-ghost pay-more-btn" type="button" data-pay-more aria-haspopup="true" aria-expanded="false" title="Aksi lainnya">${icon('more')}</button>
              <div class="menu-panel" data-pay-menu hidden>
                ${outstanding > 0 && waUrl ? `<a class="menu-item" href="${esc(waUrl)}" target="_blank" rel="noopener">${icon('phone')} Pengingat WhatsApp</a>` : ''}
                <a class="menu-item" href="#/penjualan/${esc(invoice.id)}">${icon('receipt')} Buka faktur</a>
                <button class="menu-item" type="button" data-statement-customer="${esc(invoice.customerId)}">${icon('printer')} Statement PDF</button>
              </div>
            </div>
          </div></td>
        </tr>`;
        }).join('') || `<tr><td colspan="6"><div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="mobile-cards">
        ${filtered.map(({ invoice, state: payState, paid, outstanding, date, termLabel, leftLabel, search }) => `<div class="roll-card" data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <div class="top"><span class="id mono">${esc(invoice.id)}</span>${badge(outstanding > 0 ? leftLabel : 'Lunas', outstanding > 0 ? (payState.key === 'overdue' || payState.key === 'unpaid' ? 'danger' : 'warn') : 'ok')}</div>
          <div class="small strong">${esc(invoice.customerName)}</div>
          <div class="xs muted">Jatuh tempo ${esc(fmt.date(invoice.dueDate))} · tempo ${esc(termLabel)}</div>
          <div class="grid3"><div class="kv"><span>Total</span><strong>${fmt.money(invoice.total)}</strong></div><div class="kv"><span>Diterima</span><strong>${fmt.money(paid)}</strong></div><div class="kv"><span>Sisa</span><strong>${outstanding ? fmt.money(outstanding) : '—'}</strong></div></div>
          <div class="row" style="margin-top:6px;gap:6px">${outstanding > 0 && canPay ? `<button class="btn btn-sm" type="button" data-pay-invoice="${esc(invoice.id)}">Terima</button>` : `<a class="btn btn-sm" href="#/penjualan/${esc(invoice.id)}">Detail</a>`}<button class="btn btn-sm" type="button" data-statement-customer="${esc(invoice.customerId)}">PDF</button></div>
        </div>`).join('') || `<div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div>`}
      </div>
      ${totalsHtml(visibleRows, 'Faktur', rows.length)}
    </section>`;
}

function renderIncomingHistory(ctx, receipts) {
  const total = receipts.reduce((a, row) => a + Number(row.payment.amount || 0), 0);
  const withProof = receipts.filter((row) => row.payment.proofImage).length;
  const month = todayJakarta().slice(0, 7);
  const monthTotal = receipts.filter((row) => String(row.payment.date).slice(0, 7) === month)
    .reduce((a, row) => a + Number(row.payment.amount || 0), 0);
  return `<div class="kpi-strip" style="margin-bottom:16px">
      ${statCard({ label: 'Total Diterima', value: fmt.money(total), meta: `${receipts.length} penerimaan`, iconName: 'wallet' })}
      ${statCard({ label: 'Bulan Ini', value: fmt.money(monthTotal), meta: month })}
      ${statCard({ label: 'Dengan Bukti', value: String(withProof), meta: `${receipts.length - withProof} tanpa bukti foto` })}
      ${statCard({ label: 'Rata-rata', value: fmt.money(receipts.length ? total / receipts.length : 0), meta: 'Per penerimaan' })}
    </div>
    <section class="card">
    <div class="pay-card-head"><div class="pay-title"><h2>Riwayat Penerimaan</h2><span class="pay-count">${receipts.length}</span></div><button class="pay-history-link" type="button" data-pay-sub="daftar">← Piutang Pelanggan</button></div>
    <div class="table-wrap desktop-table"><table class="data">
      <thead><tr><th>Tanggal</th><th>Pelanggan / faktur</th><th>Jenis</th><th>Metode / no. transfer</th><th>Bukti</th><th class="num">Nominal</th><th><span class="sr-only">Aksi</span></th></tr></thead>
      <tbody>${receipts.map(({ payment, invoice }) => `<tr>
        <td class="small">${esc(payment.date)}<div class="xs muted">${esc(payment.updatedAt ? 'diedit ' + new Date(payment.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '')}</div></td>
        <td><strong class="small">${esc(invoice?.customerName ?? '—')}</strong><div class="xs muted mono">${esc(payment.invoiceId)}</div></td>
        <td>${badge(PAYMENT_KIND[payment.kind]?.label ?? 'Angsuran', PAYMENT_KIND[payment.kind]?.tone ?? 'muted')}</td>
        <td class="small"><div class="row" style="gap:6px;align-items:center">${payment.bank ? bankMarkHtml(bankById(payment.bank), { small: true }) : ''}<span>${esc(payment.method || '—')}</span></div><div class="xs muted">${esc(payment.reference || 'tanpa no. transfer')}</div></td>
        <td>${payment.proofImage ? `<img src="${esc(payment.proofImage)}" alt="Bukti ${esc(payment.id)}" class="thumb zoomable" data-zoom="${esc(payment.proofImage)}" data-zoom-title="Bukti ${esc(payment.id)}" role="button" tabindex="0" style="width:52px;height:52px;object-fit:cover" />` : '<span class="xs muted">—</span>'}</td>
        <td class="num strong">${fmt.money(payment.amount)}</td>
        <td class="right"><div class="row" style="justify-content:flex-end"><button class="btn btn-sm" type="button" data-edit-payment="${payment.id}" data-invoice="${payment.invoiceId}">Edit</button>${can(ctx.role, 'invoice.pay') ? `<button class="btn btn-sm btn-danger" type="button" data-delete-payment="${payment.id}" data-invoice="${payment.invoiceId}">Hapus</button>` : ''}</div></td>
      </tr>`).join('') || `<tr><td colspan="7"><div class="empty">${icon('wallet')}<strong>Belum ada penerimaan</strong><p>Pembayaran yang dicatat dari faktur muncul di sini.</p></div></td></tr>`}</tbody>
    </table></div>
    <div class="mobile-cards">
      ${receipts.map(({ payment, invoice }) => `<div class="roll-card">
        <div class="top"><span class="id mono">${esc(payment.id)}</span>${badge(PAYMENT_KIND[payment.kind]?.label ?? 'Angsuran', PAYMENT_KIND[payment.kind]?.tone ?? 'muted')}</div>
        <div class="small strong">${esc(invoice?.customerName ?? '—')} · ${esc(payment.invoiceId)}</div>
        <div class="xs muted">${esc(payment.date)} · ${esc(payment.method || '—')}${payment.reference ? ` · ${esc(payment.reference)}` : ''}</div>
        <div class="row-between" style="margin-top:4px"><strong class="num">${fmt.money(payment.amount)}</strong><span class="row" style="gap:6px"><button class="btn btn-sm" type="button" data-edit-payment="${payment.id}" data-invoice="${payment.invoiceId}">Edit</button>${can(ctx.role, 'invoice.pay') ? `<button class="btn btn-sm btn-danger" type="button" data-delete-payment="${payment.id}" data-invoice="${payment.invoiceId}">Hapus</button>` : ''}</span></div>
      </div>`).join('') || `<div class="empty">${icon('wallet')}<strong>Belum ada penerimaan</strong></div>`}
    </div>
  </section>`;
}

function renderOutgoing(ctx) {
  const { db, role } = ctx;
  const rows = [...(db.supplierInvoices ?? [])].map((bill) => {
    const paid = Number(bill.paid || 0);
    const outstanding = Math.max(0, Number(bill.amount || 0) - paid);
    const supplierName = byId(db.suppliers, bill.supplierId)?.name ?? bill.supplierId ?? '—';
    const startDate = billDate(bill);
    const dueDate = billDueDate(bill);
    return {
      id: bill.id,
      bill,
      supplierName,
      state: billPayState(bill),
      paid,
      outstanding,
      total: Number(bill.amount || 0),
      date: startDate,
      dueDate,
      ...tempoMeta(startDate, dueDate),
      search: `${bill.id} ${bill.poId ?? ''} ${bill.receiptId ?? ''} ${supplierName}`.toLowerCase(),
    };
  });
  const totalHutang = rows.reduce((a, row) => a + Number(row.bill.amount || 0), 0);
  const totalPaid = rows.reduce((a, row) => a + row.paid, 0);
  const totalOutstanding = rows.reduce((a, row) => a + row.outstanding, 0);
  const overdueCount = rows.filter((row) => row.state.key === 'overdue' && row.outstanding > 0).length;
  const filtered = sortRows(rows, state.keluar.sort);
  const visibleRows = filterByState(rows, state.keluar);
  const aging = agingBuckets(rows);
  const canPay = role === 'manager';
  const outgoing = supplierPaymentRows(db);
  const head = pageHeadFor(ctx);
  if (subState.keluar === 'riwayat') return `${head}${renderOutgoingHistory(ctx, outgoing)}`;

  return `
    ${head}
    <div class="kpi-strip cols-3">
      ${statCard({ label: 'Total tagihan', value: fmt.money(totalHutang), meta: `${rows.length} tagihan`, iconName: 'receipt' })}
      ${statCard({ label: 'Sudah dibayar', value: fmt.money(totalPaid), meta: `${outgoing.length} pembayaran`, tone: 'accent', iconName: 'checkCircle' })}
      ${statCard({ label: 'Sisa utang', value: fmt.money(totalOutstanding), meta: overdueCount ? `${overdueCount} tagihan lewat tempo` : 'Belum lewat tempo', tone: totalOutstanding > 0 ? 'warn' : '', iconName: 'clock' })}
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="pay-card-head">
        <div class="pay-title">
          <h2>Tagihan Supplier</h2>
          <span class="pay-count">${rows.length}</span>
          ${overdueCount ? `<span class="pay-dot">•</span><span class="pay-overdue-chip">${overdueCount} lewat tempo</span>` : ''}
        </div>
        <div class="row" style="gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap">
          <button class="btn btn-sm btn-ghost pay-filter-toggle" type="button" data-pay-filter-toggle aria-label="Filter tersimpan" aria-expanded="false" title="Filter tersimpan">${icon('filter')}</button>
          <button class="pay-history-link" type="button" data-pay-sub="riwayat">${icon('clock')} Riwayat pembayaran ${icon('chevron')}</button>
        </div>
      </div>
      ${searchControls('keluar', 'Cari tagihan atau supplier')}
      ${agingHtml(aging, 'Aging Hutang')}
      <div class="table-wrap desktop-table"><table class="data">
        <thead><tr><th>Supplier / Tagihan</th><th>Jatuh tempo</th><th class="num">Total tagihan</th><th class="num">Dibayar</th><th class="num">Sisa utang</th><th>Aksi</th></tr></thead>
        <tbody>${filtered.map(({ bill, supplierName, state: payState, paid, outstanding, total, date, termLabel, leftLabel, leftTone, search }) => `<tr data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}" data-total="${Number(bill.amount || 0)}" data-paid="${Number(paid || 0)}" data-outstanding="${Number(outstanding || 0)}">
          <td><strong class="small">${esc(supplierName)}</strong><div class="xs muted mono">${esc(bill.id)}${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div></td>
          <td class="pay-due-cell"><div class="small ${payState.key === 'overdue' ? 'strong' : ''}">${esc(fmt.date(billDueDate(bill) || ''))}</div><div>${outstanding > 0 ? badge(leftLabel, leftTone) : badge('Lunas', 'ok')}</div><div class="xs muted">Tempo ${esc(termLabel)}</div></td>
          <td class="num">${fmt.money(bill.amount)}${bill.currency !== 'IDR' ? `<div class="xs muted">${esc(bill.currency)} ${Number(bill.amountForeign || 0).toLocaleString('id-ID')}</div>` : ''}</td>
          <td class="num">${fmt.money(paid)}${bill.currency !== 'IDR' ? `<div class="xs muted">${esc(bill.currency)} ${Number(bill.paidForeign ?? 0).toLocaleString('id-ID')}</div>` : ''}</td>
          <td class="num strong">${outstanding ? fmt.money(outstanding) : '—'}</td>
          <td class="right"><div class="pay-actions-cell">
            ${outstanding > 0 && canPay ? `<button class="btn btn-sm" type="button" data-pay="${esc(bill.id)}">Bayar</button>` : (outstanding <= 0 ? `<span class="xs muted">—</span>` : `<span class="xs muted">Manajer</span>`)}
            <div class="menu-wrap">
              <button class="btn btn-sm btn-ghost pay-more-btn" type="button" data-pay-more aria-haspopup="true" aria-expanded="false" title="Aksi lainnya">${icon('more')}</button>
              <div class="menu-panel" data-pay-menu hidden>
                <a class="menu-item" href="#/pemasok/${esc(bill.supplierId)}">${icon('truck')} Buka supplier</a>
                <button class="menu-item" type="button" data-statement-supplier="${esc(bill.supplierId)}">${icon('printer')} Statement PDF</button>
              </div>
            </div>
          </div></td>
        </tr>`).join('') || `<tr><td colspan="6"><div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="mobile-cards">
        ${filtered.map(({ bill, supplierName, state: payState, paid, outstanding, date, termLabel, leftLabel, search }) => `<div class="roll-card" data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <div class="top"><span class="id mono">${esc(bill.id)}</span>${badge(outstanding > 0 ? leftLabel : 'Lunas', outstanding > 0 ? (payState.key === 'overdue' || payState.key === 'unpaid' ? 'danger' : 'warn') : 'ok')}</div>
          <div class="small strong">${esc(supplierName)}</div>
          <div class="xs muted">Jatuh tempo ${esc(fmt.date(billDueDate(bill) || ''))} · tempo ${esc(termLabel)}${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div>
          <div class="grid3"><div class="kv"><span>Total</span><strong>${fmt.money(bill.amount)}</strong></div><div class="kv"><span>Dibayar</span><strong>${fmt.money(paid)}</strong></div><div class="kv"><span>Sisa</span><strong>${outstanding ? fmt.money(outstanding) : '—'}</strong></div></div>
          <div class="row" style="margin-top:6px;gap:6px">${outstanding > 0 && canPay ? `<button class="btn btn-sm" type="button" data-pay="${esc(bill.id)}">Bayar</button>` : ''}<button class="btn btn-sm" type="button" data-statement-supplier="${esc(bill.supplierId)}">PDF</button></div>
        </div>`).join('') || `<div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div>`}
      </div>
      ${totalsHtml(visibleRows, 'Tagihan', rows.length)}
    </section>`;
}

function renderOutgoingHistory(ctx, rows) {
  const { db } = ctx;
  const totalIdr = rows.reduce((a, row) => a + Number(row.payment.amount || 0), 0);
  const foreignCount = rows.filter((row) => row.payment.currency && row.payment.currency !== 'IDR').length;
  return `<div class="kpi-strip" style="margin-bottom:16px">
      ${statCard({ label: 'Total Dibayarkan', value: fmt.money(totalIdr), meta: `${rows.length} pembayaran`, iconName: 'wallet' })}
      ${statCard({ label: 'Pembayaran Valas', value: String(foreignCount), meta: 'CNY / mata uang asing' })}
      ${statCard({ label: 'Rata-rata', value: fmt.money(rows.length ? totalIdr / rows.length : 0), meta: 'Per pembayaran' })}
      ${statCard({ label: 'Terakhir', value: rows[0]?.payment?.date ?? '—', meta: 'Pembayaran terbaru' })}
    </div>
    <section class="card">
    <div class="pay-card-head"><div class="pay-title"><h2>Riwayat Pembayaran</h2><span class="pay-count">${rows.length}</span>${foreignCount ? `<span class="pay-dot">•</span><span class="xs muted">${foreignCount} pembayaran valas</span>` : ''}</div><button class="pay-history-link" type="button" data-pay-sub="daftar">← Tagihan Supplier</button></div>
    <div class="table-wrap desktop-table"><table class="data">
      <thead><tr><th>Tanggal</th><th>Tagihan / pemasok</th><th>Metode</th><th>Catatan / referensi</th><th class="num">Nominal</th><th>Dicatat oleh</th></tr></thead>
      <tbody>${rows.map(({ bill, payment }) => `<tr>
        <td class="small">${esc(payment.date)}<div class="xs muted">${esc(payment.id ?? '')}</div></td>
        <td><span class="mono small strong">${esc(bill.id)}</span><div class="xs muted">${esc(byId(db.suppliers, bill.supplierId)?.name ?? bill.supplierId)}${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div></td>
        <td class="small">${esc(payment.method || '—')}</td>
        <td class="small">${esc(payment.note || '—')}${payment.currency && payment.currency !== 'IDR' ? `<div class="xs muted">${esc(payment.currency)} ${Number(payment.amountForeign || 0).toLocaleString('id-ID')} @ ${fmt.money(payment.fxRate)}</div>` : ''}</td>
        <td class="num strong">${fmt.money(payment.amount)}</td>
        <td class="small">${esc(payment.by || '—')}</td>
      </tr>`).join('') || `<tr><td colspan="6"><div class="empty">${icon('wallet')}<strong>Belum ada pembayaran keluar</strong><p>Bayar tagihan supplier dari Daftar Hutang Supplier di atas.</p></div></td></tr>`}</tbody>
    </table></div>
    <div class="mobile-cards">
      ${rows.map(({ bill, payment }) => `<div class="roll-card">
        <div class="top"><span class="id mono">${esc(payment.id ?? bill.id)}</span><span class="badge badge-info no-dot">Keluar</span></div>
        <div class="small strong">${esc(byId(db.suppliers, bill.supplierId)?.name ?? bill.supplierId)} · ${esc(bill.id)}</div>
        <div class="xs muted">${esc(payment.date)} · ${esc(payment.method || '—')}${payment.note ? ` · ${esc(payment.note)}` : ''}</div>
        <div class="row-between" style="margin-top:4px"><strong class="num">${fmt.money(payment.amount)}</strong><span class="xs muted">${esc(payment.by || '')}</span></div>
      </div>`).join('') || `<div class="empty">${icon('wallet')}<strong>Belum ada pembayaran keluar</strong></div>`}
    </div>
  </section>`;
}

function openPayBill(ctx, bill) {
  const out = bill.amount - bill.paid;
  const foreign = bill.currency && bill.currency !== 'IDR';
  const fx = bill.fxRate || 1;
  const outForeign = Math.round((out / fx) * 100) / 100;
  openModal({
    title: `Bayar ${bill.id}`,
    description: foreign ? `Sisa ${bill.currency} ${outForeign.toLocaleString('id-ID')} ≈ ${fmt.money(out)} · kurs ${fmt.money(fx)}` : `Sisa ${fmt.money(out)}.`,
    submitLabel: 'Catat pembayaran',
    body: `
      ${foreign
        ? `${field(`Nominal (${bill.currency})`, `<input class="input" name="amountForeign" inputmode="decimal" value="${String(outForeign)}" />`, { hint: `Dikonversi ke IDR pada kurs ${fmt.money(fx)} / ${bill.currency}.` })}
           ${field('Nominal IDR (otomatis)', `<input class="input" name="amountIdrPreview" value="${out}" readonly />`)}`
        : field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${String(out)}" />`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Metode', `<select class="select" name="method"><option value="transfer">Transfer / TT</option><option value="giro">Giro</option><option value="tunai">Tunai</option></select>`)}
      ${field('Catatan / referensi TT', `<input class="input" name="note" />`, { full: true })}
    `,
    onMount(form) {
      if (!foreign) return;
      form.amountForeign.addEventListener('input', () => {
        const value = Number(String(form.amountForeign.value).replace(',', '.')) || 0;
        form.amountIdrPreview.value = String(Math.round(value * fx));
      });
    },
    onSubmit(form, close) {
      let amount = 0;
      let amountForeign = null;
      if (foreign) {
        amountForeign = Number(String(form.amountForeign.value).replace(',', '.')) || 0;
        amount = Math.round(amountForeign * fx);
      } else {
        amount = Number(String(form.amount.value).replace(/\D/g, ''));
      }
      ctx.store.update((db) => paySupplierInvoice(db, {
        id: bill.id, amount, amountForeign, date: form.date.value, method: form.method.value,
        note: form.note.value, user: ctx.user,
      }));
      close();
      toast(foreign ? 'Pembayaran CNY dicatat dengan kurs tagihan.' : 'Pembayaran pemasok dicatat.', { tone: 'success' });
    },
  });
}

function openPaymentPicker(ctx, which) {
  if (which === 'keluar') {
    const bills = (ctx.db.supplierInvoices ?? [])
      .filter((bill) => Number(bill.amount || 0) - Number(bill.paid || 0) > 0)
      .sort((a, b) => String(billDueDate(a)).localeCompare(String(billDueDate(b))));
    if (!bills.length) {
      toast('Tidak ada tagihan supplier yang belum dibayar.', { tone: 'info' });
      return;
    }
    openModal({
      title: 'Catat Pembayaran Keluar',
      description: 'Pilih tagihan supplier yang akan dibayar.',
      submitLabel: 'Lanjut bayar',
      body: `${field('Tagihan supplier', `<select class="select" name="bill">${bills.map((bill) => {
        const out = Number(bill.amount || 0) - Number(bill.paid || 0);
        return `<option value="${esc(bill.id)}">${esc(bill.id)} · ${esc(byId(ctx.db.suppliers, bill.supplierId)?.name ?? bill.supplierId)} · sisa ${fmt.money(out)}</option>`;
      }).join('')}</select>`)}`,
      onSubmit(form, close) {
        const bill = ctx.db.supplierInvoices.find((b) => b.id === form.bill.value);
        close();
        if (bill) openPayBill(ctx, bill);
      },
    });
    return;
  }
  const invoices = invoicesForCompany(ctx.db, ctx.companyId)
    .filter((inv) => inv.status === 'posted' && invoiceOutstanding(inv) > 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!invoices.length) {
    toast('Tidak ada faktur terbit yang belum lunas.', { tone: 'info' });
    return;
  }
  openModal({
    title: 'Catat Pembayaran Masuk',
    description: 'Pilih faktur customer yang akan dicatat pembayarannya.',
    submitLabel: 'Lanjut catat pembayaran',
    body: `${field('Faktur customer', `<select class="select" name="invoice">${invoices.map((inv) => `<option value="${esc(inv.id)}">${esc(inv.id)} · ${esc(inv.customerName)} · sisa ${fmt.money(invoiceOutstanding(inv))}</option>`).join('')}</select>`)}`,
    onSubmit(form, close) {
      const inv = ctx.db.invoices.find((i) => i.id === form.invoice.value);
      close();
      if (inv) openQuickPayment(ctx, inv);
    },
  });
}

function exportPay(ctx, which) {
  const s = state[which];
  if (which === 'keluar') {
    const db = ctx.db;
    const rows = [...(db.supplierInvoices ?? [])].map((bill) => {
      const supplierName = byId(db.suppliers, bill.supplierId)?.name ?? bill.supplierId ?? '—';
      return {
        bill, supplierName, paid: Number(bill.paid || 0), outstanding: Math.max(0, Number(bill.amount || 0) - Number(bill.paid || 0)),
        state: billPayState(bill), date: billDate(bill),
        search: `${bill.id} ${bill.poId ?? ''} ${bill.receiptId ?? ''} ${supplierName}`.toLowerCase(),
      };
    });
    const filtered = filterByState(rows, s);
    const csv = toCsv([
      ['No. Tagihan', 'Supplier', 'Tanggal', 'Jatuh Tempo', 'Total Tagihan', 'Terbayar', 'Sisa', 'Status'],
      ...filtered.map(({ bill, supplierName, paid, outstanding, state: st }) => [bill.id, supplierName, billDate(bill), billDueDate(bill), bill.amount, paid, outstanding, st.label]),
    ]);
    downloadFile(`pembayaran-keluar-${todayJakarta()}.csv`, csv, 'text/csv');
    toast(`${filtered.length} tagihan supplier diekspor.`, { tone: 'success' });
    return;
  }
  const rows = invoicesForCompany(ctx.db, ctx.companyId)
    .filter((inv) => inv.status === 'posted')
    .map((inv) => {
      const st = invoicePayState(inv);
      return {
        invoice: inv, state: st, paid: invoicePaid(inv), outstanding: invoiceOutstanding(inv), date: inv.date,
        search: `${inv.id} ${inv.customerName} ${inv.customerId ?? ''}`.toLowerCase(),
      };
    });
  const filtered = filterByState(rows, s);
  const csv = toCsv([
    ['No. Faktur', 'Customer', 'Tanggal', 'Jatuh Tempo', 'Total Faktur', 'Terbayar', 'Sisa', 'Status'],
    ...filtered.map(({ invoice, paid, outstanding, state: st }) => [invoice.id, invoice.customerName, invoice.date, invoice.dueDate, invoice.total, paid, outstanding, st.label]),
  ]);
  downloadFile(`pembayaran-masuk-${todayJakarta()}.csv`, csv, 'text/csv');
  toast(`${filtered.length} faktur customer diekspor.`, { tone: 'success' });
}

function applyRowFilters(which, root = document) {
  const s = state[which];
  const q = String(s.q ?? '').trim().toLowerCase();
  const range = periodRange(s.period, s.date);
  const rows = [...root.querySelectorAll('[data-pay-row]')];
  const countRows = rows.filter((row) => row.matches('tr[data-pay-row]'));
  const counted = countRows.length ? countRows : rows;
  for (const row of rows) {
    const statusOk = s.status === 'all' || row.dataset.status === s.status;
    const qOk = !q || (row.dataset.search ?? '').includes(q);
    const docDate = row.dataset.date ?? '';
    const dateOk = !range.from || (docDate && docDate >= range.from && docDate <= range.to);
    row.hidden = !(statusOk && qOk && dateOk);
  }
  const visibleRows = counted.filter((row) => !row.hidden);
  const counter = root.querySelector('[data-pay-count]');
  if (counter) {
    const total = Number(counter.dataset.payTotal) || counted.length;
    counter.textContent = `Menampilkan ${visibleRows.length} dari ${total} tagihan`;
  }
  const totalsBox = root.querySelector('[data-pay-totals]');
  if (totalsBox) {
    const sum = (key) => visibleRows.reduce((a, row) => a + Number(row.dataset[key] || 0), 0);
    const t = totalsBox.querySelector('[data-pay-sum-total]');
    const p = totalsBox.querySelector('[data-pay-sum-paid]');
    const o = totalsBox.querySelector('[data-pay-sum-outstanding]');
    if (t) t.textContent = fmt.money(sum('total'));
    if (p) p.textContent = fmt.money(sum('paid'));
    if (o) o.textContent = fmt.money(sum('outstanding'));
  }
  const rangeEl = root.querySelector(`[data-pay-range="${which}"]`);
  if (rangeEl) {
    rangeEl.textContent = range.from
      ? `Periode: ${range.from === range.to ? fmt.date(range.from) : `${fmt.date(range.from)} – ${fmt.date(range.to)}`}`
      : '';
    rangeEl.style.display = range.from ? 'inline' : 'none';
  }
}

function statementFrame({ title, subtitle, partyName, metaRows, columns, rows, totals, payments }) {
  return `<div style="font-family:Inter,'Segoe UI',system-ui,sans-serif;color:#172b3a">
    <div style="display:flex;justify-content:space-between;border-bottom:2px solid #cfc6b6;padding-bottom:10px;margin-bottom:14px">
      <div><div style="font-weight:800;font-size:20px;letter-spacing:-.03em">lavishome</div><div style="font-size:10px;color:#62727c">${esc(title)}</div></div>
      <div style="text-align:right;font-size:10px;color:#62727c">Dicetak ${esc(todayJakarta())}<br>${esc(subtitle)}</div>
    </div>
    <div style="margin-bottom:12px"><strong style="font-size:15px">${esc(partyName)}</strong><div style="font-size:11px;color:#62727c">${metaRows.map((r) => esc(r)).join(' · ')}</div></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr>${columns.map((c) => `<th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((cell, i) => `<td style="padding:5px 4px;border-bottom:1px solid #eee;${i > 2 ? 'text-align:right;white-space:nowrap' : ''}">${esc(cell)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length}" style="padding:10px;color:#62727c">Belum ada dokumen.</td></tr>`}</tbody>
    </table>
    <div style="margin-top:12px;width:280px;margin-left:auto;font-size:12px">
      ${totals.map(([label, value]) => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}
    </div>
    ${payments?.length ? `<h2 style="font-size:13px;margin:18px 0 6px">Riwayat pembayaran</h2><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Tanggal</th><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Dokumen</th><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Metode</th><th style="text-align:right;border-bottom:1px solid #cfc6b6;padding:6px 4px">Nominal</th></tr></thead><tbody>${payments.map((p) => `<tr><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.date)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.doc)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.method)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee;text-align:right">${esc(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}

function printCustomerStatement(ctx, customerId) {
  const { db } = ctx;
  const customer = byId(db.customers, customerId);
  if (!customer) { toast('Customer tidak ditemukan.', { tone: 'error' }); return; }
  const invoices = invoicesForCompany(db, ctx.companyId)
    .filter((inv) => inv.customerId === customerId && inv.status === 'posted')
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const total = invoices.reduce((a, inv) => a + Number(inv.total || 0), 0);
  const paid = invoices.reduce((a, inv) => a + invoicePaid(inv), 0);
  const outstanding = invoices.reduce((a, inv) => a + invoiceOutstanding(inv), 0);
  const payments = invoices.flatMap((inv) => (inv.payments ?? []).map((payment) => ({
    date: payment.date, doc: inv.id, method: payment.method || '—', amount: fmt.money(payment.amount),
  }))).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const html = statementFrame({
    title: 'Statement Piutang Customer',
    subtitle: (db.companies ?? []).find((c) => c.id === ctx.companyId)?.name ?? '',
    partyName: customer.name,
    metaRows: [customer.company, customer.address, customer.city, customer.phone].filter(Boolean),
    columns: ['Faktur', 'Tanggal', 'Jatuh Tempo', 'Tempo', 'Total', 'Terbayar', 'Sisa', 'Status'],
    rows: invoices.map((inv) => {
      const st = invoicePayState(inv);
      return [inv.id, inv.date, inv.dueDate, tempoMeta(inv.date, inv.dueDate).termLabel, fmt.money(inv.total), fmt.money(invoicePaid(inv)), fmt.money(invoiceOutstanding(inv)), st.label];
    }),
    totals: [['Total Faktur', fmt.money(total)], ['Total Terbayar', fmt.money(paid)], ['Total Sisa', fmt.money(outstanding)]],
    payments,
  });
  printDocument(`Statement Piutang ${customer.name}`, html);
}

function printSupplierStatement(ctx, supplierId) {
  const { db } = ctx;
  const supplier = byId(db.suppliers, supplierId);
  if (!supplier) { toast('Supplier tidak ditemukan.', { tone: 'error' }); return; }
  const bills = (db.supplierInvoices ?? [])
    .filter((bill) => bill.supplierId === supplierId)
    .sort((a, b) => String(billDate(a)).localeCompare(String(billDate(b))));
  const total = bills.reduce((a, b) => a + Number(b.amount || 0), 0);
  const paid = bills.reduce((a, b) => a + Number(b.paid || 0), 0);
  const outstanding = bills.reduce((a, b) => a + Math.max(0, Number(b.amount || 0) - Number(b.paid || 0)), 0);
  const payments = bills.flatMap((bill) => (bill.payments ?? []).map((payment) => ({
    date: payment.date, doc: bill.id, method: payment.method || '—', amount: fmt.money(payment.amount),
  }))).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const html = statementFrame({
    title: 'Statement Hutang Supplier',
    subtitle: (db.companies ?? []).find((c) => c.id === ctx.companyId)?.name ?? '',
    partyName: supplier.name,
    metaRows: [supplier.contact, supplier.phone, supplier.email, supplier.address].filter(Boolean),
    columns: ['Tagihan', 'Tanggal', 'Jatuh Tempo', 'Tempo', 'Total', 'Terbayar', 'Sisa', 'Status'],
    rows: bills.map((bill) => {
      const st = billPayState(bill);
      const out = Math.max(0, Number(bill.amount || 0) - Number(bill.paid || 0));
      return [bill.id, billDate(bill), billDueDate(bill), tempoMeta(billDate(bill), billDueDate(bill)).termLabel, fmt.money(bill.amount), fmt.money(bill.paid), fmt.money(out), st.label];
    }),
    totals: [['Total Tagihan', fmt.money(total)], ['Total Terbayar', fmt.money(paid)], ['Total Sisa', fmt.money(outstanding)]],
    payments,
  });
  printDocument(`Statement Hutang ${supplier.name}`, html);
}

function openQuickPayment(ctx, inv) {
  const outstanding = invoiceOutstanding(inv);
  if (outstanding <= 0) {
    toast('Faktur ini sudah lunas.', { tone: 'info' });
    return;
  }
  const formatAmount = (value) => Number(value || 0).toLocaleString('id-ID');
  openModal({
    title: `Bayar ${inv.id}`,
    description: `${inv.customerName} · sisa tagihan ${fmt.money(outstanding)}`,
    submitLabel: 'Catat pembayaran',
    body: `
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${formatAmount(outstanding)}" />`, { hint: 'Boleh sebagian; status dihitung otomatis.' })}
      <div class="small" data-quick-summary style="margin:-4px 0 10px"></div>
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Metode', `<select class="select" name="method"><option value="transfer">Transfer bank</option><option value="tunai">Tunai</option><option value="qris">QRIS</option><option value="giro">Giro</option></select>`)}
      ${field('Bukti (opsional)', `<input class="input" type="file" name="proof" accept="image/*" />`, { hint: 'Foto bukti transfer / kuitansi.', full: true })}
      <div class="span-2" data-quick-proof hidden style="margin-bottom:10px"><img alt="Pratinjau bukti" style="max-width:100%;max-height:180px;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#fff" /></div>
      ${field('Catatan', `<input class="input" name="note" placeholder="Keterangan penerimaan" />`, { full: true })}
    `,
    onMount(form) {
      const summary = form.querySelector('[data-quick-summary]');
      const update = () => {
        const paid = Number(String(form.amount.value).replace(/\D/g, '')) || 0;
        const left = Math.max(0, outstanding - paid);
        summary.innerHTML = left > 0
          ? `Sisa setelah pembayaran: <strong>${fmt.money(left)}</strong> · status <span class="badge badge-warn no-dot">Dibayar Sebagian</span>`
          : '<strong class="ok">Lunas setelah pembayaran ini.</strong> · status <span class="badge badge-ok no-dot">Lunas</span>';
      };
      form.amount.addEventListener('input', () => {
        const digits = String(form.amount.value).replace(/\D/g, '');
        form.amount.value = digits ? Number(digits).toLocaleString('id-ID') : '';
        update();
      });
      const preview = form.querySelector('[data-quick-proof]');
      const img = preview?.querySelector('img');
      form.proof?.addEventListener('change', () => {
        const file = form.proof.files?.[0];
        if (!file || !preview || !img) return;
        const reader = new FileReader();
        reader.onload = () => { img.src = String(reader.result); preview.hidden = false; };
        reader.readAsDataURL(file);
      });
      update();
    },
    async onSubmit(form, close) {
      const amount = Number(String(form.amount.value).replace(/\D/g, ''));
      if (!(amount > 0)) throw new Error('Nominal pembayaran harus lebih dari 0.');
      if (amount > outstanding) throw new Error(`Nominal melebihi sisa tagihan (${fmt.money(outstanding)}).`);
      const proofFile = form.proof?.files?.[0];
      const proofImage = proofFile ? await imageToDataUrl(proofFile, { maxBytes: 800_000 }) : '';
      ctx.store.update((db) => recordPayment(db, {
        invoiceId: inv.id,
        amount,
        kind: amount >= outstanding ? 'full' : 'installment',
        method: form.method.value,
        reference: form.note.value,
        date: form.date.value,
        proofImage,
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast(amount >= outstanding ? 'Pelunasan dicatat. Faktur lunas.' : 'Pembayaran sebagian dicatat.', { tone: 'success' });
    },
  });
}

function openCombinedPayment(ctx) {
  const { db } = ctx;
  const invoices = invoicesForCompany(db, ctx.companyId)
    .filter((inv) => inv.status === 'posted' && invoiceOutstanding(inv) > 0);
  const customerIds = [...new Set(invoices.map((inv) => inv.customerId))];
  const customers = customerIds.map((id) => {
    const rows = invoices.filter((inv) => inv.customerId === id);
    return {
      id,
      name: byId(db.customers, id)?.name ?? rows[0]?.customerName ?? id,
      total: rows.reduce((a, inv) => a + invoiceOutstanding(inv), 0),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  if (!customers.length) {
    toast('Tidak ada faktur terbit dengan sisa tagihan.', { tone: 'info' });
    return;
  }
  openModal({
    title: 'Pembayaran Gabungan',
    description: 'Satu transfer customer dialokasikan ke beberapa faktur sekaligus.',
    wide: true,
    submitLabel: 'Alokasikan pembayaran',
    body: `
      ${field('Customer', `<select class="select" name="customer">${customers.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · sisa ${fmt.money(c.total)}</option>`).join('')}</select>`)}
      <div data-combined-lines></div>
      <div class="form-grid" style="margin-top:12px">
        ${field('Tanggal terima', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
        ${field('Metode', `<select class="select" name="method"><option value="transfer">Transfer bank</option><option value="tunai">Tunai</option><option value="qris">QRIS</option><option value="giro">Giro</option></select>`)}
        ${field('Bank pengirim', `<select class="select" name="bank">${BANKS.map((bank) => `<option value="${bank.id}">${esc(bank.name)}</option>`).join('')}</select>`)}
        ${field('No. transfer / referensi', `<input class="input" name="reference" placeholder="Contoh: TRF-20261217-001" />`)}
      </div>
      ${field('Bukti transfer (opsional)', `<input class="input" type="file" name="proof" accept="image/*" />`, { full: true, hint: 'Satu bukti untuk seluruh alokasi.' })}
      <div class="card card-pad" style="background:var(--ivory-50);margin-top:8px">
        <div class="row-between"><span class="small muted">Total alokasi</span><strong class="num" data-combined-total>Rp 0</strong></div>
        <div class="row-between" style="margin-top:4px"><span class="small muted">Faktur dipilih</span><strong data-combined-count>0</strong></div>
      </div>
    `,
    onMount(form) {
      const box = form.querySelector('[data-combined-lines]');
      const totalEl = form.querySelector('[data-combined-total]');
      const countEl = form.querySelector('[data-combined-count]');
      const renderLines = () => {
        const list = invoices.filter((inv) => inv.customerId === form.customer.value)
          .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || String(a.date).localeCompare(String(b.date)));
        box.innerHTML = `<div class="row-between" style="margin:12px 0 6px"><strong class="small">Pilih faktur & nominal alokasi</strong><button class="btn btn-sm" type="button" data-comb-all>Pilih semua</button></div>
          <div class="table-wrap"><table class="data"><thead><tr><th>Pilih</th><th>Faktur</th><th>Jatuh tempo</th><th class="num">Sisa</th><th style="width:150px">Alokasi (Rp)</th></tr></thead><tbody>
          ${list.map((inv) => {
            const out = invoiceOutstanding(inv);
            return `<tr data-comb-row data-invoice="${esc(inv.id)}" data-outstanding="${out}">
              <td><input type="checkbox" class="comb-check" aria-label="Pilih ${esc(inv.id)}" /></td>
              <td><strong class="mono small">${esc(inv.id)}</strong><div class="xs muted">${esc(inv.date)}</div></td>
              <td class="small">${esc(inv.dueDate)}</td>
              <td class="num">${fmt.money(out)}</td>
              <td><input class="input comb-amount" inputmode="numeric" placeholder="0" disabled value="" /></td>
            </tr>`;
          }).join('')}</tbody></table></div>`;
        const recalc = () => {
          let total = 0;
          let count = 0;
          box.querySelectorAll('[data-comb-row]').forEach((row) => {
            const checked = row.querySelector('.comb-check').checked;
            const amountInput = row.querySelector('.comb-amount');
            amountInput.disabled = !checked;
            if (!checked) { amountInput.value = ''; return; }
            const amount = Number(String(amountInput.value).replace(/\D/g, '')) || 0;
            if (amount > 0) { total += amount; count += 1; }
          });
          totalEl.textContent = fmt.money(total);
          countEl.textContent = String(count);
        };
        box.querySelectorAll('.comb-check').forEach((check) => check.addEventListener('change', () => {
          const row = check.closest('[data-comb-row]');
          const input = row.querySelector('.comb-amount');
          if (check.checked) input.value = Number(row.dataset.outstanding || 0).toLocaleString('id-ID');
          recalc();
        }));
        box.querySelectorAll('.comb-amount').forEach((input) => input.addEventListener('input', () => {
          const digits = String(input.value).replace(/\D/g, '');
          input.value = digits ? Number(digits).toLocaleString('id-ID') : '';
          recalc();
        }));
        box.querySelector('[data-comb-all]')?.addEventListener('click', () => {
          box.querySelectorAll('.comb-check').forEach((check) => {
            if (check.checked) return;
            check.checked = true;
            check.dispatchEvent(new Event('change', { bubbles: true }));
          });
        });
        recalc();
      };
      form.customer.addEventListener('change', renderLines);
      renderLines();
    },
    async onSubmit(form, close) {
      const allocations = [...form.querySelectorAll('[data-comb-row]')]
        .filter((row) => row.querySelector('.comb-check').checked)
        .map((row) => {
          const outstanding = Number(row.dataset.outstanding || 0);
          const amount = Number(String(row.querySelector('.comb-amount').value).replace(/\D/g, '')) || 0;
          return { invoiceId: row.dataset.invoice, amount, outstanding };
        })
        .filter((row) => row.amount > 0);
      if (!allocations.length) throw new Error('Pilih minimal satu faktur dan isi nominal alokasi.');
      for (const row of allocations) {
        if (row.amount > row.outstanding) throw new Error(`Alokasi ${row.invoiceId} melebihi sisa tagihan.`);
      }
      const proofFile = form.proof?.files?.[0];
      const proofImage = proofFile ? await imageToDataUrl(proofFile, { maxBytes: 800_000 }) : '';
      const reference = String(form.reference.value ?? '').trim();
      ctx.store.update((db) => {
        for (const row of allocations) {
          recordPayment(db, {
            invoiceId: row.invoiceId,
            amount: row.amount,
            kind: row.amount >= row.outstanding ? 'full' : 'installment',
            method: form.method.value,
            bank: form.bank.value,
            reference,
            date: form.date.value,
            proofImage,
            note: `Pembayaran gabungan${reference ? ` · ${reference}` : ''}`,
            user: ctx.user,
          });
        }
      });
      close();
      toast(`${allocations.length} faktur dialokasikan · total ${fmt.money(allocations.reduce((a, r) => a + r.amount, 0))}.`, { tone: 'success' });
    },
  });
}

function openEditPayment(ctx, payment, invoice) {
  const formatAmount = (value) => Number(value || 0).toLocaleString('id-ID');
  openModal({
    title: `Edit pembayaran ${payment.id}`,
    description: `Faktur ${invoice.id} · ${invoice.customerName}`,
    submitLabel: 'Simpan perubahan',
    body: `
      ${field('Jenis', `<select class="select" name="kind">${Object.entries(PAYMENT_KIND).map(([k, v]) => `<option value="${k}" ${payment.kind === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${formatAmount(payment.amount)}" />`)}
      <div class="span-2 small" data-edit-remaining style="margin-top:-4px;margin-bottom:8px"></div>
      ${field('Metode', `<select class="select" name="method">${['transfer', 'tunai', 'qris', 'giro'].map((m) => `<option value="${m}" ${payment.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>`)}
      ${field('Bank pengirim', `<select class="select" name="bank">${BANKS.map((bank) => `<option value="${bank.id}" ${payment.bank === bank.id ? 'selected' : ''}>${esc(bank.name)}</option>`).join('')}</select>`)}
      ${field('No. transfer / referensi', `<input class="input" name="reference" value="${esc(payment.reference ?? '')}" />`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${esc(payment.date)}" />`)}
      ${field('Bukti baru (opsional)', `<input class="input" type="file" name="proof" accept="image/*" />`, { hint: 'Kosongkan untuk mempertahankan bukti lama.', full: true })}
      ${field('Catatan', `<input class="input" name="note" value="${esc(payment.note ?? '')}" />`, { full: true })}
      ${payment.proofImage ? `<div class="span-2"><div class="xs muted" style="margin-bottom:4px">Bukti saat ini</div><img src="${esc(payment.proofImage)}" alt="Bukti ${esc(payment.id)}" style="max-width:100%;max-height:200px;object-fit:contain;border:1px solid var(--line);border-radius:8px" /></div>` : ''}
    `,
    onMount(form) {
      const remainingEl = form.querySelector('[data-edit-remaining]');
      const updateRemaining = () => {
        const paid = Number(String(form.amount.value).replace(/\D/g, ''));
        const sisa = Math.max(0, invoiceOutstanding(invoice) + Number(payment.amount || 0) - paid);
        if (remainingEl) {
          remainingEl.innerHTML = sisa > 0
            ? `Sisa setelah pembayaran ini: <strong>${fmt.money(sisa)}</strong>`
            : '<strong class="ok">Lunas setelah pembayaran ini.</strong>';
        }
      };
      form.amount.addEventListener('input', () => {
        const digits = String(form.amount.value).replace(/\D/g, '');
        form.amount.value = digits ? Number(digits).toLocaleString('id-ID') : '';
        updateRemaining();
      });
      updateRemaining();
    },
    async onSubmit(form, close) {
      const file = form.proof?.files?.[0];
      const proofImage = file ? await imageToDataUrl(file, { maxBytes: 800_000 }) : undefined;
      ctx.store.update((db) => updatePayment(db, {
        id: payment.id,
        patch: {
          kind: form.kind.value,
          amount: Number(String(form.amount.value).replace(/\D/g, '')),
          method: form.method.value,
          bank: form.bank.value,
          reference: form.reference.value,
          date: form.date.value,
          note: form.note.value,
          ...(proofImage !== undefined ? { proofImage } : {}),
        },
        user: ctx.user,
      }));
      close();
      toast('Pembayaran diperbarui.', { tone: 'success' });
    },
  });
}

let payMenuDocBound = false;

export function mount(ctx) {
  document.querySelectorAll('[data-pay-more]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = btn.parentElement?.querySelector('[data-pay-menu]');
    if (!panel) return;
    const willOpen = panel.hidden;
    document.querySelectorAll('[data-pay-menu]').forEach((menu) => { menu.hidden = true; });
    document.querySelectorAll('[data-pay-more]').forEach((more) => more.setAttribute('aria-expanded', 'false'));
    panel.hidden = !willOpen;
    btn.setAttribute('aria-expanded', String(willOpen));
  }));
  if (!payMenuDocBound) {
    payMenuDocBound = true;
    document.addEventListener('click', () => {
      document.querySelectorAll('[data-pay-menu]').forEach((menu) => { menu.hidden = true; });
      document.querySelectorAll('[data-pay-more]').forEach((more) => more.setAttribute('aria-expanded', 'false'));
    });
  }
  document.querySelectorAll('[data-pay-tab]').forEach((btn) => btn.addEventListener('click', () => {
    const next = TABS.some(([k]) => k === btn.dataset.payTab) ? btn.dataset.payTab : 'masuk';
    tab = next;
    subState[next] = 'daftar';
    history.replaceState(null, '', next === 'masuk' ? '#/pembayaran?tab=masuk' : `#/pembayaran?tab=${encodeURIComponent(next)}`);
    ctx.store.emit();
  }));
  document.querySelectorAll('[data-pay-sub]').forEach((btn) => btn.addEventListener('click', () => {
    const main = tab;
    const next = btn.dataset.paySub === 'riwayat' ? 'riwayat' : 'daftar';
    subState[main] = next;
    history.replaceState(null, '', `#/pembayaran?tab=${encodeURIComponent(main)}${next === 'riwayat' ? '&sub=riwayat' : ''}`);
    ctx.store.emit();
  }));
  document.querySelectorAll('[data-pay-sort]').forEach((select) => {
    select.addEventListener('change', () => {
      const which = select.dataset.paySort;
      if (!state[which]) return;
      state[which].sort = select.value;
      ctx.store.emit();
    });
  });
  document.querySelectorAll('[data-pay-search]').forEach((input) => {
    input.addEventListener('input', () => {
      const which = input.dataset.paySearch;
      if (!state[which]) return;
      state[which].q = input.value;
      applyRowFilters(which);
    });
  });
  document.querySelectorAll('[data-pay-status]').forEach((select) => {
    select.addEventListener('change', () => {
      const which = select.dataset.payStatus;
      if (!state[which]) return;
      state[which].status = select.value;
      applyRowFilters(which);
    });
  });
  document.querySelectorAll('[data-pay-period]').forEach((select) => {
    select.addEventListener('change', () => {
      const which = select.dataset.payPeriod;
      if (!state[which]) return;
      state[which].period = select.value;
      const dateInput = document.querySelector(`[data-pay-date="${which}"]`);
      if (dateInput) {
        if (!dateInput.value) dateInput.value = todayJakarta();
        dateInput.disabled = select.value === 'all';
        dateInput.hidden = select.value === 'all';
        state[which].date = dateInput.value;
      }
      applyRowFilters(which);
    });
  });
  document.querySelectorAll('[data-pay-filter-toggle]').forEach((btn) => btn.addEventListener('click', () => {
    const extra = btn.closest('.card')?.querySelector('[data-pay-filter-extra]')
      ?? btn.parentElement?.parentElement?.querySelector('[data-pay-filter-extra]');
    if (!extra) return;
    const open = extra.hidden;
    extra.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }));
  document.querySelectorAll('[data-pay-date]').forEach((input) => {
    input.addEventListener('change', () => {
      const which = input.dataset.payDate;
      if (!state[which]) return;
      state[which].date = input.value || todayJakarta();
      applyRowFilters(which);
    });
  });
  document.querySelectorAll('[data-export-pay]').forEach((btn) => btn.addEventListener('click', () => exportPay(ctx, btn.dataset.exportPay)));
  document.querySelectorAll('[data-act="record-payment"]').forEach((btn) => btn.addEventListener('click', () => openPaymentPicker(ctx, tab)));
  document.querySelectorAll('[data-act="combined-payment"]').forEach((btn) => btn.addEventListener('click', () => openCombinedPayment(ctx)));
  document.querySelectorAll('[data-pay-invoice]').forEach((btn) => btn.addEventListener('click', () => {
    const inv = ctx.db.invoices.find((i) => i.id === btn.dataset.payInvoice);
    if (inv) openQuickPayment(ctx, inv);
  }));
  document.querySelectorAll('[data-statement-customer]').forEach((btn) => btn.addEventListener('click', () => printCustomerStatement(ctx, btn.dataset.statementCustomer)));
  document.querySelectorAll('[data-statement-supplier]').forEach((btn) => btn.addEventListener('click', () => printSupplierStatement(ctx, btn.dataset.statementSupplier)));
  document.querySelectorAll('[data-pay-saved]').forEach((select) => select.addEventListener('change', () => {
    const which = select.dataset.paySaved;
    if (!state[which]) return;
    const saved = readSavedFilters()[which] ?? [];
    const item = saved.find((row) => row.id === select.value);
    if (!item) return;
    state[which] = { ...state[which], ...(item.state ?? {}) };
    toast(`Filter "${item.name}" diterapkan.`, { tone: 'success' });
    ctx.store.emit();
  }));
  document.querySelectorAll('[data-save-filter]').forEach((btn) => btn.addEventListener('click', async () => {
    const which = btn.dataset.saveFilter;
    if (!state[which]) return;
    const name = await promptText({ title: 'Simpan filter pembayaran', label: 'Nama filter', placeholder: 'Contoh: Jatuh tempo minggu ini', submitLabel: 'Simpan filter' });
    if (!name) return;
    const all = readSavedFilters();
    const snapshot = {
      q: state[which].q,
      status: state[which].status,
      period: state[which].period,
      date: state[which].date,
      sort: state[which].sort,
    };
    all[which] = [...(all[which] ?? []), { id: `flt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, state: snapshot }];
    writeSavedFilters(all);
    toast(`Filter "${name}" disimpan.`, { tone: 'success' });
    ctx.store.emit();
  }));
  document.querySelectorAll('[data-delete-filter]').forEach((btn) => btn.addEventListener('click', () => {
    const which = btn.dataset.deleteFilter;
    const select = document.querySelector(`[data-pay-saved="${which}"]`);
    const selectedId = select?.value;
    if (!selectedId) { toast('Pilih filter tersimpan yang akan dihapus.', { tone: 'info' }); return; }
    const all = readSavedFilters();
    const item = (all[which] ?? []).find((row) => row.id === selectedId);
    all[which] = (all[which] ?? []).filter((row) => row.id !== selectedId);
    writeSavedFilters(all);
    toast(`Filter "${item?.name ?? ''}" dihapus.`, { tone: 'success' });
    ctx.store.emit();
  }));
  document.querySelectorAll('[data-pay]').forEach((btn) => btn.addEventListener('click', () => {
    const bill = ctx.db.supplierInvoices.find((b) => b.id === btn.dataset.pay);
    if (bill) openPayBill(ctx, bill);
  }));
  document.querySelectorAll('[data-edit-payment]').forEach((btn) => btn.addEventListener('click', () => {
    const invoice = byId(ctx.db.invoices, btn.dataset.invoice);
    const payment = invoice?.payments?.find((p) => p.id === btn.dataset.editPayment)
      ?? (ctx.db.payments ?? []).find((p) => p.id === btn.dataset.editPayment);
    if (payment && invoice) openEditPayment(ctx, payment, invoice);
  }));
  document.querySelectorAll('[data-delete-payment]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Hapus pembayaran?',
      message: 'Sisa tagihan faktur akan bertambah kembali. Tindakan ini dapat dicatat ulang.',
      confirmLabel: 'Hapus',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      ctx.store.update((db) => deletePayment(db, { id: btn.dataset.deletePayment, user: ctx.user }));
      toast('Pembayaran dihapus; sisa tagihan diperbarui.', { tone: 'success' });
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  }));
  applyRowFilters(tab);
}
