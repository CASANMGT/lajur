/** Stok & Roll: search, list, roll detail, traceability. */

import { esc, icon, fmt, badge, swatch, toast, openModal, field, printDocument, downloadFile, toCsv, promptText } from '../dom.js';
import { MM_PER_M, byId, formatDateLong, parseM, todayJakarta } from '../../domain/core.js';
import {
  ROLL_STATUS, availableMm, isSellable, partAvailable, quarantineRoll, receiveAdhocStock,
  rollAncestors, rollDescendants, rollHierarchy, rollTrail, skuStockByWarehouse,
  stockOfferLines, stockSummary, summarizeRolls,
} from '../../domain/inventory.js';
import { pageHead, statCard, warehouseOf, can, roleHint, movementRow, warehouseOptions, listToolbar } from './common.js';
import { settingsOf } from '../../domain/settings.js';
import { STOCK_SYNC_META, stockPlanUrl, stockSyncSummary, syncImportedStock } from '../../domain/stock-sync.js';
import { buildStockPlanFromRows } from '../../domain/stock-plan.js';
import { exportBackup } from '../../data/backup.js';
import { readExcelRows } from '../excel.js';
import { printStockTagsHtml } from './print.js';
import { openChangelog } from '../changelog.js';

import { rollStatus } from './inventory-shared.js';
import { openAddStock, openPrintTags, openStockShare } from './inventory-modals.js';
export { openStockShare };

const filters = { q: '', collection: '', clothType: '', status: 'all', available: true, sort: 'default', sku: '' };
let stockView = 'rekap';
let stockTab = 'barang';

const SORT_OPTIONS = [
  ['default', 'Koleksi → Tipe → Stok fisik'],
  ['meters', 'Meter tersedia terbanyak'],
  ['nameAsc', 'Nama A–Z'],
  ['nameDesc', 'Nama Z–A'],
];

function sortGroups(groups) {
  const copy = [...groups];
  if (filters.sort === 'nameAsc') copy.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  else if (filters.sort === 'nameDesc') copy.sort((a, b) => b.name.localeCompare(a.name, 'id'));
  else copy.sort((a, b) => b.availableMm - a.availableMm || a.name.localeCompare(b.name, 'id'));
  if (filters.sort === 'meters') return copy;
  return copy.map((group) => ({
    ...group,
    skus: [...group.skus].sort((a, b) => {
      const nameA = String(a.sku?.colourName || a.sku?.colourCode || a.sku?.code || '');
      const nameB = String(b.sku?.colourName || b.sku?.colourCode || b.sku?.code || '');
      return filters.sort === 'nameDesc' ? nameB.localeCompare(nameA, 'id') : nameA.localeCompare(nameB, 'id');
    }),
  }));
}

function compareRolls(db, a, b, physicalBySku = new Map()) {
  if (filters.sort === 'default') {
    const sa = byId(db.skus, a.skuId);
    const sb = byId(db.skus, b.skuId);
    const coll = String(sa?.collectionName ?? '').localeCompare(String(sb?.collectionName ?? ''), 'id', { sensitivity: 'base' });
    if (coll) return coll;
    const type = String(sa?.clothType ?? '').localeCompare(String(sb?.clothType ?? ''), 'id', { sensitivity: 'base' });
    if (type) return type;
    const physA = physicalBySku.get(a.skuId) ?? (Number(a.currentMm) || 0);
    const physB = physicalBySku.get(b.skuId) ?? (Number(b.currentMm) || 0);
    if (physB !== physA) return physB - physA;
    const code = String(sa?.code ?? '').localeCompare(String(sb?.code ?? ''), 'id', { sensitivity: 'base' });
    if (code) return code;
    return String(a.id).localeCompare(String(b.id), 'id');
  }
  if (filters.sort === 'meters') return byAvailability(a, b);
  const label = (roll) => {
    const s = byId(db.skus, roll.skuId);
    return `${s?.collectionName || ''} ${s?.colourName || s?.colourCode || ''} ${roll.id}`;
  };
  const cmp = label(a).localeCompare(label(b), 'id');
  return filters.sort === 'nameDesc' ? -cmp : cmp;
}

const CLOSED_ROLL = new Set(['sold', 'consumed', 'void']);
const isClosedRoll = (roll) => CLOSED_ROLL.has(roll.status);

/** Available stock first (most available on top), sold/consumed at the bottom. */
function byAvailability(a, b) {
  const closed = Number(isClosedRoll(a)) - Number(isClosedRoll(b));
  if (closed) return closed;
  return availableMm(b) - availableMm(a) || String(b.id).localeCompare(String(a.id));
}

function matches(db, roll, { whId }) {
  if (whId !== 'all' && roll.warehouseId !== whId) return false;
  if (filters.sku && roll.skuId !== filters.sku) return false;
  if (filters.collection) {
    const sku = byId(db.skus, roll.skuId);
    if (sku?.collectionId !== filters.collection) return false;
  }
  if (filters.clothType) {
    const sku = byId(db.skus, roll.skuId);
    if ((sku?.clothType ?? '') !== filters.clothType) return false;
  }
  if (filters.status === 'transit' && !roll.transit) return false;
  if (filters.status === 'available' && (roll.status !== 'available' || roll.transit)) return false;
  if (filters.status === 'quarantine' && roll.status !== 'quarantine') return false;
  if (filters.status === 'sold' && !['sold', 'consumed'].includes(roll.status)) return false;
  if (filters.available && availableMm(roll) <= 0) return false;
  const q = filters.q.trim().toLowerCase();
  if (!q) return true;
  const sku = byId(db.skus, roll.skuId);
  const wh = byId(db.warehouses, roll.warehouseId) ?? byId(db.warehouses, roll.transit?.toWarehouseId);
  return [
    roll.id, roll.barcode, roll.lot, roll.bin, roll.receiptRef, sku?.code, sku?.colourCode, sku?.colourName,
    sku?.collectionName, sku?.clothType, wh?.code, wh?.name,
  ].some((v) => String(v ?? '').toLowerCase().includes(q));
}

function rowsHtml(ctx) {
  const { db, ui } = ctx;
  const filtered = db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId }));
  const physicalBySku = new Map();
  for (const roll of filtered) {
    physicalBySku.set(roll.skuId, (physicalBySku.get(roll.skuId) || 0) + (Number(roll.currentMm) || 0));
  }
  const list = filtered.sort((a, b) => compareRolls(db, a, b, physicalBySku));

  if (!list.length) {
    return `<tr><td colspan="7"><div class="empty">${icon('search')}<strong>Tidak ada roll</strong><p>Ubah kata kunci atau filter gudang.</p></div></td></tr>`;
  }
  const available = list.filter((r) => !isClosedRoll(r));
  const sold = list.filter(isClosedRoll);
  const groupRow = (label, count, mm, tone) => `<tr class="group-row"><td colspan="7"><span class="group-title ${tone}">${label}</span><span class="xs muted">${count} roll · ${fmt.m(mm)} ${tone === 'sold' ? 'tercatat' : 'tersedia'}</span></td></tr>`;
  const total = (rows) => rows.reduce((a, r) => a + (isClosedRoll(r) ? r.currentMm : availableMm(r)), 0);
  const body = [];
  if (available.length) {
    if (sold.length) body.push(groupRow('Stok tersedia', available.length, total(available), 'available'));
    body.push(...available.map(rowHtml).filter(Boolean));
  }
  if (sold.length) {
    body.push(groupRow('Terjual / habis', sold.length, total(sold), 'sold'));
    body.push(...sold.map(rowHtml).filter(Boolean));
  }
  return body.join('');

  function rowHtml(roll) {
    const sku = byId(db.skus, roll.skuId);
    const status = rollStatus(roll);
    const wh = roll.transit ? byId(db.warehouses, roll.transit.toWarehouseId) : byId(db.warehouses, roll.warehouseId);
    const avail = availableMm(roll);
    return `<tr data-href="#/stok/${roll.id}" tabindex="0" role="link">
      <td><span class="mono strong">${esc(roll.id)}</span><div class="xs muted">${esc(roll.lot)}</div><div class="xs mono muted">${esc(roll.barcode || roll.id)}</div></td>
      <td>
        <div class="cell-main">
          ${swatch(sku)}
          <div class="txt">
            <strong>${esc(sku?.collectionName)} ${esc(sku?.colourName || sku?.colourCode || '')}</strong>
            <span>${esc(sku?.motive || sku?.clothType || '')}${sku?.motive || sku?.clothType ? ' · ' : ''}${esc(sku?.code)}${sku?.widthCm ? ` · ${sku.widthCm} cm` : ''}</span>
          </div>
        </div>
      </td>
      <td class="hide-sm">${esc(wh?.code ?? '—')}<div class="xs muted">${esc(roll.bin || '—')}</div></td>
      <td class="num">${fmt.m(roll.currentMm)}</td>
      <td class="num ${roll.reservedMm ? 'strong' : 'muted'}">${roll.reservedMm ? fmt.m(roll.reservedMm) : '—'}</td>
      <td class="num ${avail === 0 ? 'muted' : ''}">${isSellable(roll) ? fmt.m(avail) : '—'}</td>
      <td>${badge(status.label, status.tone)}</td>
    </tr>`;
  }
}

function treeRows(nodes, db) {
  return nodes.map((node) => {
    const roll = node.roll;
    const status = rollStatus(roll);
    const wh = roll.transit ? byId(db.warehouses, roll.transit.toWarehouseId) : byId(db.warehouses, roll.warehouseId);
    return `<div class="tree-node">
      <a class="tree-row" href="#/stok/${esc(roll.id)}">
        <span class="tree-id mono strong">${esc(roll.id)}</span>
        <span class="tree-lot xs muted">Lot ${esc(roll.lot)} · ${esc(roll.barcode || roll.id)} · ${esc(wh?.code ?? '-')}/${esc(roll.bin || '-')}</span>
        <span class="num">${fmt.m(roll.currentMm)}</span>
        <span class="num ${node.reservedMm ? 'strong' : 'muted'}">${node.reservedMm ? fmt.m(node.reservedMm) : '—'}</span>
        <span class="num">${isSellable(roll) ? fmt.m(node.availableMm) : '—'}</span>
        <span>${badge(status.label, status.tone)}</span>
      </a>
      ${node.children.length ? `<div class="tree-children">${treeRows(node.children, db)}</div>` : ''}
    </div>`;
  }).join('');
}

function hierarchyInner(ctx) {
  const { db, ui } = ctx;
  const filtered = db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId }));
  const groups = sortGroups(rollHierarchy(db, { rolls: filtered }));
  if (!groups.length) {
    return `<div class="empty">${icon('search')}<strong>Tidak ada roll</strong><p>Ubah kata kunci atau filter gudang.</p></div>`;
  }
  return `<div class="stack">${groups.map((group) => {
    const rootCount = group.skus.reduce((a, s) => a + s.rootCount, 0);
    const childCount = group.skus.reduce((a, s) => a + s.childCount, 0);
    return `<details class="card tree-collection" open>
      <summary>
        <span class="tree-collection-name">${esc(group.name)}</span>
        <span class="xs muted">${group.rollCount} roll · ${rootCount} induk · ${childCount} turunan</span>
        <span class="small num">${fmt.m(group.physicalMm)} fisik · ${fmt.m(group.availableMm)} tersedia</span>
      </summary>
      <div class="card-pad">
        ${group.skus.map((s) => `<div class="tree-sku">
          <div class="tree-sku-head">
            ${swatch(s.sku)}
            <div>
              <strong>${esc(s.sku?.collectionName)} ${esc(s.sku?.colourName || s.sku?.colourCode || '')}</strong>
              <div class="xs muted">${esc(s.sku?.code)} · ${s.rootCount} induk · ${s.childCount} turunan · ${fmt.m(s.physicalMm)} fisik · ${fmt.m(s.availableMm)} tersedia</div>
            </div>
            ${s.sku?.swatch ? `<span class="xs mono muted">${esc(s.sku.swatch)}</span>` : ''}
          </div>
          ${s.availableNodes.length ? `<div class="tree-head" aria-hidden="true">
            <span>Roll</span><span>Lot / lokasi</span><span class="num">Fisik</span><span class="num">Terpesan</span><span class="num">Tersedia</span><span>Status</span>
          </div>
          <div class="tree-nodes">${treeRows(s.availableNodes, db)}</div>` : ''}
          ${s.soldNodes.length ? `<details class="tree-sold">
            <summary><span class="group-title sold">Terjual / habis</span><span class="xs muted">${s.soldNodes.length} induk · ${fmt.m(s.soldNodes.reduce((a, n) => a + n.subtreePhysicalMm, 0))} tercatat</span></summary>
            <div class="tree-head" aria-hidden="true">
              <span>Roll</span><span>Lot / lokasi</span><span class="num">Fisik</span><span class="num">Terpesan</span><span class="num">Tersedia</span><span>Status</span>
            </div>
            <div class="tree-nodes">${treeRows(s.soldNodes, db)}</div>
          </details>` : ''}
        </div>`).join('')}
      </div>
    </details>`;
  }).join('')}</div>`;
}

/** Rekap Stok: Koleksi → Tipe Kain → Varian → Roll ID (satu baris = satu roll fisik). */
function rekapInner(ctx) {
  const { db, ui } = ctx;
  const filtered = db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId }));
  if (!filtered.length) {
    return `<div class="empty">${icon('search')}<strong>Tidak ada stok</strong><p>Ubah kata kunci, filter, atau gudang.</p></div>`;
  }
  const collectionMap = new Map();
  for (const roll of filtered) {
    const sku = byId(db.skus, roll.skuId) ?? null;
    const collection = byId(db.collections, sku?.collectionId) ?? null;
    const collectionKey = collection?.id ?? '__none';
    const typeName = String(sku?.clothType || collection?.clothType || 'Tanpa tipe').trim() || 'Tanpa tipe';
    if (!collectionMap.has(collectionKey)) {
      collectionMap.set(collectionKey, {
        id: collectionKey,
        name: collection?.name ?? 'Tanpa koleksi',
        clothTypeDefault: collection?.clothType ?? '',
        types: new Map(),
        physicalMm: 0,
        availableMm: 0,
        reservedMm: 0,
        rollCount: 0,
      });
    }
    const cGroup = collectionMap.get(collectionKey);
    if (!cGroup.types.has(typeName)) cGroup.types.set(typeName, { name: typeName, variants: new Map() });
    const tGroup = cGroup.types.get(typeName);
    if (!tGroup.variants.has(roll.skuId)) {
      tGroup.variants.set(roll.skuId, {
        sku, rolls: [], physicalMm: 0, availableMm: 0, reservedMm: 0,
      });
    }
    tGroup.variants.get(roll.skuId).rolls.push(roll);
  }
  const productCodeFor = (collectionId) => (db.products ?? []).find((p) => p.collectionId === collectionId)?.code ?? '';
  const physicalOf = (rolls) => rolls.reduce((sum, r) => sum + (Number(r.currentMm) || 0), 0);
  const availableOf = (rolls) => rolls.reduce((sum, r) => sum + availableMm(r), 0);
  const reservedOf = (rolls) => rolls.reduce((sum, r) => sum + (Number(r.reservedMm) || 0), 0);
  const statusOf = (available, physical) => (
    available > 0
      ? badge('Tersedia', 'ok', { dot: false })
      : physical > 0
        ? badge('Tidak tersedia', 'warn', { dot: false })
        : badge('Habis', 'muted', { dot: false })
  );
  const groups = [...collectionMap.values()].map((collection) => {
    const types = [...collection.types.values()].map((type) => {
      const variants = [...type.variants.values()].map((variant) => {
        const physicalMm = physicalOf(variant.rolls);
        const availableMmTotal = availableOf(variant.rolls);
        const reservedMm = reservedOf(variant.rolls);
        return {
          ...variant,
          physicalMm,
          availableMm: availableMmTotal,
          reservedMm,
          rollCount: variant.rolls.length,
          rolls: [...variant.rolls].sort((a, b) => String(a.id).localeCompare(String(b.id), 'id')),
        };
      }).sort((a, b) => (
        b.physicalMm - a.physicalMm
        || String(a.sku?.code ?? '').localeCompare(String(b.sku?.code ?? ''), 'id', { sensitivity: 'base' })
      ));
      const typeRolls = variants.flatMap((v) => v.rolls);
      return {
        ...type,
        variants,
        rollCount: typeRolls.length,
        physicalMm: physicalOf(typeRolls),
        availableMm: availableOf(typeRolls),
        reservedMm: reservedOf(typeRolls),
      };
    }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'id', { sensitivity: 'base' }));
    const collectionRolls = types.flatMap((t) => t.variants.flatMap((v) => v.rolls));
    return {
      ...collection,
      code: productCodeFor(collection.id),
      types,
      rollCount: collectionRolls.length,
      physicalMm: physicalOf(collectionRolls),
      availableMm: availableOf(collectionRolls),
      reservedMm: reservedOf(collectionRolls),
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'id', { sensitivity: 'base' }));

  const summaryRow = (levelClass, mainHtml, rollCount, physicalMm, availableMm) => `
    <summary class="stock-hier-summary ${levelClass}">
      <span class="stock-hier-main">${mainHtml}</span>
      <span class="stock-hier-count">${rollCount} Roll</span>
      <span class="stock-hier-meters">${fmt.m(physicalMm)}</span>
      <span class="stock-hier-status">${statusOf(availableMm, physicalMm)}</span>
    </summary>`;

  return `<div class="stack stock-hier">${groups.map((collection) => `
    <details class="card stock-hier-collection">
      ${summaryRow(
        'level-1',
        `${collection.code ? `<span class="mono strong">${esc(collection.code)}</span>` : ''}<span class="stock-hier-name">${esc(collection.name)}</span>`,
        collection.rollCount, collection.physicalMm, collection.availableMm,
      )}
      <div class="stock-hier-body">
        ${collection.types.map((type) => `
          <details class="stock-hier-type">
            ${summaryRow(
              'level-2',
              `<span class="stock-hier-name">${esc(type.name)}</span>`,
              type.rollCount, type.physicalMm, type.availableMm,
            )}
            <div class="stock-hier-body">
              ${type.variants.map((variant) => `
                <details class="stock-hier-variant">
                  ${summaryRow(
                    'level-3',
                    `<span class="mono strong">${esc(variant.sku?.code ?? '—')}</span><span class="stock-hier-name">${esc(variant.sku?.collectionName ?? collection.name)} ${esc(variant.sku?.colourName || variant.sku?.colourCode || '')}</span>`,
                    variant.rollCount, variant.physicalMm, variant.availableMm,
                  )}
                  <div class="stock-hier-rolls">
                    <div class="table-wrap">
                      <table class="data stock-roll-table">
                        <thead><tr><th>ID Roll</th><th>Jumlah Roll</th><th class="num">Total Meter</th><th>Lot</th><th>Lokasi</th><th class="num">Terpesan</th><th class="num">Tersedia</th><th>Status</th></tr></thead>
                        <tbody>${variant.rolls.map((roll) => {
                          const status = rollStatus(roll);
                          const wh = roll.transit ? byId(db.warehouses, roll.transit.toWarehouseId) : byId(db.warehouses, roll.warehouseId);
                          const avail = availableMm(roll);
                          return `<tr data-href="#/stok/${esc(roll.id)}" tabindex="0" role="link">
                            <td><span class="mono strong">${esc(roll.id)}</span></td>
                            <td>1 Roll</td>
                            <td class="num strong">${fmt.m(roll.currentMm)}</td>
                            <td class="small">${esc(roll.lot || '—')}</td>
                            <td class="small">${esc(wh?.code ?? '—')} / ${esc(roll.bin || '—')}</td>
                            <td class="num ${roll.reservedMm ? 'strong' : 'muted'}">${roll.reservedMm ? fmt.m(roll.reservedMm) : '—'}</td>
                            <td class="num ${avail === 0 ? 'muted' : ''}">${isSellable(roll) ? fmt.m(avail) : '—'}</td>
                            <td>${badge(status.label, status.tone, { dot: false })}</td>
                          </tr>`;
                        }).join('')}</tbody>
                      </table>
                    </div>
                  </div>
                </details>`).join('')}
            </div>
          </details>`).join('')}
      </div>
    </details>`).join('')}</div>`;
}

function sampleStockPanel(ctx) {
  const { db } = ctx;
  const collections = (db.collections ?? []).filter((c) => !['cat-part', 'cat-motor'].includes(c.categoryId));
  const rows = collections.map((collection) => {
    const stock = (db.sampleStocks ?? []).find((s) => s.collectionId === collection.id && !s.deletedAt);
    const qty = Number(stock?.qty) || 0;
    const minQty = stock?.minQty ?? collection.sampleMin ?? 0;
    return { collection, stock, qty, minQty };
  });
  const totalQty = rows.reduce((sum, row) => sum + row.qty, 0);
  return `
    <div class="kpi-strip cols-3">
      ${statCard({ label: 'Koleksi sample', value: String(rows.length), meta: 'Buku sample per koleksi', iconName: 'book' })}
      ${statCard({ label: 'Total Buku Sample', value: fmt.pcs(totalQty), meta: 'pcs di semua gudang', tone: 'accent' })}
      ${statCard({ label: 'Perlu restock', value: String(rows.filter((r) => r.qty <= r.minQty).length), meta: 'Stok di bawah minimum', tone: rows.some((r) => r.qty <= r.minQty) ? 'warn' : '' })}
    </div>
    <div class="notice notice-info u-da12f285">${icon('book')}<div>Stok sample dikelola per koleksi di <strong>Master Data → Produk &amp; Varian → Buku Sample</strong>. Distribusi dan konversi ada di <a href="#/penjualan?tab=sampel">Penjualan → Buku Sample</a>.</div></div>
    <section class="card">
      <div class="card-head"><div><h2>Stok Sample (Buku Sample)</h2><p>Stok buku sample dari pabrik — tidak memotong roll.</p></div><a class="btn btn-sm" href="#/penjualan?tab=sampel">Buka Buku Sample</a></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Koleksi</th><th>Tipe kain</th><th class="num">Stok</th><th class="num">Harga sample</th><th class="num">Deposit</th><th>Gudang / lokasi</th><th class="num">Minimum</th><th>Status</th></tr></thead>
        <tbody>${rows.map(({ collection, stock, qty, minQty }) => {
          const wh = stock ? byId(db.warehouses, stock.warehouseId) : null;
          const price = stock?.samplePrice ?? collection.samplePrice ?? 0;
          const deposit = stock?.sampleDeposit ?? collection.sampleDeposit ?? 0;
          const status = qty <= 0
            ? badge('Habis', 'danger', { dot: false })
            : qty <= minQty ? badge('Perlu restock', 'warn', { dot: false }) : badge('Tersedia', 'ok', { dot: false });
          return `<tr>
            <td><strong>${esc(collection.name)}</strong><div class="xs muted">${esc(collection.motive || collection.clothType || '—')}</div></td>
            <td>${esc(collection.clothType || '—')}</td>
            <td class="num strong">${fmt.pcs(qty)} pcs</td>
            <td class="num">${fmt.money(price)}</td>
            <td class="num">${fmt.money(deposit)}</td>
            <td class="small">${wh ? `${esc(wh.code)} · ${esc(stock?.location || wh.name)}` : '<span class="muted">—</span>'}</td>
            <td class="num">${fmt.pcs(minQty)} pcs</td>
            <td>${status}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="8" class="muted">Belum ada koleksi sample.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function collectionsInner(ctx) {
  const { db, ui } = ctx;
  const filtered = db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId }));
  const groups = sortGroups(rollHierarchy(db, { rolls: filtered })
    .map((group) => ({ ...group, skus: group.skus.filter((s) => s.availableMm > 0) }))
    .filter((group) => group.skus.length > 0 && group.availableMm > 0));
  if (!groups.length) {
    return `<div class="empty">${icon('search')}<strong>Tidak ada koleksi dengan stok</strong><p>Ubah kata kunci atau filter status.</p></div>`;
  }
  return `<div class="stack">${groups.map((group) => {
    const rolls = group.skus.reduce((a, s) => a + s.rollCount, 0);
    return `<details class="card collection-card">
      <summary class="collection-summary">
        <span class="tree-collection-name">${esc(group.name)}</span>
        <span class="xs muted">${group.skus.length} motif · ${rolls} roll</span>
        <span class="small num">${fmt.m(group.availableMm)} tersedia</span>
      </summary>
      <div class="card-pad collection-body">
        ${group.skus.map((s) => `<details class="motif-card">
          <summary class="motif-summary">
            ${swatch(s.sku)}
            <span class="motif-title">
              <strong>${esc(s.sku?.colourName || s.sku?.colourCode || 'Tanpa warna')}</strong>
              <span class="xs muted">${esc(s.sku?.code)} · Warna ${esc(s.sku?.colourCode || '—')} · ${esc(s.sku?.widthCm ?? '—')} cm</span>
            </span>
            <span class="small num">${fmt.m(s.availableMm)} · ${s.rollCount} roll</span>
          </summary>
          <div class="tree-head" aria-hidden="true">
            <span>Roll / lot</span><span>Lot / lokasi</span><span class="num">Fisik</span><span class="num">Terpesan</span><span class="num">Tersedia</span><span>Status</span>
          </div>
          <div class="tree-nodes">${treeRows(s.availableNodes, db)}</div>
        </details>`).join('')}
      </div>
    </details>`;
  }).join('')}</div>`;
}

function topStockStats(ctx) {
  const { db, ui } = ctx;
  const wh = ui.warehouseId === 'all' ? null : ui.warehouseId;
  const lines = stockOfferLines(db, { warehouseId: wh });
  if (!lines.length) return '';
  const collectionMap = new Map();
  for (const line of lines) {
    const key = line.collectionName || 'Tanpa koleksi';
    const row = collectionMap.get(key) ?? { name: key, availableMm: 0, rolls: 0, motifs: 0 };
    row.availableMm += line.availableMm;
    row.rolls += line.rolls.length;
    row.motifs += 1;
    collectionMap.set(key, row);
  }
  const collections = [...collectionMap.values()].sort((a, b) => b.availableMm - a.availableMm).slice(0, 6);
  const motifs = [...lines].sort((a, b) => b.availableMm - a.availableMm).slice(0, 6);
  const maxCollection = collections[0]?.availableMm || 1;
  const maxMotif = motifs[0]?.availableMm || 1;
  const bar = (value, max) => `<span class="stock-bar"><span data-dyn-style="width:${Math.max(2, Math.round((value / max) * 100))}%"></span></span>`;
  return `<div class="grid grid-2 stock-top">
    <section class="card card-pad">
      <div class="card-head u-886b54c2"><div><h2>Top koleksi</h2><p>Berdasarkan meter tersedia.</p></div><span class="badge no-dot">${collections.length}</span></div>
      <div class="stock-top-list">${collections.map((row) => `<div class="stock-top-row">
        <div class="stock-top-label"><strong>${esc(row.name)}</strong><span class="xs muted">${row.motifs} motif · ${row.rolls} roll</span></div>
        <span class="small num">${fmt.m(row.availableMm)}</span>
        ${bar(row.availableMm, maxCollection)}
      </div>`).join('')}</div>
    </section>
    <section class="card card-pad">
      <div class="card-head u-886b54c2"><div><h2>Top motif</h2><p>Motif/warna dengan stok terbanyak.</p></div><span class="badge no-dot">${motifs.length}</span></div>
      <div class="stock-top-list">${motifs.map((line) => `<div class="stock-top-row">
        <div class="stock-top-label"><strong>${esc(line.collectionName)} · ${esc(line.colourName || '—')}</strong><span class="xs muted">${esc(line.code)} · ${line.rolls.length} roll · ${esc(line.widthCm ?? '—')} cm</span></div>
        <span class="small num">${fmt.m(line.availableMm)}</span>
        ${bar(line.availableMm, maxMotif)}
      </div>`).join('')}</div>
    </section>
  </div>`;
}

function cardsHtml(ctx) {
  const { db, ui } = ctx;
  const list = db.rolls
    .filter((r) => matches(db, r, { whId: ui.warehouseId }))
    .sort((a, b) => compareRolls(db, a, b));
  if (!list.length) return `<div class="empty">${icon('search')}<strong>Tidak ada roll</strong><p>Ubah kata kunci atau filter gudang.</p></div>`;
  const available = list.filter((r) => !isClosedRoll(r));
  const sold = list.filter(isClosedRoll);
  const head = (label, count, mm, tone) => `<div class="stock-group-head"><span class="group-title ${tone}">${label}</span><span class="xs muted">${count} roll · ${fmt.m(mm)}</span></div>`;
  const card = (roll) => {
    const sku = byId(db.skus, roll.skuId);
    const status = rollStatus(roll);
    const wh = roll.transit ? byId(db.warehouses, roll.transit.toWarehouseId) : byId(db.warehouses, roll.warehouseId);
    const avail = availableMm(roll);
    return `<a class="roll-card u-7bb41747" href="#/stok/${roll.id}">
      <div class="top">
        <span class="id">${esc(roll.id)}</span>
        ${badge(status.label, status.tone)}
      </div>
      <div class="name">${swatch(sku)}<span>${esc(sku?.collectionName)} ${esc(sku?.colourName || sku?.colourCode || '')}</span></div>
      <div class="xs muted">${esc(sku?.code)} · Lot ${esc(roll.lot)} · ${esc(wh?.code ?? '—')} / ${esc(roll.bin || '—')}</div>
      <div class="grid3">
        <div class="kv"><span>Fisik</span><strong>${fmt.m(roll.currentMm)}</strong></div>
        <div class="kv"><span>Terpesan</span><strong>${roll.reservedMm ? fmt.m(roll.reservedMm) : '—'}</strong></div>
        <div class="kv"><span>Tersedia</span><strong>${isSellable(roll) ? fmt.m(avail) : '—'}</strong></div>
      </div>
    </a>`;
  };
  const out = [];
  if (available.length) {
    if (sold.length) out.push(head('Stok tersedia', available.length, available.reduce((a, r) => a + availableMm(r), 0), 'available'));
    out.push(...available.map(card));
  }
  if (sold.length) {
    out.push(head('Terjual / habis', sold.length, sold.reduce((a, r) => a + r.currentMm, 0), 'sold'));
    out.push(...sold.map(card));
  }
  return out.join('');
}

function summaryStrip(ctx) {
  const { db, ui } = ctx;
  const wh = ui.warehouseId === 'all' ? null : ui.warehouseId;
  const s = stockSummary(db, { warehouseId: wh });
  const threshold = settingsOf(db).lowStockMm ?? 10000;
  const availableRolls = db.rolls.filter((roll) => (!wh || roll.warehouseId === wh) && availableMm(roll) > 0);
  const availableCollectionIds = new Set(availableRolls.map((roll) => byId(db.skus, roll.skuId)?.collectionId).filter(Boolean));
  const availableMotifIds = new Set(availableRolls.map((roll) => roll.skuId).filter(Boolean));
  const lowSkus = db.skus.filter((sku) => {
    const rolls = db.rolls.filter((r) => r.skuId === sku.id && (!wh || r.warehouseId === wh) && !r.transit && ['available', 'quarantine'].includes(r.status));
    const physical = rolls.reduce((a, r) => a + r.currentMm, 0);
    const available = rolls.reduce((a, r) => a + availableMm(r), 0);
    return physical > 0 && available < threshold;
  }).length;
  return `<div class="kpi-strip u-761d3add">
    ${statCard({ label: 'Total fisik', value: fmt.m(s.physicalMm), meta: `${s.count} roll di lokasi` })}
    ${statCard({ label: 'Total tersedia', value: fmt.m(s.availableMm), meta: 'Bisa dijual / dikirim', tone: 'accent' })}
    ${statCard({ label: 'Roll tersedia', value: availableRolls.length.toLocaleString('id-ID'), meta: `${availableMotifIds.size} motif`, iconName: 'spool' })}
    ${statCard({ label: 'Koleksi berstok', value: String(availableCollectionIds.size), meta: `${availableMotifIds.size} motif aktif`, iconName: 'layers' })}
  </div>
  <p class="xs muted u-249d0105">Terpesan <strong>${fmt.m(s.reservedMm)}</strong> · Karantina / transit <strong>${fmt.m(s.quarantineMm)} / ${fmt.m(s.incomingMm)}</strong></p>
  ${lowSkus ? `<div class="notice notice-warn u-da12f285">${icon('alert')}<div><strong>${lowSkus} SKU di bawah ambang stok</strong> (${fmt.m(threshold)} tersedia). Ubah ambang di Pengaturan → Preferensi.</div></div>` : ''}`;
}

function activityHistoryPanel(ctx) {
  const { db, ui } = ctx;
  const wh = ui.warehouseId === 'all' ? null : ui.warehouseId;
  const rows = (db.movements ?? [])
    .filter((m) => !wh || m.warehouseId === wh || m.warehouseToId === wh)
    .sort((a, b) => String(b.at ?? b.date ?? '').localeCompare(String(a.at ?? a.date ?? '')))
    .slice(0, 60);
  return `<div class="row-between u-da12f285">
      <div><h2>Riwayat Aktivitas</h2><p class="xs muted">60 mutasi stok terbaru${wh ? ` di ${esc(warehouseOf(db, wh)?.name ?? wh)}` : ' di semua gudang'} — penerimaan, potong, transfer, penyesuaian, penjualan, retur.</p></div>
      <a class="btn" href="#/pergerakan">${icon('route')} Buka Pergerakan Stok</a>
    </div>
    <section class="card card-pad">
      <ul class="timeline">${rows.map((m) => movementRow(db, m)).join('') || '<li class="muted small">Belum ada mutasi stok.</li>'}</ul>
    </section>`;
}

export function render(ctx) {
  if (ctx.route.id) return renderDetail(ctx);

  const { db, ui, role } = ctx;
  const requestedSku = String(ctx.route.query?.sku ?? '').trim();
  if (requestedSku && byId(db.skus, requestedSku)) filters.sku = requestedSku;
  else if (!requestedSku) filters.sku = '';
  const requestedTab = ctx.route.query?.tab;
  stockTab = (requestedTab === 'sample' || requestedTab === 'sampel')
    ? 'sample'
    : (requestedTab === 'riwayat' || requestedTab === 'activity') ? 'riwayat' : 'barang';
  const collections = db.collections.filter((c) => c.id !== 'col-rel' && c.id !== 'col-motor');
  const clothTypes = [...new Set([
    ...collections.map((c) => c.clothType),
    ...(db.skus ?? []).map((s) => s.clothType),
  ].filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'id'));
  const synced = db.meta?.stockSync;
  const canSync = role === 'manager' && !synced;
  const moreMenu = `<div class="menu-wrap stock-more">
    <button class="btn" type="button" data-act="stock-more" aria-haspopup="true" aria-expanded="false">${icon('more')} Aksi Lainnya</button>
    <div class="menu-panel" data-stock-more hidden>
      ${can(role, 'stock.view') ? `
        <button class="menu-item" type="button" data-act="print-tags">${icon('printer')} Tag A4</button>
        <button class="menu-item" type="button" data-act="share-stock">${icon('phone')} Info stok WA</button>
        <button class="menu-item" type="button" data-action="export">${icon('download')} Export CSV</button>` : ''}
      ${role === 'manager' ? `<button class="menu-item" type="button" data-act="import-stock">${icon('upload')} Import Excel</button>` : ''}
      ${canSync ? `<button class="menu-item" type="button" data-act="sync-stock">${icon('upload')} Sinkron stok 13 Nov</button>` : ''}
      ${can(role, 'stock.view') ? `<button class="menu-item" type="button" data-act="changelog">${icon('listCheck')} Riwayat versi</button>` : ''}
      <a class="menu-item" href="#/pergerakan">${icon('route')} Buka Pergerakan Stok</a>
    </div>
  </div>`;
  const barangActions = `${can(role, 'stock.add') ? `<button class="btn btn-primary" type="button" data-act="add-stock">${icon('plus')} Tambah Roll</button>` : ''}
        <a class="btn" href="#/pembelian?tab=penerimaan">${icon('truck')} Terima Barang</a>
        ${can(role, 'stock.add') ? `<button class="btn" type="button" data-act="adjust-stock">${icon('settings')} Penyesuaian Stok</button>` : ''}
        ${moreMenu}`;
  const sampleActions = `<a class="btn btn-primary" href="#/penjualan?tab=sampel">${icon('book')} Buka Buku Sample</a>${moreMenu}`;
  const historyActions = `<a class="btn" href="#/pergerakan">${icon('route')} Buka Pergerakan Stok</a>${moreMenu}`;
  const actions = stockTab === 'sample' ? sampleActions : stockTab === 'riwayat' ? historyActions : barangActions;
  return `
    ${pageHead({
      eyebrow: 'Persediaan',
      title: 'Stok & Roll',
      sub: 'Kelola persediaan fisik roll dan jumlah meter setiap varian. Rekap: Koleksi → Tipe Kain → Varian → Roll ID.',
      actions,
    })}
    <div class="tabs" role="tablist" aria-label="Tampilan stok">
      <button class="tab" type="button" role="tab" data-stock-tab="barang" aria-selected="${stockTab === 'barang'}">Stok Barang (Rekap)</button>
      <button class="tab" type="button" role="tab" data-stock-tab="sample" aria-selected="${stockTab === 'sample'}">Stok Sample (Buku Sample)</button>
      <button class="tab" type="button" role="tab" data-stock-tab="riwayat" aria-selected="${stockTab === 'riwayat'}">Riwayat Aktivitas</button>
    </div>
    ${stockTab === 'sample' ? sampleStockPanel(ctx) : stockTab === 'riwayat' ? activityHistoryPanel(ctx) : `
    ${synced
      ? `<div class="notice notice-teal u-da12f285">${icon('checkCircle')}<div><strong>Stok ${esc(synced.date)} sudah disinkronkan.</strong> ${Number(synced.rolls).toLocaleString('id-ID')} roll · ${Number(synced.metres).toLocaleString('id-ID')} m · ${synced.samples} sample · ${synced.archivedRolls} roll lama diarsipkan. Sumber: ${esc(synced.source)}.</div></div>`
      : canSync
        ? `<div class="notice notice-warn u-da12f285">${icon('upload')}<div><strong>Stok Excel 13 Nov 2026 siap disinkronkan.</strong> ${STOCK_SYNC_META.skus} SKU · ${Number(STOCK_SYNC_META.rolls).toLocaleString('id-ID')} roll · ${Number(STOCK_SYNC_META.metres).toLocaleString('id-ID')} m · ${STOCK_SYNC_META.samples} sample. Tinjau ringkasan sebelum mengganti stok.</div></div>`
        : ''}
    ${summaryStrip(ctx)}
    ${listToolbar({
      searchAttr: 'id="roll-search"',
      searchValue: filters.q,
      placeholder: 'Cari roll, barcode, lot, warna, rak…',
      label: 'Cari roll atau barcode',
      children: `
        <div class="field"><label class="xs muted" for="f-collection">Koleksi</label>
          <select class="select" id="f-collection">
            <option value="">Semua koleksi</option>
            ${collections.map((c) => `<option value="${c.id}" ${filters.collection === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label class="xs muted" for="f-cloth-type">Tipe Kain</label>
          <select class="select" id="f-cloth-type">
            <option value="">Semua tipe</option>
            ${clothTypes.map((type) => `<option value="${esc(type)}" ${filters.clothType === type ? 'selected' : ''}>${esc(type)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label class="xs muted" for="f-status">Status</label>
          <select class="select" id="f-status">
            <option value="all" ${filters.status === 'all' ? 'selected' : ''}>Semua status</option>
            <option value="available" ${filters.status === 'available' ? 'selected' : ''}>Tersedia</option>
            <option value="quarantine" ${filters.status === 'quarantine' ? 'selected' : ''}>Karantina</option>
            <option value="transit" ${filters.status === 'transit' ? 'selected' : ''}>Transit</option>
            <option value="sold" ${filters.status === 'sold' ? 'selected' : ''}>Terjual / terpakai</option>
          </select>
        </div>
        <div class="field"><label class="xs muted" for="f-sort">Urutkan</label>
          <select class="select" id="f-sort">
            ${SORT_OPTIONS.map(([key, label]) => `<option value="${key}" ${filters.sort === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}
          </select>
        </div>
        <label class="checkline u-4c267098"><input type="checkbox" id="f-available" ${filters.available ? 'checked' : ''} /> Hanya ada stok</label>
        ${filters.sku ? `<span class="badge badge-info no-dot">Varian: ${esc(byId(db.skus, filters.sku)?.code ?? filters.sku)}</span>` : ''}
        <button class="btn btn-ghost" type="button" data-action="reset-filter">Reset</button>`,
    })}
    <div class="row u-da12f285">
      ${[['rekap', 'Rekap Stok'], ['list', 'Daftar roll']].map(([key, label]) => `<button class="chip" type="button" data-stock-view="${key}" aria-pressed="${stockView === key}">${esc(label)}</button>`).join('')}
    </div>
    ${stockView === 'list'
      ? `<section class="card">
      <div class="table-wrap desktop-table">
        <table class="data">
          <thead><tr><th>Roll / Lot</th><th>Produk & warna</th><th class="hide-sm">Gudang / Rak</th><th class="num">Fisik</th><th class="num">Terpesan</th><th class="num">Tersedia</th><th>Status</th></tr></thead>
          <tbody id="roll-rows">${rowsHtml(ctx)}</tbody>
        </table>
      </div>
      <div class="mobile-cards" id="roll-cards">${cardsHtml(ctx)}</div>
    </section>
    <p class="xs muted u-8a77e5a3">Menampilkan <span id="roll-count">${db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId })).length}</span> roll. Swatch hanya referensi visual; cocokkan kode warna dan lot saat memotong.</p>`
      : `<div id="stock-rekap">${rekapInner(ctx)}</div>`}`}`;
}

function partsSection(ctx) {
  const { db, ui } = ctx;
  const whId = ui.warehouseId;
  const items = db.parts.map((part) => {
    const rows = db.partStock.filter((s) => s.partId === part.id && (whId === 'all' || s.warehouseId === whId));
    const qty = rows.reduce((a, s) => a + s.qty, 0);
    const avail = rows.reduce((a, s) => a + (s.qty - (s.reserved || 0)), 0);
    return { part, rows, qty, avail };
  }).filter((x) => x.qty > 0);
  if (!items.length) return '';

  const groups = new Map();
  for (const item of items) {
    const key = item.part.categoryId ?? '__none';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const renderRows = (item, groupItems, depth = 0) => {
    const { part, rows, qty, avail } = item;
    const children = groupItems
      .filter((x) => x.part.parentPartId === part.id)
      .sort((a, b) => a.part.sku.localeCompare(b.part.sku));
    const image = part.image
      ? `<img src="${esc(part.image)}" alt="Foto ${esc(part.name)}" class="thumb zoomable" data-zoom="${esc(part.image)}" data-zoom-title="${esc(part.sku)} · ${esc(part.name)}" role="button" tabindex="0" aria-label="Perbesar foto ${esc(part.name)}" />`
      : `<span class="thumb thumb-empty">${icon('box')}</span>`;
    return `<tr>
      <td data-dyn-style="${depth ? `padding-left:${8 + depth * 20}px` : ''}">
        <div class="cell-main">${image}<div class="txt"><strong>${depth ? '<span class="muted" aria-hidden="true">↳ </span>' : ''}${esc(part.name)}</strong><span>${esc(part.sku)}${part.brand ? ` · ${esc(part.brand)}` : ''}</span></div></div>
      </td>
      <td class="num">${fmt.pcs(qty)} pcs</td>
      <td class="num">${fmt.pcs(avail)} pcs</td>
      <td class="small muted">${rows.map((r) => `${warehouseOf(db, r.warehouseId)?.code}: ${r.qty}`).join(' · ')}</td>
    </tr>${children.map((child) => renderRows(child, groupItems, depth + 1)).join('')}`;
  };

  const cards = [...groups.entries()].sort((a, b) => String(byId(db.categories, a[0])?.name ?? '').localeCompare(String(byId(db.categories, b[0])?.name ?? ''))).map(([categoryId, groupItems]) => {
    const ids = new Set(groupItems.map((x) => x.part.id));
    const roots = groupItems
      .filter((x) => !x.part.parentPartId || !ids.has(x.part.parentPartId))
      .sort((a, b) => a.part.sku.localeCompare(b.part.sku));
    const totalQty = groupItems.reduce((a, x) => a + x.qty, 0);
    return `<section class="card u-2b583d73">
      <div class="card-head">
        <div><h2>${esc(byId(db.categories, categoryId)?.name ?? 'Tanpa kategori')}</h2><p>${roots.length} induk · ${groupItems.length - roots.length} child · stok dalam pcs</p></div>
        <span class="badge no-dot">${fmt.pcs(totalQty)} pcs</span>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Part</th><th class="num">Stok</th><th class="num">Tersedia</th><th>Gudang</th></tr></thead>
        <tbody>${roots.map((item) => renderRows(item, groupItems)).join('')}</tbody>
      </table></div>
    </section>`;
  }).join('');

  return `<div class="section-title"><h2>Spare part</h2><span class="small muted">Satuan pcs — induk/child per kategori · klik gambar untuk memperbesar</span></div>
    ${cards}`;
}

/* -------------------------------------------------------------------------- */
/* Detail                                                                     */
/* -------------------------------------------------------------------------- */

function renderDetail(ctx) {
  const { db, role, route } = ctx;
  const roll = db.rolls.find((r) => r.id === route.id);
  if (!roll) return `${pageHead({ title: 'Roll tidak ditemukan' })}<div class="notice notice-danger">${icon('alert')}<div>Roll ${esc(route.id)} tidak ada pada dataset ini.</div></div>`;

  const sku = byId(db.skus, roll.skuId);
  const status = rollStatus(roll);
  const wh = roll.transit ? warehouseOf(db, roll.transit.toWarehouseId) : warehouseOf(db, roll.warehouseId);
  const avail = availableMm(roll);
  const trail = rollTrail(db, roll.id);
  const cutHistory = db.movements
    .filter((m) => (m.rollId === roll.id || m.parentRollId === roll.id)
      && m.beforeMm != null && m.afterMm != null && m.afterMm < m.beforeMm)
    .slice()
    .sort((a, b) => String(b.at ?? b.date).localeCompare(String(a.at ?? a.date)));
  const totalCutMm = cutHistory.reduce((a, m) => a + (Number(m.qtyMm) || 0), 0);
  const ancestors = rollAncestors(db, roll.id);
  const directChildren = db.rolls.filter((r) => r.parentRollId === roll.id);
  const descendants = rollDescendants(db, roll.id);
  const others = skuStockByWarehouse(db, roll.skuId);
  const parent = roll.parentRollId ? db.rolls.find((r) => r.id === roll.parentRollId) : null;
  const showCost = role === 'manager' || (role === 'operator' && settingsOf(db).operatorCanSeeCosts);

  return `
    <div class="page-head">
      <div>
        <a class="small strong" href="#/stok">← Kembali ke stok</a>
        <div class="row u-fe7b4979">
          <h1 class="mono u-03fe4a30">${esc(roll.id)}</h1>
          ${badge(status.label, status.tone)}
          ${roll.condition !== 'good' ? badge(roll.condition === 'damaged' ? 'Rusak' : 'Cacat ringan', 'warn') : ''}
        </div>
        <p class="sub">${esc(sku?.collectionName)} · ${esc(sku?.motive || sku?.clothType || '')} · ${esc(sku?.colourName || sku?.colourCode || '')} · Lot ${esc(roll.lot)} · QR <span class="mono">${esc(roll.barcode || roll.id)}</span></p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-action="print-label">${icon('printer')} Tag stok / QR</button>
        ${isSellable(roll) && can(role, 'invoice.create') ? `<a class="btn btn-primary" href="#/penjualan?new=1&roll=${roll.id}">${icon('cut')} Jual / potong</a>` : ''}
        ${can(role, 'stock.quarantine') && !roll.transit && ['available'].includes(roll.status) ? `<button class="btn btn-danger" type="button" data-action="quarantine">${icon('alert')} Karantina</button>` : ''}
      </div>
    </div>

    <div class="grid grid-main">
      <div class="stack">
        <section class="card card-pad">
          <div class="row-between u-0486f781">
            <div class="row">
              ${swatch(sku, 'lg')}
              <div>
                <div class="strong">${esc(sku?.collectionName)} — ${esc(sku?.colourName || 'Tanpa nama warna')}</div>
                <div class="small muted">Kode warna <strong>${esc(sku?.colourCode)}</strong> · Lot <strong>${esc(roll.lot)}</strong> · ${esc(sku?.widthCm)} cm</div>
              </div>
            </div>
            ${showCost ? `<div class="right">
              <div class="xs muted">Nilai stok</div>
              <div class="strong num">${fmt.money(Math.round((roll.currentMm / 1000) * roll.costPerM))}</div>
            </div>` : ''}
          </div>
          <hr class="divider" />
          <div class="grid grid-3">
            <div><div class="xs muted">Panjang awal</div><div class="strong num">${fmt.m(roll.originalMm)}</div></div>
            <div><div class="xs muted">Total dipotong</div><div class="strong num">${fmt.m(totalCutMm)}</div></div>
            <div><div class="xs muted">Sisa roll (stok aktual)</div><div class="strong num u-450d3105">${fmt.m(roll.currentMm)}</div></div>
            <div><div class="xs muted">Tersedia</div><div class="strong num">${isSellable(roll) ? fmt.m(avail) : '—'}</div></div>
            <div><div class="xs muted">Terpesan</div><div class="strong num">${roll.reservedMm ? fmt.m(roll.reservedMm) : '—'}</div></div>
            <div><div class="xs muted">Harga pokok / m</div><div class="strong num">${showCost ? fmt.money(roll.costPerM) : '—'}</div></div>
            <div><div class="xs muted">Gudang / rak</div><div class="strong">${esc(wh?.code ?? '—')} · ${esc(roll.bin || '—')}</div></div>
          </div>
          ${roll.reservedMm ? `<div class="notice notice-warn u-56f43562">${icon('clock')}<div><strong>${fmt.m(roll.reservedMm)} terpesan.</strong> ${esc((roll.reservations ?? []).map((r) => `${r.ref} (${fmt.m(r.qtyMm)})`).join(', '))}</div></div>` : ''}
          ${roll.transit ? `<div class="notice notice-info u-56f43562">${icon('truck')}<div><strong>Dalam perjalanan</strong> dari ${esc(warehouseOf(db, roll.transit.fromWarehouseId)?.name)} ke ${esc(warehouseOf(db, roll.transit.toWarehouseId)?.name)}. Tidak dihitung sebagai stok di gudang mana pun.</div></div>` : ''}
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Riwayat potong & sisa roll</h2><p>Setiap potongan, referensi dokumen, dan sisa meter setelah potong.</p></div><span class="badge no-dot">${cutHistory.length} potong</span></div>
          <div class="card-pad">
            <div class="row-between u-761d3add"><span class="small muted">Sisa saat ini</span><strong class="num">${fmt.m(roll.currentMm)}</strong></div>
            ${cutHistory.length ? `<div class="table-wrap"><table class="data">
              <thead><tr><th>Tanggal</th><th class="num">Potong</th><th class="num">Sebelum</th><th class="num">Sisa setelah</th><th>Referensi</th><th>Oleh / catatan</th></tr></thead>
              <tbody>${cutHistory.map((m) => `<tr>
                <td class="small">${esc(formatDateLong(m.date))}<div class="xs muted">${esc(String(m.at ?? '').slice(0, 10))}</div></td>
                <td class="num strong">${fmt.m(m.qtyMm)}</td>
                <td class="num">${m.beforeMm != null ? fmt.m(m.beforeMm) : '—'}</td>
                <td class="num strong">${m.afterMm != null ? fmt.m(m.afterMm) : '—'}</td>
                <td class="small mono">${esc(m.ref || '—')}</td>
                <td class="small">${esc(m.userName || m.userId || '—')}<div class="xs muted">${esc(m.note || '')}</div></td>
              </tr>`).join('')}</tbody>
            </table></div>` : `<div class="empty u-8e11ed66">${icon('cut')}<strong>Belum ada potongan</strong><p>Roll masih utuh ${fmt.m(roll.currentMm)}.</p></div>`}
          </div>
        </section>

        <section class="card">
          <div class="card-head"><div><h2>Riwayat pergerakan</h2><p>Roll, dokumen, pelaku, dan waktu.</p></div><span class="badge no-dot">${trail.length} entri</span></div>
          <div class="card-pad"><ul class="timeline">${trail.map((m) => movementRow(db, m)).join('') || '<li class="muted small">Belum ada mutasi.</li>'}</ul></div>
        </section>
      </div>

      <div class="stack">
        <section class="card card-pad">
          <h2>Asal & turunan</h2>
          <div class="stack-sm u-d2c171b1">
            <div class="row-between"><span class="small muted">Penerimaan</span><span class="small strong">${esc(roll.receiptRef || '—')}</span></div>
            <div class="row-between"><span class="small muted">Tanggal terima</span><span class="small">${esc(formatDateLong(roll.receivedAt))}</span></div>
            <div class="row-between"><span class="small muted">Induk</span><span class="small">${parent ? `<a class="mono" href="#/stok/${parent.id}">${esc(parent.id)}</a>` : '—'}</span></div>
            <div class="row-between"><span class="small muted">Roll akar</span><span class="small mono"><a href="#/stok/${esc(roll.rootRollId || roll.id)}">${esc(roll.rootRollId || roll.id)}</a></span></div>
            <div class="row-between"><span class="small muted">Turunan langsung</span><span class="small">${directChildren.length}</span></div>
            <div class="row-between"><span class="small muted">Total turunan</span><span class="small">${descendants.length}</span></div>
          </div>
          ${ancestors.length ? `<hr class="divider" /><div class="small muted u-4e420aff">Jalur roll</div>
            <div class="tree-path small">${ancestors.map((a) => `<a class="mono" href="#/stok/${a.id}">${esc(a.id)}</a>`).join(' <span class="muted">→</span> ')} <span class="muted">→</span> <strong class="mono">${esc(roll.id)}</strong></div>` : ''}
          ${directChildren.length ? `<hr class="divider" /><div class="small muted u-4e420aff">Turunan langsung (${directChildren.length})</div>
            <div class="stack-sm">${directChildren.slice(0, 8).map((c) => `<a class="row-between small" href="#/stok/${c.id}"><span class="mono">${esc(c.id)}</span><span>${fmt.m(c.currentMm)} · ${esc(ROLL_STATUS[c.status]?.label ?? c.status)}</span></a>`).join('')}${directChildren.length > 8 ? `<span class="xs muted">+${directChildren.length - 8} turunan langsung lainnya</span>` : ''}</div>` : ''}
          ${descendants.length > directChildren.length ? `<div class="xs muted u-8a77e5a3">${descendants.length - directChildren.length} turunan lebih dalam (potongan dari potongan).</div>` : ''}
        </section>

        <section class="card card-pad">
          <h2>Ketersediaan warna ini</h2>
          <p class="xs muted u-af1d237b">Cek gudang lain sebelum memutuskan transfer.</p>
          <div class="stack-sm">
            ${[...others.entries()].map(([whId, s]) => `<div class="row-between">
              <span class="small">${esc(warehouseOf(db, whId)?.code)} · ${esc(warehouseOf(db, whId)?.name.replace('Gudang ', ''))}</span>
              <span class="small num ${s.availableMm ? 'strong' : 'muted'}">${fmt.m(s.availableMm)} tersedia</span>
            </div>`).join('') || '<p class="small muted">Tidak ada stok warna ini di gudang lain.</p>'}
          </div>
          ${wh ? `<a class="btn btn-sm btn-block u-56f43562" href="#/transfer?new=1&sku=${roll.skuId}&from=${wh.id}">${icon('transfer')} Minta dari gudang ini</a>` : ''}
        </section>

        <section class="card card-pad">
          <h2>Catatan operasional</h2>
          <p class="small muted u-fe7b4979">${esc(roll.notes || 'Tidak ada catatan khusus.')}</p>
          <hr class="divider" />
          <div class="xs muted">Dibuat ${esc(new Date(roll.createdAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</div>
        </section>
      </div>
    </div>`;
}

export function mount(ctx) {
  if (ctx.route.id) {
    document.querySelector('[data-action="print-label"]')?.addEventListener('click', () => {
      const roll = ctx.db.rolls.find((r) => r.id === ctx.route.id);
      if (roll) openPrintTags(ctx, roll);
    });
    document.querySelector('[data-action="quarantine"]')?.addEventListener('click', async () => {
      const reason = await promptText({
        title: 'Karantina roll',
        label: 'Alasan karantina',
        value: 'Kain cacat / perlu pemeriksaan',
        hint: 'Roll tidak bisa dijual selama karantina.',
        submitLabel: 'Karantina',
        tone: 'danger',
      });
      if (!reason) return;
      try {
        ctx.store.update((db) => {
          quarantineRoll(db, { rollId: ctx.route.id, user: ctx.user, reason, ref: 'KARANTINA-MANUAL' });
        });
        toast('Roll dipindahkan ke karantina. Stok tersedia berkurang.', { tone: 'success' });
      } catch (err) {
        toast(err.message, { tone: 'error' });
      }
    });
    document.querySelectorAll('tr[data-href]').forEach((tr) => {
      tr.addEventListener('click', () => { window.location.hash = tr.dataset.href.replace('#', ''); });
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') window.location.hash = tr.dataset.href.replace('#', '');
      });
    });
    return;
  }

  const bindRollRows = () => {
    document.querySelectorAll('tr[data-href]').forEach((tr) => {
      tr.addEventListener('click', () => { window.location.hash = tr.dataset.href.replace('#', ''); });
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          window.location.hash = tr.dataset.href.replace('#', '');
        }
      });
    });
  };
  bindRollRows();

  const rerenderList = () => {
    const rowsEl = document.getElementById('roll-rows');
    const cardsEl = document.getElementById('roll-cards');
    if (rowsEl) rowsEl.innerHTML = rowsHtml(ctx);
    if (cardsEl) cardsEl.innerHTML = cardsHtml(ctx);
    const rekapEl = document.getElementById('stock-rekap');
    if (rekapEl) rekapEl.innerHTML = rekapInner(ctx);
    const count = ctx.db.rolls.filter((r) => matches(ctx.db, r, { whId: ctx.ui.warehouseId })).length;
    const el = document.getElementById('roll-count');
    if (el) el.textContent = String(count);
    bindRollRows();
  };

  document.querySelectorAll('[data-stock-tab]').forEach((btn) => btn.addEventListener('click', () => {
    stockTab = btn.dataset.stockTab;
    const hash = stockTab === 'sample' ? '#/stok?tab=sample' : stockTab === 'riwayat' ? '#/stok?tab=riwayat' : '#/stok';
    history.replaceState(null, '', hash);
    ctx.store.emit();
  }));
  const moreBtn = document.querySelector('[data-act="stock-more"]');
  const morePanel = document.querySelector('[data-stock-more]');
  const closeMore = () => {
    if (morePanel) morePanel.hidden = true;
    if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
  };
  moreBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!morePanel) return;
    const nextOpen = morePanel.hidden;
    morePanel.hidden = !nextOpen;
    moreBtn.setAttribute('aria-expanded', String(nextOpen));
  });
  morePanel?.querySelectorAll('.menu-item').forEach((item) => item.addEventListener('click', () => closeMore()));
  if (window.__lajurStockMoreClick) document.removeEventListener('click', window.__lajurStockMoreClick);
  window.__lajurStockMoreClick = (event) => {
    if (!event.target.closest?.('.stock-more')) closeMore();
  };
  document.addEventListener('click', window.__lajurStockMoreClick);
  if (window.__lajurStockMoreKey) document.removeEventListener('keydown', window.__lajurStockMoreKey);
  window.__lajurStockMoreKey = (event) => { if (event.key === 'Escape') closeMore(); };
  document.addEventListener('keydown', window.__lajurStockMoreKey);
  document.querySelectorAll('[data-stock-view]').forEach((btn) => btn.addEventListener('click', () => {
    stockView = btn.dataset.stockView;
    ctx.store.emit();
  }));
  const search = document.getElementById('roll-search');
  let timer = 0;
  search?.addEventListener('input', (e) => {
    filters.q = e.target.value;
    clearTimeout(timer);
    timer = window.setTimeout(rerenderList, 120);
  });
  document.getElementById('f-collection')?.addEventListener('change', (e) => { filters.collection = e.target.value; rerenderList(); });
  document.getElementById('f-cloth-type')?.addEventListener('change', (e) => { filters.clothType = e.target.value; rerenderList(); });
  document.getElementById('f-status')?.addEventListener('change', (e) => { filters.status = e.target.value; rerenderList(); });
  document.getElementById('f-available')?.addEventListener('change', (e) => { filters.available = e.target.checked; rerenderList(); });
  document.getElementById('f-sort')?.addEventListener('change', (e) => {
    filters.sort = e.target.value;
    ctx.store.emit();
  });
  document.querySelector('[data-action="reset-filter"]')?.addEventListener('click', () => {
    Object.assign(filters, { q: '', collection: '', clothType: '', status: 'all', available: true, sort: 'default', sku: '' });
    window.location.hash = '#/stok';
    // Force a full view re-render via store emit.
    ctx.store.emit();
  });
  document.querySelector('[data-act="print-tags"]')?.addEventListener('click', () => openPrintTags(ctx));
  document.querySelector('[data-act="changelog"]')?.addEventListener('click', () => openChangelog());
  document.querySelector('[data-act="share-stock"]')?.addEventListener('click', () => openStockShare(ctx));
  document.querySelectorAll('[data-act="sync-stock"]').forEach((button) => button.addEventListener('click', () => openStockSync(ctx)));
  document.querySelectorAll('[data-act="import-stock"]').forEach((button) => button.addEventListener('click', () => openStockImport(ctx)));
  document.querySelector('[data-act="add-stock"]')?.addEventListener('click', () => openAddStock(ctx, { preset: 'roll' }));
  document.querySelector('[data-act="adjust-stock"]')?.addEventListener('click', () => openAddStock(ctx, { preset: 'adjust' }));
  if (ctx.route.query?.add && can(ctx.role, 'stock.add')) {
    history.replaceState(null, '', '#/stok');
    openAddStock(ctx, { preset: 'roll' });
  }
  document.querySelector('[data-action="export"]')?.addEventListener('click', () => {    const { db, ui } = ctx;
    const list = db.rolls.filter((r) => matches(db, r, { whId: ui.warehouseId }));
    const rows = [
      ['Roll', 'SKU', 'Koleksi', 'Kode warna', 'Nama warna', 'Lot', 'Gudang', 'Rak', 'Fisik (mm)', 'Terpesan (mm)', 'Tersedia (mm)', 'Status', 'Harga pokok/m'],
      ...list.map((r) => {
        const sku = byId(db.skus, r.skuId);
        return [r.id, sku?.code, sku?.collectionName, sku?.colourCode, sku?.colourName ?? '', r.lot,
          byId(db.warehouses, r.warehouseId)?.code ?? '', r.bin, r.currentMm, r.reservedMm ?? 0, availableMm(r),
          r.transit ? 'transit' : r.status, r.costPerM];
      }),
    ];
    downloadFile(`lavishome-stok-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows), 'text/csv');
  });
}
