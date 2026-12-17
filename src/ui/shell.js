/** Application shell: sidebar, topbar, simulation banner, mobile drawer. */

import { esc, icon, toast, openModal, field, closeModal, fmt, confirmAction } from './dom.js';
import { activeSessions, saveCounts } from '../domain/opname.js';
import { lateTransfers, pendingApprovals } from '../domain/transfers.js';
import { byId, parseM } from '../domain/core.js';
import { activeWarehouses } from '../domain/master.js';
import { changePin, isServerAuth, logout, pinStatus, sessionRemainingMs } from '../data/auth.js';
import { storage } from '../data/store.js';
import { APP_VERSION } from '../version.js';
import { saveSettings, settingsOf } from '../domain/settings.js';
import { ADVANCED_VIEWS, isAdvancedMode, modeLabel } from '../domain/features.js';
import { openChangelog } from './changelog.js';
import { openQrScanner } from './qr-scanner.js';
import { cloudConfigured, readCloudConfig } from '../data/cloud.js';
import {
  cloudStatus, resolveConflictLocal, resolveConflictRemote, subscribeCloud, syncNow,
} from '../data/cloud-sync.js';
import { buildPaymentReminderMessage, paymentReminders, whatsappReminderUrl } from '../domain/notifications.js';

export const NAV = [
  {
    group: null,
    items: [
      { id: 'ringkasan', label: 'Dashboard', icon: 'home' },
    ],
  },
  {
    group: null,
    items: [
      {
        key: 'master-data',
        label: 'Master Data',
        icon: 'database',
        children: [
          { id: 'pelanggan', label: 'Customer', icon: 'users' },
          { id: 'pemasok', label: 'Supplier', icon: 'truck' },
          { id: 'master', label: 'Produk & Varian', icon: 'box', href: '#/master?tab=produk' },
        ],
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: 'warehouse-ops',
        label: 'Operasional Gudang',
        icon: 'warehouse',
        children: [
          { id: 'stok', label: 'Stok & Roll', icon: 'box' },
          { id: 'pergerakan', label: 'Pergerakan Stok', icon: 'route' },
          { id: 'tugas', label: 'Tugas Operasi', icon: 'listCheck' },
          { id: 'opname', label: 'Stock Opname', icon: 'clipboard' },
          { id: 'transfer', label: 'Permintaan Gudang', icon: 'transfer' },
          { id: 'produksi', label: 'Produksi WIP', icon: 'needle' },
        ],
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: 'business-tx',
        label: 'Business Transactions',
        icon: 'receipt',
        children: [
          { id: 'pembelian', label: 'Pembelian', icon: 'receipt' },
          { id: 'penjualan', label: 'Penjualan', icon: 'cart' },
          { id: 'pembayaran', label: 'Pembayaran', icon: 'wallet' },
          { id: 'pengiriman', label: 'Pengiriman', icon: 'truck' },
        ],
      },
    ],
  },
  {
    group: null,
    items: [
      {
        key: 'report-system',
        label: 'Report & System',
        icon: 'settings',
        children: [
          { id: 'laporan', label: 'Laporan', icon: 'chart' },
          { id: 'pengaturan', label: 'Pengaturan', icon: 'settings' },
          { id: 'panduan', label: 'Panduan', icon: 'listCheck' },
          { id: 'simulasi', label: 'Simulasi Data', icon: 'flask' },
        ],
      },
    ],
  },
];

const openNavGroups = new Set();

const ACCESS = {
  manager: null,
  operator: new Set(['ringkasan', 'tugas', 'produksi', 'stok', 'pergerakan', 'transfer', 'pembelian', 'opname', 'panduan', 'simulasi']),
  sales: new Set(['ringkasan', 'tugas', 'stok', 'pergerakan', 'penjualan', 'pembayaran', 'pesanan', 'pengiriman', 'pelanggan', 'sampel', 'katalog', 'panduan', 'simulasi']),
};

export function canAccess(role, view) {
  if (role === 'manager') return true;
  const set = ACCESS[role];
  return Boolean(set?.has(view));
}

export const ROUTE_META = {
  ringkasan: { title: 'Dashboard', sub: 'Kondisi operasi hari ini' },
  tugas: { title: 'Tugas Operasi', sub: 'Antrean potong, terima, picking, QC, dan kirim' },
  produksi: { title: 'Produksi WIP', sub: 'Potong → jahit → QC per piece, payroll, dan kapasitas' },
  stok: { title: 'Stok & Roll', sub: 'Persediaan fisik roll, meter per varian, dan riwayat aktivitas' },
  pergerakan: { title: 'Pergerakan Stok', sub: 'Riwayat penerimaan, potong, transfer, penyesuaian, dan penjualan' },
  transfer: { title: 'Permintaan Gudang', sub: 'PO internal antar gudang — tanpa pemasok' },
  pembelian: { title: 'Pembelian', sub: 'PO pemasok, penerimaan, dan utang' },
  pengiriman: { title: 'Pengiriman', sub: 'Surat jalan, driver, kurir, dan konfirmasi penerimaan' },
  penjualan: { title: 'Penjualan', sub: 'Faktur, pembayaran, dan retur' },
  pembayaran: { title: 'Pembayaran', sub: 'Piutang, status bayar, dan riwayat penerimaan' },
  pesanan: { title: 'Pesanan Penjualan', sub: 'Pesanan sebelum menjadi faktur — stok belum keluar' },
  proyek: { title: 'Proyek', sub: 'Reservasi material sampai serah terima' },
  pelanggan: { title: 'Pelanggan', sub: 'CRM, buku sample, deposit, dan riwayat' },
  pemasok: { title: 'Master Supplier', sub: 'Supplier bersama dua PT, kontak, rekening bank, dan performa' },
  sampel: { title: 'Buku Sample & Deposit', sub: 'Stok buku sample pabrik per koleksi, distribusi, konversi, dan deposit' },
  katalog: { title: 'Katalog', sub: 'Daftar produk dan harga untuk pelanggan — cetak/PDF' },
  opname: { title: 'Stock Opname', sub: 'Hitung buta, review, dan penyesuaian' },
  laporan: { title: 'Laporan', sub: 'Saldo saat ini dan riwayat — bukan buku besar' },
  master: { title: 'Produk & Varian', sub: 'Produk induk, varian, dan buku sample per koleksi' },
  pengaturan: { title: 'Pengaturan', sub: 'Akun, PIN, pengguna, peran, dan preferensi' },
  panduan: { title: 'Panduan', sub: 'Langkah input untuk setiap proses bisnis' },
  simulasi: { title: 'Simulasi Data', sub: 'Dataset terpisah untuk uji alur' },
};

const ROLE_LABEL = {
  manager: 'Manajer',
  operator: 'Operator Gudang',
  sales: 'Sales / CS',
  driver: 'Driver / Transport',
};

export function countsFor(db, { role = null, userId = null } = {}) {
  const driverId = role === 'driver' ? ((db.drivers ?? []).find((d) => d.userId === userId)?.id ?? null) : null;
  return {
    transfer: pendingApprovals(db).length + lateTransfers(db).length,
    opname: activeSessions(db).length,
    pengiriman: (db.deliveries ?? []).filter((d) => d.status === 'delivered'
      && (role !== 'driver' || d.driverId === driverId)).length,
  };
}

export function renderShell(ctx, contentHtml) {
  const { db, ui, role, user, dataset, simulation } = ctx;
  const company = (db.companies ?? []).find((c) => c.id === ctx.companyId);
  const roleLabel = user?.jobTitle || ROLE_LABEL[role] || role;
  const prefs = settingsOf(db);
  const advanced = isAdvancedMode(db);
  const counts = countsFor(db, { role, userId: user?.id });
  const activeWh = ui.warehouseId === 'all' ? null : byId(db.warehouses, ui.warehouseId);
  const lang = ui.lang === 'en' ? 'en' : 'id';
  const reminders = role === 'manager' || role === 'sales' ? paymentReminders(db).filter((r) => r.due) : [];
  const cloudOn = dataset !== 'sim' && cloudConfigured(readCloudConfig());
  const cloud = cloudStatus();
  const cloudLabelOf = (s) => {
    if (s.state === 'ok') return `Cloud rev ${s.revision || 0}`;
    if (s.state === 'syncing') return 'Sync…';
    if (s.state === 'conflict') return 'Konflik sync';
    if (s.state === 'error') return 'Sync gagal';
    return 'Cloud siap';
  };
  const cloudDotOf = (s) => (s.state === 'ok' ? 'ok' : s.state === 'syncing' ? 'syncing' : s.state === 'error' || s.state === 'conflict' ? 'error' : '');
  const cloudLabel = cloudLabelOf(cloud);
  const cloudDot = cloudDotOf(cloud);
  const canSee = (item) => canAccess(role, item.id)
    && (!ADVANCED_VIEWS.has(item.id) || advanced)
    && (item.id !== 'pesanan' || prefs.salesOrderEnabled)
    && (item.id !== 'produksi' || prefs.productionEnabled);
  const isActive = (item) => ctx.route.name === item.id;
  const countFor = (item) => (item.id === 'transfer' ? counts.transfer
    : item.id === 'opname' ? counts.opname
      : item.id === 'pengiriman' ? counts.pengiriman : 0);
  const leafHtml = (item, className = 'nav-link') => {
    const count = countFor(item);
    return `<a class="${className}" href="${esc(item.href ?? `#/${item.id}`)}" ${isActive(item) ? 'aria-current="page"' : ''}>
      ${icon(item.icon)}
      <span>${esc(item.label)}</span>
      ${count ? `<span class="nav-count">${count}</span>` : ''}
    </a>`;
  };
  const navHtml = NAV.map((group) => {
    const items = group.items.map((item) => {
      if (!item.children) return canSee(item) ? leafHtml(item) : '';
      const children = item.children.filter(canSee);
      if (!children.length) return '';
      const childActive = children.some(isActive);
      if (childActive) openNavGroups.add(item.key);
      const open = openNavGroups.has(item.key);
      return `<div class="nav-folder${open ? ' open' : ''}">
        <button class="nav-parent" type="button" data-nav-toggle="${esc(item.key)}" aria-expanded="${open}" aria-controls="nav-folder-${esc(item.key)}">
          ${icon(item.icon)}
          <span>${esc(item.label)}</span>
          ${icon('chevron', 'ico nav-chevron')}
        </button>
        <div class="nav-children" id="nav-folder-${esc(item.key)}">
          ${children.map((child) => leafHtml(child, 'nav-link nav-sublink')).join('')}
        </div>
      </div>`;
    }).filter(Boolean);
    if (!items.length) return '';
    const groupLabel = group.group ?? group.items.map((item) => item.label).join(' / ');
    return `<nav class="nav-group" aria-label="${esc(groupLabel || 'Utama')}">
      ${group.group ? `<span class="nav-label">${esc(group.group)}</span>` : ''}
      ${items.join('')}
    </nav>`;
  }).join('');

  const banner = dataset === 'sim' ? `
    <div class="sim-banner" role="status">
      ${icon('flask')}
      <div><strong>MODE SIMULASI</strong> — data terpisah; data utama tidak berubah.</div>
      <div class="row">
        ${advanced ? `<a class="btn btn-sm" href="#/simulasi">Panel simulasi</a>` : ''}
        <button class="btn btn-sm" type="button" data-action="exit-sim">Kembali ke data utama</button>
      </div>
    </div>` : '';
  const storageBanner = storage.lastError ? `
    <div class="notice notice-danger" role="alert" style="margin:0 0 12px">
      ${icon('alert')}<div><strong>Penyimpanan lokal gagal.</strong> Perubahan terakhir belum tersimpan di perangkat ini. Segera ekspor backup JSON dari Pengaturan → Data dan hapus foto/lampiran lama, lalu muat ulang.</div>
    </div>` : '';
  const conflictBanner = cloud.state === 'conflict' ? `
    <div class="notice notice-warn" role="alert" style="margin:0 0 12px">
      ${icon('alert')}<div><strong>Konflik sinkron cloud.</strong> ${esc(cloud.message)} <button class="btn btn-sm" type="button" data-action="resolve-conflict">Pilih tindakan</button></div>
    </div>` : '';
  const defaultPin = user ? (isServerAuth() ? Boolean(user.defaultPin) : Boolean(pinStatus(user.id)?.defaultPin)) : false;
  const pinBanner = defaultPin ? `
    <div class="notice notice-warn" role="status" data-default-pin-banner style="margin:0 0 12px">
      ${icon('alert')}<div><strong>PIN default masih aktif.</strong> Wajib ganti PIN melalui menu Akun sebelum perangkat dipakai bersama. <button class="btn btn-sm" type="button" data-action="account">Ganti PIN sekarang</button></div>
    </div>` : '';

  return `
    <div class="layout">
      <aside class="sidebar" id="sidebar" aria-label="Navigasi utama">
        <a class="brand" href="#/ringkasan">
          <img src="/assets/lavishome-mark.svg" alt="" width="38" height="38" />
          <span class="brand-word"><strong>lavishome</strong><span>Gudang tekstil</span></span>
        </a>
        ${navHtml}
        <div class="sidebar-foot">
          <strong>${esc(company?.name ?? db.meta.company)}</strong>
          <p>${dataset === 'sim' ? 'Dataset simulasi — aman untuk dicoba.' : cloudConfigured(readCloudConfig()) ? 'Tersinkron ke cloud Neon.' : 'Demo lokal. Data tersimpan di perangkat ini.'}</p>
          <button class="version-link" type="button" data-action="open-changelog" title="Lihat riwayat versi">v${esc(APP_VERSION)} · ${esc(roleLabel)} · Mode ${esc(modeLabel(db))}</button>
        </div>
      </aside>

      <div class="drawer-scrim" id="nav-scrim" hidden></div>

      <div class="main">
        <header class="topbar">
          <button class="hamburger" type="button" data-action="toggle-nav" aria-label="Buka navigasi" aria-expanded="false" aria-controls="sidebar">
            ${icon('menu')}
          </button>
          <div class="topbar-title">
            <strong>${esc(ROUTE_META[ctx.route.name]?.title ?? 'Lavishome')}</strong>
            <span>${esc(ROUTE_META[ctx.route.name]?.sub ?? '')}</span>
          </div>
          <div class="topbar-actions">
            <div class="warehouse-pick" title="Gudang aktif">
              ${icon('pin')}
              <label class="sr-only" for="warehouse-select">Gudang aktif</label>
              <select id="warehouse-select" data-action="warehouse-select">
                ${activeWarehouses(db)
                  .filter((w) => !ctx.companyId || (w.companyId ?? 'co-jkt') === ctx.companyId)
                  .map((w) => `<option value="${w.id}" ${ui.warehouseId === w.id ? 'selected' : ''}>${esc(w.code)} · ${esc(w.name.replace('Gudang ', ''))} · ${esc((db.companies ?? []).find((c) => c.id === w.companyId)?.code ?? '')}</option>`).join('')}
              </select>
            </div>
            ${role === 'manager' ? `<button class="btn ${advanced ? 'btn-copper' : 'btn-ghost'} btn-sm hide-sm" type="button" data-action="toggle-mode" title="Ganti mode operasi">${icon('layers')} Mode ${esc(modeLabel(db))}</button>` : ''}
            ${advanced ? `<button class="btn ${dataset === 'sim' ? 'btn-copper' : 'btn-navy'} btn-sm hide-sm" type="button" data-action="open-sim">
              ${icon('flask')} ${dataset === 'sim' ? 'Simulasi aktif' : 'Simulasi Data'}
            </button>` : ''}
            ${cloudOn ? `<button class="btn btn-sm btn-ghost cloud-chip hide-sm" type="button" data-action="cloud-sync" title="${esc(cloud.message || 'Sinkronkan semua data ke cloud')} · klik untuk sinkron sekarang">
              <span class="cloud-dot ${cloudDot}" data-cloud-dot></span>${icon('refresh')} <span data-cloud-label>${esc(cloudLabel)}</span>
            </button>` : ''}
            <button class="lang-switch" type="button" data-action="toggle-lang" title="Ganti bahasa" aria-label="Ganti bahasa: ID / EN" aria-pressed="${lang === 'en'}">
              <span class="${lang === 'id' ? 'active' : ''}">ID</span> / <span class="${lang === 'en' ? 'active' : ''}">EN</span>
            </button>
            ${role === 'manager' || role === 'sales' ? (() => {
              const count = reminders.length;
              const label = `Notifikasi${count ? ` ${count}` : ''}`;
              return `<button class="account-btn" type="button" data-action="notifications" title="Pusat notifikasi" aria-label="${esc(label)}">
                <span class="avatar" aria-hidden="true">${icon('bell')}</span>
                <span class="hide-sm">Notifikasi</span>
                ${count ? `<span class="nav-count">${count}</span>` : ''}
              </button>`;
            })() : ''}
            <button class="account-btn" type="button" data-action="account" title="Akun ${esc(ctx.user.name)}">
              <span class="avatar">${esc(ctx.user.name.split(' ').slice(0, 2).map((n) => n[0]).join(''))}</span>
              <span class="hide-sm">${esc(ctx.user.name.split(' ')[0])}</span>
            </button>
          </div>
        </header>
        ${banner}
        ${pinBanner}
        ${conflictBanner}
        ${storageBanner}
        <main id="main" class="content" tabindex="-1">
          ${contentHtml}
        </main>
        <nav class="bottom-nav" aria-label="Navigasi cepat">
          <a href="#/ringkasan" ${ctx.route.name === 'ringkasan' ? 'aria-current="page"' : ''}>${icon('home')}<span>Beranda</span></a>
          <a href="#/tugas" ${ctx.route.name === 'tugas' ? 'aria-current="page"' : ''}>${icon('listCheck')}<span>Tugas</span></a>
          <button class="bottom-nav-qr" type="button" data-action="mobile-qr" aria-label="Scan QR">${icon('scan')}<span>QR</span></button>
          ${role === 'driver'
            ? `<a href="#/pengiriman" ${ctx.route.name === 'pengiriman' ? 'aria-current="page"' : ''}>${icon('truck')}<span>Kirim</span></a>`
            : `<a href="#/stok" ${ctx.route.name === 'stok' ? 'aria-current="page"' : ''}>${icon('box')}<span>Stok</span></a>`}
          <button type="button" data-action="account">${icon('users')}<span>Akun</span></button>
        </nav>
      </div>
    </div>`;
}

export function openNotificationCenter(ctx) {
  const { db } = ctx;
  const all = paymentReminders(db).filter((r) => r.due);
  const rows = all.map((row) => {
    const phone = row.customer?.whatsapp || row.customer?.phone || '';
    const message = buildPaymentReminderMessage(db, row.invoice, row.customer);
    const waUrl = whatsappReminderUrl(phone, message);
    return `<div class="card card-pad" style="margin-bottom:10px">
      <div class="row-between" style="gap:10px;flex-wrap:wrap">
        <div>
          <div class="row" style="gap:6px;flex-wrap:wrap"><strong class="mono">${esc(row.invoice.id)}</strong>${`<span class="badge badge-${row.tone === 'danger' ? 'danger' : row.tone === 'warn' ? 'warn' : 'info'} no-dot">${esc(row.label)}</span>`}</div>
          <div class="small strong">${esc(row.customer?.name ?? row.invoice.customerName)}</div>
          <div class="xs muted">Jatuh tempo ${esc(row.invoice.dueDate)} · sisa ${fmt.money(row.outstanding)}${row.overdue ? ` · lewat ${row.overdue} hari` : row.daysLeft === 0 ? ' · hari ini' : ` · ${row.daysLeft} hari lagi`}</div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          ${waUrl
            ? `<a class="btn btn-sm btn-primary" href="${esc(waUrl)}" target="_blank" rel="noopener">${icon('phone')} Kirim Pengingat WhatsApp</a>`
            : `<button class="btn btn-sm" type="button" disabled title="Nomor WhatsApp customer belum diisi">${icon('phone')} WhatsApp</button>`}
          <a class="btn btn-sm" href="#/pembayaran?tab=masuk" data-notif-close>Buka Pembayaran</a>
        </div>
      </div>
    </div>`;
  }).join('');
  const body = all.length
    ? `<div class="notice notice-info" style="margin-bottom:12px">${icon('bell')}<div><strong>${all.length} pengingat pembayaran customer.</strong> Aturan: H-3 sebelum jatuh tempo, saat jatuh tempo, dan setiap 7 hari setelah lewat jatuh tempo.</div></div>${rows}`
    : `<div class="empty">${icon('checkCircle')}<strong>Tidak ada pengingat jatuh tempo hari ini</strong><p>Pengingat muncul H-3 sebelum jatuh tempo, saat jatuh tempo, dan setiap 7 hari bila lewat jatuh tempo.</p></div>`;
  openModal({
    title: 'Pusat Notifikasi',
    description: 'Pengingat pembayaran customer dan tombol cepat WhatsApp.',
    wide: true,
    cancelLabel: 'Tutup',
    submitLabel: 'Selesai',
    body,
    onMount(form, close) {
      form.querySelectorAll('[data-notif-close]').forEach((link) => link.addEventListener('click', () => close()));
    },
    onSubmit(form, close) { close(); },
  });
}

function openAccount(ctx) {
  const user = ctx.user;
  const mins = Math.max(0, Math.round(sessionRemainingMs() / 60000));
  openModal({
    title: 'Akun & keamanan',
    description: isServerAuth() ? 'PIN dan sesi diverifikasi di server.' : 'Mode lokal demo: PIN tersimpan di browser ini.',
    submitLabel: 'Simpan PIN baru',
    body: `
      <div class="account-meta">
        <div class="row-between"><span>Nama</span><strong>${esc(user.name)}</strong></div>
        <div class="row-between"><span>Peran</span><strong>${esc(user.jobTitle || ROLE_LABEL[user.role])}</strong></div>
        <div class="row-between"><span>PT</span><strong>${esc((ctx.db.companies ?? []).find((c) => c.id === user.companyId)?.name ?? '—')}</strong></div>
        <div class="row-between"><span>Sesi berakhir</span><span>${mins} menit lagi</span></div>
        <div class="row-between"><span>Autentikasi</span><span>${isServerAuth() ? 'Server (cookie HttpOnly)' : 'Lokal demo'}</span></div>
      </div>
      <hr class="divider" />
      <h3>Ganti PIN</h3>
      <div class="form-grid" style="margin-top:8px">
        ${field('PIN saat ini', `<input class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" name="pinCurrent" />`)}
        ${field('PIN baru', `<input class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" name="pinNext" />`)}
        ${field('Ulangi PIN baru', `<input class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" name="pinRepeat" />`)}
      </div>
      <p class="xs muted" style="margin-top:8px">4–6 angka. Hindari 1234, 0000, atau angka berulang.</p>
    `,
    extraFooter: `<button class="btn btn-danger" type="button" data-logout>${icon('logout')} Keluar</button>`,
    onMount(form) {
      form.querySelector('[data-logout]')?.addEventListener('click', () => {
        closeModal();
        logout();
        goToLogin();
      });
    },
    onSubmit: async (form, close) => {
      if (form.pinNext.value !== form.pinRepeat.value) throw new Error('Ulangi PIN baru dengan benar.');
      await changePin(user.id, form.pinCurrent.value, form.pinNext.value);
      close();
      toast('PIN diperbarui. Gunakan PIN baru pada login berikutnya.', { tone: 'success' });
      ctx.store.emit();
    },
  });
}

function goToLogin() {
  const target = '#/login';
  if (window.location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else window.location.hash = target;
}

function openMobileQr(ctx) {
  const counting = activeSessions(ctx.db).filter((session) => session.status === 'counting');
  const session = counting.find((row) => row.warehouseId === ctx.ui.warehouseId)
    ?? counting.find((row) => byId(ctx.db.warehouses, row.warehouseId)?.companyId === ctx.companyId)
    ?? counting[0]
    ?? null;
  openQrScanner({
    title: session ? `Scan opname ${session.id}` : 'Scan QR stok',
    description: session
      ? 'Scan QR roll untuk menandai ada dan/atau mengisi meter opname.'
      : 'Scan QR roll untuk melihat stok, lot, dan sisa meter.',
    onResult(raw) {
      const id = String(raw).match(/\/scan\/([^/?#]+)/)?.[1] ?? String(raw).trim().toUpperCase();
      const roll = (ctx.db.rolls ?? []).find((row) => row.id.toUpperCase() === id.toUpperCase());
      if (!roll) return { ok: false, message: `Roll ${id} tidak ditemukan di stok.` };
      if (session) {
        const line = session.lines.find((row) => row.rollId === roll.id);
        if (!line) return { ok: false, message: `Roll ${roll.id} tidak ada di sesi opname ${session.id}.` };
        setTimeout(() => openQuickOpname(ctx, session, line), 120);
        return { ok: true };
      }
      setTimeout(() => openRollLookup(ctx, roll), 120);
      return { ok: true };
    },
  });
}

function openQuickOpname(ctx, session, line) {
  const roll = byId(ctx.db.rolls, line.rollId);
  const sku = byId(ctx.db.skus, line.skuId);
  const warehouse = byId(ctx.db.warehouses, roll?.warehouseId);
  const defaultMm = line.countedMm ?? line.expectedMm;
  openModal({
    title: `Konfirmasi opname ${line.rollId}`,
    description: 'Periksa roll/lot, lalu sesuaikan meter bila perlu.',
    submitLabel: 'Simpan ke opname',
    autoFocus: false,
    body: `
      <div class="card card-pad" style="background:var(--ivory-50);margin-bottom:12px">
        <div class="row-between"><span class="muted">Roll</span><strong class="mono">${esc(line.rollId)}</strong></div>
        <div class="row-between"><span class="muted">Lot</span><strong class="mono">${esc(line.lot)}</strong></div>
        <div class="row-between"><span class="muted">Koleksi / motif</span><strong>${esc(sku?.collectionName ?? '—')} · ${esc(sku?.colourName || sku?.colourCode || '—')}</strong></div>
        <div class="row-between"><span class="muted">Lokasi</span><strong>${esc(warehouse?.code ?? '—')} / ${esc(roll?.bin || '—')}</strong></div>
        <div class="row-between"><span class="muted">Meter sistem / default</span><strong>${fmtMetres(line.expectedMm)}</strong></div>
      </div>
      ${field('Hasil', `<select class="select" name="mode">
        <option value="present" ${line.present === false ? '' : 'selected'}>Ada</option>
        <option value="absent" ${line.present === false ? 'selected' : ''}>Tidak ada</option>
      </select>`)}
      ${field('Meter fisik (bisa diubah)', `<input class="input" name="meter" inputmode="decimal" value="${defaultMm > 0 ? esc(String(defaultMm / 1000).replace('.', ',')) : ''}" placeholder="Contoh: 58,5" />`, { hint: 'Default dari meter sistem. Ubah kapan saja sebelum menyimpan.' })}
      <div class="notice notice-info">${icon('alert')}<div>Sesi ${esc(session.id)} · putaran ${session.countRound ?? 1}. Penghitung: ${esc(ctx.user.name)}. Opname tidak membuat RL/lot baru.</div></div>
      <div class="row" style="margin-top:10px"><a class="btn btn-sm" href="#/opname/${session.id}">Buka sesi opname</a></div>
    `,
    onSubmit(form, close) {
      const absent = form.mode.value === 'absent';
      const raw = String(form.meter.value ?? '').trim();
      const countedMm = absent ? 0 : (raw ? parseM(raw) : null);
      if (!absent && raw && !(countedMm > 0)) throw new Error('Meter fisik harus lebih dari 0, atau kosongkan untuk menandai ada tanpa meter.');
      ctx.store.update((db) => saveCounts(db, {
        sessionId: session.id,
        counts: [{ rollId: line.rollId, countedMm, present: absent ? false : true }],
        user: ctx.user,
      }));
      close();
      toast(`${line.rollId} ${absent ? 'ditandai tidak ada' : countedMm ? `= ${fmtMetres(countedMm)}` : 'ditandai ada'}.`, { tone: 'success' });
      if (ctx.route.name !== 'opname') window.location.hash = `#/opname/${session.id}`;
    },
  });
}

function fmtMetres(mm) {
  return `${(Number(mm) / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} m`;
}

function openRollLookup(ctx, roll) {
  const sku = byId(ctx.db.skus, roll.skuId);
  const warehouse = byId(ctx.db.warehouses, roll.warehouseId);
  openModal({
    title: `Stok ${roll.id}`,
    description: `${sku?.collectionName ?? ''} · ${sku?.colourName || sku?.colourCode || ''}`,
    submitLabel: 'Buka detail roll',
    autoFocus: false,
    body: `
      <div class="stack-sm">
        <div class="row-between"><span class="muted">Lot</span><strong class="mono">${esc(roll.lot)}</strong></div>
        <div class="row-between"><span class="muted">Lokasi</span><strong>${esc(warehouse?.code ?? '—')} / ${esc(roll.bin || '—')}</strong></div>
        <div class="row-between"><span class="muted">Panjang saat ini</span><strong>${fmtMetres(roll.currentMm)}</strong></div>
        <div class="row-between"><span class="muted">Tersedia</span><strong>${fmtMetres(Number(roll.currentMm) - Number(roll.reservedMm || 0))}</strong></div>
        <div class="row-between"><span class="muted">Status</span><strong>${esc(roll.status)}</strong></div>
      </div>
      <div class="notice notice-info" style="margin-top:12px">${icon('alert')}<div>Tidak ada sesi opname aktif. Scan ini hanya menampilkan stok; buka detail roll untuk riwayat lengkap.</div></div>
    `,
    onSubmit(form, close) {
      close();
      window.location.hash = `#/stok/${roll.id}`;
    },
  });
}

let cloudUiSubscribed = false;


function openCloudConflict() {
  const current = cloudStatus();
  if (current.state !== 'conflict') return;
  const info = current.conflict ?? {};
  openModal({
    title: 'Konflik sinkron cloud',
    description: 'Data cloud berubah sejak perangkat ini terakhir sinkron. Pilih salah satu — tidak ada yang ditimpa otomatis.',
    submitLabel: 'Tarik data cloud',
    cancelLabel: 'Batal',
    wide: true,
    extraFooter: `<button class="btn btn-danger" type="button" data-conflict-local>Timpa dengan data lokal</button>`,
    body: `<div class="notice notice-warn">${icon('alert')}<div><strong>Revisi cloud ${esc(info.revision || current.revision || '—')}</strong>${info.updatedBy ? ` · diubah oleh ${esc(info.updatedBy)}` : ''}${info.updatedAt ? ` · ${esc(new Date(info.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }))}` : ''}.</div></div>
      <p class="small" style="margin-top:10px">Pilih <strong>Tarik data cloud</strong> untuk memakai versi server dan membuang perubahan lokal yang belum terkirim. Pilih <strong>Timpa dengan data lokal</strong> hanya jika Anda yakin data perangkat ini yang benar.</p>`,
    onMount(form, close) {
      form.querySelector('[data-conflict-local]')?.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: 'Timpa cloud dengan data lokal?',
          message: 'Perubahan dari perangkat lain pada revisi cloud terbaru akan digantikan oleh data perangkat ini. Revisi lama tetap tersimpan di riwayat.',
          confirmLabel: 'Timpa cloud',
          tone: 'danger',
        });
        if (!ok) return;
        close();
        const result = await resolveConflictLocal();
        if (result?.state === 'ok') toast(`Data lokal dikirim ke cloud · revisi ${result.revision}`, { tone: 'success' });
        else toast(result?.message || 'Gagal mengirim data lokal', { tone: 'error' });
      });
    },
    async onSubmit(form, close) {
      close();
      const remote = await resolveConflictRemote();
      if (remote) toast(`Data cloud ditarik · revisi ${remote.revision}`, { tone: 'success' });
      else toast(cloudStatus().message || 'Gagal menarik data cloud', { tone: 'error' });
    },
  });
}

export function mountShell(ctx) {
  if (!cloudUiSubscribed) {
    cloudUiSubscribed = true;
    subscribeCloud((status) => {
      const label = status.state === 'ok' ? `Cloud rev ${status.revision || 0}` : status.state === 'syncing' ? 'Sync…' : status.state === 'conflict' ? 'Konflik sync' : status.state === 'error' ? 'Sync gagal' : 'Cloud siap';
      const dot = status.state === 'ok' ? 'ok' : status.state === 'syncing' ? 'syncing' : status.state === 'error' || status.state === 'conflict' ? 'error' : '';
      document.querySelectorAll('[data-cloud-label]').forEach((el) => { el.textContent = label; });
      document.querySelectorAll('[data-cloud-dot]').forEach((el) => { el.className = `cloud-dot ${dot}`; });
    });
  }
  const sidebar = document.getElementById('sidebar');
  const scrim = document.getElementById('nav-scrim');
  const toggle = document.querySelector('[data-action="toggle-nav"]');

  const setNav = (open, { restoreFocus = true } = {}) => {
    if (!sidebar) return;
    sidebar.classList.toggle('open', open);
    if (scrim) scrim.hidden = !open;
    const main = document.getElementById('main');
    if (main) {
      if (open) main.setAttribute('inert', '');
      else main.removeAttribute('inert');
    }
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Tutup navigasi' : 'Buka navigasi');
    }
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) sidebar.querySelector('a, button')?.focus();
    else if (restoreFocus) toggle?.focus();
  };

  toggle?.addEventListener('click', () => setNav(!sidebar.classList.contains('open')));
  scrim?.addEventListener('click', () => setNav(false));
  sidebar?.querySelectorAll('[data-nav-toggle]').forEach((btn) => btn.addEventListener('click', () => {
    const folder = btn.closest('.nav-folder');
    if (!folder) return;
    const key = btn.dataset.navToggle;
    const open = !folder.classList.contains('open');
    folder.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) openNavGroups.add(key);
    else openNavGroups.delete(key);
  }));
  sidebar?.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', () => setNav(false, { restoreFocus: false })));
  if (window.__lajurNavKey) document.removeEventListener('keydown', window.__lajurNavKey);
  window.__lajurNavKey = (e) => {
    if (!sidebar?.classList.contains('open')) return;
    if (e.key === 'Escape') { setNav(false); return; }
    if (e.key === 'Tab') {
      const focusables = [...sidebar.querySelectorAll('a, button')].filter((el) => !el.disabled && el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!sidebar.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', window.__lajurNavKey);

  document.querySelector('[data-action="warehouse-select"]')?.addEventListener('change', (e) => {
    ctx.store.setUi({ warehouseId: e.target.value });
  });
  document.querySelectorAll('[data-action="toggle-mode"]').forEach((btn) => btn.addEventListener('click', () => {
    const next = isAdvancedMode(ctx.db) ? 'simple' : 'advanced';
    ctx.store.update((db) => saveSettings(db, { uiMode: next }, ctx.user));
    toast(next === 'advanced'
      ? 'Mode Lanjutan aktif: laporan, master data, dokumen pajak/pengiriman, impor, WIP/Pesanan tersedia bila diaktifkan.'
      : 'Mode Sederhana aktif: hanya operasi dasar yang ditampilkan.',
    { tone: 'success' });
  }));
  document.querySelectorAll('[data-action="toggle-lang"]').forEach((btn) => btn.addEventListener('click', () => {
    const next = (ctx.ui.lang === 'en') ? 'id' : 'en';
    ctx.store.setUi({ lang: next });
  }));
  document.querySelectorAll('[data-action="cloud-sync"]').forEach((btn) => btn.addEventListener('click', async () => {
    if (cloudStatus().state === 'conflict') { openCloudConflict(); return; }
    toast('Menyinkronkan data ke cloud…', { tone: 'info' });
    await syncNow();
    const after = cloudStatus();
    if (after.state === 'ok') toast(`Tersinkron ke cloud · revisi ${after.revision}`, { tone: 'success' });
    else if (after.state === 'conflict') openCloudConflict();
    else if (after.state === 'error') toast(after.message || 'Gagal sinkron ke cloud', { tone: 'error' });
  }));
  document.querySelectorAll('[data-action="resolve-conflict"]').forEach((btn) => btn.addEventListener('click', () => openCloudConflict()));
  document.querySelectorAll('[data-action="notifications"]').forEach((btn) => btn.addEventListener('click', () => openNotificationCenter(ctx)));
  document.querySelectorAll('[data-action="account"]').forEach((btn) => btn.addEventListener('click', () => openAccount(ctx)));
  document.querySelectorAll('[data-action="mobile-qr"]').forEach((btn) => btn.addEventListener('click', () => openMobileQr(ctx)));
  document.querySelectorAll('[data-action="open-changelog"]').forEach((btn) => btn.addEventListener('click', () => openChangelog()));
  document.querySelectorAll('[data-action="open-sim"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (ctx.dataset === 'sim') window.location.hash = '#/simulasi';
      else ctx.openSimulationPrompt();
    }),
  );
  document.querySelectorAll('[data-action="exit-sim"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      ctx.store.switchDataset('main');
      toast('Kembali ke data utama. Dataset simulasi tetap tersimpan.', { tone: 'success' });
    }),
  );
}
