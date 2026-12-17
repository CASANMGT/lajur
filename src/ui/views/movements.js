/** Pergerakan Stok: riwayat mutasi seluruh roll kain dan spare part. */

import { esc, icon, fmt, badge, downloadFile, toCsv } from '../dom.js';
import { byId, todayJakarta } from '../../domain/core.js';
import { movementTypeLabel } from '../../domain/inventory.js';
import { movementLog } from '../../domain/reports.js';
import { pageHead, statCard } from './common.js';

const MAX_ROWS = 250;
const filters = { q: '', type: 'all', from: '', to: '' };

const IN_TYPES = new Set([
  'receive', 'receive_po', 'adhoc_receive', 'opening', 'transfer_in', 'return_in',
]);
const OUT_TYPES = new Set([
  'sale', 'sale_whole', 'internal_sale', 'cut', 'production_cut', 'transfer_out',
  'supplier_return', 'issue_part', 'consume', 'quarantine', 'void',
]);

const qtyOf = (m) => Number(m.qtyMm ?? m.qtyPcs ?? 0);
const isIncoming = (m) => (m.type === 'adjust' ? qtyOf(m) >= 0 : IN_TYPES.has(m.type));
const isOutgoing = (m) => (m.type === 'adjust' ? qtyOf(m) < 0 : OUT_TYPES.has(m.type));

function toneOf(m) {
  if (m.type === 'adjust' || m.type === 'quarantine' || m.type === 'void') return 'warn';
  if (isIncoming(m)) return 'ok';
  if (isOutgoing(m)) return 'copper';
  return 'info';
}

function qtyLabel(m) {
  if (m.qtyMm !== null && m.qtyMm !== undefined) {
    const n = Number(m.qtyMm);
    return `${n > 0 ? '+' : ''}${(n / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} m`;
  }
  if (m.qtyPcs !== null && m.qtyPcs !== undefined) {
    const n = Number(m.qtyPcs);
    return `${n > 0 ? '+' : ''}${n.toLocaleString('id-ID')} pcs`;
  }
  if (m.beforeMm !== null && m.beforeMm !== undefined && m.afterMm !== null && m.afterMm !== undefined) {
    return fmt.m(Number(m.afterMm) - Number(m.beforeMm));
  }
  return '—';
}

function qtySub(m) {
  if (m.beforeMm !== null && m.beforeMm !== undefined && m.afterMm !== null && m.afterMm !== undefined) {
    return `${fmt.m(m.beforeMm)} → ${fmt.m(m.afterMm)}`;
  }
  if (m.beforePcs !== null && m.beforePcs !== undefined && m.afterPcs !== null && m.afterPcs !== undefined) {
    return `${fmt.pcs(m.beforePcs)} → ${fmt.pcs(m.afterPcs)}`;
  }
  return '';
}

function whenLabel(m) {
  const raw = m.at ? new Date(m.at) : null;
  if (raw && !Number.isNaN(raw.getTime())) {
    return raw.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }
  return m.date ?? '—';
}

function productOf(db, m) {
  const sku = m.skuId ? byId(db.skus, m.skuId) : null;
  const part = m.partId ? byId(db.parts, m.partId) : null;
  if (sku) {
    return { title: `${sku.collectionName} ${sku.colourName || sku.colourCode}`, code: sku.code };
  }
  if (part) return { title: part.name, code: part.sku };
  return { title: '—', code: '' };
}

function warehouseOfMovement(db, m) {
  const from = byId(db.warehouses, m.warehouseId)?.code ?? (m.warehouseId || '—');
  const to = m.warehouseToId ? byId(db.warehouses, m.warehouseToId)?.code : null;
  return to ? `${from} → ${to}` : from;
}

function rollHtml(db, m) {
  if (!m.rollId) return '<span class="muted">—</span>';
  const roll = byId(db.rolls, m.rollId);
  return roll
    ? `<a class="mono small strong" href="#/stok/${esc(roll.id)}">${esc(roll.id)}</a>`
    : `<span class="mono small">${esc(m.rollId)}</span>`;
}

function currentRows(ctx) {
  return movementLog(ctx.db, { warehouseId: ctx.ui.warehouseId, ...filters });
}

function statsHtml(rows) {
  const incoming = rows.filter(isIncoming).length;
  const outgoing = rows.filter(isOutgoing).length;
  const adjust = rows.filter((m) => m.type === 'adjust').length;
  return `<div class="kpi-strip" style="margin-bottom:16px">
    ${statCard({ label: 'Total mutasi', value: String(rows.length), meta: 'Sesuai filter aktif', iconName: 'route' })}
    ${statCard({ label: 'Masuk', value: String(incoming), meta: 'Terima, transfer masuk, retur', tone: 'accent' })}
    ${statCard({ label: 'Keluar', value: String(outgoing), meta: 'Potong, jual, kirim, keluar part' })}
    ${statCard({ label: 'Penyesuaian', value: String(adjust), meta: 'Koreksi opname & selisih', tone: adjust ? 'warn' : '' })}
  </div>`;
}

function rowsHtml(ctx, list) {
  const { db } = ctx;
  if (!list.length) {
    return `<tr><td colspan="7"><div class="empty">${icon('route')}<strong>Tidak ada mutasi</strong><p>Ubah filter, tanggal, atau gudang aktif.</p></div></td></tr>`;
  }
  return list.map((m) => {
    const product = productOf(db, m);
    const sub = qtySub(m);
    return `<tr>
      <td><span class="small">${esc(whenLabel(m))}</span><div class="xs muted">${esc(m.date ?? '')}</div></td>
      <td>${badge(movementTypeLabel(m.type), toneOf(m), { dot: false })}</td>
      <td><span class="mono small">${esc(m.ref || '—')}</span><div class="xs muted">${esc(m.id)}</div></td>
      <td>${rollHtml(db, m)}<div class="xs muted">${esc(product.title)}${product.code ? ` · ${esc(product.code)}` : ''}</div></td>
      <td class="num"><strong>${esc(qtyLabel(m))}</strong>${sub ? `<div class="xs muted">${esc(sub)}</div>` : ''}</td>
      <td class="small">${esc(warehouseOfMovement(db, m))}</td>
      <td class="small">${esc(m.userName || '—')}${m.note ? `<div class="xs muted">${esc(m.note)}</div>` : ''}</td>
    </tr>`;
  }).join('');
}

function cardsHtml(ctx, list) {
  const { db } = ctx;
  if (!list.length) {
    return `<div class="empty">${icon('route')}<strong>Tidak ada mutasi</strong><p>Ubah filter, tanggal, atau gudang aktif.</p></div>`;
  }
  return list.map((m) => {
    const product = productOf(db, m);
    const sub = qtySub(m);
    return `<div class="roll-card">
      <div class="top">
        <span class="id">${esc(movementTypeLabel(m.type))} · ${esc(m.ref || m.id)}</span>
        ${badge(qtyLabel(m), toneOf(m), { dot: false })}
      </div>
      <div class="small strong">${rollHtml(db, m)} · ${esc(product.title)}${sub ? ` <span class="xs muted">(${esc(sub)})</span>` : ''}</div>
      <div class="xs muted">${esc(whenLabel(m))} · ${esc(warehouseOfMovement(db, m))} · ${esc(m.userName || '—')}</div>
      ${m.note ? `<div class="xs muted">${esc(m.note)}</div>` : ''}
    </div>`;
  }).join('');
}

function metaText(list, total) {
  const shown = list.length.toLocaleString('id-ID');
  const all = total.toLocaleString('id-ID');
  if (total > list.length) {
    return `Menampilkan ${shown} dari ${all} mutasi. Persempit filter untuk melihat sisanya.`;
  }
  return `Menampilkan ${all} mutasi.`;
}

export function render(ctx) {
  const { db } = ctx;
  const all = currentRows(ctx);
  const list = all.slice(0, MAX_ROWS);
  const typeKeys = [...new Set([...(db.movements ?? []).map((m) => m.type), filters.type])]
    .filter((t) => t && t !== 'all');
  const typeOptions = typeKeys
    .map((key) => [key, movementTypeLabel(key)])
    .sort((a, b) => a[1].localeCompare(b[1], 'id'));

  return `
    ${pageHead({
      eyebrow: 'Persediaan',
      title: 'Pergerakan Stok',
      sub: 'Seluruh mutasi roll kain dan spare part: penerimaan, potong, transfer, penyesuaian opname, penjualan, dan retur.',
      actions: `<button class="btn" type="button" data-action="export">${icon('download')} Ekspor CSV</button>`,
    })}
    <div id="mv-stats">${statsHtml(all)}</div>
    <div class="filterbar">
      <div class="search">
        ${icon('search')}
        <input class="input" id="mv-search" type="search" placeholder="Cari roll, dokumen, produk, petugas…" value="${esc(filters.q)}" aria-label="Cari pergerakan stok" />
      </div>
      <div class="field">
        <label for="mv-type">Jenis mutasi</label>
        <select class="select" id="mv-type">
          <option value="all">Semua jenis</option>
          ${typeOptions.map(([key, label]) => `<option value="${esc(key)}" ${filters.type === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="mv-from">Dari tanggal</label>
        <input class="input" id="mv-from" type="date" value="${esc(filters.from)}" />
      </div>
      <div class="field">
        <label for="mv-to">Sampai tanggal</label>
        <input class="input" id="mv-to" type="date" value="${esc(filters.to)}" />
      </div>
      <button class="btn btn-ghost" type="button" data-action="reset-filter">Reset</button>
    </div>
    <div class="row-between" style="margin-bottom:8px;gap:12px;flex-wrap:wrap">
      <p class="small muted" id="mv-meta" style="margin:0">${esc(metaText(list, all.length))}</p>
      <span class="xs muted">Urut terbaru di atas</span>
    </div>
    <section class="card">
      <div class="table-wrap desktop-table">
        <table class="data">
          <thead><tr><th>Waktu</th><th>Jenis</th><th>Dokumen</th><th>Roll / Produk</th><th class="num">Qty</th><th>Gudang</th><th>Petugas / catatan</th></tr></thead>
          <tbody id="mv-rows">${rowsHtml(ctx, list)}</tbody>
        </table>
      </div>
      <div class="mobile-cards" id="mv-cards">${cardsHtml(ctx, list)}</div>
    </section>`;
}

export function mount(ctx) {
  const rerender = () => {
    const all = currentRows(ctx);
    const list = all.slice(0, MAX_ROWS);
    const stats = document.getElementById('mv-stats');
    if (stats) stats.innerHTML = statsHtml(all);
    const rows = document.getElementById('mv-rows');
    if (rows) rows.innerHTML = rowsHtml(ctx, list);
    const cards = document.getElementById('mv-cards');
    if (cards) cards.innerHTML = cardsHtml(ctx, list);
    const meta = document.getElementById('mv-meta');
    if (meta) meta.textContent = metaText(list, all.length);
  };

  let timer = 0;
  document.getElementById('mv-search')?.addEventListener('input', (e) => {
    filters.q = e.target.value;
    clearTimeout(timer);
    timer = window.setTimeout(rerender, 120);
  });
  document.getElementById('mv-type')?.addEventListener('change', (e) => {
    filters.type = e.target.value;
    rerender();
  });
  document.getElementById('mv-from')?.addEventListener('change', (e) => {
    filters.from = e.target.value;
    rerender();
  });
  document.getElementById('mv-to')?.addEventListener('change', (e) => {
    filters.to = e.target.value;
    rerender();
  });
  document.querySelector('[data-action="reset-filter"]')?.addEventListener('click', () => {
    Object.assign(filters, { q: '', type: 'all', from: '', to: '' });
    const setValue = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.value = value;
    };
    setValue('mv-search', '');
    setValue('mv-type', 'all');
    setValue('mv-from', '');
    setValue('mv-to', '');
    rerender();
  });
  document.querySelector('[data-action="export"]')?.addEventListener('click', () => {
    const rows = currentRows(ctx);
    const data = [
      ['ID', 'Tanggal', 'Jenis', 'Dokumen', 'Roll', 'Produk', 'Kode', 'Qty', 'Satuan', 'Sebelum (mm)', 'Sesudah (mm)', 'Gudang', 'Tujuan', 'Petugas', 'Catatan'],
      ...rows.map((m) => {
        const product = productOf(ctx.db, m);
        const qtyMm = m.qtyMm !== null && m.qtyMm !== undefined;
        const qty = qtyMm
          ? (Number(m.qtyMm) / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 })
          : (m.qtyPcs ?? '');
        return [
          m.id, m.date ?? '', movementTypeLabel(m.type), m.ref ?? '', m.rollId ?? '',
          product.title === '—' ? '' : product.title, product.code,
          qty, qtyMm ? 'm' : (m.qtyPcs !== null && m.qtyPcs !== undefined ? 'pcs' : ''),
          m.beforeMm ?? '', m.afterMm ?? '',
          byId(ctx.db.warehouses, m.warehouseId)?.code ?? m.warehouseId ?? '',
          byId(ctx.db.warehouses, m.warehouseToId)?.code ?? m.warehouseToId ?? '',
          m.userName ?? '', m.note ?? '',
        ];
      }),
    ];
    downloadFile(`lavishome-pergerakan-${todayJakarta()}.csv`, toCsv(data), 'text/csv');
  });
}
