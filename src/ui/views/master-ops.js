/** Master operational views & dialogs: drivers, transports, fleet, categories, warehouses. */
import { esc, icon, fmt, badge, toast, openModal, field } from '../dom.js';
import { byId, uid } from '../../domain/core.js';
import {
  activeWarehouses, driversForFleetAsset, FLEET_TYPES, fleetAssetsForDriver, saveDriver, saveFleetAsset,
  saveTransport, saveWarehouse, TRANSPORT_TYPES,
} from '../../domain/master.js';

export function renderDrivers(ctx) {
  const { db, role } = ctx;
  const drivers = db.drivers ?? [];
  const transports = db.transportCompanies ?? [];
  const fleet = db.fleetAssets ?? [];
  return `<div class="row-between u-da12f285">
      <div><h2>Driver & armada</h2><p class="xs muted">Driver dan kendaraan tidak terikat satu-satu: satu driver bisa memakai beberapa kendaraan, dan satu kendaraan bisa dipakai beberapa driver. Pihak ketiga dipilih sebagai kurir di surat jalan, bukan sebagai aset.</p></div>
      ${role === 'manager' ? `<div class="row"><button class="btn btn-primary" type="button" data-act="new-driver">${icon('plus')} Driver</button><button class="btn" type="button" data-act="new-transport">${icon('plus')} Transport</button><button class="btn" type="button" data-act="new-fleet">${icon('plus')} Kendaraan</button></div>` : ''}
    </div>
    <section class="card u-87c136df">
      <div class="card-head"><div><h2>Driver internal</h2><p>Master nama, telepon, dan kendaraan perusahaan. Driver tidak punya akun login; pilih di surat jalan.</p></div><span class="badge no-dot">${drivers.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Driver</th><th>PT</th><th>Telepon</th><th>Kendaraan perusahaan</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${drivers.map((d) => {
          const company = byId(db.companies, d.companyId ?? 'co-jkt');
          const assigned = fleetAssetsForDriver(db, d.id);
          return `<tr>
            <td><strong>${esc(d.name)}</strong><div class="xs muted">${esc(d.id)}</div></td>
            <td class="small">${esc(company?.name ?? 'PT Lavishome Jakarta')}</td>
            <td>${esc(d.phone || '—')}</td>
            <td>${assigned.length ? assigned.map((a) => `<div class="small"><strong>${esc(a.name)}</strong> <span class="xs muted mono">${esc(a.code)}</span></div>`).join('') : badge('Belum ditugaskan', 'danger')}</td>
            <td>${d.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-driver="${d.id}">Edit</button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="muted">Belum ada driver.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Transport & kurir</h2><p>Lavishome Fleet internal dan opsi pihak ketiga: Lalamove, GoSend, kargo Bali, J&T, JNE.</p></div><span class="badge no-dot">${transports.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Transport</th><th>Jenis</th><th>Kontak</th><th>Telepon</th><th>Alamat</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${transports.map((t) => `<tr>
          <td><strong>${esc(t.name)}</strong><div class="xs muted mono">${esc(t.code)} · ${esc(t.id)}</div></td>
          <td>${badge(TRANSPORT_TYPES[t.type]?.label ?? t.type, t.type === 'internal' ? 'teal' : 'copper')}</td>
          <td>${esc(t.contact || '—')}</td>
          <td>${esc(t.phone || '—')}</td>
          <td class="small muted">${esc(t.address || '—')}</td>
          <td>${t.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
          <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-transport="${t.id}">Edit</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada transport.</td></tr>'}</tbody>
      </table></div>
      <div class="card-pad"><p class="xs muted">Pihak ketiga hanya menjadi opsi kurir pada surat jalan dan tidak dihitung sebagai aset armada internal.</p></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Armada internal</h2><p>Motor, mobil, dan truk milik Lavishome Fleet beserta driver yang ditugaskan dan masa pajak.</p></div><span class="badge no-dot">${fleet.length}</span></div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Kendaraan</th><th>Driver ditugaskan</th><th class="num">Kapasitas</th><th>Pajak</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${fleet.map((a) => {
          const linked = driversForFleetAsset(db, a);
          return `<tr>
            <td><strong>${esc(a.name)}</strong><div class="xs muted mono">${esc(a.code)} · ${esc(a.id)}</div></td>
            <td class="small">${linked.length ? linked.map((d) => `<div><strong>${esc(d.name)}</strong>${a.driverId === d.id ? ' <span class="xs muted">default</span>' : ''}</div>`).join('') : badge('Belum ada driver', 'danger')}</td>
            <td class="num">${a.capacityKg ? `${a.capacityKg} kg` : '—'}</td>
            <td class="small">${esc(a.taxExpiry || '—')}</td>
            <td>${a.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-fleet="${a.id}">Edit</button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="muted">Belum ada kendaraan internal.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

export function renderCategories(ctx) {
  const { db, role } = ctx;
  return `<div class="grid grid-2">
    <section class="card">
      <div class="card-head"><div><h2>Kategori</h2><p>Nama dapat diubah; ID tetap.</p></div>${role === 'manager' ? `<button class="btn btn-sm" data-act="new-category">${icon('plus')} Tambah Kategori</button>` : ''}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>ID</th><th>Nama</th><th class="num">Produk</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${db.categories.map((c) => {
          const count = db.skus.filter((s) => db.collections.find((x) => x.id === s.collectionId)?.categoryId === c.id).length
            + db.parts.filter((p) => p.categoryId === c.id).length;
          return `<tr><td class="mono">${esc(c.id)}</td><td>${esc(c.name)}</td><td class="num">${count}</td>
            <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-rename-category="${c.id}">Ubah</button>` : ''}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>Koleksi</h2><p>Tipe kain ditentukan sebelum warna. Default roll 60 m × 300 cm; nama dan ID tetap.</p></div>${role === 'manager' ? `<button class="btn btn-sm" data-act="new-collection">${icon('plus')} Tambah Koleksi</button>` : ''}</div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Koleksi</th><th>Tipe kain</th><th>Kategori</th><th class="num">Warna</th><th>Default roll</th><th>Buku sample</th><th class="num">Stok buku sample</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${db.collections.map((c) => {
          const stock = (db.sampleStocks ?? []).find((s) => s.collectionId === c.id);
          return `<tr>
          <td><strong>${esc(c.name)}</strong> ${c.archived ? badge('Arsip', 'muted') : ''}<div class="xs muted">Motif ${esc(c.motive || '—')} · dasar ${fmt.money(c.motivePrice || 0)}</div><div class="xs muted">${esc(c.description)}</div></td>
          <td>${badge(c.clothType || '—', 'teal')}</td>
          <td>${esc(byId(db.categories, c.categoryId)?.name ?? '—')}</td>
          <td class="num">${db.skus.filter((s) => s.collectionId === c.id).length}</td>
          <td class="small">${esc(c.defaultRollLengthM ?? 60)} m × ${esc(c.defaultWidthCm ?? 300)} cm</td>
          <td class="small">${fmt.money(stock?.samplePrice ?? c.samplePrice ?? 0)}<div class="xs muted">deposit ${fmt.money(stock?.sampleDeposit ?? c.sampleDeposit ?? 0)}</div></td>
          <td class="num">${stock?.qty ?? 0}</td>
          <td class="right">${role === 'manager' ? `<button class="btn btn-sm" data-edit-collection="${c.id}">Ubah</button>` : ''}</td>
        </tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
  </div>`;
}

export function renderWarehouses(ctx) {
  const { db, role } = ctx;
  if (role !== 'manager') {
    return `<div class="notice notice-info">${icon('alert')}<div>Hanya manajer yang dapat menambah atau mengubah gudang.</div></div>
      <div class="grid grid-3 u-56f43562">${db.warehouses.map((w) => warehouseCard(ctx, w, false)).join('')}</div>`;
  }
  return `<div class="row-between u-da12f285">
      <div><h2>Gudang & lokasi</h2><p class="xs muted">Gudang nonaktif tetap menyimpan riwayat, tetapi tidak muncul di pemilih operasional.</p></div>
      <button class="btn btn-primary" type="button" data-act="new-warehouse">${icon('plus')} Tambah gudang</button>
    </div>
    <div class="grid grid-3">${db.warehouses.map((w) => warehouseCard(ctx, w, true)).join('')}</div>`;
}

function warehouseCard(ctx, w, editable) {
  const { db } = ctx;
  const active = w.active !== false;
  return `<section class="card card-pad${active ? '' : ' inactive-section'}">
    <div class="row-between">
      <h2>${esc(w.name)}</h2>
      ${active ? badge(w.code, 'teal') : badge('Nonaktif', 'muted')}
    </div>
    <p class="small muted u-fe7b4979">${esc(w.address || 'Alamat belum diisi')}</p>
    <hr class="divider" />
    <div class="stack-sm">
      <div class="row-between"><span class="small muted">Kode gudang</span><span class="small mono">${esc(w.code)}</span></div>
      <div class="row-between"><span class="small muted">Prefiks rak</span><span class="small mono">${esc(w.binPrefix)}</span></div>
      <div class="row-between"><span class="small muted">Telepon</span><span class="small">${esc(w.phone || '—')}</span></div>
      <div class="row-between"><span class="small muted">Roll fisik</span><span class="small">${db.rolls.filter((r) => r.warehouseId === w.id && !r.transit && ['available', 'quarantine'].includes(r.status)).length}</span></div>
    </div>
    <p class="xs muted u-d2c171b1">Format lokasi: ${esc(w.binPrefix)}-01-02 (gudang → zona → rak → posisi).</p>
    ${editable ? `<div class="row u-d2c171b1"><button class="btn btn-sm" type="button" data-edit-warehouse="${w.id}">${icon('settings')} Edit</button></div>` : ''}
  </section>`;
}

export function openDriver(ctx, driver = null) {
  const editing = Boolean(driver);
  const linked = fleetAssetsForDriver(ctx.db, driver?.id);
  const linkedIds = new Set(linked.map((a) => a.id));
  const fleet = (ctx.db.fleetAssets ?? []).filter((a) => a.active !== false && (a.ownership ?? 'internal') === 'internal');
  openModal({
    title: editing ? `Edit driver ${driver.name}` : 'Driver baru',
    description: 'Pilih satu atau beberapa kendaraan internal. Driver boleh memakai kendaraan lain dan kendaraan boleh dipakai driver lain.',
    submitLabel: editing ? 'Simpan driver' : 'Buat driver',
    body: `<div class="form-grid">
      ${field('Nama driver', `<input class="input" name="name" value="${esc(driver?.name ?? '')}" required />`)}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(driver?.phone ?? '')}" />`)}
      ${field('Kendaraan yang dapat dipakai', `<select class="select" name="fleetAssets" multiple size="6">${fleet.map((a) => `<option value="${a.id}" ${linkedIds.has(a.id) ? 'selected' : ''}>${esc(a.name)} · ${esc(a.code)}</option>`).join('')}</select>`, { full: true, hint: 'Ctrl/Cmd + klik untuk memilih lebih dari satu. Kendaraan pertama menjadi default surat jalan, tetapi semua pilihan tetap bisa dipakai.' })}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${driver.active !== false ? 'checked' : ''} /> Driver aktif dan dapat dipilih</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(driver?.notes ?? '')}" placeholder="Area, kapasitas, atau catatan" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveDriver(db, {
        id: driver?.id ?? null,
        companyId: ctx.companyId,
        name: form.name.value,
        phone: form.phone.value,
        fleetAssetIds: Array.from(form.fleetAssets.selectedOptions).map((option) => option.value),
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Driver diperbarui.' : 'Driver dibuat.', { tone: 'success' });
    },
  });
}

export function openTransport(ctx, transport = null) {
  const editing = Boolean(transport);
  openModal({
    title: editing ? `Edit ${transport.name}` : 'Transport baru',
    description: 'Transport internal atau pihak ketiga. Data ini dipakai pada driver dan surat jalan.',
    submitLabel: editing ? 'Simpan transport' : 'Buat transport',
    body: `<div class="form-grid">
      ${field('Kode', `<input class="input" name="code" value="${esc(transport?.code ?? '')}" placeholder="bali-kargo" required />`)}
      ${field('Nama', `<input class="input" name="name" value="${esc(transport?.name ?? '')}" required />`)}
      ${field('Jenis', `<select class="select" name="type">${Object.entries(TRANSPORT_TYPES).map(([k, v]) => `<option value="${k}" ${transport?.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Kontak', `<input class="input" name="contact" value="${esc(transport?.contact ?? '')}" />`)}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(transport?.phone ?? '')}" />`)}
      ${field('Alamat', `<input class="input" name="address" value="${esc(transport?.address ?? '')}" />`)}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${transport.active !== false ? 'checked' : ''} /> Transport aktif</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(transport?.notes ?? '')}" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveTransport(db, {
        id: transport?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        type: form.type.value,
        contact: form.contact.value,
        phone: form.phone.value,
        address: form.address.value,
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Transport diperbarui.' : 'Transport dibuat.', { tone: 'success' });
    },
  });
}

export function openFleet(ctx, asset = null) {
  const editing = Boolean(asset);
  const drivers = (ctx.db.drivers ?? []).filter((d) => d.active !== false);
  const linked = driversForFleetAsset(ctx.db, asset);
  const linkedIds = new Set(linked.map((d) => d.id));
  openModal({
    title: editing ? `Edit ${asset.name}` : 'Kendaraan internal baru',
    description: 'Motor/mobil/truk Lavishome Fleet, driver yang dapat memakainya, kapasitas dan masa pajak.',
    submitLabel: editing ? 'Simpan kendaraan' : 'Buat kendaraan',
    body: `<div class="form-grid">
      ${field('Kode / plat', `<input class="input" name="code" value="${esc(asset?.code ?? '')}" placeholder="B 1234 CD" required />`)}
      ${field('Nama kendaraan', `<input class="input" name="name" value="${esc(asset?.name ?? '')}" placeholder="Honda Vario" required />`)}
      ${field('Jenis', `<select class="select" name="type">${Object.entries(FLEET_TYPES).map(([k, v]) => `<option value="${k}" ${asset?.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
      ${field('Driver yang dapat memakai', `<select class="select" name="drivers" multiple size="5">${drivers.map((d) => `<option value="${d.id}" ${linkedIds.has(d.id) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`, { full: true, hint: 'Ctrl/Cmd + klik untuk memilih beberapa driver. Tidak ada penguncian satu driver per kendaraan.' })}
      ${field('Kapasitas (kg)', `<input class="input" type="number" name="capacityKg" min="0" value="${asset?.capacityKg ?? 0}" />`)}
      ${field('Masa pajak', `<input class="input" type="date" name="taxExpiry" value="${esc(asset?.taxExpiry ?? '')}" />`)}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${asset.active !== false ? 'checked' : ''} /> Kendaraan aktif</label>` : ''}
      ${field('Catatan', `<input class="input" name="notes" value="${esc(asset?.notes ?? '')}" />`, { full: true })}
    </div>`,
    onSubmit(form, close) {
      ctx.store.update((db) => saveFleetAsset(db, {
        id: asset?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        type: form.type.value,
        driverIds: Array.from(form.drivers.selectedOptions).map((option) => option.value),
        capacityKg: Number(form.capacityKg.value || 0),
        taxExpiry: form.taxExpiry.value,
        active: editing ? form.active.checked : true,
        notes: form.notes.value,
        user: ctx.user,
      }));
      close();
      toast(editing ? 'Kendaraan internal diperbarui.' : 'Kendaraan internal dibuat.', { tone: 'success' });
    },
  });
}

export function openCategory(ctx) {
  openModal({
    title: 'Kategori baru',
    submitLabel: 'Buat',
    body: field('Nama kategori', `<input class="input" name="name" required />`),
    onSubmit(form, close) {
      ctx.store.update((db) => {
        db.categories.push({ id: uid('cat'), name: form.name.value.trim() });
      });
      close();
      toast('Kategori dibuat.', { tone: 'success' });
    },
  });
}

export function openRenameCategory(ctx, category) {
  openModal({
    title: 'Ubah nama kategori',
    description: `ID ${category.id} tetap.`,
    submitLabel: 'Simpan',
    body: field('Nama', `<input class="input" name="name" value="${esc(category.name)}" required />`),
    onSubmit(form, close) {
      ctx.store.update((db) => {
        const c = db.categories.find((x) => x.id === category.id);
        c.name = form.name.value.trim();
      });
      close();
      toast('Nama kategori diperbarui; referensi tidak berubah.', { tone: 'success' });
    },
  });
}

export function openWarehouse(ctx, warehouse = null) {
  const editing = Boolean(warehouse);
  openModal({
    title: editing ? `Edit ${warehouse.name}` : 'Gudang baru',
    description: 'Kode tampilan boleh berubah; ID internal dan riwayat tetap. Nonaktifkan hanya jika stok sudah kosong.',
    sub: undefined,
    submitLabel: editing ? 'Simpan gudang' : 'Buat gudang',
    body: `<div class="form-grid">
      ${field('Kode gudang', `<input class="input" name="code" maxlength="6" value="${esc(warehouse?.code ?? '')}" placeholder="JKT" required />`, { hint: '2–6 huruf/angka, unik.' })}
      ${field('Nama gudang', `<input class="input" name="name" value="${esc(warehouse?.name ?? '')}" placeholder="Gudang Pusat Jakarta" required />`)}
      ${field('Prefiks rak', `<input class="input" name="binPrefix" maxlength="3" value="${esc(warehouse?.binPrefix ?? '')}" placeholder="A" required />`, { hint: 'Dipakai label lokasi, mis. A-01-02.' })}
      ${field('Telepon', `<input class="input" name="phone" value="${esc(warehouse?.phone ?? '')}" />`)}
      ${field('Alamat', `<input class="input" name="address" value="${esc(warehouse?.address ?? '')}" />`, { full: true })}
      ${editing ? `<label class="checkline span-2"><input type="checkbox" name="active" ${warehouse.active !== false ? 'checked' : ''} /> Gudang aktif dan dapat dipilih untuk transaksi</label>` : ''}
    </div>`,
    onSubmit(form, close) {
      const saved = ctx.store.update((db) => saveWarehouse(db, {
        id: warehouse?.id ?? null,
        code: form.code.value,
        name: form.name.value,
        binPrefix: form.binPrefix.value,
        phone: form.phone.value,
        address: form.address.value,
        active: editing ? form.active.checked : true,
        user: ctx.user,
      }));
      close();
      if (ctx.ui.warehouseId === saved.id && saved.active === false) {
        const next = activeWarehouses(ctx.store.db).find((w) => w.id !== saved.id);
        if (next) ctx.store.setUi({ warehouseId: next.id });
      }
      toast(editing ? 'Gudang diperbarui.' : 'Gudang baru dibuat.', { tone: 'success' });
    },
  });
}

export function renderOperational(ctx) {
  return `<div class="stack" data-operational-master>
    ${renderDrivers(ctx)}
    ${renderWarehouses(ctx)}
  </div>`;
}

export function mountOperational(ctx) {
  document.querySelector('[data-act="new-driver"]')?.addEventListener('click', () => openDriver(ctx));
  document.querySelector('[data-act="new-transport"]')?.addEventListener('click', () => openTransport(ctx));
  document.querySelector('[data-act="new-fleet"]')?.addEventListener('click', () => openFleet(ctx));
  document.querySelectorAll('[data-edit-driver]').forEach((btn) => btn.addEventListener('click', () => {
    const driver = (ctx.db.drivers ?? []).find((d) => d.id === btn.dataset.editDriver);
    if (driver) openDriver(ctx, driver);
  }));
  document.querySelectorAll('[data-edit-transport]').forEach((btn) => btn.addEventListener('click', () => {
    const transport = (ctx.db.transportCompanies ?? []).find((t) => t.id === btn.dataset.editTransport);
    if (transport) openTransport(ctx, transport);
  }));
  document.querySelectorAll('[data-edit-fleet]').forEach((btn) => btn.addEventListener('click', () => {
    const asset = (ctx.db.fleetAssets ?? []).find((a) => a.id === btn.dataset.editFleet);
    if (asset) openFleet(ctx, asset);
  }));
  document.querySelector('[data-act="new-warehouse"]')?.addEventListener('click', () => openWarehouse(ctx));
  document.querySelectorAll('[data-edit-warehouse]').forEach((btn) => btn.addEventListener('click', () => {
    const wh = ctx.db.warehouses.find((w) => w.id === btn.dataset.editWarehouse);
    if (wh) openWarehouse(ctx, wh);
  }));
}
