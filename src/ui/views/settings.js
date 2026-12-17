/** Pengaturan: akun, pengguna & peran, preferensi, audit, data. */

import {
  esc, icon, fmt, badge, toast, openModal, field, confirmAction, downloadFile,
} from '../dom.js';
import { byId, uid, todayJakarta } from '../../domain/core.js';
import { auditTrail, saveUser } from '../../domain/master.js';
import { saveSettings, settingsOf } from '../../domain/settings.js';
import { adminSetPin, changePin, createAccount, isServerAuth, pinStatus, syncAccountUser } from '../../data/auth.js';
import {
  clearCloudConfig, cloudHistory, cloudPull, cloudRestoreRevision, enableCloudSync, readCloudConfig,
} from '../../data/cloud.js';
import {
  cloudStatus, pullNow, resolveConflictLocal, resolveConflictRemote, startCloudSync, syncNow,
} from '../../data/cloud-sync.js';
import { pageHead } from './common.js';
import { openChangelog } from '../changelog.js';
import { clearLocalDeviceData } from '../../data/privacy.js';

function openEnableLock(ctx) {
  openModal({
    title: 'Aktifkan enkripsi lokal',
    description: 'Dataset dan lampiran di perangkat ini akan dienkripsi AES-GCM 256 dengan kunci dari passphrase. Passphrase tidak disimpan di perangkat.',
    submitLabel: 'Aktifkan enkripsi',
    body: `<div class="form-grid">
        ${field('Passphrase (min. 8 karakter)', `<input class="input" name="passphrase" type="password" autocomplete="new-password" minlength="8" required />`, { hint: 'Tidak disimpan; ingat baik-baik.' })}
        ${field('Ulangi passphrase', `<input class="input" name="repeat" type="password" autocomplete="new-password" minlength="8" required />`)}
      </div>
      <div class="notice notice-warn span-2 mt-12">${icon('alert')}<div><strong>Lupa passphrase berarti data lokal tidak bisa dibuka.</strong> Backup JSON dan data cloud tidak terpengaruh; unduh backup sebelum mengaktifkan.</div></div>`,
    async onSubmit(form, close) {
      const pass = form.passphrase.value;
      if (pass.length < 8) throw new Error('Passphrase minimal 8 karakter.');
      if (pass !== form.repeat.value) throw new Error('Ulangi passphrase dengan benar.');
      await ctx.store.enableEncryption(pass);
      close();
      toast('Enkripsi lokal aktif. Data lokal kini ditulis terenkripsi.', { tone: 'success' });
      ctx.store.emit();
    },
  });
}
import { renderOperational, mountOperational } from './master.js';

const SETTINGS_TABS = [
  ['akun', 'Akun saya'], ['pengguna', 'Pengguna & peran'], ['operasional', 'Operasional'],
  ['preferensi', 'Preferensi'], ['audit', 'Audit'], ['data', 'Data'],
];
let tab = 'akun';

const ROLE_LABEL = { manager: 'Manajer / Owner', operator: 'Operation', sales: 'Sales / Owner' };
const ROLE_TONE = { manager: 'navy', operator: 'teal', sales: 'copper', driver: 'info' };

export function render(ctx) {
  const { db, user, role } = ctx;
  const requested = ctx.route?.query?.tab;
  if (requested && SETTINGS_TABS.some(([k]) => k === requested)) tab = requested;
  if (!SETTINGS_TABS.some(([k]) => k === tab)) tab = 'akun';
  if (role !== 'manager') {
    return `${pageHead({ title: 'Pengaturan' })}<div class="notice notice-danger">${icon('alert')}<div>Hanya manajer yang dapat membuka pengaturan akun dan sistem.</div></div>`;
  }

  return `
    ${pageHead({
      eyebrow: 'Sistem',
      title: 'Pengaturan',
      sub: 'Akun, PIN, pengguna dan peran, master operasional, preferensi, audit, serta cadangan data.',
      actions: `<a class="btn" href="#/master">${icon('settings')} Master data</a>`,
    })}
    <div class="tabs" role="tablist">
      ${SETTINGS_TABS.map(([k, label]) => `<button class="tab" role="tab" aria-selected="${tab === k}" data-tab="${k}">${esc(label)}</button>`).join('')}
    </div>
    ${tab === 'akun' ? renderAccount(ctx) : tab === 'pengguna' ? renderUsers(ctx) : tab === 'operasional' ? renderOperational(ctx) : tab === 'preferensi' ? renderPreferences(ctx) : tab === 'audit' ? renderAudit(ctx) : renderData(ctx)}`;
}

function renderAccount(ctx) {
  const { user } = ctx;
  return `<div class="grid grid-2">
    <section class="card card-pad">
      <div class="row"><span class="avatar avatar-lg">${esc(user.name.split(' ').slice(0, 2).map((n) => n[0]).join(''))}</span>
        <div><h2>${esc(user.name)}</h2><div class="small muted">${esc(ROLE_LABEL[user.role] ?? user.role)}</div></div>
      </div>
      <hr class="divider" />
      <div class="stack-sm">
        <div class="row-between"><span class="small muted">ID pengguna</span><span class="mono small">${esc(user.id)}</span></div>
        <div class="row-between"><span class="small muted">Sesi</span><span class="small">${user.expiresAt ? `Berakhir ${esc(new Date(user.expiresAt).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }))}` : '—'}</span></div>
        <div class="row-between"><span class="small muted">Status PIN</span><span class="small">${pinStatus(user.id).defaultPin ? 'PIN demo' : 'Sudah diubah'}</span></div>
      </div>
      <div class="notice notice-info u-56f43562">${icon('alert')}<div>Ganti PIN dari menu akun di kanan atas, atau gunakan formulir di samping.</div></div>
    </section>
    <section class="card card-pad">
      <h2>Ganti PIN saya</h2>
      <form data-pin-form class="stack-sm u-d2c171b1">
        <div data-pin-error class="notice notice-danger" hidden></div>
        ${field('PIN saat ini', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="current" autocomplete="current-password" />`)}
        ${field('PIN baru', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="next" autocomplete="new-password" />`)}
        ${field('Ulangi PIN baru', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="repeat" autocomplete="new-password" />`)}
        <button class="btn btn-primary" type="submit">Simpan PIN</button>
      </form>
    </section>
  </div>`;
}

function renderUsers(ctx) {
  const { db, user } = ctx;
  return `<div class="row-between u-da12f285">
      <div><h2>Pengguna & peran</h2><p class="xs muted">Peran menentukan menu dan aksi. Menonaktifkan akun langsung memutus sesi berikutnya.</p></div>
      <button class="btn btn-primary" type="button" data-act="new-user">${icon('plus')} Tambah pengguna</button>
    </div>
    <section class="card">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Nama</th><th>PT</th><th>Peran</th><th>Status</th><th>PIN</th><th>Dibuat</th><th><span class="sr-only">Aksi</span></th></tr></thead>
        <tbody>${db.users.map((u) => {
          const pin = pinStatus(u.id);
          return `<tr>
            <td><strong>${esc(u.name)}</strong><div class="xs muted mono">${esc(u.id)}</div></td>
            <td class="small">${esc((db.companies ?? []).find((c) => c.id === (u.companyId ?? 'co-jkt'))?.code ?? 'JKT')}<div class="xs muted">${esc(u.jobTitle ?? '')}</div></td>
            <td>${badge(ROLE_LABEL[u.role] ?? u.role, ROLE_TONE[u.role] ?? 'muted')}</td>
            <td>${u.active === false ? badge('Nonaktif', 'danger') : badge('Aktif', 'ok')}</td>
            <td>${pin.defaultPin ? badge('PIN demo', 'warn') : badge('PIN diatur', 'muted')}</td>
            <td class="small">${esc(u.createdAt?.slice(0, 10) ?? '—')}</td>
            <td class="right"><div class="row u-455f8cca"><button class="btn btn-sm" data-edit-user="${u.id}">Edit</button><button class="btn btn-sm" data-reset-pin="${u.id}">Reset PIN</button></div></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>
    <div class="notice notice-warn u-d6f2af6e">${icon('alert')}<div><strong>${db.users.filter((u) => u.active !== false).length} akun aktif.</strong> Minimal satu manajer aktif harus tersisa. PIN tidak pernah ditampilkan setelah disimpan.</div></div>`;
}

function renderPreferences(ctx) {
  const s = settingsOf(ctx.db);
  const advanced = s.uiMode === 'advanced';
  return `<div class="grid grid-main">
    <section class="card card-pad">
      <h2>Preferensi operasional</h2>
      <p class="small muted u-96ad6099">Berlaku untuk dataset ini. Mode menentukan fitur yang ditampilkan; opsi lanjutan hanya muncul pada mode Lanjutan.</p>
      <form data-pref-form class="stack u-d6f2af6e">
        <div class="form-grid">
          ${field('Mode tampilan', `<select class="select" name="uiMode"><option value="simple" ${!advanced ? 'selected' : ''}>Sederhana — operasi dasar</option><option value="advanced" ${advanced ? 'selected' : ''}>Lanjutan — analitik, master, dokumen</option></select>`, { full: true, hint: 'Sederhana: stok, tugas, transfer, pembelian, faktur, pelanggan, sample, opname. Lanjutan menambah laporan, master, simulasi, WIP, faktur pajak, dan surat jalan.' })}
          ${field('Ambang stok rendah (m)', `<input class="input" name="lowStockM" inputmode="decimal" value="${(s.lowStockMm / 1000).toString().replace('.', ',')}" />`, { hint: 'Dipakai untuk penanda stok menipis.' })}
          ${field('Tenggat tugas default (hari)', `<input class="input" type="number" name="taskDueDays" min="0" max="30" value="${s.taskDueDays}" />`)}
        </div>
        <label class="checkline"><input type="checkbox" name="requireProof" ${s.requireProofOnReceipt ? 'checked' : ''} /> Wajibkan bukti fisik saat menerima barang</label>
        <label class="checkline"><input type="checkbox" name="onlineAssignment" ${s.onlineAssignmentEnabled !== false ? 'checked' : ''} /> Aktifkan penugasan online tugas operasi</label>
        ${advanced ? `
          <div class="notice notice-info">${icon('layers')}<div><strong>Opsi lanjutan.</strong> Aktifkan modul dan biaya hanya jika operasi membutuhkannya.</div></div>
          <label class="checkline"><input type="checkbox" name="production" ${s.productionEnabled ? 'checked' : ''} /> Aktifkan produksi WIP (potong → jahit → QC)</label>
          <label class="checkline"><input type="checkbox" name="operatorCosts" ${s.operatorCanSeeCosts ? 'checked' : ''} /> Operator boleh melihat harga pokok / nilai stok</label>
          <label class="checkline"><input type="checkbox" name="sampleDeposit" ${s.sampleDepositRequired ? 'checked' : ''} /> Sample berbayar/deposit wajib nominal</label>
        ` : `<p class="small muted">Mode Sederhana menyembunyikan laporan, master data, simulasi, WIP, faktur pajak, surat jalan, dan tab impor. Pilih <strong>Lanjutan</strong> lalu simpan untuk membuka opsi tersebut.</p>`}
        <div class="row"><button class="btn btn-primary" type="submit">Simpan preferensi</button></div>
      </form>
    </section>
    <section class="card card-pad">
      <h2>Efek opsi</h2>
      <ul class="small muted u-495258d8">
        <li><strong>Mode Sederhana</strong> — menu inti gudang, pembelian, penjualan, pembayaran, pengiriman, pelanggan dan sample.</li>
        <li><strong>Mode Lanjutan</strong> — menambah laporan, master data, simulasi, dokumen pajak, dan WIP.</li>
        <li><strong>Stok rendah</strong> — penanda pada ringkasan stok (rencana: notifikasi).</li>
        <li><strong>Tenggat tugas</strong> — tanggal default saat membuat tugas baru.</li>
        <li><strong>Bukti fisik</strong> — form penerimaan menolak tanpa lampiran.</li>
        <li><strong>Penugasan online</strong> — jika nonaktif, tugas dibuat tanpa petugas online; cetak tiket dan tulis petugas, lalu update status manual di aplikasi.</li>
        <li><strong>Produksi WIP</strong> — menu Produksi, tautan dashboard, dan laporan produksi muncul kembali. Nonaktif secara default.</li>
        <li><strong>Harga pokok</strong> — operator melihat/menyembunyikan biaya.</li>
      </ul>
    </section>
  </div>`;
}

function renderAudit(ctx) {
  const { db } = ctx;
  const rows = db.audit.filter((a) => ['user', 'sku', 'part', 'supplier', 'driver', 'settings', 'warehouse'].includes(a.entity)).slice(0, 30);
  return `<section class="card">
    <div class="card-head"><div><h2>Jejak audit master & akun</h2><p>Perubahan produk, part, pemasok, pengguna, gudang, dan pengaturan.</p></div></div>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Waktu</th><th>Aksi</th><th>Entitas</th><th>Pelaku</th><th>Detail</th></tr></thead>
      <tbody>${rows.map((a) => `<tr>
        <td class="small nowrap">${esc(new Date(a.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}</td>
        <td class="small">${esc(a.action)}</td>
        <td class="mono small">${esc(a.entity)} ${esc(a.entityId)}</td>
        <td class="small">${esc(a.userName)} <span class="xs muted">${esc(a.role)}</span></td>
        <td class="small muted">${esc(a.detail)}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada perubahan.</td></tr>'}</tbody>
    </table></div>
  </section>`;
}

function renderData(ctx) {
  const { db } = ctx;
  const config = readCloudConfig();
  const status = cloudStatus();
  const serverAuth = isServerAuth();
  const tone = status.state === 'ok' ? 'ok' : status.state === 'error' ? 'danger' : status.state === 'conflict' ? 'warn' : status.state === 'syncing' ? 'info' : 'muted';
  const toneLabel = { ok: 'Tersinkron', error: 'Gagal', conflict: 'Konflik', syncing: 'Menyinkronkan', off: 'Nonaktif', muted: 'Nonaktif' }[status.state] ?? 'Nonaktif';
  const companyName = (id) => (db.companies ?? []).find((c) => c.id === id)?.name ?? id ?? '—';
  const internalPOs = db.internalPOs ?? [];
  const internalInvoices = (db.invoices ?? []).filter((inv) => inv.internalCompanyId);
  const importPOs = (db.purchaseOrders ?? []).filter((po) => po.currency && po.currency !== 'IDR');
  const importShipments = db.shipments ?? [];
  const encryptionOn = Boolean(ctx.store?.isEncryptionEnabled?.());
  return `<div class="grid grid-2">
    <section class="card card-pad">
      <h2>Unduh & unggah database</h2>
      <p class="small muted u-fe7b4979">Unduh seluruh dataset aktif ke JSON, atau unggah kembali. Restore memvalidasi referensi sebelum mengganti data.</p>
      <div class="row u-77366bfd">
        <button class="btn" type="button" data-act="export-json">${icon('download')} Unduh database</button>
        <label class="btn u-3b6a3a65">${icon('upload')} Unggah database<input type="file" accept="application/json,.json" data-import hidden /></label>
        <button class="btn" type="button" data-act="open-changelog">${icon('listCheck')} Riwayat versi</button>
      </div>
      <p class="small muted u-d2c171b1" data-last-backup>Backup terakhir: ${lastBackupLabel()}</p>
      <div class="notice notice-info u-56f43562">${icon('alert')}<div>File JSON memuat data operasional dan pengaturan, tetapi <strong>tidak</strong> memuat hash PIN. Unduh backup rutin (minimal mingguan) dan sebelum perubahan besar.</div></div>
    </section>
    <section class="card card-pad">
      <h2>Reset dataset</h2>
      <p class="small muted u-fe7b4979">Hanya untuk demo. Menghapus perubahan lokal.</p>
      <div class="row u-56f43562">
        <button class="btn btn-danger" type="button" data-act="reset-main">Reset data utama</button>
        <button class="btn btn-danger" type="button" data-act="reset-sim">Reset simulasi</button>
      </div>
      <div class="notice notice-warn u-56f43562">${icon('alert')}<div>Reset tidak mengubah PIN akun. Gunakan reset PIN per pengguna bila perlu. Jika cloud aktif, reset akan ikut tersinkron.</div></div>
    </section>
    <section class="card card-pad" data-local-privacy>
      <h2>Privasi &amp; retensi perangkat</h2>
      ${encryptionOn ? `
        <p class="small muted mt-8"><span class="badge badge-ok no-dot">Enkripsi lokal aktif</span> Dataset dan lampiran di perangkat ini dienkripsi AES-GCM 256. Passphrase tidak disimpan; setelah reload atau tab ditutup, data lokal perlu dibuka kembali. File backup JSON yang diunduh tetap plaintext.</p>
      ` : `
        <p class="small muted mt-8">Dataset, lampiran, pengaturan, dan PIN lokal tersimpan di browser perangkat ini dan belum dienkripsi at-rest. Aktifkan enkripsi lokal atau unduh backup sebelum menghapus; data yang dihapus tidak bisa dipulihkan tanpa backup atau sinkron cloud.</p>
      `}
      <div class="row mt-12">
        ${encryptionOn
          ? `<button class="btn" type="button" data-act="disable-lock">${icon('database')} Matikan enkripsi lokal</button>`
          : `<button class="btn" type="button" data-act="enable-lock">${icon('pin')} Aktifkan enkripsi lokal</button>`}
        <button class="btn btn-danger" type="button" data-act="wipe-local">${icon('trash')} Hapus data lokal perangkat</button>
      </div>
    </section>
    <section class="card card-pad u-068a8ddc" data-archive="internal-import">
      <div class="row-between u-d17e8c8a">
        <div>
          <h2>Arsip internal & impor</h2>
          <p class="small muted u-96ad6099">Data pembelian internal dan impor tidak lagi tampil di menu utama. Semua dokumen tetap tersimpan untuk riwayat, backup, dan audit.</p>
        </div>
        <div class="row u-ca6f5db4">
          ${badge(`${internalPOs.length} PO internal`, internalPOs.length ? 'teal' : 'muted')}
          ${badge(`${internalInvoices.length} faktur internal`, internalInvoices.length ? 'teal' : 'muted')}
          ${badge(`${importPOs.length} PO impor`, importPOs.length ? 'copper' : 'muted')}
          ${badge(`${importShipments.length} pengiriman impor`, importShipments.length ? 'copper' : 'muted')}
        </div>
      </div>
      <div class="grid grid-2 u-56f43562">
        <div>
          <h3 class="small">PO internal</h3>
          <div class="table-wrap u-fe7b4979"><table class="data">
            <thead><tr><th>Dokumen</th><th>Arah</th><th>Tanggal</th><th class="num">Total</th><th>Status</th></tr></thead>
            <tbody>${internalPOs.slice(0, 8).map((po) => `<tr>
              <td class="mono small">${esc(po.id)}${po.invoiceId ? ` · ${esc(po.invoiceId)}` : ''}</td>
              <td class="xs">${esc((db.companies ?? []).find((c) => c.id === po.buyerCompanyId)?.code ?? po.buyerCompanyId ?? '—')} ← ${esc((db.companies ?? []).find((c) => c.id === po.sellerCompanyId)?.code ?? po.sellerCompanyId ?? '—')}</td>
              <td class="xs">${esc(po.date ?? '—')}</td>
              <td class="num small">${fmt.money(po.total ?? 0)}</td>
              <td class="xs">${esc(po.status ?? '—')}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="xs muted">Belum ada PO internal.</td></tr>'}</tbody>
          </table></div>
          ${internalPOs.length > 8 ? `<p class="xs muted u-96ad6099">Menampilkan 8 dari ${internalPOs.length}.</p>` : ''}
        </div>
        <div>
          <h3 class="small">Faktur internal</h3>
          <div class="table-wrap u-fe7b4979"><table class="data">
            <thead><tr><th>Faktur</th><th>PT</th><th>Tanggal</th><th class="num">Total</th><th>Status</th></tr></thead>
            <tbody>${internalInvoices.slice(0, 8).map((inv) => `<tr>
              <td class="mono small">${esc(inv.id)}</td>
              <td class="xs">${esc(companyName(inv.companyId))} → ${esc(companyName(inv.internalCompanyId))}</td>
              <td class="xs">${esc(inv.date ?? '—')}</td>
              <td class="num small">${fmt.money(inv.total ?? 0)}</td>
              <td class="xs">${esc(inv.status ?? '—')}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="xs muted">Belum ada faktur internal.</td></tr>'}</tbody>
          </table></div>
          ${internalInvoices.length > 8 ? `<p class="xs muted u-96ad6099">Menampilkan 8 dari ${internalInvoices.length}.</p>` : ''}
        </div>
        <div>
          <h3 class="small">PO impor</h3>
          <div class="table-wrap u-fe7b4979"><table class="data">
            <thead><tr><th>PO</th><th>Pemasok</th><th>Tanggal</th><th class="num">Total</th><th>Status</th></tr></thead>
            <tbody>${importPOs.slice(0, 8).map((po) => `<tr>
              <td class="mono small">${esc(po.id)}</td>
              <td class="xs">${esc(po.supplierName ?? byId(db.suppliers, po.supplierId)?.name ?? '—')}${po.currency ? ` · ${esc(po.currency)}` : ''}</td>
              <td class="xs">${esc(po.date ?? '—')}</td>
              <td class="num small">${fmt.money(po.total ?? 0)}</td>
              <td class="xs">${esc(po.status ?? '—')}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="xs muted">Belum ada PO impor.</td></tr>'}</tbody>
          </table></div>
          ${importPOs.length > 8 ? `<p class="xs muted u-96ad6099">Menampilkan 8 dari ${importPOs.length}.</p>` : ''}
        </div>
        <div>
          <h3 class="small">Pengiriman impor</h3>
          <div class="table-wrap u-fe7b4979"><table class="data">
            <thead><tr><th>Referensi</th><th>PO</th><th>ETD → ETA</th><th class="num">Landed</th><th>Status</th></tr></thead>
            <tbody>${importShipments.slice(0, 8).map((s) => `<tr>
              <td class="mono small">${esc(s.reference ?? s.id)}</td>
              <td class="mono xs">${esc(s.poId ?? '—')}</td>
              <td class="xs">${esc(s.etd ?? '—')} → ${esc(s.eta ?? '—')}</td>
              <td class="num small">${fmt.money(s.landedCostIdr ?? 0)}</td>
              <td class="xs">${esc(s.status ?? '—')}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="xs muted">Belum ada pengiriman impor.</td></tr>'}</tbody>
          </table></div>
          ${importShipments.length > 8 ? `<p class="xs muted u-96ad6099">Menampilkan 8 dari ${importShipments.length}.</p>` : ''}
        </div>
      </div>
      <div class="notice notice-info u-56f43562">${icon('database')}<div>Arsip ini hanya-baca. Dokumen internal/impor tetap ikut diekspor, dibackup, dan disinkronkan.</div></div>
    </section>
    <section class="card card-pad u-068a8ddc" data-cloud-panel>
      <div class="row-between u-d17e8c8a">
        <div>
          <h2>Sinkronisasi cloud (Neon)</h2>
          <p class="small muted u-fe7b4979">Akses cloud memakai sesi login server (cookie HttpOnly). Tidak ada kunci sinkronisasi di browser. Setiap push menyimpan snapshot revisi untuk restore.</p>
        </div>
        ${badge(`${toneLabel}${status.revision ? ` · rev ${status.revision}` : ''}`, tone)}
      </div>
      ${!serverAuth ? `<div class="notice notice-warn u-56f43562">${icon('alert')}<div><strong>Mode lokal.</strong> Server autentikasi tidak terdeteksi. Data hanya tersimpan di perangkat ini.</div></div>` : `
      <div class="row u-77366bfd">
        <button class="btn btn-primary" type="button" data-act="cloud-sync-now">${icon('refresh')} Sinkron sekarang</button>
        <button class="btn" type="button" data-act="cloud-pull">${icon('download')} Tarik data cloud</button>
        ${status.state === 'conflict' ? `<button class="btn btn-primary" type="button" data-act="cloud-conflict-remote">${icon('download')} Tarik data cloud (konflik)</button><button class="btn btn-danger" type="button" data-act="cloud-conflict-local">${icon('upload')} Timpa dengan data lokal</button>` : ''}
        ${config ? `<button class="btn btn-danger" type="button" data-act="cloud-off">Matikan di perangkat ini</button>` : `<button class="btn" type="button" data-act="cloud-on">Aktifkan sinkron di perangkat ini</button>`}
      </div>
      <p class="small u-d2c171b1" data-cloud-status>${esc(status.message)}${status.at ? ` · ${esc(new Date(status.at).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' }))}` : ''}</p>
      ${status.state === 'conflict' && status.conflict?.changedKeys?.length ? `<div class="notice notice-warn u-d2c171b1">${icon('alert')}<div><strong>Perbedaan data lokal vs cloud:</strong> ${esc(status.conflict.changedKeys.slice(0, 12).join(', '))}${status.conflict.changedKeys.length > 12 ? ` +${status.conflict.changedKeys.length - 12} lainnya` : ''}. Unduh backup JSON lokal sebelum memilih timpa/tarik.</div></div>` : ''}
      <div class="notice notice-info u-d2c171b1">${icon('alert')}<div><strong>Konflik tidak ditimpa otomatis.</strong> Jika cloud berubah dari perangkat lain, pilih tarik data cloud atau timpa dengan data lokal. Server menyimpan 50 snapshot revisi terakhir; restore hanya untuk manajer.</div></div>
      <div class="section-title u-cafd2827"><h2>Riwayat revisi</h2><span class="xs muted">50 snapshot terakhir</span></div>
      <div data-cloud-history><p class="small muted">Memuat riwayat revisi…</p></div>
      `}
    </section>
  </div>`;
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function openUser(ctx, existing = null) {
  const editing = Boolean(existing);
  openModal({
    title: editing ? `Edit ${existing.name}` : 'Tambah pengguna',
    description: editing ? 'Peran dan status berlaku pada login berikutnya.' : 'Buat akun dan PIN awal. Sampaikan PIN secara langsung, bukan lewat chat.',
    submitLabel: editing ? 'Simpan pengguna' : 'Buat pengguna',
    body: `<div class="form-grid">
      ${field('Nama lengkap', `<input class="input" name="name" value="${esc(existing?.name ?? '')}" required />`)}
      ${field('Peran', `<select class="select" name="role">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${existing?.role === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}
      ${field('PT', `<select class="select" name="companyId">${(ctx.db.companies ?? []).map((c) => `<option value="${c.id}" ${(existing?.companyId ?? ctx.companyId) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      ${field('Jabatan', `<input class="input" name="jobTitle" value="${esc(existing?.jobTitle ?? '')}" placeholder="Admin / Owner, Sales, Operation" />`)}
      ${editing ? `<label class="checkline"><input type="checkbox" name="active" ${existing.active !== false ? 'checked' : ''} ${existing.id === ctx.user.id ? 'disabled' : ''} /> Akun aktif</label>` : field('PIN awal (4-6 angka)', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="pin" required />`)}
    </div>
    ${editing ? `<p class="xs muted u-d2c171b1">PIN tidak diubah di sini. Gunakan “Reset PIN”.</p>` : ''}`,
    onSubmit: async (form, close) => {
      const name = form.name.value.trim();
      const role = form.role.value;
      const active = editing ? (form.active ? form.active.checked : true) : true;
      const companyId = form.companyId?.value || ctx.companyId;
      const jobTitle = String(form.jobTitle?.value ?? '').trim();
      if (editing) {
        ctx.store.update((db) => saveUser(db, { id: existing.id, name, role, active, companyId, jobTitle, user: ctx.user }));
        await syncAccountUser({ id: existing.id, name, role, active, companyId, jobTitle });
        close();
        toast('Pengguna diperbarui.', { tone: 'success' });
        return;
      }
      const pin = form.pin.value.trim();
      if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN awal harus 4-6 angka.');
      const id = uid('u');
      await createAccount(id, pin, { defaultPin: false });
      await syncAccountUser({ id, name, role, active: true, companyId, jobTitle });
      ctx.store.update((db) => saveUser(db, { id, name, role, active: true, companyId, jobTitle, user: ctx.user }));
      close();
      toast('Pengguna dibuat. Sampaikan PIN awal secara langsung.', { tone: 'success' });
    },
  });
}

function openResetPin(ctx, user) {
  openModal({
    title: `Reset PIN ${user.name}`,
    description: 'Manajer dapat mengatur PIN baru tanpa PIN lama. Sesi aktif pengguna tetap berjalan sampai logout.',
    submitLabel: 'Reset PIN',
    body: `<div class="form-grid">
      ${field('PIN baru', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="pin" />`)}
      ${field('Ulangi PIN', `<input class="input" type="password" inputmode="numeric" maxlength="6" name="repeat" />`)}
    </div>`,
    onSubmit: async (form, close) => {
      const pin = form.pin.value.trim();
      if (pin !== form.repeat.value.trim()) throw new Error('Ulangi PIN dengan benar.');
      if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN harus 4-6 angka.');
      await adminSetPin(user.id, pin);
      close();
      toast('PIN pengguna direset. Sampaikan PIN baru secara langsung.', { tone: 'success' });
    },
  });
}

/* -------------------------------------------------------------------------- */

export function mount(ctx) {
  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    history.replaceState(null, '', `#/pengaturan?tab=${encodeURIComponent(tab)}`);
    ctx.store.emit();
  }));
  if (tab === 'operasional') mountOperational(ctx);

  const pinForm = document.querySelector('[data-pin-form]');
  pinForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = pinForm.querySelector('[data-pin-error]');
    err.hidden = true;
    try {
      if (pinForm.next.value !== pinForm.repeat.value) throw new Error('Ulangi PIN baru dengan benar.');
      await changePin(ctx.user.id, pinForm.current.value, pinForm.next.value);
      pinForm.reset();
      toast('PIN diperbarui.', { tone: 'success' });
    } catch (error) {
      err.innerHTML = `${icon('alert')}<div>${esc(error.message)}</div>`;
      err.hidden = false;
    }
  });

  document.querySelector('[data-act="new-user"]')?.addEventListener('click', () => openUser(ctx));
  document.querySelectorAll('[data-edit-user]').forEach((btn) => btn.addEventListener('click', () => {
    const user = ctx.db.users.find((u) => u.id === btn.dataset.editUser);
    if (user) openUser(ctx, user);
  }));
  document.querySelectorAll('[data-reset-pin]').forEach((btn) => btn.addEventListener('click', () => {
    const user = ctx.db.users.find((u) => u.id === btn.dataset.resetPin);
    if (user) openResetPin(ctx, user);
  }));

  const pref = document.querySelector('[data-pref-form]');
  pref?.addEventListener('submit', (e) => {
    e.preventDefault();
    const current = settingsOf(ctx.db);
    ctx.store.update((db) => saveSettings(db, {
      lowStockMm: Math.round(Number(String(pref.lowStockM.value).replace(',', '.')) * 1000) || 0,
      taskDueDays: Math.max(0, Number(pref.taskDueDays.value) || 0),
      requireProofOnReceipt: pref.requireProof.checked,
      uiMode: pref.uiMode.value,
      onlineAssignmentEnabled: pref.onlineAssignment.checked,
      salesOrderEnabled: current.salesOrderEnabled,
      productionEnabled: pref.production ? pref.production.checked : current.productionEnabled,
      operatorCanSeeCosts: pref.operatorCosts ? pref.operatorCosts.checked : current.operatorCanSeeCosts,
      sampleDepositRequired: pref.sampleDeposit ? pref.sampleDeposit.checked : current.sampleDepositRequired,
    }, ctx.user));
    toast('Preferensi disimpan.', { tone: 'success' });
  });

  document.querySelector('[data-act="export-json"]')?.addEventListener('click', () => {
    exportBackupJson(ctx);
  });
  document.querySelector('[data-import]')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      const dataset = ctx.store.restore(payload);
      toast(`Backup dipulihkan ke dataset ${dataset}.`, { tone: 'success' });
    } catch (error) {
      toast(error.message ?? 'Backup tidak valid.', { tone: 'error' });
    }
  });
  document.querySelector('[data-act="reset-main"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({ title: 'Reset data utama?', message: 'Perubahan lokal pada data utama akan hilang.', confirmLabel: 'Reset', tone: 'danger' });
    if (!ok) return;
    ctx.store.resetMain();
    toast('Data utama direset.', { tone: 'success' });
  });
  document.querySelector('[data-act="reset-sim"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({ title: 'Reset simulasi?', message: 'Dataset simulasi dibuat ulang; data utama tetap.', confirmLabel: 'Reset simulasi', tone: 'danger' });
    if (!ok) return;
    ctx.store.resetSimulation();
    toast('Simulasi direset.', { tone: 'success' });
  });
  document.querySelector('[data-act="enable-lock"]')?.addEventListener('click', () => openEnableLock(ctx));
  document.querySelector('[data-act="disable-lock"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Matikan enkripsi lokal?',
      message: 'Dataset dan lampiran di perangkat ini akan disimpan kembali sebagai plaintext. Backup JSON tetap plaintext.',
      confirmLabel: 'Matikan enkripsi',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await ctx.store.disableEncryption();
      toast('Enkripsi lokal dimatikan. Data lokal kembali plaintext.', { tone: 'success' });
      ctx.store.emit();
    } catch (err) {
      toast(err?.message ?? 'Gagal mematikan enkripsi lokal.', { tone: 'error' });
    }
  });
  document.querySelector('[data-act="wipe-local"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Hapus semua data lokal perangkat?',
      message: 'Dataset lokal, lampiran, pengaturan UI, sesi lokal, dan kunci PIN lokal akan dihapus dari browser ini. Data cloud tidak dihapus. Unduh backup terlebih dahulu.',
      confirmLabel: 'Hapus permanen',
      tone: 'danger',
    });
    if (!ok) return;
    await clearLocalDeviceData();
    toast('Data lokal perangkat dihapus. Memuat ulang...', { tone: 'success' });
    window.setTimeout(() => window.location.reload(), 600);
  });

  document.querySelector('[data-act="open-changelog"]')?.addEventListener('click', () => openChangelog());

  const refreshSettings = () => ctx.store.emit();
  document.querySelector('[data-act="cloud-sync-now"]')?.addEventListener('click', async () => {
    await syncNow();
    const status = cloudStatus();
    toast(status.state === 'ok' ? `Tersinkron · revisi ${status.revision}` : status.message, {
      tone: status.state === 'ok' ? 'success' : status.state === 'conflict' ? 'info' : 'error',
    });
    refreshSettings();
  });
  document.querySelector('[data-act="cloud-pull"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Tarik data dari cloud?',
      message: 'Data lokal yang belum tersinkron akan diganti oleh salinan cloud terbaru.',
      confirmLabel: 'Tarik',
    });
    if (!ok) return;
    const remote = await pullNow({ preferRemote: true });
    const status = cloudStatus();
    toast(remote ? `Data cloud ditarik · revisi ${remote.revision}.` : status.message, { tone: remote ? 'success' : 'error' });
    refreshSettings();
  });
  document.querySelector('[data-act="cloud-conflict-remote"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Tarik data cloud?',
      message: 'Perubahan lokal yang belum terkirim akan diganti oleh data cloud terbaru. Backup JSON lokal akan diunduh otomatis sebelum data diganti.',
      confirmLabel: 'Unduh backup & tarik',
    });
    if (!ok) return;
    exportBackupJson(ctx);
    const remote = await resolveConflictRemote();
    toast(remote ? `Data cloud ditarik · revisi ${remote.revision}.` : cloudStatus().message, { tone: remote ? 'success' : 'error' });
    refreshSettings();
  });
  document.querySelector('[data-act="cloud-conflict-local"]')?.addEventListener('click', async () => {
    const statusBefore = cloudStatus();
    const diff = (statusBefore.conflict?.changedKeys ?? []).slice(0, 8).join(', ');
    const ok = await confirmAction({
      title: 'Timpa cloud dengan data lokal?',
      message: `Perubahan dari perangkat lain pada revisi cloud terbaru akan digantikan data perangkat ini${diff ? ` (koleksi berbeda: ${diff})` : ''}. Backup JSON lokal akan diunduh otomatis sebelum menimpa. Revisi lama tetap ada di riwayat.`,
      confirmLabel: 'Unduh backup & timpa',
      tone: 'danger',
    });
    if (!ok) return;
    exportBackupJson(ctx);
    const status = await resolveConflictLocal();
    toast(status?.state === 'ok' ? `Data lokal dikirim · revisi ${status.revision}` : status?.message || 'Gagal mengirim data lokal', {
      tone: status?.state === 'ok' ? 'success' : 'error',
    });
    refreshSettings();
  });
  document.querySelector('[data-act="cloud-on"]')?.addEventListener('click', async () => {
    enableCloudSync();
    await startCloudSync();
    const status = cloudStatus();
    toast(status.state === 'ok' ? `Sinkron cloud aktif · revisi ${status.revision}` : status.message, {
      tone: status.state === 'ok' ? 'success' : status.state === 'conflict' ? 'info' : 'error',
    });
    refreshSettings();
  });
  document.querySelector('[data-act="cloud-off"]')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: 'Matikan sinkronisasi cloud di perangkat ini?',
      message: 'Data lokal tetap ada. Perangkat ini berhenti mengirim/menarik data sampai diaktifkan kembali.',
      confirmLabel: 'Matikan',
      tone: 'danger',
    });
    if (!ok) return;
    clearCloudConfig();
    toast('Sinkronisasi cloud dimatikan di perangkat ini.', { tone: 'success' });
    refreshSettings();
  });
  mountCloudHistory(ctx);
}

function exportBackupJson(ctx) {
  const backup = ctx.store.exportCurrent();
  downloadFile(`lavishome-backup-${backup.dataset}-${todayJakarta()}.json`, JSON.stringify(backup, null, 2));
  try {
    localStorage.setItem('lajur.v2.backup.lastAt', String(Date.now()));
    document.querySelectorAll('[data-last-backup]').forEach((el) => {
      el.textContent = `Backup terakhir: ${lastBackupLabel()}`;
    });
  } catch { /* ignore */ }
}

function lastBackupLabel() {
  try {
    const last = Number(localStorage.getItem('lajur.v2.backup.lastAt') || 0);
    if (!last) return 'belum pernah';
    return new Date(last).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return 'belum pernah';
  }
}

async function mountCloudHistory(ctx) {
  const host = document.querySelector('[data-cloud-history]');
  if (!host || !isServerAuth()) return;
  try {
    const rows = await cloudHistory();
    if (!rows.length) {
      host.innerHTML = '<p class="small muted">Belum ada snapshot revisi.</p>';
      return;
    }
    host.innerHTML = `<div class="table-wrap"><table class="data">
      <thead><tr><th>Revisi</th><th>Waktu</th><th>Diubah oleh</th><th><span class="sr-only">Aksi</span></th></tr></thead>
      <tbody>${rows.map((row) => `<tr>
        <td class="mono small">rev ${esc(row.revision)}</td>
        <td class="small">${esc(row.updatedAt ? new Date(row.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : '—')}</td>
        <td class="small">${esc(row.updatedBy || '—')}</td>
        <td class="right"><button class="btn btn-sm" type="button" data-restore-rev="${esc(row.revision)}">Pulihkan</button></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
    host.querySelectorAll('[data-restore-rev]').forEach((btn) => btn.addEventListener('click', async () => {
      const rev = Number(btn.dataset.restoreRev);
      const ok = await confirmAction({
        title: `Pulihkan revisi ${rev}?`,
        message: 'Data saat ini akan diganti dengan snapshot revisi tersebut. Revisi sekarang tetap tersimpan di riwayat sehingga masih bisa dipulihkan kembali.',
        confirmLabel: `Pulihkan rev ${rev}`,
        tone: 'danger',
      });
      if (!ok) return;
      try {
        const current = await cloudPull();
        await cloudRestoreRevision(rev, { baseRevision: current.revision });
        const restored = await pullNow({ preferRemote: true });
        toast(restored ? `Revisi ${rev} dipulihkan ke revisi baru ${restored.revision}.` : 'Revisi dipulihkan; tarik data cloud untuk memuat.', { tone: 'success' });
        ctx.store.emit();
      } catch (err) {
        toast(err.message || 'Gagal memulihkan revisi.', { tone: 'error' });
      }
    }));
  } catch (err) {
    host.innerHTML = `<p class="small muted">Riwayat revisi tidak dapat dimuat: ${esc(err.message || 'gangguan server')}</p>`;
  }
}
