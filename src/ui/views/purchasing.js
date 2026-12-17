/** Pembelian: PO pemasok, penerimaan, tagihan, pemasok. */

import {
  esc, icon, fmt, badge, toast, openModal, field, printDocument,
} from '../dom.js';
import { byId, daysBetween, parseM, todayJakarta } from '../../domain/core.js';
import { availableMm } from '../../domain/inventory.js';
import {
  PO_STATUS, approvePO, createPO, createSupplierReturn, isSupplierActive, paySupplierInvoice, payablesAging,
  poLineOpen, receivePO,
} from '../../domain/purchasing.js';
import {
  SHIPMENT_MODE, SHIPMENT_STATUS, activeShipmentForPO, createShipment, landedAddPerUnit,
  shipmentProgress, shipmentStats, shipmentsForPO, updateShipmentStatus,
} from '../../domain/shipments.js';
import { attachmentMeta } from '../../domain/attachments.js';
import { settingsOf } from '../../domain/settings.js';
import { isAdvancedMode } from '../../domain/features.js';
import { pageHead, statCard, warehouseOf, can, warehouseOptions, roleHint } from './common.js';
import { latestFxRate, latestSupplierPrice } from '../../domain/pricing.js';
import {
  IPO_STATUS, cancelInternalPO, createInternalPO, internalPOsForCompany, internalPriceOf,
  receiveInternalPO, shipInternalPO,
} from '../../domain/internal-po.js';
import { printPoHtml } from './print.js';

let tab = 'daftar';
const TAB_ALIASES = { po: 'daftar' };

export function render(ctx) {
  if (ctx.route.id) return renderPoDetail(ctx);

  const { db, role } = ctx;
  const advanced = isAdvancedMode(db);
  const ap = payablesAging(db);
  const open = ap.items.length;
  const late = ap.items.filter((i) => i.daysLate > 0).length;
  const ship = shipmentStats(db);
  const showFinance = role === 'manager';
  const hasOtherCompany = (db.companies ?? []).some((c) => c.id !== ctx.companyId && c.active !== false);
  const tabs = [
    ['daftar', 'Daftar Pembelian'],
    ...(can(role, 'po.create') ? [['buat', 'Buat Pembelian']] : []),
    ['penerimaan', 'Penerimaan Barang'],
    ['retur', 'Retur Pembelian'],
    ...(hasOtherCompany ? [['internal', 'Pembelian Internal']] : []),
    ...(advanced ? [['pengiriman', 'Pengiriman Impor']] : []),
    ...(showFinance && advanced ? [['tagihan', 'Tagihan & Pembayaran']] : []),
  ];
  let requestedTab = ctx.route.query?.tab;
  if (requestedTab && TAB_ALIASES[requestedTab]) requestedTab = TAB_ALIASES[requestedTab];
  if (requestedTab && tabs.some(([k]) => k === requestedTab)) tab = requestedTab;
  if (!tabs.some(([k]) => k === tab)) tab = 'daftar';

  const headByTab = {
    daftar: ['Daftar pembelian', 'PO eksternal ke pemasok, status penerimaan, dan sisa barang.'],
    buat: ['Buat pembelian', 'Buat purchase order langsung di halaman ini. Harga pemasok terbaru ditampilkan sebelum disimpan.'],
    penerimaan: ['Penerimaan barang', 'Catat barang datang dari PO atau lihat semua dokumen penerimaan.'],
    retur: ['Retur pembelian', 'Retur sebagian atau penuh ke pemasok. Stok berkurang dan tagihan pemasok ikut disesuaikan.'],
    internal: ['Pembelian internal', 'PO internal antar-PT dengan harga khusus internal.'],
    pengiriman: ['Pengiriman impor', 'Lacak BL/container, ETA, bea cukai, dan landed cost.'],
    tagihan: ['Tagihan & pembayaran', 'Tagihan pemasok dan pembayaran utang.'],
  };
  const [headTitle, headSub] = headByTab[tab] ?? headByTab.daftar;
  const actions = tab === 'daftar' && can(role, 'po.create')
    ? `<a class="btn btn-primary" href="#/pembelian?tab=buat">${icon('plus')} Buat PO</a>`
    : tab === 'retur' && can(role, 'po.receive')
      ? `<button class="btn btn-primary" type="button" data-act="new-supplier-return">${icon('plus')} Buat retur</button>`
      : '';

  return `
    ${pageHead({
      eyebrow: 'Pembelian',
      title: headTitle,
      sub: headSub,
      actions,
    })}
    <div class="tabs" role="tablist">
      ${tabs.map(([k, label]) => `<button class="tab" role="tab" aria-selected="${tab === k}" data-tab="${k}">${esc(label)}</button>`).join('')}
    </div>
    ${tab === 'daftar' ? `<div class="kpi-strip" style="margin-bottom:16px">
      ${showFinance ? statCard({ label: 'Utang pemasok', value: fmt.money(ap.total), meta: `${open} tagihan terbuka`, tone: 'warn', iconName: 'truck' }) : ''}
      ${showFinance ? statCard({ label: 'Lewat jatuh tempo', value: String(late), meta: 'Tagihan perlu dibayar', tone: 'warn' }) : ''}
      ${statCard({ label: 'PO berjalan', value: String(db.purchaseOrders.filter((p) => ['approved', 'partial'].includes(p.status)).length), meta: 'Belum diterima lengkap' })}
      ${advanced ? statCard({ label: 'Pengiriman aktif', value: String(ship.active), meta: `${ship.late} lewat ETA · ${ship.customs} di bea cukai`, tone: ship.late ? 'warn' : '' }) : ''}
      ${showFinance ? '' : statCard({ label: 'Penerimaan', value: String(db.goodsReceipts.length), meta: 'Dokumen GR tersimpan' })}
    </div>` : ''}
    ${tab === 'daftar' ? renderPoTab(ctx)
      : tab === 'buat' ? renderCreatePoTab(ctx)
        : tab === 'penerimaan' ? renderReceiptTab(ctx)
          : tab === 'retur' ? renderReturnTab(ctx)
            : tab === 'internal' ? renderInternalPurchases(ctx)
              : tab === 'pengiriman' ? renderShipmentTab(ctx)
                : tab === 'tagihan' ? renderBillTab(ctx) : renderPoTab(ctx)}`;
}

function renderPoTab(ctx) {
  const { db } = ctx;
  const showMoney = ctx.role === 'manager';
  const rows = [...db.purchaseOrders].sort((a, b) => (a.date < b.date ? 1 : -1));
  return `<section class="card">
    <div class="table-wrap desktop-table">
      <table class="data">
        <thead><tr><th>PO</th><th>Pemasok</th><th class="hide-sm">Estimasi</th><th style="min-width:150px">Diterima</th>${showMoney ? '<th class="num">Total</th>' : ''}<th>Status</th></tr></thead>
        <tbody>${rows.map((po) => {
          const lines = po.lines;
          const ordered = lines.reduce((a, l) => a + (l.qtyMm ?? 0) + (l.qtyPcs ?? 0), 0);
          const received = lines.reduce((a, l) => a + (l.receivedMm ?? 0) + (l.receivedPcs ?? 0), 0);
          const pct = ordered ? Math.round((received / ordered) * 100) : 0;
          return `<tr data-href="#/pembelian/${po.id}" tabindex="0" role="link">
            <td><span class="mono strong">${esc(po.id)}</span><div class="xs muted">${esc(po.date)}</div></td>
            <td>${esc(po.supplierName)}</td>
            <td class="hide-sm">${esc(po.expectedDate)}${po.expectedDate < todayJakarta() && ['approved', 'partial'].includes(po.status) ? ' <span class="badge badge-warn no-dot">lewat</span>' : ''}</td>
            <td><div class="meter"><i style="width:${pct}%" class="${pct < 100 ? 'warn' : ''}"></i></div><div class="xs muted">${pct}%</div></td>
            ${showMoney ? `<td class="num">${fmt.money(po.total)}</td>` : ''}
            <td>${badge(PO_STATUS[po.status].label, PO_STATUS[po.status].tone)}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>
    <div class="mobile-cards">
      ${rows.map((po) => `<a class="roll-card" href="#/pembelian/${po.id}" style="color:inherit;text-decoration:none">
        <div class="top"><span class="id">${esc(po.id)}</span>${badge(PO_STATUS[po.status].label, PO_STATUS[po.status].tone)}</div>
        <div class="small strong">${esc(po.supplierName)}</div>
        <div class="xs muted">Estimasi ${esc(po.expectedDate)} · ${esc(po.note || '')}</div>
        <div class="grid3">${showMoney ? `<div class="kv"><span>Total</span><strong>${fmt.money(po.total)}</strong></div>` : ''}<div class="kv"><span>Baris</span><strong>${po.lines.length}</strong></div><div class="kv"><span>Status</span><strong>${esc(PO_STATUS[po.status].label)}</strong></div></div>
      </a>`).join('')}
    </div>
  </section>`;
}

function renderReceiptTab(ctx) {
  const { db, role } = ctx;
  const pending = db.purchaseOrders.filter((p) => ['approved', 'partial'].includes(p.status));
  const rows = [...db.goodsReceipts].sort((a, b) => (a.date < b.date ? 1 : -1));
  return `${pending.length ? `<section class="card" style="margin-bottom:16px">
      <div class="card-head"><div><h2>PO menunggu penerimaan</h2><p>Catat barang datang sebagian atau lengkap. Penerimaan melebihi sisa PO ditolak.</p></div><span class="badge no-dot">${pending.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>PO</th><th>Pemasok</th><th class="hide-sm">Estimasi</th><th>Aksi</th></tr></thead>
        <tbody>${pending.map((po) => `<tr>
          <td><a class="mono strong" href="#/pembelian/${po.id}">${esc(po.id)}</a><div class="xs muted">${esc(po.date)}</div></td>
          <td>${esc(po.supplierName)}</td>
          <td class="hide-sm">${esc(po.expectedDate)}</td>
          <td>${can(role, 'po.receive') ? `<button class="btn btn-sm btn-primary" type="button" data-receive-po="${esc(po.id)}">${icon('truck')} Terima barang</button>` : `<a class="small" href="#/pembelian/${po.id}">Lihat PO</a>`}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}
    <div class="notice notice-info" style="margin-bottom:12px">${icon('box')}<div>Semua penerimaan barang — dari PO maupun <strong>Tambah stok</strong> langsung. Penerimaan langsung tidak membuat utang pemasok.</div></div>
    <section class="card">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Dokumen</th><th>Jenis</th><th>Asal</th><th class="hide-sm">Gudang</th><th class="hide-sm">Tanggal</th><th class="num">Nilai</th></tr></thead>
        <tbody>${rows.map((r) => {
          const adhoc = r.kind === 'adhoc';
          const po = r.poId ? db.purchaseOrders.find((p) => p.id === r.poId) : null;
          return `<tr>
            <td class="mono">${esc(r.id)}<div class="xs muted">${esc(r.ref)}</div></td>
            <td>${adhoc ? badge('Tambah stok', 'copper') : badge('PO pemasok', 'teal')}</td>
            <td>${adhoc ? `<span class="small muted">${esc(r.note)}</span>` : `${po ? `<a class="small" href="#/pembelian/${po.id}">${esc(po.id)}</a> · ` : ''}${esc(byId(db.suppliers, r.supplierId)?.name ?? '—')}`}</td>
            <td class="hide-sm">${esc(warehouseOf(db, r.warehouseId)?.code ?? '—')}</td>
            <td class="hide-sm">${esc(r.date)}</td>
            <td class="num">${fmt.money(r.total)}</td>
          </tr>`;
        }).join('') || `<tr><td colspan="6"><div class="empty">${icon('box')}<strong>Belum ada penerimaan</strong></div></td></tr>`}</tbody>
      </table></div>
    </section>`;
}

function returnSummary(ret) {
  return (ret.lines ?? []).map((l) => (
    l.kind === 'fabric'
      ? `Roll ${l.rollId} · ${fmt.m(l.qtyMm)}`
      : `${l.description} · ${fmt.pcs(l.qtyPcs)} pcs`
  )).join('<br>');
}

function renderReturnTab(ctx) {
  const { db, role } = ctx;
  const rows = (db.returns ?? [])
    .filter((r) => r.type === 'supplier')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
  const totalCredit = rows.reduce((a, r) => a + Number(r.credit || 0), 0);
  return `<div class="notice notice-info" style="margin-bottom:12px">${icon('refresh')}<div>Retur pembelian mengurangi tagihan pemasok terkait dan mengeluarkan roll/spare part dari stok. Boleh retur sebagian per roll atau per pcs.</div></div>
    <section class="card">
      <div class="card-head"><div><h2>Retur ke pemasok</h2><p>${rows.length} dokumen retur · total kredit ${fmt.money(totalCredit)}</p></div>${can(role, 'po.receive') && rows.length ? `<button class="btn btn-sm btn-primary" type="button" data-act="new-supplier-return">${icon('plus')} Buat retur</button>` : ''}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Retur</th><th>Tanggal</th><th>Penerimaan</th><th>Pemasok</th><th>Barang</th><th>Alasan</th><th class="num">Kredit</th></tr></thead>
        <tbody>${rows.map((ret) => {
          const receipt = (db.goodsReceipts ?? []).find((r) => r.id === ret.receiptId);
          return `<tr>
            <td class="mono strong">${esc(ret.id)}<div class="xs muted">${esc(ret.postedBy || '')}</div></td>
            <td>${esc(ret.date)}</td>
            <td>${receipt ? `${receipt.poId ? `<a class="mono small" href="#/pembelian/${esc(receipt.poId)}" title="${esc(receipt.ref)}">${esc(receipt.id)}</a>` : `<span class="mono small">${esc(receipt.id)}</span>`}<div class="xs muted">${esc(receipt.ref)}</div>` : esc(ret.receiptId || '—')}</td>
            <td>${esc(byId(db.suppliers, ret.supplierId)?.name ?? ret.supplierId ?? '—')}</td>
            <td class="small">${returnSummary(ret) || '—'}</td>
            <td class="small">${esc(ret.reason || '—')}</td>
            <td class="num strong">${fmt.money(ret.credit)}</td>
          </tr>`;
        }).join('') || `<tr><td colspan="7"><div class="empty">${icon('refresh')}<strong>Belum ada retur pembelian</strong><p>Pilih Buat retur untuk mengembalikan barang dari dokumen penerimaan.</p></div></td></tr>`}</tbody>
      </table></div>
    </section>`;
}

function renderCreatePoTab(ctx) {
  const { db, role } = ctx;
  if (!can(role, 'po.create')) return roleHint(role, 'po.create', 'Membuat purchase order adalah wewenang manajer.');
  if (!(db.suppliers ?? []).some(isSupplierActive)) {
    return `<div class="notice notice-warn">${icon('alert')}<div><strong>Tidak ada pemasok aktif.</strong> Aktifkan pemasok di Master Supplier terlebih dahulu.</div></div>`;
  }
  return `<section class="card card-pad">
    <form novalidate data-po-inline-form>
      <div data-form-error class="notice notice-danger" hidden style="margin-bottom:12px"></div>
      ${poFormHtml(ctx)}
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <a class="btn btn-ghost" href="#/pembelian?tab=daftar">Batal</a>
        <button class="btn btn-primary" type="submit">${icon('check')} Simpan PO</button>
      </div>
    </form>
  </section>`;
}

function renderInternalPurchases(ctx) {
  const { db, role } = ctx;
  const pos = internalPOsForCompany(db, ctx.companyId).sort((a, b) => (a.date < b.date ? 1 : -1));
  const purchases = db.invoices
    .filter((inv) => inv.internalCompanyId === ctx.companyId && !inv.internalPOId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const source = (db.companies ?? []).find((c) => c.id !== ctx.companyId && c.active !== false);
  return `<div class="notice notice-info" style="margin-bottom:12px">${icon('transfer')}<div><strong>Contoh alur PO internal.</strong> Bali membuka stok Jakarta → masukkan roll ke PO → harga internal otomatis lebih murah dari penjualan luar → Jakarta menyetujui & mengirim → Bali menerima. Tidak ada deposit; ini transaksi antar-PT.</div></div>
    <div class="row" style="margin-bottom:12px">
      ${can(role, 'invoice.create') && source ? `<button class="btn btn-primary" type="button" data-act="new-internal-po">${icon('plus')} Buat PO internal</button>` : ''}
      <span class="small muted">${pos.length} PO internal · ${purchases.length} faktur internal lama</span>
    </div>
    <section class="card" style="margin-bottom:16px">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>PO internal</th><th>Arah</th><th>Tanggal</th><th class="num">Total internal</th><th>Status</th><th>Baris</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${pos.map((po) => {
          const buyer = byId(db.companies, po.buyerCompanyId);
          const seller = byId(db.companies, po.sellerCompanyId);
          const isBuyer = po.buyerCompanyId === ctx.companyId;
          const isSeller = po.sellerCompanyId === ctx.companyId;
          return `<tr>
            <td class="mono strong">${esc(po.id)}<div class="xs muted">${esc(po.requestedByName || '')}</div>${po.invoiceId ? `<a class="xs" href="#/penjualan/${po.invoiceId}">${esc(po.invoiceId)}</a>` : ''}</td>
            <td class="small">${esc(buyer?.code ?? '')} ← ${esc(seller?.code ?? '')}<div class="xs muted">${esc(buyer?.name ?? '')}</div></td>
            <td>${esc(po.date)}<div class="xs muted">ETA ${esc(po.expectedDate || '—')}</div></td>
            <td class="num">${fmt.money(po.total)}<div class="xs muted">hemat ${Number(po.discountPct) || 0}%</div></td>
            <td>${badge(IPO_STATUS[po.status]?.label ?? po.status, IPO_STATUS[po.status]?.tone ?? 'muted')}${po.trackingRef ? `<div class="xs muted mono">${esc(po.trackingRef)}</div>` : ''}</td>
            <td class="num">${po.lines.length}</td>
            <td class="right"><div class="row" style="justify-content:flex-end;flex-wrap:wrap">
              ${isSeller && po.status === 'requested' ? `<button class="btn btn-sm btn-primary" data-ship-ipo="${po.id}">Setujui & kirim</button>` : ''}
              ${isBuyer && po.status === 'shipped' ? `<button class="btn btn-sm btn-primary" data-receive-ipo="${po.id}">Konfirmasi terima</button>` : ''}
              ${isBuyer && po.status === 'requested' ? `<button class="btn btn-sm btn-danger" data-cancel-ipo="${po.id}">Batal</button>` : ''}
            </div></td>
          </tr>`;
        }).join('') || `<tr><td colspan="7"><div class="empty">${icon('transfer')}<strong>Belum ada PO internal</strong><p>Bali dapat membuat PO dari stok Jakarta dengan harga internal.</p></div></td></tr>`}</tbody>
      </table></div>
    </section>
    ${purchases.length ? `<section class="card">
      <div class="card-head"><div><h2>Faktur internal lama</h2><p>Dokumen sebelum PO internal dilacak.</p></div><span class="badge no-dot">${purchases.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Faktur</th><th>PT penjual</th><th>Tanggal</th><th class="num">Total</th><th>Status</th></tr></thead>
        <tbody>${purchases.map((inv) => {
          const seller = byId(db.companies, inv.companyId);
          return `<tr data-href="#/penjualan/${inv.id}" tabindex="0" role="link"><td class="mono strong">${esc(inv.id)}</td><td>${esc(seller?.name ?? '—')}</td><td>${esc(inv.date)}</td><td class="num">${fmt.money(inv.total)}</td><td>${badge(inv.status === 'posted' ? 'Diterima' : 'Menunggu PT penjual', inv.status === 'posted' ? 'ok' : 'warn')}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>` : ''}`;
}

function renderShipmentTab(ctx) {
  const { db } = ctx;
  const rows = [...db.shipments].sort((a, b) => (a.eta < b.eta ? -1 : 1));
  return `<div class="notice notice-info" style="margin-bottom:12px">${icon('globe')}<div><strong>Impor & kurs.</strong> Nilai PO dalam mata uang pemasok; HPP roll memakai kurs saat PO + landed cost pengiriman. Pembayaran pemasok impor dicatat dalam CNY.</div></div>
    <section class="card">
      <div class="table-wrap desktop-table"><table class="data">
        <thead><tr><th>Pengiriman</th><th>PO / Pemasok</th><th>Moda</th><th>ETD → ETA</th><th class="num">Nilai PO</th><th class="num">Landed</th><th>Status</th></tr></thead>
        <tbody>${rows.map((s) => {
          const po = db.purchaseOrders.find((p) => p.id === s.poId);
          const supplier = byId(db.suppliers, s.supplierId);
          const late = s.eta < todayJakarta() && !['received', 'cancelled'].includes(s.status);
          return `<tr>
            <td><span class="mono strong">${esc(s.reference)}</span><div class="xs muted">${esc(s.id)} · ${esc(s.container || '—')}</div></td>
            <td><a class="mono small" href="#/pembelian/${s.poId}">${esc(s.poId)}</a><div class="xs muted">${esc(supplier?.name ?? '')}</div></td>
            <td>${esc(SHIPMENT_MODE[s.mode]?.label ?? s.mode)}</td>
            <td>${esc(s.etd)} → <span class="${late ? 'strong' : ''}">${esc(s.eta)}</span>${late ? ' ' + badge('lewat', 'danger') : ''}</td>
            <td class="num">${po ? fmt.money(po.total) : '—'}</td>
            <td class="num">${fmt.money(s.landedCostIdr)}</td>
            <td>${badge(SHIPMENT_STATUS[s.status].label, SHIPMENT_STATUS[s.status].tone)}</td>
          </tr>`;
        }).join('') || `<tr><td colspan="7"><div class="empty">${icon('ship')}<strong>Belum ada pengiriman</strong><p>Buat dari PO impor.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="mobile-cards">
        ${rows.map((s) => `<a class="roll-card" href="#/pembelian/${s.poId}" style="color:inherit;text-decoration:none">
          <div class="top"><span class="id">${esc(s.reference)}</span>${badge(SHIPMENT_STATUS[s.status].label, SHIPMENT_STATUS[s.status].tone)}</div>
          <div class="small strong">${esc(s.poId)} · ${esc(byId(db.suppliers, s.supplierId)?.name ?? '')}</div>
          <div class="xs muted">${esc(s.etd)} → ${esc(s.eta)} · ${esc(SHIPMENT_MODE[s.mode]?.label ?? s.mode)}</div>
          <div class="grid3"><div class="kv"><span>Landed</span><strong>${fmt.money(s.landedCostIdr)}</strong></div><div class="kv"><span>Kontainer</span><strong class="xs">${esc(s.container || '—')}</strong></div><div class="kv"><span>ETA</span><strong class="xs">${esc(s.eta)}</strong></div></div>
        </a>`).join('')}
      </div>
    </section>`;
}

function renderBillTab(ctx) {  const { db, role } = ctx;
  const ap = payablesAging(db);
  const bills = [...db.supplierInvoices].sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  return `<div class="notice notice-info" style="margin-bottom:12px">${icon('alert')}<div><strong>Demo menggabungkan penerimaan dan tagihan.</strong> Produksi harus memisahkan GR dan supplier invoice, lalu merekonsiliasi sebelum utang diposting.</div></div>
    <section class="card">
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Tagihan</th><th>Pemasok</th><th class="hide-sm">Jatuh tempo</th><th class="num">Nilai</th><th class="num">Dibayar</th><th class="num">Sisa</th><th><span class="sr-only">Aksi</span></th></tr></thead>
          <tbody>${bills.map((b) => {
            const out = b.amount - b.paid;
            const late = daysBetween(b.dueDate, todayJakarta());
            return `<tr>
              <td class="mono">${esc(b.id)}<div class="xs muted">${esc(b.poId ?? '')}</div></td>
              <td>${esc(byId(db.suppliers, b.supplierId)?.name ?? b.supplierId)}</td>
              <td class="hide-sm">${esc(b.dueDate)}${late > 0 ? ` <span class="badge badge-danger no-dot">${late} hr</span>` : ''}</td>
              <td class="num">${fmt.money(b.amount)}${b.currency !== 'IDR' ? `<div class="xs muted">${esc(b.currency)} ${b.amountForeign.toLocaleString('id-ID')} @ ${fmt.money(b.fxRate)}</div>` : ''}</td>
              <td class="num">${fmt.money(b.paid)}${b.currency !== 'IDR' ? `<div class="xs muted">${esc(b.currency)} ${(b.paidForeign ?? 0).toLocaleString('id-ID')}</div>` : ''}</td>
              <td class="num ${out ? 'strong' : 'muted'}">${fmt.money(out)}</td>
              <td class="right">${out > 0 && role === 'manager' ? `<button class="btn btn-sm" data-pay="${b.id}">Bayar</button>` : ''}</td>
            </tr>`;
          }).join('') || `<tr><td colspan="7"><div class="empty">${icon('wallet')}<strong>Belum ada tagihan</strong></div></td></tr>`}</tbody>
        </table>
      </div>
    </section>`;
}

/* -------------------------------------------------------------------------- */
/* Detail PO                                                                  */
/* -------------------------------------------------------------------------- */

function renderPoDetail(ctx) {
  const { db, role, route } = ctx;
  const advanced = isAdvancedMode(db);
  const po = db.purchaseOrders.find((p) => p.id === route.id);
  if (!po) return `${pageHead({ title: 'Tidak ditemukan' })}<div class="notice notice-danger">${icon('alert')}<div>PO ${esc(route.id)} tidak ada.</div></div>`;
  const supplier = byId(db.suppliers, po.supplierId);
  const receipts = db.goodsReceipts.filter((r) => r.poId === po.id);
  const bill = db.supplierInvoices.find((b) => b.poId === po.id);
  const shipment = activeShipmentForPO(db, po.id);
  const landed = landedAddPerUnit(db, po.id);
  const showMoney = role === 'manager';
  const actions = [];
  if (po.status === 'draft' && role === 'manager') actions.push(`<button class="btn btn-primary" data-act="approve">${icon('check')} Setujui PO</button>`);
  if (['approved', 'partial'].includes(po.status) && can(role, 'po.receive')) actions.push(`<button class="btn btn-primary" data-act="receive">${icon('truck')} Terima barang</button>`);
  if (['approved', 'partial'].includes(po.status) && !shipment && po.currency !== 'IDR' && can(role, 'shipment.create') && advanced) actions.push(`<button class="btn btn-copper" data-act="new-shipment">${icon('ship')} Buat pengiriman</button>`);
  if (shipment && !['received', 'cancelled'].includes(shipment.status) && can(role, 'shipment.update') && advanced) actions.push(`<button class="btn" data-act="shipment-status">${icon('route')} Update pengiriman</button>`);
  actions.push(`<button class="btn" data-act="print">${icon('printer')} Cetak PO</button>`);

  return `
    <div class="page-head">
      <div>
        <a class="small strong" href="#/pembelian">← Semua pembelian</a>
        <div class="row" style="margin-top:6px"><h1 class="mono">${esc(po.id)}</h1>${badge(PO_STATUS[po.status].label, PO_STATUS[po.status].tone)} ${po.currency !== 'IDR' ? badge(`Impor ${po.currency}`, 'copper') : ''}</div>
        <p class="sub">${esc(supplier?.name)} · estimasi ${esc(po.expectedDate)} · termin ${esc(po.termsDays)} hari ${showMoney ? `· ${po.currency !== 'IDR' ? `${esc(po.currency)} ${po.totalForeign.toLocaleString('id-ID')} @ ${fmt.money(po.fxRate)} ≈ ${fmt.money(po.total)}` : fmt.money(po.total)}` : ''}</p>
      </div>
      <div class="page-actions">${actions.join('')}</div>
    </div>

    <div class="grid grid-main">
      <div class="stack">
        <section class="card">
          <div class="card-head"><div><h2>Baris pesanan</h2><p>Kelebihan terima ditolak per baris.</p></div>${showMoney ? `<span class="badge no-dot">${po.currency !== 'IDR' ? `${po.currency} ${po.totalForeign.toLocaleString('id-ID')} · ${fmt.money(po.total)}` : fmt.money(po.total)}</span>` : ''}</div>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Barang</th><th class="num">Dipesan</th><th class="num">Diterima</th><th class="num">Sisa</th>${showMoney ? '<th class="num">Harga</th>' : ''}</tr></thead>
              <tbody>${po.lines.map((l) => {
                const open = poLineOpen(l);
                return `<tr>
                  <td><strong>${esc(l.description)}</strong></td>
                  <td class="num">${l.kind === 'fabric' ? fmt.m(l.qtyMm) : `${fmt.pcs(l.qtyPcs)} pcs`}</td>
                  <td class="num">${l.kind === 'fabric' ? fmt.m(l.receivedMm) : `${fmt.pcs(l.receivedPcs)} pcs`}</td>
                  <td class="num ${open ? 'strong' : 'muted'}">${l.kind === 'fabric' ? fmt.m(open) : `${fmt.pcs(open)} pcs`}</td>
                  ${showMoney ? `<td class="num">${po.currency !== 'IDR' ? `${esc(po.currency)} ${l.unitPrice.toLocaleString('id-ID')}<div class="xs muted">${fmt.money(l.unitCostIdr ?? l.unitPrice)} / ${esc(l.unit)}</div>` : fmt.money(l.unitPrice)}</td>` : ''}
                </tr>`;
              }).join('')}</tbody>
            </table>
          </div>
        </section>

        ${advanced && shipment ? `<section class="card">
          <div class="card-head"><div><h2>Pengiriman impor</h2><p>${esc(shipment.reference)} · ${esc(SHIPMENT_MODE[shipment.mode]?.label ?? shipment.mode)}</p></div>${badge(SHIPMENT_STATUS[shipment.status].label, SHIPMENT_STATUS[shipment.status].tone)}</div>
          <div class="card-pad">
            <div class="flow" style="grid-template-columns:repeat(5,minmax(0,1fr))">
              ${shipmentProgress(shipment).map((s) => `<div class="flow-step ${s.state === 'done' ? 'done' : s.state === 'current' ? 'current' : ''}"><strong>${esc(s.label)}</strong>${s.state === 'done' ? 'Selesai' : s.state === 'current' ? 'Sekarang' : 'Menunggu'}</div>`).join('')}
            </div>
            <div class="grid grid-3" style="margin-top:10px">
              <div><div class="xs muted">ETD / ETA</div><div class="small">${esc(shipment.etd)} → ${esc(shipment.eta)}</div></div>
              <div><div class="xs muted">Kontainer</div><div class="small mono">${esc(shipment.container || '—')}</div></div>
              ${showMoney ? `<div><div class="xs muted">Landed cost</div><div class="small strong">${fmt.money(shipment.landedCostIdr)}</div></div>` : ''}
            </div>
            ${showMoney ? `<div class="grid grid-4" style="margin-top:10px">
              <div><div class="xs muted">Freight</div><div class="small num">${fmt.money(shipment.costs.freightIdr)}</div></div>
              <div><div class="xs muted">Asuransi</div><div class="small num">${fmt.money(shipment.costs.insuranceIdr)}</div></div>
              <div><div class="xs muted">Bea masuk</div><div class="small num">${fmt.money(shipment.costs.dutyIdr)}</div></div>
              <div><div class="xs muted">Lain-lain</div><div class="small num">${fmt.money(shipment.costs.otherIdr)}</div></div>
            </div>` : ''}
            ${landed ? `<div class="notice notice-teal" style="margin-top:10px">${icon('box')}<div><strong>Landed cost dialokasikan ke HPP.</strong> Penerimaan berikutnya memakai harga pokok termasuk freight/duty per unit.</div></div>` : ''}
            ${shipment.attachments?.length ? `<div class="row" style="margin-top:8px">${shipment.attachments.map((a) => badge(`${a.name}`, 'muted')).join('')}</div>` : ''}
            <div class="row" style="margin-top:10px"><a class="btn btn-sm" href="#/pembelian?tab=pengiriman">${icon('ship')} Semua pengiriman</a></div>
          </div>
        </section>` : advanced && po.currency !== 'IDR' ? `<div class="notice notice-info">${icon('ship')}<div><strong>Belum ada pengiriman.</strong> Jalankan mode Lanjutan untuk melacak BL/container, ETD/ETA, bea cukai, dan landed cost.</div></div>` : ''}

        <section class="card">
          <div class="card-head"><div><h2>Penerimaan</h2><p>Setiap baris menyimpan roll dan lot sendiri.</p></div><span class="badge no-dot">${receipts.length}</span></div>
          ${receipts.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Dokumen</th><th>Tanggal</th><th>Gudang</th>${showMoney ? '<th class="num">Nilai</th>' : ''}${showMoney && advanced ? '<th>Tagihan</th>' : ''}</tr></thead>
            <tbody>${receipts.map((r) => `<tr>
              <td class="mono">${esc(r.id)}<div class="xs muted">${esc(r.ref)}</div></td>
              <td>${esc(r.date)}</td>
              <td>${esc(warehouseOf(db, r.warehouseId)?.code)}</td>
              ${showMoney ? `<td class="num">${fmt.money(r.total)}</td>` : ''}
              ${showMoney && advanced ? `<td>${r.supplierInvoiceId ? `<a class="mono xs" href="#/pembelian?tab=tagihan">${esc(r.supplierInvoiceId)}</a>` : '—'}</td>` : ''}
            </tr>`).join('')}</tbody>
          </table></div>` : `<div class="empty" style="padding:24px">${icon('truck')}<strong>Belum diterima</strong><p>Terima sebagian atau lengkap saat barang tiba.</p></div>`}
        </section>
      </div>

      <div class="stack">
        <section class="card card-pad">
          <h2>Ringkasan</h2>
          <div class="stack-sm" style="margin-top:10px">
            <div class="row-between"><span class="small muted">Pemasok</span><span class="small">${esc(supplier?.name)}</span></div>
            <div class="row-between"><span class="small muted">Kontak</span><span class="small">${esc(supplier?.contact)}</span></div>
            <div class="row-between"><span class="small muted">Dibuat</span><span class="small">${esc(po.date)}</span></div>
            <div class="row-between"><span class="small muted">Disetujui</span><span class="small">${esc(po.approvedBy || '—')}</span></div>
            ${showMoney && po.currency !== 'IDR' ? `<div class="row-between"><span class="small muted">Kurs terkunci</span><span class="small">${fmt.money(po.fxRate)} / ${esc(po.currency)}</span></div>
            <div class="row-between"><span class="small muted">Kurs dicatat</span><span class="small">${esc(po.fxAsOf ?? po.date)}<div class="xs muted">${esc(po.fxSource ?? '—')}</div></span></div>` : ''}
            ${advanced ? `<div class="row-between"><span class="small muted">Tagihan</span><span class="small">${bill ? `${esc(bill.id)}` : '—'}</span></div>` : ''}
          </div>
          ${po.note ? `<hr class="divider" /><p class="small muted">${esc(po.note)}</p>` : ''}
        </section>
        <section class="card card-pad">
          <h2>Kebijakan</h2>
          <ul class="small muted" style="padding-left:16px;margin:8px 0 0;line-height:1.6">
            <li>Nomor penerimaan tidak boleh ganda.</li>
            <li>Penerimaan melebihi sisa PO ditolak.</li>
            <li>Demo membuat tagihan otomatis; produksi memisahkan GR dan bill.</li>
          </ul>
        </section>
      </div>
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function openInternalPO(ctx) {
  const { db } = ctx;
  const source = (db.companies ?? []).find((c) => c.id !== ctx.companyId && c.active !== false);
  if (!source) return;
  const warehouseIds = new Set((db.warehouses ?? [])
    .filter((w) => (w.companyId ?? 'co-jkt') === source.id && w.active !== false)
    .map((w) => w.id));
  const rolls = db.rolls
    .filter((r) => r.status === 'available' && !r.transit && availableMm(r) > 0 && warehouseIds.has(r.warehouseId))
    .sort((a, b) => a.id.localeCompare(b.id));
  const pct = Number(settingsOf(db).internalDiscountPct) || 0;
  const priceOf = (roll) => {
    const sku = byId(db.skus, roll.skuId);
    const list = Number(sku?.sellPrice || 0);
    return { list, internal: internalPriceOf(db, list) };
  };
  const defaultRoll = rolls.find((r) => (r.reservedMm || 0) === 0) ?? rolls[0];
  const row = (selectedId = '') => {
    const roll = rolls.find((r) => r.id === selectedId) ?? defaultRoll;
    const price = roll ? priceOf(roll) : { list: 0, internal: 0 };
    const whole = Number(roll?.reservedMm || 0) === 0;
    return `<div class="alloc-row" data-ipo-row style="grid-template-columns:1.35fr .65fr .55fr .7fr .8fr 34px">
      <select class="select ipo-roll" aria-label="Roll">${rolls.map((r) => {
        const p = priceOf(r);
        return `<option value="${r.id}" data-list="${p.list}" data-internal="${p.internal}" data-current="${r.currentMm}" data-reserved="${r.reservedMm || 0}" ${r.id === roll?.id ? 'selected' : ''}>${esc(r.id)} · ${esc(byId(db.skus, r.skuId)?.collectionName ?? '')} · ${fmt.m(availableMm(r))}</option>`;
      }).join('')}</select>
      <select class="select ipo-mode" aria-label="Mode"><option value="whole" ${whole ? 'selected' : ''} ${whole ? '' : 'disabled'}>Roll utuh</option><option value="cut" ${whole ? '' : 'selected'}>Potong</option></select>
      <input class="input ipo-qty" inputmode="decimal" aria-label="Meter" value="${whole && roll ? (roll.currentMm / 1000).toLocaleString('id-ID') : ''}" ${whole ? 'disabled' : ''} />
      <input class="input ipo-list" inputmode="numeric" aria-label="Harga jual luar" placeholder="harga luar/m" value="${price.list > 0 ? price.list : ''}" />
      <div class="small num"><strong class="ipo-price">${fmt.money(price.internal)}</strong><div class="xs muted">internal/m</div></div>
      <button class="icon-btn" type="button" data-remove aria-label="Hapus">${icon('x')}</button>
    </div>`;
  };

  openModal({
    title: `PO internal dari ${source.name}`,
    description: `Harga internal ${pct}% lebih murah dari harga jual luar. Tanpa deposit. Jakarta menyetujui dan mengirim; Bali menerima.`,
    wide: true,
    submitLabel: 'Kirim PO internal',
    body: `
      ${field('PT penjual', `<input class="input" value="${esc(source.name)}" disabled />`)}
      ${field('Perkiraan tiba', `<input class="input" type="date" name="expectedDate" value="${todayJakarta()}" />`)}
      <div class="span-2 xs muted" style="display:grid;grid-template-columns:1.35fr .65fr .55fr .7fr .8fr 34px;gap:8px;margin:14px 0 4px">
        <span>Roll Jakarta</span><span>Mode</span><span>Meter</span><span>Harga luar/m</span><span>Harga internal</span><span></span>
      </div>
      <div class="span-2" id="ipo-rows">${rolls.length ? row() : '<p class="small muted">Tidak ada stok Jakarta yang tersedia.</p>'}</div>
      <div class="span-2 row" style="margin-top:8px"><button class="btn btn-sm" type="button" data-add-ipo ${rolls.length ? '' : 'disabled'}>${icon('plus')} Tambah roll</button></div>
      ${field('Catatan', `<input class="input" name="notes" placeholder="Kebutuhan Bali / instruksi kirim" />`, { full: true })}
      <div class="span-2 card card-pad" style="background:var(--ivory-50)"><div class="row-between"><span>Total harga jual luar</span><strong class="num" id="ipo-list">Rp 0</strong></div><div class="row-between"><span>Total harga internal</span><strong class="num" id="ipo-total">Rp 0</strong></div><div class="row-between"><span>Hemat</span><strong class="num" id="ipo-save">Rp 0</strong></div></div>
      <div class="span-2 notice notice-info">${icon('transfer')}<div>Setelah PO dikirim, Jakarta melihat tombol <strong>Setujui & kirim</strong>. Faktur internal terbit, stok berpindah ke gudang Bali, lalu Bali mengonfirmasi terima.</div></div>`,
    onMount(form) {
      const rows = form.querySelector('#ipo-rows');
      const recalc = () => {
        let list = 0;
        let internal = 0;
        form.querySelectorAll('[data-ipo-row]').forEach((r) => {
          const opt = r.querySelector('.ipo-roll').selectedOptions[0];
          const mode = r.querySelector('.ipo-mode').value;
          const qty = mode === 'whole' ? Number(opt?.dataset.current || 0) : Number(String(r.querySelector('.ipo-qty').value).replace(',', '.')) * 1000 || 0;
          const listInput = Number(String(r.querySelector('.ipo-list')?.value ?? '').replace(/\D/g, '')) || 0;
          const listPrice = listInput || Number(opt?.dataset.list || 0);
          const internalPrice = internalPriceOf(db, listPrice);
          internal += internalPrice * (qty / 1000);
          list += listPrice * (qty / 1000);
          r.querySelector('.ipo-price').textContent = fmt.money(internalPrice);
        });
        form.querySelector('#ipo-list').textContent = fmt.money(list);
        form.querySelector('#ipo-total').textContent = fmt.money(internal);
        form.querySelector('#ipo-save').textContent = fmt.money(list - internal);
      };
      const bind = (r) => {
        r.querySelectorAll('select,input').forEach((el) => el.addEventListener('input', recalc));
        r.querySelector('.ipo-roll')?.addEventListener('change', () => {
          const opt = r.querySelector('.ipo-roll').selectedOptions[0];
          const list = Number(opt?.dataset.list || 0);
          if (list > 0) r.querySelector('.ipo-list').value = list;
          recalc();
        });
        r.querySelector('.ipo-mode')?.addEventListener('change', () => {
          const whole = r.querySelector('.ipo-mode').value === 'whole';
          r.querySelector('.ipo-qty').disabled = whole;
          if (whole) {
            const opt = r.querySelector('.ipo-roll').selectedOptions[0];
            r.querySelector('.ipo-qty').value = (Number(opt?.dataset.current || 0) / 1000).toLocaleString('id-ID');
          } else r.querySelector('.ipo-qty').value = '';
          recalc();
        });
        r.querySelector('[data-remove]')?.addEventListener('click', () => { r.remove(); recalc(); });
      };
      form.querySelectorAll('[data-ipo-row]').forEach(bind);
      form.querySelector('[data-add-ipo]')?.addEventListener('click', () => {
        rows.insertAdjacentHTML('beforeend', row());
        bind(rows.lastElementChild);
        recalc();
      });
      recalc();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          const lines = [];
          form.querySelectorAll('[data-ipo-row]').forEach((r) => {
            const rollId = r.querySelector('.ipo-roll').value;
            const mode = r.querySelector('.ipo-mode').value;
            const qtyMm = mode === 'whole' ? null : Number(String(r.querySelector('.ipo-qty').value).replace(',', '.')) * 1000;
            const listPrice = Number(String(r.querySelector('.ipo-list').value).replace(/\D/g, '')) || 0;
            if (mode === 'whole' || qtyMm > 0) lines.push({ kind: 'fabric', rollId, mode, qtyMm: qtyMm ?? 0, listPrice });
          });
          if (!lines.length) throw new Error('Tambahkan minimal satu roll.');
          ctx.store.update((db) => createInternalPO(db, {
            buyerCompanyId: ctx.companyId,
            sellerCompanyId: source.id,
            lines,
            expectedDate: form.expectedDate.value,
            notes: form.notes.value,
            user: ctx.user,
          }));
          close();
          toast('PO internal dikirim ke Jakarta. Lacak statusnya di Pembelian internal.', { tone: 'success' });
        } catch (err) {
          const box = document.querySelector('[data-modal-error]');
          if (box) { box.innerHTML = `${icon('alert')}<div><strong>${esc(err.message)}</strong></div>`; box.hidden = false; }
        }
      });
    },
  });
}

function poOptions(db) {
  const skuOptions = db.skus.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.collectionName)} ${esc(s.colourName || s.colourCode)} — ${esc(s.code)}</option>`).join('');
  const partOptions = db.parts.map((p) => `<option value="${p.id}">${esc(p.sku)} · ${esc(p.name)}</option>`).join('');
  return { skuOptions, partOptions };
}

function poRowHtml(skuOptions, partOptions) {
  return `<div class="alloc-row" data-line style="grid-template-columns:1fr 1.3fr 90px 110px 34px">
    <select class="select l-kind"><option value="fabric">Kain</option><option value="part">Part</option></select>
    <select class="select l-product">${skuOptions}</select>
    <input class="input l-qty" inputmode="decimal" placeholder="m" />
    <input class="input l-price" inputmode="decimal" placeholder="harga" />
    <button class="icon-btn" type="button" data-remove aria-label="Hapus baris">${icon('x')}</button>
  </div>`;
}

function parsePoPrice(raw, currency) {
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  if (currency === 'IDR') return Number(text.replace(/\D/g, '')) || 0;
  return Number(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')) || 0;
}

function poPriceList(db, supplierId, date) {
  const supplier = byId(db.suppliers, supplierId);
  if (!supplier) return '<p class="small muted">Pilih pemasok.</p>';
  const keys = new Map();
  for (const rec of db.supplierPrices.filter((p) => p.supplierId === supplierId)) {
    const key = rec.skuId ? `s:${rec.skuId}` : `p:${rec.partId}`;
    if (!keys.has(key)) keys.set(key, { kind: rec.skuId ? 'fabric' : 'part', id: rec.skuId ?? rec.partId });
  }
  const rowsHtml = [...keys.values()].map((item) => {
    const rec = latestSupplierPrice(db, {
      supplierId, skuId: item.kind === 'fabric' ? item.id : null,
      partId: item.kind === 'part' ? item.id : null, date,
    });
    if (!rec) return '';
    const sku = item.kind === 'fabric' ? byId(db.skus, item.id) : null;
    const part = item.kind === 'part' ? byId(db.parts, item.id) : null;
    const name = sku ? `${sku.collectionName} ${sku.colourName || sku.colourCode} · ${sku.code}` : `${part.sku} · ${part.name}`;
    const recCurrency = rec.currency ?? supplier.currency ?? 'IDR';
    const recRate = recCurrency === 'IDR' ? 1 : (latestFxRate(db, recCurrency)?.rate ?? supplier.fxRate ?? 1);
    const idr = Math.round(Number(rec.price) * recRate);
    const moq = item.kind === 'fabric'
      ? (rec.moqMm ? fmt.m(rec.moqMm) : '—')
      : (rec.moqPcs ? `${fmt.pcs(rec.moqPcs)} pcs` : '—');
    return `<tr>
      <td><span class="small strong">${esc(name)}</span><div class="xs muted">${item.kind === 'fabric' ? 'Kain / m' : 'Part / pcs'}</div></td>
      <td class="num">${esc(recCurrency)} ${Number(rec.price).toLocaleString('id-ID')}</td>
      <td class="num">${fmt.money(idr)}</td>
      <td class="num">${moq}</td>
      <td class="small">${esc(rec.validFrom ?? '—')}${rec.validTo ? ` → ${esc(rec.validTo)}` : ''}</td>
      <td class="right"><button class="btn btn-sm" type="button" data-use-price data-kind="${item.kind}" data-id="${esc(item.id)}" data-price="${esc(rec.price)}">Tambah</button></td>
    </tr>`;
  }).filter(Boolean);
  if (!rowsHtml.length) return '<p class="small muted">Belum ada harga tercatat untuk pemasok ini. Harga master akan dipakai sebagai default.</p>';
  return `<div class="table-wrap"><table class="data">
    <thead><tr><th>Barang</th><th class="num">Harga</th><th class="num">Setara IDR</th><th class="num">MOQ</th><th>Berlaku</th><th><span class="sr-only">Aksi</span></th></tr></thead>
    <tbody>${rowsHtml.join('')}</tbody>
  </table></div>`;
}

function poFormHtml(ctx) {
  const { db } = ctx;
  const advanced = isAdvancedMode(db);
  const activeSuppliers = (db.suppliers ?? []).filter(isSupplierActive);
  const { skuOptions, partOptions } = poOptions(db);
  return `
      <div class="form-grid">
        ${field('Pemasok', `<select class="select" name="supplier">${activeSuppliers.map((s) => `<option value="${s.id}" data-currency="${esc(s.currency ?? 'IDR')}" data-fx="${s.fxRate ?? 1}" data-origin="${esc(s.origin ?? 'local')}">${esc(s.name)}${s.origin === 'import' ? ' (impor)' : ''}</option>`).join('')}</select>`, { hint: 'Hanya supplier berstatus Aktif yang dapat dipilih.' })}
        ${field('Mata uang beli', `<select class="select" name="currency"><option value="IDR">IDR</option><option value="CNY">CNY (yuan)</option></select>`, { hint: 'Pilih CNY untuk pembelian impor.' })}
        ${field('Kurs ke IDR', `<input class="input" name="fxRate" inputmode="decimal" value="" placeholder="wajib untuk CNY" />`, { hint: 'Tidak diisi otomatis. Masukkan kurs yang berlaku saat PO.' })}
        ${field('Tanggal PO', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
        ${field('Estimasi tiba', `<input class="input" type="date" name="expectedDate" value="${new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)}" />`)}
        ${field('Termin (hari)', `<input class="input" type="number" name="terms" value="30" min="0" max="180" />`)}
        ${field('Catatan', `<input class="input" name="note" placeholder="Instruksi kirim / lot" />`, { full: true })}
      </div>
      <div class="section-title" style="margin:18px 0 6px"><h3>Baris PO</h3><span class="xs muted">Harga default diambil dari harga pemasok terbaru</span></div>
      <div id="po-rows">${poRowHtml(skuOptions, partOptions)}</div>
      <button class="btn btn-sm" type="button" data-add>${icon('plus')} Tambah baris</button>
      ${advanced ? `<div class="section-title" style="margin:18px 0 6px"><h3>Daftar harga tersedia</h3><span class="xs muted">Klik “Tambah” untuk memakai harga ini</span></div>
      <div data-price-list>${poPriceList(db, activeSuppliers[0]?.id, todayJakarta())}</div>` : ''}
      <div class="notice notice-info" style="margin-top:12px" data-fx-hint>${icon('alert')}<div>Harga diisi dalam mata uang pemasok. Pemasok impor memakai CNY dan kurs yang dikunci saat PO.</div></div>
    `;
}

function bindPoForm(ctx, form) {
  const { db } = ctx;
  const { skuOptions, partOptions } = poOptions(db);
  const rows = form.querySelector('#po-rows');
  const supplierOf = () => byId(db.suppliers, form.supplier.value);
      const parseFx = () => Number(String(form.fxRate.value ?? '').replace(',', '.')) || 0;

      const syncCurrency = () => {
        const s = supplierOf();
        form.currency.value = s?.currency ?? 'IDR';
        if (form.currency.value === 'IDR') form.fxRate.value = '1';
        else form.fxRate.value = '';
        form.fxRate.disabled = form.currency.value === 'IDR';
        delete form.fxRate.dataset.manual;
      };

      const updateHint = () => {
        const currency = form.currency.value;
        const hint = form.querySelector('[data-fx-hint]');
        const latest = latestFxRate(db, currency);
        if (currency === 'CNY') {
          hint.innerHTML = `${icon('globe')}<div><strong>Pembelian CNY.</strong> Masukkan kurs CNY→IDR yang berlaku saat PO. ${latest ? `Referensi terbaru: ${fmt.money(latest.rate)} · ${esc(latest.asOf)} · ${esc(latest.source)}.` : ''}<div class="xs">Kurs tidak diisi otomatis; angka yang Anda isi dicatat ke PO saat disimpan.</div></div>`;
        } else {
          hint.innerHTML = `${icon('alert')}<div>Harga dalam IDR. PO lokal tidak memakai kurs.</div>`;
        }
      };

      const updatePriceList = () => {
        const panel = form.querySelector('[data-price-list]');
        if (panel) panel.innerHTML = poPriceList(db, form.supplier.value, form.date.value);
      };

      const reprice = () => {
        const currency = form.currency.value;
        const fx = currency === 'IDR' ? 1 : parseFx();
        const supplier = supplierOf();
        rows.querySelectorAll('[data-line]').forEach((r) => {
          const kind = r.querySelector('.l-kind').value;
          const id = r.querySelector('.l-product').value;
          const item = kind === 'fabric' ? byId(db.skus, id) : byId(db.parts, id);
          if (!item) return;
          const rec = latestSupplierPrice(db, {
            supplierId: supplier?.id, skuId: kind === 'fabric' ? id : null,
            partId: kind === 'part' ? id : null, date: form.date.value,
          });
          let value;
          if (rec) {
            const recCurrency = rec.currency ?? supplier?.currency ?? 'IDR';
            if (recCurrency === currency) {
              value = Number(rec.price);
            } else {
              if (currency !== 'IDR' && !(fx > 0)) {
                r.querySelector('.l-price').value = '';
                return;
              }
              const recRate = recCurrency === 'IDR' ? 1 : (latestFxRate(db, recCurrency)?.rate ?? supplier?.fxRate ?? fx);
              const idr = Number(rec.price) * recRate;
              value = currency === 'IDR' ? idr : idr / fx;
            }
          } else {
            if (currency !== 'IDR' && !(fx > 0)) {
              r.querySelector('.l-price').value = '';
              return;
            }
            value = currency === 'IDR' ? item.buyPrice : item.buyPrice / fx;
          }
          r.querySelector('.l-price').value = String(Math.round(value * 100) / 100);
        });
      };

      const bind = (r) => {
        r.querySelector('.l-kind').addEventListener('change', (e) => {
          r.querySelector('.l-product').innerHTML = e.target.value === 'fabric' ? skuOptions : partOptions;
          r.querySelector('.l-qty').placeholder = e.target.value === 'fabric' ? 'm' : 'pcs';
          reprice();
        });
        r.querySelector('[data-remove]').addEventListener('click', () => { if (rows.children.length > 1) r.remove(); });
        r.querySelector('.l-product').addEventListener('change', () => reprice());
        r.querySelector('.l-price').addEventListener('input', () => { r.dataset.manualPrice = '1'; });
      };

      const addRow = ({ kind = 'fabric', id = null, price = null } = {}) => {
        rows.insertAdjacentHTML('beforeend', poRowHtml(skuOptions, partOptions));
        const r = rows.lastElementChild;
        bind(r);
        const kindSel = r.querySelector('.l-kind');
        kindSel.value = kind;
        kindSel.dispatchEvent(new Event('change', { bubbles: true }));
        if (id) r.querySelector('.l-product').value = id;
        if (price !== null) r.querySelector('.l-price').value = String(price);
        r.querySelector('.l-qty').focus();
      };

      form.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-use-price]');
        if (!btn) return;
        addRow({ kind: btn.dataset.kind, id: btn.dataset.id, price: btn.dataset.price });
      });

      form.supplier.addEventListener('change', () => { syncCurrency(); updateHint(); updatePriceList(); reprice(); });
      form.currency.addEventListener('change', () => {
        form.fxRate.disabled = form.currency.value === 'IDR';
        if (form.currency.value === 'IDR') form.fxRate.value = '1';
        else form.fxRate.value = '';
        delete form.fxRate.dataset.manual;
        updateHint();
        reprice();
      });
      form.fxRate.addEventListener('input', () => { form.fxRate.dataset.manual = '1'; updateHint(); reprice(); });
      form.date.addEventListener('change', () => { updatePriceList(); reprice(); });
      syncCurrency();
      updateHint();
      updatePriceList();
      form.querySelectorAll('[data-line]').forEach(bind);
      form.querySelector('[data-add]').addEventListener('click', () => { addRow(); reprice(); });
      reprice();
}

function savePoFromForm(ctx, form) {
  const currency = form.currency.value;
  const lines = [...form.querySelectorAll('[data-line]')].map((row) => {
    const kind = row.querySelector('.l-kind').value;
    const raw = row.querySelector('.l-qty').value;
    const price = parsePoPrice(row.querySelector('.l-price').value, currency);
    return kind === 'fabric'
      ? { kind, skuId: row.querySelector('.l-product').value, qtyMm: parseM(raw), unitPrice: price || undefined }
      : { kind, partId: row.querySelector('.l-product').value, qtyPcs: Number(raw), unitPrice: price || undefined };
  }).filter((l) => (l.qtyMm ?? l.qtyPcs) > 0);
  if (!lines.length) throw new Error('Tambahkan minimal satu baris PO.');
  const fxRate = currency === 'IDR' ? 1 : Number(String(form.fxRate.value).replace(',', '.')) || 0;
  if (currency !== 'IDR' && !(fxRate > 0)) throw new Error('Isi kurs ke IDR untuk pembelian impor.');
  return ctx.store.update((db) => createPO(db, {
    supplierId: form.supplier.value,
    currency,
    fxRate,
    fxSource: 'Kurs manual PO',
    date: form.date.value,
    expectedDate: form.expectedDate.value,
    termsDays: Number(form.terms.value || 30),
    lines,
    note: form.note.value,
    user: ctx.user,
  }));
}

function finishPoCreate(po) {
  window.location.hash = `#/pembelian/${po.id}`;
  toast(`PO ${po.id} dibuat. ${po.currency !== 'IDR' ? `Kurs ${fmt.money(po.fxRate)} / ${po.currency} terkunci.` : ''}`, { tone: 'success' });
}

export function openCreatePo(ctx) {
  const { db } = ctx;
  if (!(db.suppliers ?? []).some(isSupplierActive)) {
    toast('Tidak ada supplier aktif. Aktifkan supplier di Master Supplier terlebih dahulu.', { tone: 'error' });
    return;
  }
  openModal({
    title: 'Buat purchase order',
    description: 'PO eksternal ke pemasok. Harga tersedia dan kurs terbaru ditampilkan sebelum disimpan.',
    wide: true,
    submitLabel: 'Simpan PO',
    body: poFormHtml(ctx),
    onMount(form) { bindPoForm(ctx, form); },
    onSubmit(form, close) {
      const po = savePoFromForm(ctx, form);
      close();
      finishPoCreate(po);
    },
  });
}

function openReceive(ctx, po) {
  const openLines = po.lines.filter((l) => poLineOpen(l) > 0);
  const rows = openLines.map((l) => `<div class="card card-pad" style="margin-bottom:10px;background:#fbf8f1" data-rec-line data-id="${l.id}" data-kind="${l.kind}">
    <div class="row-between"><strong class="small">${esc(l.description)}</strong><span class="badge no-dot">sisa ${l.kind === 'fabric' ? fmt.m(poLineOpen(l)) : `${poLineOpen(l)} pcs`}</span></div>
    ${l.kind === 'fabric' ? `
      <div class="form-grid" style="margin-top:8px">
        ${field('Lot / dye lot', `<input class="input rec-lot" placeholder="LOT-XXXX" />`)}
        ${field('Panjang roll (m, pisah koma)', `<input class="input rec-lengths" inputmode="decimal" placeholder="Contoh: 20, 20" />`, { hint: 'Setiap panjang menjadi roll baru.' })}
      </div>` : `
      <div class="form-grid" style="margin-top:8px">${field('Jumlah diterima (pcs)', `<input class="input rec-pcs" inputmode="numeric" placeholder="0" />`)}</div>`}
  </div>`).join('');

  openModal({
    title: `Terima ${po.id}`,
    description: 'Penerimaan boleh sebagian. Nomor dokumen harus unik.',
    wide: true,
    submitLabel: 'Posting penerimaan',
    body: `
      <div class="form-grid">
        ${field('Nomor penerimaan', `<input class="input" name="ref" placeholder="GR-2026-015" required />`, { hint: 'Nomor ganda akan ditolak.' })}
        ${field('Tanggal terima', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
        ${field('Gudang tujuan', `<select class="select" name="warehouse">${warehouseOptions(ctx.db, ctx.ui.warehouseId === 'all' ? 'wh-jkt' : ctx.ui.warehouseId)}</select>`)}
      </div>
      <div class="section-title" style="margin:16px 0 8px"><h3>Baris diterima</h3><span class="xs muted">Kosongkan yang belum datang</span></div>
      ${rows}
      <label class="checkline"><input type="checkbox" name="createBill" checked /> Buat tagihan pemasok otomatis (simplifikasi demo)</label>
      ${field('Bukti fisik (opsional)', `<input class="input" type="file" name="proof" accept="image/*,.pdf" />`, { hint: settingsOf(ctx.db).requireProofOnReceipt ? 'Wajib menurut Pengaturan.' : 'Foto surat jalan / kondisi barang. Demo menyimpan metadata saja.' })}
    `,
    onSubmit(form, close) {
      const lines = [...form.querySelectorAll('[data-rec-line]')].map((row) => {
        const kind = row.dataset.kind;
        if (kind === 'fabric') {
          const lot = row.querySelector('.rec-lot').value.trim() || 'TANPA-LOT';
          const lengths = row.querySelector('.rec-lengths').value.split(',').map((s) => s.trim()).filter(Boolean).map((s) => parseM(s));
          return lengths.some((n) => n > 0) ? { poLineId: row.dataset.id, lots: [{ lot, lengthsMm: lengths.filter((n) => n > 0) }] } : null;
        }
        const qty = Number(row.querySelector('.rec-pcs').value || 0);
        return qty > 0 ? { poLineId: row.dataset.id, qtyPcs: qty } : null;
      }).filter(Boolean);
      if (!lines.length) throw new Error('Isi minimal satu baris penerimaan.');
      const proof = form.proof.files?.[0] ? attachmentMeta(form.proof.files[0], { note: 'Bukti penerimaan' }) : null;
      if (settingsOf(ctx.db).requireProofOnReceipt && !proof) throw new Error('Bukti fisik wajib pada penerimaan sesuai Pengaturan.');
      const result = ctx.store.update((db) => {
        const received = receivePO(db, {
          poId: po.id,
          ref: form.ref.value,
          date: form.date.value,
          warehouseId: form.warehouse.value,
          lines,
          user: ctx.user,
          createBill: form.createBill.checked,
        });
        if (proof) {
          const rec = db.goodsReceipts.find((r) => r.id === received.receipt.id);
          rec.attachments = rec.attachments ?? [];
          rec.attachments.push({ ...proof, at: new Date().toISOString(), by: ctx.user.name });
        }
        return received;
      });
      close();
      toast(`Penerimaan ${result.receipt.ref} diposting. Roll baru dan tagihan dibuat.`, { tone: 'success' });
    },
  });
}

function openShipment(ctx, po) {
  openModal({
    title: `Pengiriman ${po.id}`,
    description: `PO ${po.id} · ${po.currency} ${po.totalForeign.toLocaleString('id-ID')} ≈ ${fmt.money(po.total)}`,
    wide: true,
    submitLabel: 'Buat pengiriman',
    body: `<div class="form-grid">
      ${field('Moda', `<select class="select" name="mode">${Object.entries(SHIPMENT_MODE).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('No. BL / AWB / referensi', `<input class="input" name="reference" placeholder="MSCU-7788123" required />`)}
      ${field('Kontainer', `<input class="input" name="container" placeholder="MSCU 1234567" />`)}
      ${field('ETD', `<input class="input" type="date" name="etd" value="${todayJakarta()}" />`)}
      ${field('ETA', `<input class="input" type="date" name="eta" value="${new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10)}" />`)}
      ${field('Catatan', `<input class="input" name="notes" placeholder="Pelabuhan, syarat, dokumen" />`, { full: true })}
      ${field('Freight (Rp)', `<input class="input" name="freight" inputmode="numeric" placeholder="0" />`)}
      ${field('Asuransi (Rp)', `<input class="input" name="insurance" inputmode="numeric" placeholder="0" />`)}
      ${field('Bea masuk (Rp)', `<input class="input" name="duty" inputmode="numeric" placeholder="0" />`)}
      ${field('Lain-lain (Rp)', `<input class="input" name="other" inputmode="numeric" placeholder="0" />`)}
      ${field('Dokumen / bukti (opsional)', `<input class="input" type="file" name="proof" accept="image/*,.pdf" />`, { full: true, hint: 'BL, invoice, packing list. Demo menyimpan metadata saja.' })}
    </div>
    <div class="notice notice-info" style="margin-top:12px">${icon('globe')}<div>Landed cost = freight + asuransi + bea masuk + lain-lain, dialokasikan proporsional ke HPP saat penerimaan.</div></div>`,
    onSubmit(form, close) {
      const proof = form.proof.files?.[0] ? attachmentMeta(form.proof.files[0], { note: 'Dokumen pengiriman' }) : null;
      const shipment = ctx.store.update((db) => createShipment(db, {
        poId: po.id,
        mode: form.mode.value,
        reference: form.reference.value,
        container: form.container.value,
        etd: form.etd.value,
        eta: form.eta.value,
        costs: {
          freightIdr: Number(String(form.freight.value).replace(/\D/g, '')),
          insuranceIdr: Number(String(form.insurance.value).replace(/\D/g, '')),
          dutyIdr: Number(String(form.duty.value).replace(/\D/g, '')),
          otherIdr: Number(String(form.other.value).replace(/\D/g, '')),
        },
        notes: form.notes.value,
        attachment: proof,
        user: ctx.user,
      }));
      close();
      toast(`Pengiriman ${shipment.reference} dibuat.`, { tone: 'success' });
    },
  });
}

function openShipmentStatus(ctx, shipment) {
  openModal({
    title: `Update ${shipment.reference}`,
    description: `Status sekarang: ${SHIPMENT_STATUS[shipment.status].label}`,
    submitLabel: 'Simpan status',
    body: `<div class="form-grid">
      ${field('Status', `<select class="select" name="status">${Object.entries(SHIPMENT_STATUS).map(([k, v]) => `<option value="${k}" ${shipment.status === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Lokasi', `<input class="input" name="location" placeholder="Tanjung Priok / gudang" />`)}
      ${field('Catatan', `<input class="input" name="note" placeholder="Kondisi, dokumen, kendala" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => updateShipmentStatus(db, {
        id: shipment.id,
        status: form.status.value,
        date: form.date.value,
        location: form.location.value,
        note: form.note.value,
        user: ctx.user,
      }));
      close();
      toast('Status pengiriman diperbarui.', { tone: 'success' });
    },
  });
}

function openPayBill(ctx, bill) {
  const out = bill.amount - bill.paid;
  const foreign = bill.currency && bill.currency !== 'IDR';
  const fx = bill.fxRate || 1;
  const outForeign = Math.round((out / fx) * 100) / 100;
  openModal({
    title: `Bayar ${bill.id}`,
    description: foreign ? `Sisa ${bill.currency} ${outForeign.toLocaleString('id-ID')} ≈ ${fmt.money(out)} · kurs ${fmt.money(fx)}` : `Sisa ${fmt.money(out)}.`,
    body: `
      ${foreign
        ? `${field(`Nominal (${bill.currency})`, `<input class="input" name="amountForeign" inputmode="decimal" value="${String(outForeign)}" />`, { hint: `Dikonversi ke IDR pada kurs ${fmt.money(fx)} / ${bill.currency}.` })}
           ${field('Nominal IDR (otomatis)', `<input class="input" name="amountIdrPreview" value="${out}" readonly />`)}`
        : field('Nominal (Rp)', `<input class="input" name="amount" inputmode="numeric" value="${String(out)}" />`)}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Metode', `<select class="select" name="method"><option value="transfer">Transfer / TT</option><option value="giro">Giro</option><option value="tunai">Tunai</option></select>`)}
      ${field('Catatan / referensi TT', `<input class="input" name="note" />`)}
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
      toast(foreign ? 'Pembayaran CNY dicatat dengan kurs tagihan.' : 'Pembayaran pemasok dicatat (simulasi).', { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Supplier return wizard                                                     */
/* -------------------------------------------------------------------------- */

function returnableReceiptItems(db, receipt) {
  const rolls = (db.rolls ?? []).filter((r) => (
    r.receiptRef === receipt.ref
    && ['available', 'quarantine'].includes(r.status)
    && !r.transit
    && (r.reservedMm || 0) === 0
  ));
  const returnedByPart = new Map();
  for (const ret of (db.returns ?? [])) {
    if (ret.type !== 'supplier' || ret.receiptId !== receipt.id) continue;
    for (const line of ret.lines ?? []) {
      if (line.kind !== 'part') continue;
      returnedByPart.set(line.partId, (returnedByPart.get(line.partId) ?? 0) + (line.qtyPcs || 0));
    }
  }
  const partLines = (receipt.lines ?? [])
    .filter((l) => l.kind === 'part' && l.partId)
    .map((l) => {
      const row = (db.partStock ?? []).find((p) => p.partId === l.partId && p.warehouseId === receipt.warehouseId);
      const remaining = Math.min((l.qtyPcs || 0) - (returnedByPart.get(l.partId) ?? 0), row?.qty ?? 0);
      return remaining > 0 ? { ...l, remaining, part: byId(db.parts, l.partId) } : null;
    })
    .filter(Boolean);
  return { rolls, partLines };
}

function eligibleSupplierReceipts(db) {
  return (db.goodsReceipts ?? [])
    .map((receipt) => ({ receipt, ...returnableReceiptItems(db, receipt) }))
    .filter((item) => item.rolls.length || item.partLines.length);
}

function openSupplierReturn(ctx, presetReceiptId = null) {
  const { db } = ctx;
  const eligible = eligibleSupplierReceipts(db);
  if (!eligible.length) {
    toast('Tidak ada roll atau spare part yang dapat diretur ke pemasok.', { tone: 'error' });
    return;
  }
  const selectedId = eligible.some((e) => e.receipt.id === presetReceiptId) ? presetReceiptId : eligible[0].receipt.id;
  openModal({
    title: 'Retur pembelian',
    description: 'Pilih dokumen penerimaan dan barang yang dikembalikan. Kredit mengurangi tagihan pemasok terkait; stok langsung berkurang.',
    wide: true,
    submitLabel: 'Posting retur pemasok',
    body: `
      ${field('Dokumen penerimaan', `<select class="select" name="receipt">${eligible.map(({ receipt }) => `<option value="${esc(receipt.id)}" ${receipt.id === selectedId ? 'selected' : ''}>${esc(receipt.id)} · ${esc(receipt.ref)} · ${esc(byId(db.suppliers, receipt.supplierId)?.name ?? '—')} · ${esc(receipt.date)}</option>`).join('')}</select>`, { hint: 'Hanya penerimaan yang masih memiliki barang layak retur.' })}
      <div data-sret-lines></div>
      ${field('Alasan retur', `<input class="input" name="reason" placeholder="Contoh: kain cacat produksi / salah kirim" />`, { hint: 'Wajib, minimal 3 karakter.' })}
      <div class="card card-pad" style="background:#fbf8f1;margin-top:8px"><div class="row-between"><span class="small muted">Estimasi kredit tagihan</span><strong class="num" data-sret-credit>Rp 0</strong></div></div>
      <div class="notice notice-info" style="margin-top:12px">${icon('alert')}<div>Isi qty roll sebagian atau penuh; roll yang diretur penuh diubah menjadi tidak aktif (void), sisanya tetap tersedia. Spare part mengurangi stok gudang penerimaan. Tagihan pemasok terkait dikurangi sampai maksimal nol.</div></div>
    `,
    onMount(form) {
      const container = form.querySelector('[data-sret-lines]');
      const creditEl = form.querySelector('[data-sret-credit]');

      const recalc = () => {
        let credit = 0;
        container.querySelectorAll('.sret-roll-qty').forEach((input) => {
          try {
            credit += Math.round((parseM(input.value) / 1000) * Number(input.dataset.cost || 0));
          } catch { /* ignore invalid input while typing */ }
        });
        container.querySelectorAll('.sret-part-qty').forEach((input) => {
          const qty = Math.max(0, Math.round(Number(input.value || 0)));
          credit += qty * Number(input.dataset.credit || 0);
        });
        if (creditEl) creditEl.textContent = fmt.money(credit);
      };

      const renderLines = () => {
        const receipt = (db.goodsReceipts ?? []).find((r) => r.id === form.receipt.value);
        if (!receipt) { container.innerHTML = ''; return; }
        const { rolls, partLines } = returnableReceiptItems(db, receipt);
        const rollHtml = rolls.length ? `<div class="section-title" style="margin:14px 0 6px"><h3>Roll kain</h3><span class="xs muted">Isi meter yang dikembalikan (boleh sebagian)</span></div>
          <div class="table-wrap"><table class="data"><thead><tr><th>Roll</th><th class="num">Tersedia</th><th style="width:130px">Qty retur (m)</th></tr></thead>
          <tbody>${rolls.map((roll) => {
            const sku = byId(db.skus, roll.skuId);
            return `<tr>
              <td><strong class="mono">${esc(roll.id)}</strong> · ${esc(sku?.collectionName ?? '')} ${esc(sku?.colourName || sku?.colourCode || '')}<div class="xs muted">Lot ${esc(roll.lot ?? '—')} · ${esc(warehouseOf(db, roll.warehouseId)?.code ?? '—')} · bin ${esc(roll.bin || '—')}</div></td>
              <td class="num">${fmt.m(roll.currentMm)}</td>
              <td><input class="input sret-roll-qty" data-roll="${esc(roll.id)}" data-cost="${Number(roll.costPerM || 0)}" inputmode="decimal" placeholder="0" /></td>
            </tr>`;
          }).join('')}</tbody></table></div>` : '';
        const partHtml = partLines.length ? `<div class="section-title" style="margin:14px 0 6px"><h3>Spare part</h3><span class="xs muted">Isi qty yang dikembalikan</span></div>
          <div class="table-wrap"><table class="data"><thead><tr><th>Part</th><th class="num">Sisa dapat retur</th><th style="width:130px">Qty retur</th></tr></thead>
          <tbody>${partLines.map((line) => `<tr>
            <td><strong class="small">${esc(line.part?.name ?? line.description)}</strong><div class="xs muted">${esc(line.part?.sku ?? '')}</div></td>
            <td class="num">${fmt.pcs(line.remaining)} pcs</td>
            <td><input class="input sret-part-qty" data-part="${esc(line.partId)}" data-credit="${Number(line.part?.buyPrice || 0)}" inputmode="numeric" placeholder="0" max="${line.remaining}" /></td>
          </tr>`).join('')}</tbody></table></div>` : '';
        container.innerHTML = `${rollHtml}${partHtml}`;
        container.querySelectorAll('input').forEach((input) => input.addEventListener('input', recalc));
        container.querySelectorAll('input').forEach((input) => input.addEventListener('change', recalc));
        recalc();
      };

      form.receipt.addEventListener('change', renderLines);
      renderLines();
    },
    onSubmit(form, close) {
      const receiptId = form.receipt.value;
      const rollLines = [...form.querySelectorAll('.sret-roll-qty')]
        .map((input) => ({ rollId: input.dataset.roll, qtyMm: parseM(input.value) }))
        .filter((line) => line.qtyMm > 0);
      const partLines = [...form.querySelectorAll('.sret-part-qty')]
        .map((input) => ({ partId: input.dataset.part, qtyPcs: Math.round(Number(input.value || 0)) }))
        .filter((line) => line.qtyPcs > 0);
      if (!rollLines.length && !partLines.length) throw new Error('Isi minimal satu qty roll atau spare part yang diretur.');
      const ret = ctx.store.update((db) => createSupplierReturn(db, {
        receiptId, rollLines, partLines, reason: form.reason.value, user: ctx.user, date: todayJakarta(),
      }));
      close();
      toast(`Retur ${ret.id} diposting. Kredit ${fmt.money(ret.credit)} mengurangi tagihan pemasok.`, { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */

export function mount(ctx) {
  if (ctx.route.id) {
    const po = ctx.db.purchaseOrders.find((p) => p.id === ctx.route.id);
    if (!po) return;
    document.querySelector('[data-act="approve"]')?.addEventListener('click', () => {
      try {
        ctx.store.update((db) => approvePO(db, { id: po.id, user: ctx.user }));
        toast('PO disetujui.', { tone: 'success' });
      } catch (err) { toast(err.message, { tone: 'error' }); }
    });
    document.querySelector('[data-act="receive"]')?.addEventListener('click', () => openReceive(ctx, po));
    document.querySelector('[data-act="new-shipment"]')?.addEventListener('click', () => openShipment(ctx, po));
    document.querySelector('[data-act="shipment-status"]')?.addEventListener('click', () => {
      const shipment = activeShipmentForPO(ctx.db, po.id);
      if (shipment) openShipmentStatus(ctx, shipment);
    });
    document.querySelector('[data-act="print"]')?.addEventListener('click', () => printDocument(`PO ${po.id}`, printPoHtml(ctx.db, po)));
    return;
  }

  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    history.replaceState(null, '', `#/pembelian?tab=${encodeURIComponent(tab)}`);
    ctx.store.emit();
  }));
  document.querySelector('[data-act="new-po"]')?.addEventListener('click', () => openCreatePo(ctx));
  document.querySelector('[data-act="new-supplier-return"]')?.addEventListener('click', () => openSupplierReturn(ctx));
  const poInlineForm = document.querySelector('[data-po-inline-form]');
  if (poInlineForm) {
    bindPoForm(ctx, poInlineForm);
    poInlineForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const box = poInlineForm.querySelector('[data-form-error]');
      if (box) box.hidden = true;
      try {
        const po = savePoFromForm(ctx, poInlineForm);
        finishPoCreate(po);
      } catch (err) {
        if (box) {
          box.innerHTML = `${icon('alert')}<div><strong>${esc(err.message)}</strong></div>`;
          box.hidden = false;
          box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }
    });
  }
  document.querySelectorAll('[data-receive-po]').forEach((btn) => btn.addEventListener('click', () => {
    const po = ctx.db.purchaseOrders.find((p) => p.id === btn.dataset.receivePo);
    if (po) openReceive(ctx, po);
  }));
  document.querySelector('[data-act="new-internal-po"]')?.addEventListener('click', () => openInternalPO(ctx));
  document.querySelectorAll('[data-ship-ipo]').forEach((btn) => btn.addEventListener('click', () => {
    try {
      ctx.store.update((db) => shipInternalPO(db, { id: btn.dataset.shipIpo, user: ctx.user }));
      toast('PO internal disetujui. Faktur internal terbit dan stok berpindah ke PT pembeli.', { tone: 'success' });
    } catch (err) { toast(err.message, { tone: 'error' }); }
  }));
  document.querySelectorAll('[data-receive-ipo]').forEach((btn) => btn.addEventListener('click', () => {
    try {
      ctx.store.update((db) => receiveInternalPO(db, { id: btn.dataset.receiveIpo, user: ctx.user }));
      toast('Penerimaan PO internal dikonfirmasi.', { tone: 'success' });
    } catch (err) { toast(err.message, { tone: 'error' }); }
  }));
  document.querySelectorAll('[data-cancel-ipo]').forEach((btn) => btn.addEventListener('click', () => {
    try {
      ctx.store.update((db) => cancelInternalPO(db, { id: btn.dataset.cancelIpo, user: ctx.user }));
      toast('PO internal dibatalkan.', { tone: 'success' });
    } catch (err) { toast(err.message, { tone: 'error' }); }
  }));
  document.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => {
    window.location.hash = tr.dataset.href.replace('#', '');
  }));
  document.querySelectorAll('[data-pay]').forEach((btn) => btn.addEventListener('click', () => {
    const bill = ctx.db.supplierInvoices.find((b) => b.id === btn.dataset.pay);
    if (bill) openPayBill(ctx, bill);
  }));
}
