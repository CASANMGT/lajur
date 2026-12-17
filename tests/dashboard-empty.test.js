import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed, USERS } from '../src/domain/seed.js';
import { dashboardMetrics } from '../src/domain/reports.js';
import { invoiceOutstanding } from '../src/domain/sales.js';
import { datasetDiffKeys } from '../src/domain/dataset-guard.js';
import * as dashboard from '../src/ui/views/dashboard.js';

function managerCtx(db) {
  return {
    db,
    ui: { role: 'manager', warehouseId: 'wh-jkt', lang: 'id' },
    role: 'manager',
    user: USERS.manager,
    dataset: 'main',
    route: { name: 'ringkasan', id: null, query: {} },
    companyId: USERS.manager.companyId ?? 'co-jkt',
    store: { emit() {}, update() {}, setUi() {}, switchDataset() {}, ensureSimulation() {}, simExists: false },
    helpers: { outstanding: invoiceOutstanding },
    get metrics() { return dashboardMetrics(db, { warehouseId: 'wh-jkt' }); },
    openSimulationPrompt() {},
  };
}

test('dashboard sales chart shows an explicit empty state when no invoices are posted', () => {
  const db = buildSeed({ dataset: 'main' });
  db.invoices = [];
  const html = dashboard.render(managerCtx(db));
  assert.match(html, /Belum ada penjualan terbit/);
  assert.match(html, /Buka penjualan/);
  assert.doesNotMatch(html, /class="bar-chart"/);
});

test('datasetDiffKeys reports changed collections for conflict summaries', () => {
  const base = buildSeed({ dataset: 'main' });
  const next = structuredClone(base);
  next.settings.lowStockMm = (next.settings.lowStockMm || 0) + 500;
  next.customers.push({ id: 'CUS-NEW', name: 'Toko Baru', companyId: 'co-jkt' });
  const keys = datasetDiffKeys(base, next);
  assert.ok(keys.includes('settings'));
  assert.ok(keys.includes('customers'));
  assert.ok(!keys.includes('suppliers'));
});
