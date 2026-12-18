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
import { applyDynamicStyles, observeDynamicStyles } from '../style-runtime.js';
import { initMapEmbeds } from './views/map-embed.js';
import * as login from './views/login.js';

// Route-level code splitting: only the active view's module is loaded.
const VIEW_LOADERS = {
  ringkasan: () => import('./views/dashboard.js'),
  tugas: () => import('./views/tasks.js'),
  produksi: () => import('./views/production.js'),
  stok: () => import('./views/inventory.js'),
  pergerakan: () => import('./views/movements.js'),
  transfer: () => import('./views/transfers.js'),
  pembelian: () => import('./views/purchasing.js'),
  pengiriman: () => import('./views/deliveries.js'),
  penjualan: () => import('./views/sales.js'),
  pembayaran: () => import('./views/payments.js'),
  pesanan: () => import('./views/orders.js'),
  proyek: () => import('./views/projects.js'),
  pelanggan: () => import('./views/customers.js'),
  pemasok: () => import('./views/suppliers.js'),
  'buku-sample': () => import('./views/samples.js'),
  sampel: () => import('./views/samples.js'),
  katalog: () => import('./views/catalog.js'),
  scan: () => import('./views/scan.js'),
  opname: () => import('./views/opname.js'),
  laporan: () => import('./views/reports.js'),
  master: () => import('./views/master.js'),
  pengaturan: () => import('./views/settings.js'),
  panduan: () => import('./views/guide.js'),
  simulasi: () => import('./views/simulation.js'),
};
const VIEW_NAMES = new Set(Object.keys(VIEW_LOADERS));
const viewCache = new Map();
let renderSeq = 0;

function loadView(name) {
  if (!viewCache.has(name)) {
    viewCache.set(name, VIEW_LOADERS[name]());
  }
  return viewCache.get(name);
}

export function parseHash(hash = window.location.hash) {
  const raw = hash.replace(/^#\/?/, '') || 'ringkasan';
  const [path, search = ''] = raw.split('?');
  const [name, id = null] = path.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(search));
  return { name: VIEW_NAMES.has(name) ? name : 'ringkasan', id, query };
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

function focusSelectorFor(el) {
  if (!el || el === document.body) return '';
  if (el.id) return `#${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id}`;
  for (const attr of ['data-action', 'data-tab', 'data-pay-tab', 'data-pay-sub', 'data-stock-tab', 'data-prod-tab', 'data-edit-product', 'data-edit-sku', 'data-edit-user', 'data-sales-search', 'data-po-search', 'name']) {
    const value = el.getAttribute?.(attr);
    if (value) {
      const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value.replace(/"/g, '\\"');
      return `[${attr}="${escaped}"]`;
    }
  }
  if (el.matches?.('button')) return `button[aria-label="${(el.getAttribute('aria-label') || '').replace(/"/g, '\\"')}"]`;
  return '';
}

function enhanceRenderedDom(route) {
  applyDynamicStyles(document);
  document.querySelectorAll('tr[data-href]').forEach((tr) => {
    if (!tr.hasAttribute('tabindex')) tr.setAttribute('tabindex', '0');
    if (!tr.hasAttribute('role')) tr.setAttribute('role', 'link');
  });
  const tableLabelSeq = new Map();
  document.querySelectorAll('.table-wrap').forEach((wrap) => {
    if (wrap.hasAttribute('tabindex')) return;
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('role', 'region');
    const heading = (wrap.closest('section, .card')?.querySelector('h2, h3')?.textContent
      || wrap.parentElement?.querySelector('.section-title h2')?.textContent || '').trim();
    const prefix = translateText('Tabel data');
    const suffix = translateText('dapat digeser');
    const base = heading ? `${prefix}: ${heading} — ${suffix}` : `${prefix} — ${suffix}`;
    const seen = (tableLabelSeq.get(base) ?? 0) + 1;
    tableLabelSeq.set(base, seen);
    wrap.setAttribute('aria-label', seen > 1 ? `${base} (${seen})` : base);
  });
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    if (tab.tagName === 'BUTTON' && !tab.hasAttribute('type')) tab.setAttribute('type', 'button');
  });

  // Complete tab/pane relationship for top-level tablists.
  const main = document.getElementById('main');
  let tabSeq = 0;
  document.querySelectorAll('[role="tablist"]').forEach((list) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return;
    const listSeq = tabSeq++;
    if (!list.hasAttribute('aria-label')) {
      const heading = main?.querySelector('h1')?.textContent?.trim();
      list.setAttribute('aria-label', heading || 'Navigasi tab');
    }
    const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0];
    const isTopLevelTab = list.parentElement === main && !list.closest('[role="tabpanel"]');
    const fallbackPanelId = list.parentElement?.parentElement?.id || 'main';
    tabs.forEach((tab, index) => {
      if (!tab.id) tab.id = `tab-${route?.name ?? 'view'}-${listSeq}-${index}`;
      tab.tabIndex = tab === active ? 0 : -1;
      tab.setAttribute('aria-selected', String(tab === active));
      tab.setAttribute('aria-controls', isTopLevelTab ? 'main-tabpanel' : (tab.getAttribute('aria-controls') || fallbackPanelId));
    });
    if (isTopLevelTab) {
      let panel = document.getElementById('main-tabpanel');
      if (!panel) {
        panel = document.createElement('div');
        panel.id = 'main-tabpanel';
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('tabindex', '0');
        let anchor = list.nextSibling;
        main.insertBefore(panel, anchor);
        while (anchor) {
          const next = anchor.nextSibling;
          panel.appendChild(anchor);
          anchor = next;
        }
      }
      panel.setAttribute('aria-labelledby', active.id);
    }
  });

  // Non-top-level switcher: Pembayaran Masuk/Keluar gets its own tabpanel.
  const payList = main?.querySelector('.pay-switch');
  if (payList && !document.getElementById('pay-tabpanel')) {
    const tabs = [...payList.querySelectorAll('[role="tab"]')];
    tabs.forEach((tab, index) => {
      if (!tab.id) tab.id = `pay-tab-${tab.dataset.payTab || index}`;
      tab.setAttribute('aria-controls', 'pay-tabpanel');
      tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
    });
    const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0];
    let anchor = payList;
    while (anchor && anchor.parentElement !== main) anchor = anchor.parentElement;
    if (anchor && anchor.parentElement === main) {
      const panel = document.createElement('div');
      panel.id = 'pay-tabpanel';
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('tabindex', '0');
      panel.setAttribute('aria-labelledby', active?.id || '');
      let next = anchor.nextSibling;
      main.insertBefore(panel, next);
      while (next) {
        const following = next.nextSibling;
        panel.appendChild(next);
        next = following;
      }
    }
  }

  // Responsive card fallback for data tables without dedicated mobile-cards.
  document.querySelectorAll('table.data').forEach((table) => {
    if (table.closest('.desktop-table') || table.closest('.modal-wrap') || table.hasAttribute('data-no-cards')) return;
    const headers = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (headers.length < 2) return;
    table.classList.add('stack-mobile');
    table.querySelectorAll('tbody tr').forEach((tr) => {
      const cells = [...tr.children].filter((cell) => cell.tagName === 'TD');
      if (!cells.length) return;
      if (cells.length < 2 || cells.some((td) => td.colSpan > 1)) {
        tr.classList.add('stack-empty');
        return;
      }
      cells.forEach((td) => {
        const label = headers[td.cellIndex];
        if (!label) return;
        const labelText = translateText(label, { safe: true });
        if (!td.hasAttribute('data-label')) td.setAttribute('data-label', labelText);
        if (!td.hasAttribute('aria-label')) {
          const interactive = Boolean(td.querySelector('a, button, input, select, textarea'));
          const text = td.textContent.replace(/\s+/g, ' ').trim();
          if (!interactive && text) td.setAttribute('aria-label', `${labelText}: ${text.slice(0, 180)}`);
          else if (interactive) td.setAttribute('aria-label', labelText);
        }
      });
    });
  });

  // Table semantics: accessible caption + column scopes.
  document.querySelectorAll('table').forEach((table, index) => {
    if (table.querySelector('caption')) return;
    table.querySelectorAll('thead th').forEach((th) => {
      if (!th.hasAttribute('scope')) th.setAttribute('scope', 'col');
    });
    const caption = document.createElement('caption');
    caption.className = 'sr-only';
    caption.textContent = table.getAttribute('aria-label') || `Tabel data ${index + 1}`;
    table.insertBefore(caption, table.firstChild);
  });

  // Icon-only action buttons get explicit accessible names.
  document.querySelectorAll('button[data-prod-more]').forEach((btn) => {
    if (!btn.hasAttribute('aria-label')) btn.setAttribute('aria-label', 'Aksi produk atau varian');
  });
  document.querySelectorAll('button[data-pay-more]').forEach((btn) => {
    if (!btn.hasAttribute('aria-label')) btn.setAttribute('aria-label', 'Aksi pembayaran lainnya');
  });
  document.querySelectorAll('button[data-act="stock-more"]').forEach((btn) => {
    if (!btn.hasAttribute('aria-label')) btn.setAttribute('aria-label', 'Aksi Lainnya');
  });

  // Menu semantics + trigger/panel linkage.
  let menuSeq = 0;
  document.querySelectorAll('.menu-panel, [data-master-kelola-menu], [data-prod-menu], [data-pay-menu], [data-stock-more]').forEach((panel) => {
    if (!panel.id) panel.id = `menu-panel-${++menuSeq}`;
    panel.setAttribute('role', 'menu');
    panel.querySelectorAll('.menu-item').forEach((item) => item.setAttribute('role', 'menuitem'));
    const wrap = panel.closest('.menu-wrap');
    const trigger = wrap?.querySelector('button[aria-haspopup], button[aria-expanded]');
    if (trigger) {
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-controls', panel.id);
    }
  });
  document.querySelectorAll('.menu-wrap > button[aria-expanded]').forEach((btn) => {
    btn.setAttribute('aria-haspopup', 'menu');
  });
  if (route?.name) document.documentElement.dataset.route = route.name;
}

function errorPanel(err) {
  return `
    <div class="error-box" role="alert">
      <h3>Layar gagal dirender</h3>
      <p class="small">${esc(err?.message ?? 'Kesalahan tidak dikenal.')}</p>
      <details class="small u-8a77e5a3"><summary>Detail teknis</summary><pre>${esc(String(err?.stack ?? '').slice(0, 600))}</pre></details>
      <button class="btn btn-sm u-56f43562" type="button" data-action="reload-app">Muat ulang aplikasi</button>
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

export async function renderApp() {
  const seq = ++renderSeq;
  const app = document.getElementById('app');
  setLanguage(store.ui?.lang ?? 'id');
  const users = store.db.users.filter((u) => u.active !== false);
  const user = sessionUser(store.db.users);
  const scanRoute = parseHash();

  // Public QR landing: show stock status even when logged out.
  if (scanRoute.name === 'scan') {
    try {
      const scan = await loadView('scan');
      if (seq !== renderSeq) return;
      scan.renderScan(app, scanRoute, user);
    } catch (err) {
      if (seq !== renderSeq) return;
      app.innerHTML = `<div class="content">${errorPanel(err)}</div>`;
    }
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
    window.location.hash = '#/buku-sample';
    return;
  }
  if (route.name === 'penjualan' && ['sampel', 'sample', 'buku-sample'].includes(route.query?.tab)) {
    window.location.hash = '#/buku-sample';
    return;
  }
  if (route.name === 'master' && ['sampel', 'sample', 'buku-sample', 'buku'].includes(route.query?.tab)) {
    window.location.hash = '#/buku-sample';
    return;
  }
  if (route.name === 'stok' && ['sample', 'sampel', 'buku-sample'].includes(route.query?.tab)) {
    window.location.hash = '#/buku-sample';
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
  const companyWh = activeWh.filter((w) => (w.companyId ?? 'co-jkt') === (user.companyId ?? 'co-jkt'));
  if (!companyWh.some((w) => w.id === store.ui.warehouseId)) {
    store.setUi({ warehouseId: companyWh[0]?.id ?? 'all' }, { rerender: false });
  }
  const ctx = ctxFor(route, user);
  let view = null;
  let content = '';
  try {
    view = await loadView(route.name);
    if (seq !== renderSeq) return;
    content = view.render(ctx);
  } catch (err) {
    console.error(err);
    if (seq !== renderSeq) return;
    content = errorPanel(err);
  }

  const activeBefore = document.activeElement;
  const focusSelector = activeBefore && app.contains(activeBefore) ? focusSelectorFor(activeBefore) : '';

  try {
    app.innerHTML = renderShell(ctx, content);
    applyLanguage(document.body);
    mountShell(ctx);
    enhanceRenderedDom(route);
    if (view && !content.startsWith('<div class="error-box"')) view.mount?.(ctx);
    if (focusSelector) {
      const nextFocus = app.querySelector(focusSelector);
      if (nextFocus && nextFocus !== document.activeElement) nextFocus.focus({ preventScroll: true });
    }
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

async function waitForUnlock() {
  const app = document.getElementById('app');
  const unlockScreen = await import('./views/unlock.js');
  setLanguage(store.ui?.lang ?? 'id');
  app.innerHTML = unlockScreen.render();
  applyLanguage(document.body);
  document.title = `${translateText('Buka kunci data lokal')} - Lavishome`;
  await new Promise((resolve) => {
    unlockScreen.mount({
      onUnlock: async (passphrase) => {
        await store.unlock(passphrase);
        resolve();
      },
      onWipe: async () => {
        const { clearLocalDeviceData } = await import('../data/privacy.js');
        await clearLocalDeviceData();
        window.location.reload();
      },
    });
  });
  app.innerHTML = '';
}

export async function start() {
  initMapEmbeds();
  observeDynamicStyles();
  store.init();
  if (store.needsUnlock()) await waitForUnlock();
  await store.hydrate();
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
  store.subscribe(() => { renderApp(); });
  window.addEventListener('hashchange', () => {
    renderApp().then(() => {
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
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
    if (zoom) {
      e.preventDefault();
      openImagePreview({
        src: zoom.dataset.zoom,
        alt: zoom.getAttribute('alt') || '',
        title: zoom.dataset.zoomTitle || 'Pratinjau gambar',
      });
      return;
    }
    if (e.target.closest?.('a, button, input, select, textarea, label, [role="menu"]')) return;
    const row = e.target.closest?.('tr[data-href]');
    if (row?.dataset.href) window.location.hash = row.dataset.href.replace(/^#/, '');
  });
  document.addEventListener('keydown', (e) => {
    const target = e.target;
    if (e.key === 'Escape') {
      const openMenu = document.querySelector('[data-master-kelola-menu]:not([hidden]), [data-prod-menu]:not([hidden]), [data-pay-menu]:not([hidden]), [data-stock-more]:not([hidden])');
      if (openMenu) {
        openMenu.hidden = true;
        const trigger = openMenu.closest('.menu-wrap')?.querySelector('button[aria-haspopup="true"], button[aria-expanded="true"]');
        trigger?.setAttribute('aria-expanded', 'false');
        trigger?.focus();
        e.preventDefault();
      }
      return;
    }
    if (target?.closest?.('[role="menu"]') && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const menu = target.closest('[role="menu"]');
      const items = [...menu.querySelectorAll('[role="menuitem"]')].filter((el) => !el.disabled && el.offsetParent !== null);
      if (!items.length) return;
      const index = items.indexOf(target.closest('[role="menuitem"]'));
      let next = index;
      if (e.key === 'ArrowDown') next = (index + 1) % items.length;
      if (e.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = items.length - 1;
      e.preventDefault();
      items[next].focus();
      return;
    }
    if (target?.matches?.('button[aria-haspopup="menu"]') && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      target.click();
      window.setTimeout(() => {
        const panel = target.getAttribute('aria-controls') ? document.getElementById(target.getAttribute('aria-controls')) : target.closest('.menu-wrap')?.querySelector('[role="menu"]');
        const items = [...(panel?.querySelectorAll('[role="menuitem"]') ?? [])].filter((el) => !el.disabled && el.offsetParent !== null);
        if (items.length) (e.key === 'ArrowUp' ? items[items.length - 1] : items[0]).focus();
      }, 30);
      return;
    }
    if (target?.matches?.('[role="tab"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      const list = target.closest('[role="tablist"]');
      const tabs = [...(list?.querySelectorAll('[role="tab"]') ?? [])].filter((tab) => !tab.disabled);
      if (!tabs.length) return;
      const idx = tabs.indexOf(target);
      let next = idx;
      if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
      if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = tabs.length - 1;
      e.preventDefault();
      tabs[next].focus();
      tabs[next].click();
      return;
    }
    if (['Enter', ' '].includes(e.key) && target?.matches?.('[data-zoom]')) {
      e.preventDefault();
      openImagePreview({
        src: target.dataset.zoom,
        alt: target.getAttribute('alt') || '',
        title: target.dataset.zoomTitle || 'Pratinjau gambar',
      });
      return;
    }
    if (['Enter', ' '].includes(e.key)) {
      const row = target?.closest?.('tr[data-href]');
      if (row && !target.closest('a, button, input, select, textarea, label')) {
        e.preventDefault();
        window.location.hash = row.dataset.href.replace(/^#/, '');
      }
    }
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
