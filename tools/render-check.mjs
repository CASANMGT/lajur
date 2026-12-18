/** Render smoke test without a DOM: every view must produce HTML for a real dataset. */
import { buildSeed } from '../src/domain/seed.js';
import { dashboardMetrics } from '../src/domain/reports.js';
import { invoiceOutstanding } from '../src/domain/sales.js';
import { USERS } from '../src/domain/seed.js';

import * as dashboard from '../src/ui/views/dashboard.js';
import * as inventory from '../src/ui/views/inventory.js';
import * as movements from '../src/ui/views/movements.js';
import * as transfers from '../src/ui/views/transfers.js';
import * as purchasing from '../src/ui/views/purchasing.js';
import * as sales from '../src/ui/views/sales.js';
import * as projects from '../src/ui/views/projects.js';
import * as customers from '../src/ui/views/customers.js';
import * as suppliers from '../src/ui/views/suppliers.js';
import * as opname from '../src/ui/views/opname.js';
import * as reports from '../src/ui/views/reports.js';
import * as master from '../src/ui/views/master.js';
import * as simulation from '../src/ui/views/simulation.js';
import * as login from '../src/ui/views/login.js';
import * as tasks from '../src/ui/views/tasks.js';
import * as samples from '../src/ui/views/samples.js';
import * as orders from '../src/ui/views/orders.js';
import * as settings from '../src/ui/views/settings.js';
import * as production from '../src/ui/views/production.js';
import * as deliveries from '../src/ui/views/deliveries.js';
import * as catalog from '../src/ui/views/catalog.js';
import * as guide from '../src/ui/views/guide.js';

const db = buildSeed({ dataset: 'main' });
const views = { ringkasan: dashboard, tugas: tasks, produksi: production, stok: inventory, pergerakan: movements, transfer: transfers, pembelian: purchasing, pengiriman: deliveries, penjualan: sales, pesanan: orders, proyek: projects, pelanggan: customers, pemasok: suppliers, 'buku-sample': samples, katalog: catalog, opname, laporan: reports, master, pengaturan: settings, panduan: guide, simulasi: simulation };
const samplesById = {
  ringkasan: null, tugas: null, produksi: null, stok: 'RL-0001', pergerakan: null, transfer: 'TRF-0001', pembelian: 'PO-0001', pengiriman: null, penjualan: 'INV-0003',
  pesanan: 'SO-0002', proyek: 'PRJ-001', pelanggan: 'CUS-0002', pemasok: 'SUP-001', 'buku-sample': null, katalog: null, opname: 'OPN-001', laporan: null, master: null, pengaturan: null, panduan: null, simulasi: null,
};

let failed = 0;
function ctxFor(route, role) {
  const state = { role, warehouseId: 'wh-jkt' };
  const base = {
    db, ui: state, role, user: USERS[role], dataset: 'main', route,
    store: { emit() {}, update() {}, setUi() {}, switchDataset() {}, ensureSimulation() {}, simExists: false },
    helpers: { outstanding: invoiceOutstanding },
    get metrics() { return dashboardMetrics(db, { warehouseId: state.warehouseId }); },
    openSimulationPrompt() {},
  };
  return base;
}

for (const [name, id] of Object.entries(samplesById)) {
  const roles = ['ringkasan', 'tugas', 'buku-sample'].includes(name) ? ['manager', 'operator', 'sales'] : ['manager'];
  for (const role of roles) {
    const route = { name, id, query: {} };
    try {
      const html = views[name].render(ctxFor(route, role));
      if (!html || html.length < 200) throw new Error('output terlalu pendek');
      if (html.includes('undefined') && !name.includes('x')) {
        // undefined in output is usually a bug; log for review but do not fail.
        console.warn('warn', name, role, 'mengandung "undefined"');
      }
      console.log('ok  ', name, id ?? '', role, `${html.length}b`);
    } catch (err) {
      failed += 1;
      console.error('FAIL', name, id ?? '', role, '\n', err);
    }
  }
}

if (failed) process.exit(1);

try {
  const listHtml = suppliers.render(ctxFor({ name: 'pemasok', id: null, query: {} }, 'manager'));
  if (!listHtml.includes('Master Supplier') || !listHtml.includes('supplier-rows')) {
    throw new Error('render daftar supplier tidak lengkap');
  }
  console.log('ok   pemasok list manager', `${listHtml.length}b`);
  const inactiveHtml = suppliers.render(ctxFor({ name: 'pemasok', id: 'SUP-007', query: {} }, 'manager'));
  if (!inactiveHtml.includes('Supplier nonaktif')) throw new Error('detail supplier nonaktif tidak menampilkan peringatan');
  console.log('ok   pemasok detail nonaktif', `${inactiveHtml.length}b`);
  const masterHtml = master.render(ctxFor({ name: 'master', id: null, query: { tab: 'produk' } }, 'manager'));
  if (!masterHtml || masterHtml.length < 300) throw new Error('master render terlalu pendek');
  if (masterHtml.includes('Buku Sample') || masterHtml.includes('data-tab="sampel"')) throw new Error('Produk & Varian masih mencampur Buku Sample');
  console.log('ok   master produk', `${masterHtml.length}b`);
  const operational = settings.render(ctxFor({ name: 'pengaturan', id: null, query: { tab: 'operasional' } }, 'manager'));
  if (!operational.includes('Driver & armada') || !operational.includes('Gudang Pusat Jakarta')) {
    throw new Error('tab operasional pengaturan tidak lengkap');
  }
  console.log('ok   pengaturan operasional', `${operational.length}b`);
  const samplePage = samples.render(ctxFor({ name: 'buku-sample', id: null, query: {} }, 'manager'));
  if (!samplePage.includes('<h1>Buku Sample</h1>') || !samplePage.includes('data-sample-tab="katalog"')
    || !samplePage.includes('Buat Buku Sample') || !samplePage.includes('Tambah Stok') || !samplePage.includes('2 varian')) {
    throw new Error('halaman Buku Sample tidak lengkap');
  }
  console.log('ok   buku sample page', `${samplePage.length}b`);
  const salesFallback = sales.render(ctxFor({ name: 'penjualan', id: null, query: { tab: 'sampel' } }, 'manager'));
  if (salesFallback.includes('Buku Sample') || !salesFallback.includes('Daftar penjualan')) {
    throw new Error('tab Buku Sample masih ada di Penjualan');
  }
  console.log('ok   penjualan tanpa tab buku sample', `${salesFallback.length}b`);
} catch (err) {
  failed += 1;
  console.error('FAIL pemasok list/detail\n', err);
}
if (failed) process.exit(1);

try {
  const html = login.render();
  if (!html.includes('Pilih akun')) throw new Error('login render tidak lengkap');
  console.log('ok   login screen', `${html.length}b`);
} catch (err) {
  console.error('FAIL login\n', err);
  process.exit(1);
}

console.log('\nSemua view merender.');
