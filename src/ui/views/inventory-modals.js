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

export function openAddStock(ctx, { preset = 'roll' } = {}) {
  const { db } = ctx;
  const adjusting = preset === 'adjust';
  const active = db.warehouses.filter((w) => w.active !== false);
  const defaultWh = ctx.ui.warehouseId === 'all' ? active[0]?.id : ctx.ui.warehouseId;
  if (!active.length) {
    toast('Tidak ada gudang aktif. Aktifkan gudang di Master Data.', { tone: 'error' });
    return;
  }
  const skuOptions = db.skus.filter((s) => s.active !== false && !s.dormant)
    .map((s) => `<option value="${s.id}" data-price="${s.buyPrice}">${esc(s.collectionName)} ${esc(s.colourName || s.colourCode)} — ${esc(s.code)}</option>`).join('');
  const partOptions = db.parts
    .map((p) => `<option value="${p.id}" data-price="${p.buyPrice}">${esc(p.sku)} · ${esc(p.name)}</option>`).join('');
  const ref = `ADH-${todayJakarta().replaceAll('-', '')}-${String(Math.floor(Math.random() * 900) + 100)}`;

  openModal({
    title: adjusting ? 'Penyesuaian Stok' : 'Tambah Roll',
    description: adjusting
      ? 'Penyesuaian stok tanpa PO untuk koreksi, saldo awal, atau barang konsinyasi. Tetap membuat dokumen, lot, roll, dan jejak audit.'
      : 'Penerimaan roll fisik tanpa PO untuk saldo awal atau stok baru. Tetap membuat dokumen, lot, roll, dan jejak audit.',
    wide: true,
    submitLabel: adjusting ? 'Posting penyesuaian' : 'Posting roll',
    body: `
      <div class="form-grid">
        ${field('Jenis', `<select class="select" name="kind"><option value="fabric">Kain (roll)</option><option value="part">Spare part (pcs)</option></select>`)}
        ${field('Gudang tujuan', `<select class="select" name="warehouse">${warehouseOptions(db, defaultWh)}</select>`)}
        ${field('Nomor dokumen', `<input class="input" name="ref" value="${ref}" required />`, { hint: 'Harus unik terhadap semua penerimaan.' })}
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      </div>

      <div data-fabric-block>
        <div class="section-title u-66be9e2f"><h3>Detail kain</h3><span class="xs muted">Setiap panjang menjadi roll</span></div>
        <div class="form-grid">
          ${field('SKU / warna', `<select class="select" name="sku">${skuOptions}</select>`)}
          ${field('Lot / dye lot', `<input class="input" name="lot" placeholder="LOT-2611-A" />`)}
          ${field('Panjang roll (m, pisah koma)', `<input class="input" name="lengths" inputmode="decimal" placeholder="60, 61,2" />`, { full: true, hint: 'Default koleksi 60 m × 300 cm. Jangan memasukkan rata-rata. Satu angka = satu roll fisik.' })}
          ${field('Harga pokok / m', `<input class="input" name="fabricCost" inputmode="numeric" placeholder="0" />`)}
        </div>
      </div>

      <div data-part-block hidden>
        <div class="section-title u-66be9e2f"><h3>Detail spare part</h3><span class="xs muted">Bilangan bulat pcs</span></div>
        <div class="form-grid">
          ${field('Spare part', `<select class="select" name="part">${partOptions}</select>`)}
          ${field('Jumlah (pcs)', `<input class="input" name="qtyPcs" inputmode="numeric" placeholder="0" />`)}
          ${field('Harga pokok / pcs', `<input class="input" name="partCost" inputmode="numeric" placeholder="0" />`)}
        </div>
      </div>

      ${field('Alasan / referensi', `<input class="input" name="reason" value="${adjusting ? 'Penyesuaian stok' : ''}" placeholder="Saldo awal, koreksi hitung, atau barang konsinyasi" required />`, { full: true })}
      <div class="notice notice-warn u-56f43562">${icon('alert')}<div><strong>Gunakan dengan disiplin.</strong> Penerimaan langsung tidak membuat utang pemasok. Barang dari pemasok tetap harus lewat PO dan penerimaan PO.</div></div>
    `,
    onMount(form) {
      const fabric = form.querySelector('[data-fabric-block]');
      const part = form.querySelector('[data-part-block]');
      const syncKind = () => {
        const isFabric = form.kind.value === 'fabric';
        fabric.hidden = !isFabric;
        part.hidden = isFabric;
        form.fabricCost.value = form.sku.selectedOptions[0]?.dataset.price ?? '';
        form.partCost.value = form.part.selectedOptions[0]?.dataset.price ?? '';
      };
      form.kind.addEventListener('change', syncKind);
      form.sku.addEventListener('change', () => { form.fabricCost.value = form.sku.selectedOptions[0]?.dataset.price ?? ''; });
      form.part.addEventListener('change', () => { form.partCost.value = form.part.selectedOptions[0]?.dataset.price ?? ''; });
      syncKind();
    },
    onSubmit(form, close) {
      const kind = form.kind.value;
      const common = {
        warehouseId: form.warehouse.value,
        ref: form.ref.value,
        date: form.date.value,
        reason: form.reason.value,
        user: ctx.user,
      };
      let result;
      if (kind === 'fabric') {
        const lengthsMm = String(form.lengths.value).split(',').map((s) => s.trim()).filter(Boolean).map((s) => parseM(s));
        if (!lengthsMm.length) throw new Error('Isi minimal satu panjang roll.');
        result = ctx.store.update((db) => receiveAdhocStock(db, {
          ...common,
          kind: 'fabric',
          skuId: form.sku.value,
          lot: form.lot.value,
          lengthsMm,
          unitCost: Number(String(form.fabricCost.value).replace(/\D/g, '')) || 0,
        }));
      } else {
        result = ctx.store.update((db) => receiveAdhocStock(db, {
          ...common,
          kind: 'part',
          partId: form.part.value,
          qtyPcs: Number(form.qtyPcs.value),
          unitCost: Number(String(form.partCost.value).replace(/\D/g, '')) || 0,
        }));
      }
      close();
      const rolls = result.rolls?.length ?? 0;
      toast(rolls
        ? `${rolls} roll ${adjusting ? 'penyesuaian' : ''} dicatat melalui ${result.receipt.ref}.`.replace('  ', ' ')
        : `Stok part dicatat melalui ${result.receipt.ref}.`, { tone: 'success' });
      if (rolls === 1) window.location.hash = `#/stok/${result.rolls[0].id}`;
    },
  });
}

export function openPrintTags(ctx, roll = null) {
  const db = ctx.db;
  const collections = db.collections.filter((c) => (db.skus ?? []).some((s) => s.collectionId === c.id));
  const orderRolls = (list, sortBy = 'collection') => [...list].sort((a, b) => {
    if (roll) {
      if (a.id === roll.id) return -1;
      if (b.id === roll.id) return 1;
    }
    const skuA = byId(db.skus, a.skuId);
    const skuB = byId(db.skus, b.skuId);
    const collectionA = String(skuA?.collectionName ?? '');
    const collectionB = String(skuB?.collectionName ?? '');
    const motifA = String(skuA?.colourName || skuA?.colourCode || skuA?.code || '');
    const motifB = String(skuB?.colourName || skuB?.colourCode || skuB?.code || '');
    if (sortBy === 'roll') return a.id.localeCompare(b.id);
    if (sortBy === 'meters') return availableMm(b) - availableMm(a) || a.id.localeCompare(b.id);
    if (sortBy === 'motif') return motifA.localeCompare(motifB) || collectionA.localeCompare(collectionB) || a.id.localeCompare(b.id);
    if (sortBy === 'lot') return String(a.lot ?? '').localeCompare(String(b.lot ?? '')) || a.id.localeCompare(b.id);
    return collectionA.localeCompare(collectionB) || motifA.localeCompare(motifB) || a.id.localeCompare(b.id);
  });
  const allRolls = orderRolls(db.rolls ?? []);
  const motifsOf = (collectionIds) => {
    const ids = new Set(Array.isArray(collectionIds) ? collectionIds : (collectionIds ? [collectionIds] : []));
    return (db.skus ?? [])
      .filter((s) => !ids.size || ids.has(s.collectionId))
      .filter((s) => (db.rolls ?? []).some((r) => r.skuId === s.id))
      .sort((a, b) => String(a.colourName || a.colourCode || a.code).localeCompare(String(b.colourName || b.colourCode || b.code)));
  };
  const preselected = new Set(roll ? [roll.id] : []);
  const choices = allRolls.map((item) => {
    const sku = byId(db.skus, item.skuId);
    const status = rollStatus(item);
    const search = [
      item.id, item.barcode, item.lot, sku?.collectionName, sku?.motive, sku?.colourName, sku?.colourCode, sku?.code,
    ].map((value) => String(value ?? '').toLowerCase()).join(' ');
    return `<label class="roll-pick" data-search="${esc(search)}" data-roll="${esc(item.id)}" data-collection="${esc(sku?.collectionName ?? '')}" data-motif="${esc(sku?.colourName || sku?.colourCode || sku?.code || '')}" data-meters="${availableMm(item)}" data-lot="${esc(item.lot ?? '')}">
      <input type="checkbox" name="rollIds" value="${esc(item.id)}" ${preselected.has(item.id) ? 'checked' : ''} />
      <span class="roll-pick-main">
        <strong class="mono">${esc(item.id)}</strong>
        <span>${esc(sku?.collectionName ?? '—')} ${esc(sku?.colourName || sku?.colourCode || '')} · ${esc(sku?.code ?? '')}</span>
        <span class="xs muted">Lot ${esc(item.lot)} · ${esc(item.barcode || item.id)}</span>
      </span>
      <span class="roll-pick-meta"><strong>${fmt.m(availableMm(item))}</strong> tersedia<span>${esc(status.label)}</span></span>
    </label>`;
  }).join('');
  openModal({
    title: 'Cetak tag stok A4',
    description: 'Pilih satu atau beberapa roll, lalu cetak. Setiap lembar A4 memuat 8 tag (2 kolom × 4 baris).',
    submitLabel: 'Cetak A4',
    wide: true,
    body: `<div class="form-grid">
      ${field('Cakupan', `<select class="select" name="scope">
        <option value="selected">Per roll (pilih manual)</option>
        <option value="collection">Per katalog / koleksi</option>
        <option value="motif">Per motif / warna</option>
        <option value="available">Semua roll tersedia</option>
      </select>`)}
      ${field('Katalog (bisa banyak)', `<select class="select" name="collection" multiple size="6">${collections.map((c, index) => `<option value="${c.id}" ${index === 0 ? 'selected' : ''}>${esc(c.name)} · ${esc(c.motive || c.clothType)}</option>`).join('')}</select>`, { hint: 'Ctrl/Cmd + klik untuk memilih beberapa katalog.' })}
      ${field('Motif / warna (bisa banyak)', `<select class="select" name="motif" multiple size="6">${motifsOf(collections[0]?.id).map((s, index) => `<option value="${s.id}" ${index === 0 ? 'selected' : ''}>${esc(s.colourName || s.colourCode || s.code)} · ${esc(s.code)}</option>`).join('')}</select>`, { hint: 'Ctrl/Cmd + klik untuk memilih beberapa motif/warna.' })}
      ${field('Urutkan tag', `<select class="select" name="sortBy">
        <option value="collection">Katalog A–Z → motif → roll</option>
        <option value="motif">Motif/warna A–Z → katalog → roll</option>
        <option value="roll">Roll A–Z</option>
        <option value="meters">Meter tersedia terbanyak</option>
        <option value="lot">Lot A–Z</option>
      </select>`, { hint: 'Urutan tag di lembar A4 dan daftar pilihan.' })}
      ${field('Ulangi tiap tag', `<input class="input" type="number" name="copies" min="1" max="40" value="1" />`, { hint: 'Jumlah salinan per roll. A4 menampung 8 tag.' })}
      ${field('PIC cetak', `<input class="input" name="pic" value="${esc(ctx.user?.name ?? '')}" placeholder="Nama PIC" />`)}
      ${field('Tanggal cetak', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`)}
      ${field('Roll terjual/habis', `<label class="checkline"><input type="checkbox" name="includeSold" /> Sertakan roll yang sudah habis/terjual</label>`, { full: true })}
      <div class="span-2">
        <div class="field">
          <label for="tag-roll-search">Pilih roll</label>
          <div class="roll-picker-tools">
            <input class="input" id="tag-roll-search" name="rollSearch" type="search" placeholder="Cari roll, warna, lot, barcode…" />
            <button class="btn btn-sm" type="button" data-pick-visible>Pilih terlihat</button>
            <button class="btn btn-sm btn-ghost" type="button" data-pick-clear>Kosongkan</button>
          </div>
          <div class="roll-picker" data-roll-picker>${choices || '<p class="xs muted u-e2c960fb">Belum ada roll.</p>'}</div>
          <p class="xs muted" data-roll-summary></p>
        </div>
      </div>
    </div>`,
    onMount(form) {
      const picker = form.querySelector('[data-roll-picker]');
      const tools = form.querySelector('.roll-picker-tools');
      const summary = form.querySelector('[data-roll-summary]');
      const rows = Array.from(picker.querySelectorAll('.roll-pick'));
      const collectionField = form.collection.closest('.field');
      const motifField = form.motif.closest('.field');
      const soldField = form.includeSold.closest('.field');
      const selectedValues = (el) => Array.from(el.selectedOptions).map((option) => option.value);
      const checked = () => Array.from(picker.querySelectorAll('input[name="rollIds"]:checked'));
      const collectionRolls = () => {
        const collectionIds = new Set(selectedValues(form.collection));
        const skuIds = new Set((db.skus ?? []).filter((s) => collectionIds.has(s.collectionId)).map((s) => s.id));
        return (db.rolls ?? []).filter((item) => skuIds.has(item.skuId)
          && (form.includeSold.checked || availableMm(item) > 0));
      };
      const motifRolls = () => {
        const skuIds = new Set(selectedValues(form.motif));
        return (db.rolls ?? []).filter((item) => skuIds.has(item.skuId)
          && (form.includeSold.checked || availableMm(item) > 0));
      };
      const refreshMotifs = () => {
        const previous = new Set(selectedValues(form.motif));
        const motifs = motifsOf(selectedValues(form.collection));
        form.motif.innerHTML = motifs.map((s) => `<option value="${s.id}" ${previous.has(s.id) ? 'selected' : ''}>${esc(s.colourName || s.colourCode || s.code)} · ${esc(s.code)}</option>`).join('');
        if (!form.motif.selectedOptions.length && form.motif.options.length) form.motif.options[0].selected = true;
      };
      const sortPicker = () => {
        const sortBy = form.sortBy.value;
        const compare = (a, b) => {
          if (sortBy === 'roll') return a.dataset.roll.localeCompare(b.dataset.roll);
          if (sortBy === 'meters') return Number(b.dataset.meters) - Number(a.dataset.meters) || a.dataset.roll.localeCompare(b.dataset.roll);
          if (sortBy === 'motif') return a.dataset.motif.localeCompare(b.dataset.motif) || a.dataset.collection.localeCompare(b.dataset.collection) || a.dataset.roll.localeCompare(b.dataset.roll);
          if (sortBy === 'lot') return a.dataset.lot.localeCompare(b.dataset.lot) || a.dataset.roll.localeCompare(b.dataset.roll);
          return a.dataset.collection.localeCompare(b.dataset.collection) || a.dataset.motif.localeCompare(b.dataset.motif) || a.dataset.roll.localeCompare(b.dataset.roll);
        };
        rows.sort(compare).forEach((row) => picker.appendChild(row));
      };
      const refresh = () => {
        const scope = form.scope.value;
        const manual = scope === 'selected';
        picker.hidden = !manual;
        tools.hidden = !manual;
        collectionField.style.display = scope === 'collection' || scope === 'motif' ? '' : 'none';
        motifField.style.display = scope === 'motif' ? '' : 'none';
        soldField.style.display = manual ? 'none' : '';
        const copies = Math.max(1, Math.min(40, Number(form.copies.value) || 1));
        if (manual) {
          const count = checked().length;
          summary.textContent = count
            ? `${count} roll dipilih × ${copies} salinan = ${count * copies} tag · ${Math.ceil((count * copies) / 8)} halaman A4.`
            : 'Belum ada roll dipilih. Centang roll di daftar atau pakai “Pilih terlihat”.';
        } else {
          const count = scope === 'collection' ? collectionRolls().length
            : scope === 'motif' ? motifRolls().length
              : (db.rolls ?? []).filter((item) => availableMm(item) > 0).length;
          summary.textContent = `${count} roll akan dicetak × ${copies} salinan = ${count * copies} tag · ${Math.ceil((count * copies) / 8)} halaman A4.`;
        }
      };
      const filterRows = () => {
        const query = form.rollSearch.value.trim().toLowerCase();
        for (const row of rows) row.hidden = Boolean(query) && !row.dataset.search.includes(query);
      };
      form.scope.addEventListener('change', refresh);
      form.collection.addEventListener('change', () => { refreshMotifs(); refresh(); });
      form.motif.addEventListener('change', refresh);
      form.sortBy.addEventListener('change', sortPicker);
      form.copies.addEventListener('input', refresh);
      form.includeSold.addEventListener('change', refresh);
      form.rollSearch.addEventListener('input', filterRows);
      picker.addEventListener('change', refresh);
      form.querySelector('[data-pick-visible]').addEventListener('click', () => {
        for (const row of rows) {
          if (!row.hidden) row.querySelector('input').checked = true;
        }
        refresh();
      });
      form.querySelector('[data-pick-clear]').addEventListener('click', () => {
        for (const row of rows) row.querySelector('input').checked = false;
        refresh();
      });
      sortPicker();
      refreshMotifs();
      refresh();
    },
    onSubmit(form, close) {
      const scope = form.scope.value;
      let rolls = [];
      if (scope === 'selected') {
        const ids = Array.from(form.querySelectorAll('input[name="rollIds"]:checked')).map((input) => input.value);
        const byIdMap = new Map((db.rolls ?? []).map((item) => [item.id, item]));
        rolls = orderRolls(ids.map((id) => byIdMap.get(id)).filter(Boolean), form.sortBy.value);
      } else if (scope === 'collection') {
        const collectionIds = new Set(Array.from(form.collection.selectedOptions).map((option) => option.value));
        const skuIds = new Set((db.skus ?? []).filter((s) => collectionIds.has(s.collectionId)).map((s) => s.id));
        rolls = orderRolls((db.rolls ?? []).filter((item) => skuIds.has(item.skuId)
          && (form.includeSold.checked || availableMm(item) > 0)), form.sortBy.value);
      } else if (scope === 'motif') {
        const skuIds = new Set(Array.from(form.motif.selectedOptions).map((option) => option.value));
        rolls = orderRolls((db.rolls ?? []).filter((item) => skuIds.has(item.skuId)
          && (form.includeSold.checked || availableMm(item) > 0)), form.sortBy.value);
      } else {
        rolls = orderRolls((db.rolls ?? []).filter((item) => availableMm(item) > 0), form.sortBy.value);
      }
      if (!rolls.length) throw new Error('Pilih minimal satu roll untuk dicetak.');
      const copies = Math.max(1, Math.min(40, Number(form.copies.value) || 1));
      const sortLabel = form.sortBy.selectedOptions[0]?.textContent ?? '';
      printDocument(`Tag stok A4 · ${sortLabel}`, printStockTagsHtml(db, rolls, {
        copies,
        pic: String(form.pic?.value ?? '').trim(),
        date: form.date?.value || todayJakarta(),
      }), { plain: true });
      close();
      toast(`${rolls.length} roll × ${copies} salinan disiapkan · ${Math.ceil((rolls.length * copies) / 8)} halaman A4.`, { tone: 'success' });
    },
  });
}

async function openStockSync(ctx) {
  if (ctx.role !== 'manager') {
    toast('Sinkron stok hanya dapat dilakukan manajer.', { tone: 'error' });
    return;
  }
  let plan;
  try {
    const response = await fetch(stockPlanUrl(), { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    plan = await response.json();
  } catch (err) {
    toast(`Rencana stok tidak dapat dimuat: ${err.message}`, { tone: 'error' });
    return;
  }
  const summary = stockSyncSummary(ctx.db, plan);
  openModal({
    title: `Sinkron stok ${summary.date}`,
    description: 'Tinjau ringkasan sebelum mengganti stok tersedia. Stok lama diarsipkan, bukan dihapus.',
    submitLabel: 'Sinkronkan sekarang',
    wide: true,
    body: `<div class="stack-sm">
      <div class="notice notice-warn">${icon('alert')}<div><strong>Stok tersedia akan diganti.</strong> ${summary.currentRolls} roll lama akan diarsipkan (status void). Invoice, proyek, dan riwayat pergerakan tetap tersimpan.</div></div>
      <div class="grid grid-3 u-f4e719ae">
        ${statCard({ label: 'SKU', value: String(summary.skus), meta: `${summary.collections} koleksi` })}
        ${statCard({ label: 'Roll', value: Number(summary.rolls).toLocaleString('id-ID'), meta: `${Number(summary.metres).toLocaleString('id-ID')} m`, tone: 'accent' })}
        ${statCard({ label: 'Buku sample', value: String(summary.samples), meta: `${Number(summary.sampleMetres).toLocaleString('id-ID')} m sample` })}
      </div>
      <div class="meta">
        <div><span>Sumber</span><strong>${esc(summary.source)}</strong></div>
        <div><span>Gudang</span><strong>${esc(summary.warehouse)}</strong></div>
        <div><span>Lot / penerimaan</span><strong class="mono">STOK-13NOV2026</strong></div>
        <div><span>Harga</span><strong>Rp 0 (isi setelah sinkron)</strong></div>
        <div><span>Dikecualikan</span><strong>BIAYA, FOLDER</strong></div>
        <div><span>PROFLEX BEIGE</span><strong>200 m sesuai rincian roll</strong></div>
      </div>
      <label class="checkline"><input type="checkbox" name="confirm" required /> Saya sudah memeriksa ringkasan dan ingin mengganti stok tersedia dengan data 13 Nov 2026.</label>
    </div>`,
    onSubmit(form, close) {
      if (!form.confirm.checked) throw new Error('Centang konfirmasi sebelum sinkron.');
      const result = ctx.store.update((db) => syncImportedStock(db, {
        plan,
        warehouseId: plan.warehouseId,
        user: ctx.user,
      }));
      close();
      toast(`Sinkron selesai: ${result.rolls.toLocaleString('id-ID')} roll · ${result.metres.toLocaleString('id-ID')} m · ${result.samples} sample.`, { tone: 'success' });
    },
  });
}

async function openStockImport(ctx) {
  if (ctx.role !== 'manager') {
    toast('Impor stok hanya dapat dilakukan manajer.', { tone: 'error' });
    return;
  }
  let rows = null;
  let plan = null;
  openModal({
    title: 'Impor stok dari Excel',
    description: 'Upload stok lama/baru, pilih tanggal stok, baca file, lalu sinkronkan. Unduh backup dulu jika perlu.',
    submitLabel: 'Sinkronkan',
    wide: true,
    body: `<div class="form-grid">
      ${field('Tanggal stok', `<input class="input" type="date" name="date" value="${todayJakarta()}" />`, { hint: 'Tanggal data stok pada file Excel.' })}
      ${field('File Excel', `<input class="input" type="file" name="file" accept=".xlsx,.xls" />`, { hint: 'Format kolom: NAMA WARNA + STOK_PER_ROLL. Maksimal 10 MB.' })}
      <div class="span-2 row u-557d84c0">
        <button class="btn btn-sm" type="button" data-read-excel>${icon('upload')} Baca Excel</button>
        <button class="btn btn-sm btn-ghost" type="button" data-download-backup>${icon('download')} Unduh backup database</button>
      </div>
      <div class="span-2" data-import-status></div>
      <div class="span-2" data-import-summary></div>
      <label class="checkline span-2"><input type="checkbox" name="confirm" /> Saya sudah memeriksa pratinjau dan ingin mengganti stok tersedia.</label>
    </div>`,
    onMount(form) {
      const status = form.querySelector('[data-import-status]');
      const summary = form.querySelector('[data-import-summary]');
      const show = (html, tone = 'info') => {
        status.className = `notice notice-${tone}`;
        status.innerHTML = `${icon(tone === 'warn' ? 'alert' : tone === 'teal' ? 'checkCircle' : 'upload')}<div>${html}</div>`;
      };
      const draw = () => {
        if (!plan) {
          summary.innerHTML = '';
          return;
        }
        const s = stockSyncSummary(ctx.db, plan);
        summary.innerHTML = `<div class="grid grid-3 u-f5554e45">
          ${statCard({ label: 'SKU', value: String(s.skus), meta: `${s.collections} koleksi` })}
          ${statCard({ label: 'Roll', value: Number(s.rolls).toLocaleString('id-ID'), meta: `${Number(s.metres).toLocaleString('id-ID')} m`, tone: 'accent' })}
          ${statCard({ label: 'Sample', value: String(s.samples), meta: `${Number(s.sampleMetres).toLocaleString('id-ID')} m` })}
        </div>
        <div class="xs muted">Sumber: ${esc(plan.source)} · tanggal ${esc(plan.date)} · ${s.currentRolls} roll lama akan diarsipkan.</div>`;
      };
      const build = () => {
        if (!rows) return;
        try {
          plan = buildStockPlanFromRows(rows, {
            date: form.date.value,
            source: form.file.files?.[0]?.name ?? 'Upload Excel',
          });
          draw();
          show(`File terbaca. Siap disinkronkan sebagai stok ${esc(plan.date)}.`, 'teal');
        } catch (err) {
          plan = null;
          draw();
          show(`File belum dapat dibaca: ${esc(err.message)}`, 'warn');
        }
      };
      const read = async () => {
        const file = form.file.files?.[0];
        if (!file) {
          show('Pilih file Excel terlebih dahulu.', 'warn');
          return;
        }
        const months = { JANUARI: 1, FEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6, JULI: 7, AGUSTUS: 8, SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, DESEMBER: 12 };
        const dateMatch = file.name.toUpperCase().match(/(\d{1,2})\s+(JANUARI|FEBRUARI|MARET|APRIL|MEI|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|DESEMBER)\s+(\d{4})/);
        if (dateMatch) {
          const day = String(dateMatch[1]).padStart(2, '0');
          const month = String(months[dateMatch[2]]).padStart(2, '0');
          form.date.value = `${dateMatch[3]}-${month}-${day}`;
        }
        show('Membaca file Excel…', 'info');
        try {
          rows = await readExcelRows(file);
          build();
        } catch (err) {
          rows = null;
          plan = null;
          draw();
          show(`Gagal membaca Excel: ${esc(err.message)}`, 'warn');
        }
      };
      form.file.addEventListener('change', read);
      form.date.addEventListener('change', () => { if (rows) build(); });
      form.querySelector('[data-read-excel]').addEventListener('click', read);
      form.querySelector('[data-download-backup]').addEventListener('click', () => {
        const backup = exportBackup(ctx.db);
        downloadFile(`lavishome-backup-${backup.dataset}-${todayJakarta()}.json`, JSON.stringify(backup, null, 2));
        toast('Backup database diunduh.', { tone: 'success' });
      });
      show('Pilih file Excel, lalu klik “Baca Excel” untuk melihat pratinjau.', 'info');
    },
    onSubmit(form, close) {
      if (!plan) throw new Error('Baca file Excel dan periksa pratinjau terlebih dahulu.');
      if (!form.confirm.checked) throw new Error('Centang konfirmasi sebelum sinkron.');
      const result = ctx.store.update((db) => syncImportedStock(db, {
        plan,
        warehouseId: plan.warehouseId,
        user: ctx.user,
      }));
      close();
      toast(`Sinkron ${result.date} selesai: ${result.rolls.toLocaleString('id-ID')} roll · ${result.metres.toLocaleString('id-ID')} m.`, { tone: 'success' });
    },
  });
}

export function openStockShare(ctx, { customerId = null } = {}) {
  const { db } = ctx;
  const customers = (db.customers ?? []).filter((c) => c.stage !== 'dormant' && c.status !== 'inactive');
  if (!customers.length) {
    toast('Belum ada pelanggan dengan nomor WhatsApp.', { tone: 'error' });
    return;
  }
  const warehouseId = ctx.ui.warehouseId && ctx.ui.warehouseId !== 'all' ? ctx.ui.warehouseId : null;
  const lines = stockOfferLines(db, { warehouseId });
  const totalFor = (name) => lines.filter((line) => line.collectionName === name).reduce((sum, line) => sum + line.availableMm, 0);
  const collectionNames = [...new Set(lines.map((line) => line.collectionName))]
    .sort((a, b) => totalFor(b) - totalFor(a) || a.localeCompare(b));
  if (!collectionNames.length) {
    toast('Belum ada stok tersedia untuk dibagikan.', { tone: 'error' });
    return;
  }
  const initialCollection = collectionNames[0];
  const selectedValues = (select) => Array.from(select?.selectedOptions ?? []).map((option) => option.value).filter(Boolean);
  const motifsFor = (names) => lines
    .filter((line) => !names.length || names.includes(line.collectionName))
    .sort((a, b) => a.collectionName.localeCompare(b.collectionName) || b.availableMm - a.availableMm || a.colourName.localeCompare(b.colourName));
  const buildMessage = (customer, collectionNamesSelected, motifIds = []) => {
    const visible = lines.filter((line) => (
      (!collectionNamesSelected.length || collectionNamesSelected.includes(line.collectionName))
      && (!motifIds.length || motifIds.includes(line.skuId))
    ));
    const scope = motifIds.length
      ? `${motifIds.length} motif${collectionNamesSelected.length ? ` · ${collectionNamesSelected.join(', ')}` : ''}`
      : collectionNamesSelected.length
        ? `${collectionNamesSelected.join(', ')} · semua motif`
        : 'semua koleksi';
    if (!visible.length) return `Halo ${customer?.name ?? 'Bapak/Ibu'}, stok ${scope} sedang tidak tersedia. Kami akan menghubungi kembali setelah restock.`;
    return [
      `Halo ${customer?.name ?? 'Bapak/Ibu'}, berikut stok ${scope} yang tersedia${warehouseId ? ` di ${warehouseOf(db, warehouseId)?.name ?? warehouseId}` : ''}:`,
      '',
      ...visible.map((line) => `• ${line.collectionName} (${line.clothType}) — ${line.colourName} ${line.widthCm} cm: ${(line.availableMm / MM_PER_M).toLocaleString('id-ID')} m (${line.rolls.length} roll) · ${fmt.money(line.sellPrice)}/m`),
      '',
      'Harga dapat berubah; balas WA ini untuk sample, penawaran, atau cek warna fisik. — Lavishome',
    ].join('\n');
  };
  const initial = customers.find((c) => c.id === customerId) ?? customers[0];
  const users = customers.map((c) => `<option value="${c.id}" data-wa="${esc(c.whatsapp || c.phone || '')}" ${c.id === initial.id ? 'selected' : ''}>${esc(c.name)}${c.company ? ` - ${esc(c.company)}` : ''} · WA ${esc(c.whatsapp || c.phone || '—')}</option>`).join('');
  const collectionOptions = collectionNames.map((name) => `<option value="${esc(name)}" ${name === initialCollection ? 'selected' : ''}>${esc(name)}</option>`).join('');
  const openModalBody = `<div class="form-grid">
      ${field('Pelanggan', `<select class="select" name="customer">${users}</select>`, { full: true })}
      ${field('Koleksi', `<select class="select" name="collection" multiple size="6">${collectionOptions}</select>`, { hint: 'Bisa pilih beberapa koleksi (Ctrl/Cmd + klik).' })}
      ${field('Motif / warna', `<select class="select" name="motif" multiple size="8"></select>`, { hint: 'Bisa pilih beberapa motif. Kosongkan untuk semua motif dari koleksi terpilih.' })}
      <div class="span-2" data-stock-summary></div>
      ${field('Pesan stok', `<textarea class="textarea" name="message" rows="11"></textarea>`, { full: true, hint: 'Bisa diedit sebelum dikirim.' })}
      <div class="span-2 row u-d2c171b1">
        <button class="btn" type="button" data-copy-wa>Salin pesan</button>
        <a class="btn btn-primary" data-open-wa href="#" target="_blank" rel="noopener">Buka WhatsApp</a>
      </div>
    </div>`;
  openModal({
    title: 'Info stok via WhatsApp',
    description: 'Pilih koleksi → motif → lihat jumlah roll tersedia, lalu salin atau buka WhatsApp.',
    submitLabel: 'Selesai',
    wide: true,
    body: openModalBody,
    onMount(form) {
      const customer = () => customers.find((c) => c.id === form.customer.value) ?? initial;
      const phone = (c) => String(c.whatsapp || c.phone || '').replace(/\D/g, '').replace(/^0/, '62');
      const summaryBox = form.querySelector('[data-stock-summary]');
      const motifOptions = (names, selected = []) => motifsFor(names).map((line) => `<option value="${esc(line.skuId)}" ${selected.includes(line.skuId) ? 'selected' : ''}>${esc(line.collectionName)} · ${esc(line.colourName || '—')} · ${esc(line.widthCm)} cm · ${(line.availableMm / MM_PER_M).toLocaleString('id-ID')} m</option>`).join('');
      const currentCollections = () => selectedValues(form.collection);
      const currentMotifs = () => selectedValues(form.motif);
      const updateSummary = () => {
        const names = currentCollections();
        const motifIds = currentMotifs();
        const visible = lines.filter((line) => (
          (!names.length || names.includes(line.collectionName))
          && (!motifIds.length || motifIds.includes(line.skuId))
        ));
        const metres = visible.reduce((a, line) => a + line.availableMm, 0);
        const rolls = visible.reduce((a, line) => a + line.rolls.length, 0);
        const label = motifIds.length
          ? `${names.length ? `${names.join(', ')} · ` : ''}${motifIds.length} motif dipilih`
          : names.length ? `${names.join(', ')} · semua motif` : 'Semua koleksi';
        summaryBox.innerHTML = `<div class="notice notice-teal">${icon('box')}<div><strong>${esc(label)}</strong> — ${rolls} roll · ${(metres / MM_PER_M).toLocaleString('id-ID')} m tersedia.</div></div>`;
      };
      const update = () => {
        const c = customer();
        form.message.value = buildMessage(c, currentCollections(), currentMotifs());
        form.querySelector('[data-open-wa]').href = phone(c)
          ? `https://wa.me/${phone(c)}?text=${encodeURIComponent(form.message.value)}`
          : '#';
        updateSummary();
      };
      const syncMotifs = () => {
        const previous = currentMotifs();
        form.motif.innerHTML = motifOptions(currentCollections(), previous);
        const available = new Set([...form.motif.options].map((option) => option.value));
        for (const option of form.motif.options) option.selected = previous.includes(option.value) && available.has(option.value);
        update();
      };
      form.motif.innerHTML = motifOptions(currentCollections());
      form.customer.addEventListener('change', update);
      form.collection.addEventListener('change', syncMotifs);
      form.motif.addEventListener('change', update);
      form.message.addEventListener('input', () => {
        const p = phone(customer());
        form.querySelector('[data-open-wa]').href = p ? `https://wa.me/${p}?text=${encodeURIComponent(form.message.value)}` : '#';
      });
      form.querySelector('[data-copy-wa]').addEventListener('click', async () => {
        const text = form.message.value;
        try {
          await navigator.clipboard.writeText(text);
          toast('Pesan stok disalin. Tempel di WhatsApp.', { tone: 'success' });
        } catch {
          form.message.select();
          document.execCommand('copy');
          toast('Pesan stok disalin.', { tone: 'success' });
        }
      });
      form.querySelector('[data-open-wa]').addEventListener('click', (e) => {
        if (!phone(customer())) {
          e.preventDefault();
          toast('Pelanggan belum punya nomor WhatsApp.', { tone: 'error' });
        }
      });
      update();
    },
    onSubmit(form, close) { close(); },
  });
}
