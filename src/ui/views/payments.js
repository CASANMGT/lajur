/** Pembayaran: Pembayaran Masuk (piutang customer) dan Pembayaran Keluar (hutang supplier). */

import { esc, icon, fmt, badge, toast, openModal, field, imageToDataUrl, confirmAction, downloadFile, toCsv } from '../dom.js';
import { byId, daysBetween, todayJakarta } from '../../domain/core.js';
import {
  PAYMENT_KIND, deletePayment, invoiceOutstanding, invoicePaid, invoicesForCompany, updatePayment,
} from '../../domain/sales.js';
import { paySupplierInvoice } from '../../domain/purchasing.js';
import { pageHead, statCard, can } from './common.js';
import { BANKS, bankById, bankMarkHtml } from '../../data/banks.js';
import { openPayment } from './sales.js';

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
    ['all', 'Semua Tanggal'],
    ['day', 'Harian'],
    ['week', 'Mingguan'],
    ['month', 'Bulanan'],
    ['quarter', 'Kuartalan'],
  ].map(([k, label]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function tabsHtml(active) {
  return `<div class="tabs" role="tablist" aria-label="Pembayaran">
    ${TABS.map(([k, label]) => `<button class="tab" type="button" role="tab" data-pay-tab="${k}" aria-selected="${active === k}">${esc(label)}</button>`).join('')}
  </div>`;
}

function subTabsHtml(which) {
  const active = subState[which];
  return `<div class="tabs" role="tablist" aria-label="${which === 'masuk' ? 'Pembayaran masuk' : 'Pembayaran keluar'}" style="margin-top:-6px;margin-bottom:14px">
    ${SUB_TABS[which].map(([k, label]) => `<button class="tab" type="button" role="tab" data-pay-sub="${k}" aria-selected="${active === k}">${esc(label)}</button>`).join('')}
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
  return `<button class="btn btn-primary" type="button" data-act="record-payment">${icon('plus')} Catat Pembayaran</button>`;
}

function pageHeadFor(ctx) {
  return pageHead({
    eyebrow: 'Pembayaran',
    title: 'Pembayaran',
    sub: 'Kelola penerimaan dari customer dan pembayaran kepada supplier.',
    actions: pageActions(ctx),
  });
}

function statusOptions(active) {
  return [
    ['all', 'Semua Status'],
    ['unpaid', 'Belum Dibayar'],
    ['partial', 'Dibayar Sebagian'],
    ['overdue', 'Jatuh Tempo'],
    ['paid', 'Lunas'],
  ].map(([k, label]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function searchControls(which, placeholder) {
  const s = state[which];
  return `<div class="row" style="gap:8px;flex-wrap:wrap">
    <input class="input" type="search" data-pay-search="${which}" value="${esc(s.q)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" style="min-width:200px" />
    <select class="select" data-pay-status="${which}" aria-label="Filter status" style="min-width:170px">${statusOptions(s.status)}</select>
    <select class="select" data-pay-sort="${which}" aria-label="Urutkan" style="min-width:170px">${sortOptions(s.sort)}</select>
    <select class="select" data-pay-period="${which}" aria-label="Filter periode" style="min-width:140px">${periodOptions(s.period)}</select>
    <input class="input" type="date" data-pay-date="${which}" value="${esc(s.date)}" aria-label="Tanggal filter" ${s.period === 'all' ? 'disabled' : ''} style="width:150px" />
    <button class="btn" type="button" data-export-pay="${which}">${icon('download')} Export</button>
  </div>
  <div class="xs muted" data-pay-range="${which}" style="width:100%"></div>`;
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
  const visibleCount = filterByState(rows, state.masuk).length;
  const receipts = paymentRows(ctx);
  const canPay = can(role, 'invoice.pay');
  const head = `${pageHeadFor(ctx)}${tabsHtml('masuk')}${subTabsHtml('masuk')}`;
  if (subState.masuk === 'riwayat') return `${head}${renderIncomingHistory(ctx, receipts)}`;

  return `
    ${head}
    <div class="kpi-strip" style="margin-bottom:16px">
      ${statCard({ label: 'Total Piutang', value: fmt.money(totalPiutang), meta: `${rows.length} faktur terbit` })}
      ${statCard({ label: 'Sudah Diterima', value: fmt.money(totalReceived), meta: 'Pembayaran customer' })}
      ${statCard({ label: 'Sisa Piutang', value: fmt.money(totalOutstanding), meta: 'Belum tertagih', tone: totalOutstanding ? 'warn' : 'ok' })}
      ${statCard({ label: 'Jatuh Tempo', value: String(overdueCount), meta: 'Tagihan lewat jatuh tempo', tone: overdueCount ? 'warn' : '' })}
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="card-head" style="align-items:flex-start;gap:12px;flex-wrap:wrap">
        <div><h2>Daftar Piutang Customer</h2><p>Tagihan berdasarkan faktur penjualan · urut terbaru.</p></div>
        ${searchControls('masuk', 'Cari faktur / nama customer')}
      </div>
      <div class="table-wrap desktop-table"><table class="data">
        <thead><tr><th>No. Faktur</th><th>Customer</th><th>Tanggal</th><th>Jatuh Tempo</th><th>Tempo</th><th>Sisa Hari</th><th class="num">Total Faktur</th><th class="num">Terbayar</th><th class="num">Sisa</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>${filtered.map(({ invoice, state: payState, paid, outstanding, date, termLabel, leftLabel, leftTone, search }) => `<tr data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <td><a class="mono strong" href="#/penjualan/${esc(invoice.id)}">${esc(invoice.id)}</a><div class="xs muted">Faktur Penjualan</div></td>
          <td><strong class="small">${esc(invoice.customerName)}</strong></td>
          <td class="small">${esc(invoice.date)}</td>
          <td class="small ${payState.key === 'overdue' ? 'strong' : ''}">${esc(invoice.dueDate)}</td>
          <td class="small">${esc(termLabel)}</td>
          <td>${outstanding > 0 ? badge(leftLabel, leftTone) : '<span class="xs muted">Lunas</span>'}</td>
          <td class="num">${fmt.money(invoice.total)}</td>
          <td class="num">${fmt.money(paid)}</td>
          <td class="num strong">${outstanding ? fmt.money(outstanding) : '—'}</td>
          <td>${badge(payState.label, payState.tone)}</td>
          <td>${outstanding > 0 && canPay ? `<button class="btn btn-sm btn-primary" type="button" data-pay-invoice="${esc(invoice.id)}">Bayar</button>` : `<a class="btn btn-sm" href="#/penjualan/${esc(invoice.id)}">Detail</a>`}</td>
        </tr>`).join('') || `<tr><td colspan="11"><div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="mobile-cards">
        ${filtered.map(({ invoice, state: payState, paid, outstanding, date, termLabel, leftLabel, leftTone, search }) => `<div class="roll-card" data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <div class="top"><span class="id mono">${esc(invoice.id)}</span>${badge(payState.label, payState.tone)}</div>
          <div class="small strong">${esc(invoice.customerName)}</div>
          <div class="xs muted">${esc(invoice.date)} · jatuh tempo ${esc(invoice.dueDate)}</div>
          <div class="xs muted">Tempo ${esc(termLabel)} · ${outstanding > 0 ? esc(leftLabel) : 'Lunas'}</div>
          <div class="grid3"><div class="kv"><span>Total</span><strong>${fmt.money(invoice.total)}</strong></div><div class="kv"><span>Terbayar</span><strong>${fmt.money(paid)}</strong></div><div class="kv"><span>Sisa</span><strong>${outstanding ? fmt.money(outstanding) : '—'}</strong></div></div>
          ${outstanding > 0 && canPay ? `<div class="row" style="margin-top:6px"><button class="btn btn-sm btn-primary" type="button" data-pay-invoice="${esc(invoice.id)}">Bayar</button></div>` : ''}
        </div>`).join('')}
      </div>
      <div class="xs muted" style="padding:10px 14px" data-pay-count data-pay-total="${rows.length}">Menampilkan ${visibleCount} dari ${rows.length} tagihan</div>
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
    <div class="card-head"><div><h2>Riwayat Pembayaran Masuk</h2><p>${receipts.length} penerimaan · urut terbaru · edit/hapus pembayaran bila perlu.</p></div><span class="badge no-dot">${receipts.length}</span></div>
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
  const visibleCount = filterByState(rows, state.keluar).length;
  const canPay = role === 'manager';
  const outgoing = supplierPaymentRows(db);
  const head = `${pageHeadFor(ctx)}${tabsHtml('keluar')}${subTabsHtml('keluar')}`;
  if (subState.keluar === 'riwayat') return `${head}${renderOutgoingHistory(ctx, outgoing)}`;

  return `
    ${head}
    <div class="kpi-strip" style="margin-bottom:16px">
      ${statCard({ label: 'Total Hutang', value: fmt.money(totalHutang), meta: `${rows.length} tagihan supplier` })}
      ${statCard({ label: 'Sudah Dibayar', value: fmt.money(totalPaid), meta: 'Pembayaran ke supplier' })}
      ${statCard({ label: 'Sisa Hutang', value: fmt.money(totalOutstanding), meta: 'Belum dibayar', tone: totalOutstanding ? 'warn' : 'ok' })}
      ${statCard({ label: 'Jatuh Tempo', value: String(overdueCount), meta: 'Tagihan lewat jatuh tempo', tone: overdueCount ? 'warn' : '' })}
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="card-head" style="align-items:flex-start;gap:12px;flex-wrap:wrap">
        <div><h2>Daftar Hutang Supplier</h2><p>Tagihan berdasarkan penerimaan pembelian · urut terbaru.</p></div>
        ${searchControls('keluar', 'Cari tagihan / nama supplier')}
      </div>
      <div class="table-wrap desktop-table"><table class="data">
        <thead><tr><th>No. Tagihan</th><th>Supplier</th><th>Tanggal</th><th>Jatuh Tempo</th><th>Tempo</th><th>Sisa Hari</th><th class="num">Total Tagihan</th><th class="num">Terbayar</th><th class="num">Sisa</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>${filtered.map(({ bill, supplierName, state: payState, paid, outstanding, date, termLabel, leftLabel, leftTone, search }) => `<tr data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <td><span class="mono strong">${esc(bill.id)}</span><div class="xs muted">Tagihan Pembelian${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div></td>
          <td><strong class="small">${esc(supplierName)}</strong>${bill.receiptId ? `<div class="xs muted">${esc(bill.receiptId)}</div>` : ''}</td>
          <td class="small">${esc(billDate(bill))}</td>
          <td class="small ${payState.key === 'overdue' ? 'strong' : ''}">${esc(billDueDate(bill) || '—')}</td>
          <td class="small">${esc(termLabel)}</td>
          <td>${outstanding > 0 ? badge(leftLabel, leftTone) : '<span class="xs muted">Lunas</span>'}</td>
          <td class="num">${fmt.money(bill.amount)}${bill.currency !== 'IDR' ? `<div class="xs muted">${esc(bill.currency)} ${Number(bill.amountForeign || 0).toLocaleString('id-ID')}</div>` : ''}</td>
          <td class="num">${fmt.money(paid)}${bill.currency !== 'IDR' ? `<div class="xs muted">${esc(bill.currency)} ${Number(bill.paidForeign ?? 0).toLocaleString('id-ID')}</div>` : ''}</td>
          <td class="num strong">${outstanding ? fmt.money(outstanding) : '—'}</td>
          <td>${badge(payState.label, payState.tone)}</td>
          <td>${outstanding > 0 && canPay ? `<button class="btn btn-sm btn-primary" type="button" data-pay="${esc(bill.id)}">Bayar</button>` : (outstanding <= 0 ? `<span class="xs muted">—</span>` : `<span class="xs muted">Manajer</span>`)}</td>
        </tr>`).join('') || `<tr><td colspan="11"><div class="empty">${icon('wallet')}<strong>Tidak ada tagihan</strong><p>Ubah pencarian atau filter status.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="mobile-cards">
        ${filtered.map(({ bill, supplierName, state: payState, paid, outstanding, date, termLabel, leftLabel, search }) => `<div class="roll-card" data-pay-row data-search="${esc(search)}" data-status="${payState.key}" data-date="${esc(date)}">
          <div class="top"><span class="id mono">${esc(bill.id)}</span>${badge(payState.label, payState.tone)}</div>
          <div class="small strong">${esc(supplierName)}</div>
          <div class="xs muted">${esc(billDate(bill))} · jatuh tempo ${esc(billDueDate(bill) || '—')}${bill.poId ? ` · ${esc(bill.poId)}` : ''}</div>
          <div class="xs muted">Tempo ${esc(termLabel)} · ${outstanding > 0 ? esc(leftLabel) : 'Lunas'}</div>
          <div class="grid3"><div class="kv"><span>Total</span><strong>${fmt.money(bill.amount)}</strong></div><div class="kv"><span>Terbayar</span><strong>${fmt.money(paid)}</strong></div><div class="kv"><span>Sisa</span><strong>${outstanding ? fmt.money(outstanding) : '—'}</strong></div></div>
          ${outstanding > 0 && canPay ? `<div class="row" style="margin-top:6px"><button class="btn btn-sm btn-primary" type="button" data-pay="${esc(bill.id)}">Bayar</button></div>` : ''}
        </div>`).join('')}
      </div>
      <div class="xs muted" style="padding:10px 14px" data-pay-count data-pay-total="${rows.length}">Menampilkan ${visibleCount} dari ${rows.length} tagihan</div>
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
    <div class="card-head"><div><h2>Riwayat Pembayaran Keluar</h2><p>${rows.length} pembayaran · urut terbaru · ${foreignCount} pembayaran valas.</p></div><span class="badge no-dot">${rows.length}</span></div>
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
      if (inv) openPayment(ctx, inv);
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
  let shown = 0;
  for (const row of rows) {
    const statusOk = s.status === 'all' || row.dataset.status === s.status;
    const qOk = !q || (row.dataset.search ?? '').includes(q);
    const docDate = row.dataset.date ?? '';
    const dateOk = !range.from || (docDate && docDate >= range.from && docDate <= range.to);
    row.hidden = !(statusOk && qOk && dateOk);
  }
  for (const row of counted) {
    if (!row.hidden) shown += 1;
  }
  const counter = root.querySelector('[data-pay-count]');
  if (counter) {
    const total = Number(counter.dataset.payTotal) || counted.length;
    counter.textContent = `Menampilkan ${shown} dari ${total} tagihan`;
  }
  const rangeEl = root.querySelector(`[data-pay-range="${which}"]`);
  if (rangeEl) {
    rangeEl.textContent = range.from
      ? `Periode: ${range.from === range.to ? fmt.date(range.from) : `${fmt.date(range.from)} – ${fmt.date(range.to)}`}`
      : '';
  }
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

export function mount(ctx) {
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
        state[which].date = dateInput.value;
      }
      applyRowFilters(which);
    });
  });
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
  document.querySelectorAll('[data-pay-invoice]').forEach((btn) => btn.addEventListener('click', () => {
    const inv = ctx.db.invoices.find((i) => i.id === btn.dataset.payInvoice);
    if (inv) openPayment(ctx, inv);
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
