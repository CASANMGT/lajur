/** Hash router + error boundary. */

import store, { storage } from '../data/store.js';
import { ROLE_HOME, detectServerAuth, ensureAccounts, isServerAuth, sessionUser } from '../data/auth.js';
import { setCloudServerMode } from '../data/cloud.js';
import { startCloudSync } from '../data/cloud-sync.js';
import { dashboardMetrics } from '../domain/reports.js';
import { invoiceOutstanding } from '../domain/sales.js';
import { renderShell, mountShell, ROUTE_META, canAccess } from './shell.js';
import { ADVANCED_VIEWS, isAdvancedMode } from '../domain/features.js';
import { icon, toast, closeModal, openImagePreview, esc } from './dom.js';
import { applyLanguage, observeLanguage, setLanguage, translateText } from './i18n.js';
import * as login from './views/login.js';
import * as dashboard from './views/dashboard.js';
import * as inventory from './views/inventory.js';
import * as movements from './views/movements.js';
import * as transfers from './views/transfers.js';
import * as purchasing from './views/purchasing.js';
import * as sales from './views/sales.js';
import * as payments from './views/payments.js';
import * as projects from './views/projects.js';
import * as customers from './views/customers.js';
import * as suppliers from './views/suppliers.js';
import * as opname from './views/opname.js';
import * as reports from './views/reports.js';
import * as master from './views/master.js';
import * as simulation from './views/simulation.js';
import * as tasks from './views/tasks.js';
import * as samples from './views/samples.js';
import * as settings from './views/settings.js';
import * as orders from './views/orders.js';
import * as production from './views/production.js';
import * as deliveries from './views/deliveries.js';
import * as catalog from './views/catalog.js';
import * as guide from './views/guide.js';
import * as scan from './views/scan.js';

const VIEWS = {
  ringkasan: dashboard,
  tugas: tasks,
  produksi: production,
  stok: inventory,
  pergerakan: movements,
  transfer: transfers,
  pembelian: purchasing,
  pengiriman: deliveries,
  penjualan: sales,
  pembayaran: payments,
  pesanan: orders,
  proyek: projects,
  pelanggan: customers,
  pemasok: suppliers,
  sampel: samples,
  katalog: catalog,
  scan,
  opname,
  laporan: reports,
  master,
  pengaturan: settings,
  panduan: guide,
  simulasi: simulation,
};

export function parseHash(hash = window.location.hash) {
  const raw = hash.replace(/^#\/?/, '') || 'ringkasan';
  const [path, search = ''] = raw.split('?');
  const [name, id = null] = path.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(search));
  return { name: VIEWS[name] ? name : 'ringkasan', id, query };
}

function ctxFor(route, user = sessionUser(store.state.db.users)) {
  const state = store.state;
  const role = user.role;
  const db = store.db;
  const companyId = user.companyId ?? (db.warehouses ?? []).find((w) => w.id === state.ui.warehouseId)?.companyId ?? 'co-jkt';
  const company = (db.companies ?? []).find((c) => c.id === companyId) ?? null;
  return {
    db,
    ui: state.ui,
    role,
    user,
    companyId,
    company,
    dataset: state.dataset,
    route,
    store,
    helpers: {
      outstanding: invoiceOutstanding,
    },
    get metrics() {
      return dashboardMetrics(db, { warehouseId: state.ui.warehouseId, companyId: user.companyId ?? null });
    },
    openSimulationPrompt: () => simulation.openSimulationPrompt(ctxFor(route, user)),
  };
}

function errorPanel(err) {
  return `
    <div class="error-box" role="alert">
      <h3>Layar gagal dirender</h3>
      <p class="small">${esc(err?.message ?? 'Kesalahan tidak dikenal.')}</p>
      <details class="small" style="margin-top:8px"><summary>Detail teknis</summary><pre>${esc(String(err?.stack ?? '').slice(0, 600))}</pre></details>
      <button class="btn btn-sm" type="button" data-action="reload-app" style="margin-top:12px">Muat ulang aplikasi</button>
    </div>`;
}

function maybeRemindBackup(user) {
  if (!isServerAuth() || !user || user.role !== 'manager') return;
  try {
    const last = Number(localStorage.getItem('lajur.v2.backup.lastAt') || 0);
    const week = 7 * 24 * 3600_000;
    if (last && Date.now() - last < week) return;
    const today = new Date().toISOString().slice(0, 10);
    if (sessionStorage.getItem('lajur.v2.backup.reminded') === today) return;
    sessionStorage.setItem('lajur.v2.backup.reminded', today);
    toast('Unduh backup JSON dari Pengaturan → Data untuk menyimpan salinan lokal data operasional.', {
      title: 'Pengingat backup',
      tone: 'info',
    });
  } catch { /* storage optional */ }
}

export function renderApp() {
  const app = document.getElementById('app');
  setLanguage(store.ui?.lang ?? 'id');
  const users = store.db.users.filter((u) => u.active !== false);
  const user = sessionUser(store.db.users);
  const scanRoute = parseHash();

  // Public QR landing: show stock status even when logged out.
  if (scanRoute.name === 'scan') {
    scan.renderScan(app, scanRoute, user);
    return;
  }

  if (!user) {
    closeModal();
    try {
      app.innerHTML = login.render({ users, serverMode: isServerAuth() });
      applyLanguage(document.body);
      login.mount({
        users: store.db.users,
        serverMode: isServerAuth(),
        onAuthenticated: (u) => {
          const companyWarehouse = store.db.warehouses.find((w) => w.companyId === (u.companyId ?? 'co-jkt') && w.active !== false);
          store.setUi({ role: u.role, warehouseId: companyWarehouse?.id ?? store.ui.warehouseId }, { rerender: false });
          if (isServerAuth()) {
            startCloudSync();
            maybeRemindBackup(u);
          }
          const home = ROLE_HOME[u.role] ?? '#/ringkasan';
          // Keep a scanned roll deep-link (QR) or other intended page.
          const current = window.location.hash;
          const target = current && !['#/masuk', '#/login', '#/ringkasan'].includes(current)
            ? current
            : home;
          if (window.location.hash === target) renderApp();
          else window.location.hash = target;
        },
      });
      document.title = `${translateText('Masuk')} - Lavishome`;
    } catch (err) {
      console.error(err);
      app.innerHTML = `<div class="content">${errorPanel(err)}</div>`;
    }
    return;
  }

  const route = parseHash();
  // Legacy route redirects.
  if (window.location.hash.startsWith('#/katalog') && canAccess(user.role, 'master')) {
    window.location.hash = '#/master?tab=produk';
    return;
  }
  if (route.name === 'sampel') {
    window.location.hash = '#/penjualan?tab=sampel';
    return;
  }
  if (route.name === 'proyek') {
    window.location.hash = '#/ringkasan';
    return;
  }
  if (route.name === 'pembelian' && route.query?.tab === 'tagihan') {
    window.location.hash = '#/pembayaran?tab=keluar';
    return;
  }
  if (route.name === 'pembelian' && route.query?.tab === 'pemasok') {
    if (window.location.hash !== '#/pemasok') {
      window.location.hash = '#/pemasok';
      return;
    }
  }
  if (route.name === 'master' && ['driver', 'gudang'].includes(route.query?.tab)) {
    window.location.hash = '#/pengaturan?tab=operasional';
    return;
  }
  if (route.name === 'master' && route.query?.tab === 'data') {
    window.location.hash = '#/pengaturan?tab=data';
    return;
  }
  if (route.name === 'master' && route.query?.tab === 'kategori') {
    window.location.hash = '#/master?tab=produk';
    return;
  }
  if (!canAccess(user.role, route.name)) {
    const home = ROLE_HOME[user.role] ?? '#/ringkasan';
    if (window.location.hash !== home) {
      window.location.hash = home;
      return;
    }
  }
  if (ADVANCED_VIEWS.has(route.name) && !isAdvancedMode(store.db)) {
    const home = ROLE_HOME[user.role] ?? '#/ringkasan';
    if (window.location.hash !== home) {
      window.location.hash = home;
      return;
    }
  }
  if (route.name === 'pesanan' && store.db.settings?.salesOrderEnabled === false) {
    const home = ROLE_HOME[user.role] ?? '#/ringkasan';
    if (window.location.hash !== home) {
      window.location.hash = home;
      return;
    }
  }
  if (route.name === 'produksi' && store.db.settings?.productionEnabled === false) {
    const home = ROLE_HOME[user.role] ?? '#/ringkasan';
    if (window.location.hash !== home) {
      window.location.hash = home;
      return;
    }
  }
  const activeWh = store.db.warehouses.filter((w) => w.active !== false);
  if (store.ui.warehouseId !== 'all' && !activeWh.some((w) => w.id === store.ui.warehouseId)) {
    store.setUi({ warehouseId: activeWh[0]?.id ?? 'all' }, { rerender: false });
  }
  const ctx = ctxFor(route, user);
  const view = VIEWS[route.name];

  let content = '';
  try {
    content = view.render(ctx);
  } catch (err) {
    console.error(err);
    content = errorPanel(err);
  }

  try {
    app.innerHTML = renderShell(ctx, content);
    applyLanguage(document.body);
    mountShell(ctx);
    if (!content.startsWith('<div class="error-box"')) view.mount?.(ctx);
    document.title = `${translateText(ROUTE_META[route.name]?.title ?? 'Lavishome')} - Lavishome`;
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="content">${errorPanel(err)}</div>`;
  }

  document.querySelector('[data-action="reload-app"]')?.addEventListener('click', () => window.location.reload());
}

export function go(hash) {
  if (window.location.hash === hash) {
    renderApp();
    return;
  }
  window.location.hash = hash;
}

export async function start() {
  store.init();
  observeLanguage(() => store.ui?.lang ?? 'id');
  // Server auth is detected once; if the API is absent this stays a local-only
  // device (offline/demo fallback). Cloud sync is never started before login.
  await detectServerAuth();
  setCloudServerMode(isServerAuth());
  if (!isServerAuth()) await ensureAccounts(store.db.users);
  if (!window.location.hash) window.location.hash = '#/ringkasan';
  const user = sessionUser(store.db.users);
  if (user) {
    const companyWarehouse = store.db.warehouses.find((w) => w.companyId === (user.companyId ?? 'co-jkt') && w.active !== false);
    store.setUi({ role: user.role, warehouseId: companyWarehouse?.id ?? store.ui.warehouseId }, { rerender: false });
    if (isServerAuth()) {
      startCloudSync();
      maybeRemindBackup(user);
    }
  }
  store.subscribe(() => renderApp());
  window.addEventListener('hashchange', () => {
    renderApp();
    document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
  });
  window.addEventListener('lajur:storage-error', () => {
    toast('Penyimpanan lokal penuh atau diblokir. Perubahan terakhir belum tersimpan di perangkat — segera ekspor backup JSON dan hapus foto/lampiran lama.', {
      title: 'Penyimpanan lokal gagal',
      tone: 'error',
    });
  });
  document.querySelector('.skip-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    const main = document.getElementById('main');
    main?.focus({ preventScroll: false });
    main?.scrollIntoView({ block: 'start' });
  });
  document.addEventListener('click', (e) => {
    const zoom = e.target.closest?.('[data-zoom]');
    if (!zoom) return;
    e.preventDefault();
    openImagePreview({
      src: zoom.dataset.zoom,
      alt: zoom.getAttribute('alt') || '',
      title: zoom.dataset.zoomTitle || 'Pratinjau gambar',
    });
  });
  document.addEventListener('keydown', (e) => {
    if (!['Enter', ' '].includes(e.key) || !e.target.matches?.('[data-zoom]')) return;
    e.preventDefault();
    openImagePreview({
      src: e.target.dataset.zoom,
      alt: e.target.getAttribute('alt') || '',
      title: e.target.dataset.zoomTitle || 'Pratinjau gambar',
    });
  });
  window.setInterval(() => {
    if (!sessionUser(store.db.users) && !document.querySelector('.auth-screen')) renderApp();
  }, 60_000);
  renderApp();

  if (storage.lastError) {
    toast('Penyimpanan lokal penuh atau diblokir. Perubahan hanya bertahan selama tab terbuka.', { tone: 'error', title: 'Penyimpanan' });
  }
  if (!store.state.db.audit?.length && user) {
    toast('Dataset contoh dimuat. Gunakan Simulasi Data untuk mencoba siklus 60 → 10 → 50.', { title: 'Selamat datang di Lavishome' });
  }
}

if (typeof window !== 'undefined' && document.getElementById('app')) {
  start();
}
