/** Shared view helpers. */

import { esc, icon } from '../dom.js';
import { byId } from '../../domain/core.js';
import { courierBrand } from '../../domain/deliveries.js';
import { movementTypeLabel } from '../../domain/inventory.js';

export function courierMark(courier, { small = false } = {}) {
  const brand = courierBrand(courier);
  return `<span class="courier-mark${small ? ' sm' : ''}" data-dyn-style="--brand:${esc(brand.color)};--brand-fg:${esc(brand.fg)}" title="${esc(brand.label)}">${esc(brand.short)}</span>`;
}

export function pageHead({ eyebrow = '', title, sub = '', actions = '' }) {
  return `<div class="page-head">
    <div>
      ${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}
      <h1>${esc(title)}</h1>
      ${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

const METRIC_ICON_RULES = [
  [/nonaktif|ditolak|gagal|terlambat|lewat|overdue|selisih|retur|kekurangan|habis/, 'alert'],
  [/aktif|tepat waktu|dikonfirmasi|sudah|selesai|lunas/, 'checkCircle'],
  [/buku|sample|sampel/, 'book'],
  [/stok|fisik|tersedia|tersimpan|roll|persediaan|kain|wip|baris|volume|meter|spare|part/, 'box'],
  [/piutang|utang|tagihan|bayar|dibayar|diterima|omzet|penjualan|margin|hpp|harga|deposit|payroll|nilai|rata-rata|refund|pendapatan|cash/, 'wallet'],
  [/supplier|pemasok|purchase|\bpo\b|kirim|pengiriman|transit|kendaraan|driver/, 'truck'],
  [/customer|pelanggan/, 'users'],
  [/koleksi|produk|sku|varian|induk|katalog|satuan|motif/, 'layers'],
  [/hari ini|bulan|terakhir|jadwal|tempo|waktu|konversi|sesi/, 'clock'],
  [/dokumen|faktur|nota|sumber|pesanan|order|draf/, 'receipt'],
  [/tugas|pekerjaan|antrean|progres|opname|penyesuaian/, 'listCheck'],
];

function metricIcon(label, tone) {
  const text = String(label ?? '').toLowerCase();
  for (const [pattern, name] of METRIC_ICON_RULES) {
    if (pattern.test(text)) return name;
  }
  if (tone === 'warn') return 'alert';
  if (tone === 'accent' || tone === 'ok') return 'checkCircle';
  return 'chart';
}

export function statCard({ label, value, valueHtml = '', meta = '', metaHtml = '', tone = '', iconName = '', compact = false }) {
  const ico = iconName || metricIcon(label, tone);
  const valueOut = valueHtml || esc(String(value ?? ''));
  const metaOut = metaHtml || (meta ? esc(String(meta)) : '');
  return `<div class="stat ${tone}${compact ? ' stat-compact' : ''}">
    <span class="stat-icon" aria-hidden="true">${icon(ico)}</span>
    <div class="stat-body">
      <div class="label">${esc(label)}</div>
      <div class="value">${valueOut}</div>
      ${metaOut ? `<div class="meta">${metaOut}</div>` : ''}
    </div>
  </div>`;
}

/** Shared responsive list/search toolbar used across transaction lists. */
export function listToolbar({ searchAttr, searchValue = '', placeholder = 'Cari…', label = 'Cari data', children = '' }) {
  return `<div class="pay-filters list-toolbar" role="search">
    <div class="pay-search-wrap">${icon('search')}<input class="input" type="search" ${searchAttr} value="${esc(searchValue)}" placeholder="${esc(placeholder)}" aria-label="${esc(label)}" /></div>
    ${children}
  </div>`;
}

export function warehouseOptions(db, selected, { includeAll = false, includeInactive = false, companyId = null } = {}) {
  const all = includeAll
    ? `<option value="all" ${selected === 'all' ? 'selected' : ''}>Semua gudang</option>`
    : '';
  return `${all}${db.warehouses
    .filter((w) => includeInactive || w.active !== false)
    .filter((w) => !companyId || (w.companyId ?? 'co-jkt') === companyId)
    .map((w) => `<option value="${w.id}" ${selected === w.id ? 'selected' : ''}>${esc(w.code)} · ${esc(w.name)}</option>`)
    .join('')}`;
}

export function skuOf(db, id) {
  return byId(db.skus, id);
}

export function skuLabel(db, id) {
  const sku = skuOf(db, id);
  if (!sku) return id ?? '—';
  return `${sku.collectionName} ${sku.colourName || sku.colourCode} (${sku.code})`;
}

export function warehouseOf(db, id) {
  return byId(db.warehouses, id);
}

export function customerOf(db, id) {
  return byId(db.customers, id);
}

const CAPS = {
  operator: [
    'transfer.create', 'transfer.submit', 'transfer.dispatch', 'transfer.receive',
    'opname.start', 'opname.count', 'po.receive', 'stock.view', 'stock.quarantine', 'stock.add',
    'sample.stock', 'task.complete', 'shipment.update', 'production.execute',
  ],
  sales: [
    'invoice.create', 'invoice.post', 'invoice.pay', 'return.create',
    'project.create', 'project.reserve', 'project.issue', 'project.handover',
    'customer.create', 'customer.edit', 'sample.create', 'sample.stock', 'deposit.create', 'deposit.apply',
    'stock.view', 'task.create', 'task.complete', 'shipment.create',
  ],
  driver: ['task.complete'],
  manager: ['*'],
};

export function can(role, capability) {
  if (role === 'manager') return true;
  return (CAPS[role] ?? []).includes(capability);
}

export function roleHint(role, capability, text) {
  if (can(role, capability)) return '';
  return `<div class="notice notice-info u-da12f285">${icon('alert')}<div><strong>Peran demo.</strong> ${esc(text)}</div></div>`;
}

export function barChart(series) {
  const max = Math.max(...series.map((s) => s.revenue), 1);
  return `<div class="bar-chart" role="img" aria-label="Grafik penjualan ${series.length} bulan terakhir">
    ${series.map((s) => `
      <div class="bar" title="${esc(s.label)}: ${new Intl.NumberFormat('id-ID').format(s.revenue)}">
        <i data-dyn-style="height:${Math.max(3, Math.round((s.revenue / max) * 100))}%"></i>
        <span>${esc(s.label)}</span>
      </div>`).join('')}
  </div>`;
}

export function movementRow(db, m) {
  const roll = m.rollId ? db.rolls.find((r) => r.id === m.rollId) : null;
  const sku = m.skuId ? byId(db.skus, m.skuId) : null;
  const part = m.partId ? byId(db.parts, m.partId) : null;
  const qty = m.qtyMm !== null && m.qtyMm !== undefined
    ? `${m.qtyMm > 0 ? '+' : ''}${(m.qtyMm / 1000).toLocaleString('id-ID')} m`
    : m.qtyPcs !== null && m.qtyPcs !== undefined
      ? `${m.qtyPcs > 0 ? '+' : ''}${m.qtyPcs} pcs`
      : '';
  const label = movementTypeLabel(m.type);
  return `<li class="${m.type === 'adjust' || m.type === 'quarantine' ? 'warn' : ''}">
    <div class="t-head"><strong>${esc(label)}</strong><span class="mono">${esc(m.ref || '—')}</span><time>${esc(new Date(m.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}</time></div>
    <div class="t-body">
      ${roll ? `<a href="#/stok/${roll.id}">${esc(roll.id)}</a> · ` : ''}
      ${sku ? `${esc(sku.code)} · ${esc(sku.colourName || sku.colourCode)}` : part ? esc(part.name) : ''}
      ${qty ? ` · <strong class="num">${esc(qty)}</strong>` : ''}
      ${m.warehouseId ? ` · ${esc(byId(db.warehouses, m.warehouseId)?.code ?? m.warehouseId)}` : ''}
      ${m.note ? ` · <span class="muted">${esc(m.note)}</span>` : ''}
    </div>
  </li>`;
}
