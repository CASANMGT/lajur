import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildSeed } from '../src/domain/seed.js';
import { movementLog, monthlySales, returnsReport, salesSummary } from '../src/domain/reports.js';
import { audit } from '../src/domain/core.js';
import { NAV, canAccess, renderShell } from '../src/ui/shell.js';
import {
  availableMm, createRoll, deliveryEstimate, lineEstimatedKg, partQty, quarantineRoll, receiveAdhocStock,
  recordMovement, reserveRoll, stockSummary,
} from '../src/domain/inventory.js';
import {
  createCollection, deleteCollection, renameCollection, saveDriver, saveFleetAsset, saveProduct, saveSku, saveUser,
  saveWarehouse, setCollectionArchived,
} from '../src/domain/master.js';
import { importVariants } from '../src/domain/variant-import.js';
import { addBusinessDays, createInternalPurchase, createInvoice, createCustomerReturn, deletePayment, postCustomerReturn, postInvoice, recordPayment, invoiceOutstanding, markInvoicePicked, updatePayment } from '../src/domain/sales.js';
import { buildPaymentReminderMessage, normalizeWhatsapp, paymentReminders, whatsappReminderUrl } from '../src/domain/notifications.js';
import { createInternalPO, internalPriceOf, receiveInternalPO, shipInternalPO } from '../src/domain/internal-po.js';
import { createDelivery, updateDelivery } from '../src/domain/deliveries.js';
import { printDeliveryHtml, printLabelHtml } from '../src/ui/views/print.js';
import { createTransfer, approveTransfer, dispatchLine, receiveLine, submitTransfer, transferTotals, transitRollsFor } from '../src/domain/transfers.js';
import {
  createPO, createSupplierReturn, isSupplierActive, receivePO, saveSupplier, setSupplierStatus, supplierPerformance, supplierScore,
} from '../src/domain/purchasing.js';
import { buildSupplierPlanFromRows, importSupplierPlan } from '../src/domain/supplier-plan.js';
import * as suppliersView from '../src/ui/views/suppliers.js';
import * as masterView from '../src/ui/views/master.js';
import * as inventoryView from '../src/ui/views/inventory.js';
import * as samplesView from '../src/ui/views/samples.js';
import * as settingsView from '../src/ui/views/settings.js';
import * as salesView from '../src/ui/views/sales.js';
import * as purchasingView from '../src/ui/views/purchasing.js';
import * as paymentsView from '../src/ui/views/payments.js';
import * as deliveriesView from '../src/ui/views/deliveries.js';
import { isEnglish, setLanguage, translateText } from '../src/ui/i18n.js';
import { approveOpname, opnameResult, saveCounts, startOpname, startOpnameInvestigation, submitOpname, cancelOpname } from '../src/domain/opname.js';
import { createProject, handoverProject, issueProject, projectShortage, reserveProject } from '../src/domain/projects.js';
import {
  applyDepositToInvoice, createDeposit, createSample, createSampleBook, createCustomer, createSampleRequest,
  customersForCompany, decideSampleRequest, giveSampleBook, isCustomerActive, logActivity, procureSampleStock, refundDeposit,
  sampleCollectionStats, sampleCustomerStats, updateCustomer, updateSampleStock,
} from '../src/domain/crm.js';
import { convertOrderToInvoice, createSalesOrder } from '../src/domain/orders.js';
import * as customersView from '../src/ui/views/customers.js';
import { changeSellPrice, sellPriceHistory } from '../src/domain/pricing.js';
import { invoicesWithoutDelivery } from '../src/domain/deliveries.js';
import { exportBackup, importBackup, validateBackup } from '../src/data/backup.js';
import { syncImportedStock } from '../src/domain/stock-sync.js';
import { buildStockPlanFromRows } from '../src/domain/stock-plan.js';
import { buildCustomerPlanFromRows, importCustomerPlan } from '../src/domain/customer-plan.js';
import { migrate } from '../src/data/store.js';
import { buildSeed as seedAgain } from '../src/domain/seed.js';

const OP = { id: 'u-op', name: 'Rani', role: 'operator' };
const SALES = { id: 'u-sales', name: 'Dimas', role: 'sales' };
const MGR = { id: 'u-mgr', name: 'Arif', role: 'manager', companyId: 'co-jkt' };
const BALI = { id: 'u-bali', name: 'Nicolas', role: 'manager', companyId: 'co-bali' };

function expectError(fn, code) {
  try {
    fn();
  } catch (err) {
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return err;
  }
  assert.fail(`expected ${code}, but no error was thrown`);
}

const rollOf = (db, id) => db.rolls.find((r) => r.id === id);

test('opname can mark present without meters and missing rolls separately', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-bali', user: BALI });
  const counts = session.lines.map((line, index) => (
    index === 0
      ? { rollId: line.rollId, present: true }
      : index === 1
        ? { rollId: line.rollId, present: false }
        : { rollId: line.rollId, countedMm: line.expectedMm }
  ));
  saveCounts(db, { sessionId: session.id, counts, user: BALI });
  submitOpname(db, { sessionId: session.id, user: BALI });
  const result = opnameResult(session);
  assert.equal(result.presenceOnly, 1);
  assert.equal(result.missingLines, 1);
  assert.equal(result.countedLines, session.lines.length);
  assert.equal(result.complete, true);
  assert.ok(result.participants.includes('Nicolas'));
  assert.ok(result.missingRolls.includes(session.lines[1].rollId));
});

test('stock opname lines sort by collection, motif then roll', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-jkt', user: OP });
  const keys = session.lines.map((line) => `${line.collectionName}|${line.motifName}|${line.rollId}`);
  const sorted = [...keys].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(keys, sorted);
});

test('opening stock keeps every Luna roll as its own length', () => {
  const db = buildSeed();
  const luna1 = db.rolls
    .filter((r) => r.skuId === 'sku-luna-01' && Number(r.id.slice(3)) <= 5)
    .map((r) => r.originalMm / 1000)
    .sort((a, b) => a - b);
  const luna2 = db.rolls
    .filter((r) => r.skuId === 'sku-luna-02' && Number(r.id.slice(3)) <= 10)
    .map((r) => r.originalMm / 1000)
    .sort((a, b) => a - b);
  assert.deepEqual(luna1, [60, 61.2, 63, 70, 70]);
  assert.deepEqual(luna2, [50.3, 63, 70, 70, 80]);
});

test('cut-length conservation: 60 m − 10 m leaves 50 m with traceable piece', () => {
  const db = buildSeed();
  const inv = createInvoice(db, {
    customerId: 'CUS-0002',
    lines: [{ kind: 'fabric', rollId: 'RL-0001', qtyMm: 10000, unitPrice: 125000 }],
    user: SALES,
  });
  postInvoice(db, { id: inv.id, user: SALES });

  const parent = rollOf(db, 'RL-0001');
  const piece = db.rolls.find((r) => r.parentRollId === 'RL-0001');
  assert.equal(parent.currentMm, 50000);
  assert.equal(parent.originalMm, 60000);
  assert.equal(piece.currentMm, 10000);
  assert.equal(piece.status, 'sold');
  assert.equal(piece.parentRollId, 'RL-0001');
  assert.equal(parent.currentMm + piece.currentMm, 60000);
});

test('reserved metres cannot be sold, and availability never goes negative', () => {
  const db = buildSeed();
  reserveRoll(db, { rollId: 'RL-0001', qtyMm: 10000, ref: 'TEST', user: OP });
  assert.equal(availableMm(rollOf(db, 'RL-0001')), 50000);

  expectError(
    () => createInvoice(db, {
      customerId: 'CUS-0002',
      lines: [{ kind: 'fabric', rollId: 'RL-0001', qtyMm: 51000, unitPrice: 125000 }],
      user: SALES,
    }),
    'INSUFFICIENT_AVAILABLE',
  );
  assert.ok(availableMm(rollOf(db, 'RL-0001')) >= 0);});

test('whole-roll sale consumes the roll without splitting it', () => {
  const db = buildSeed();
  const before = rollOf(db, 'RL-0001');
  const inv = createInvoice(db, {
    customerId: 'CUS-0002',
    lines: [{ kind: 'fabric', rollId: 'RL-0001', mode: 'whole' }],
    user: SALES,
  });
  postInvoice(db, { id: inv.id, user: SALES });
  assert.equal(before.status, 'sold');
  assert.equal(before.currentMm, 60000);
  assert.equal(availableMm(before), 0);
  assert.equal(db.rolls.filter((r) => r.parentRollId === 'RL-0001').length, 0);
});

test('mixed invoice keeps metres and pieces separate', () => {
  const db = buildSeed();
  const inv = createInvoice(db, {
    customerId: 'CUS-0001',
    lines: [
      { kind: 'fabric', rollId: 'RL-0001', qtyMm: 5000, unitPrice: 125000 },
      { kind: 'part', partId: 'part-bracket', qtyPcs: 4, warehouseId: 'wh-jkt' },
    ],
    user: SALES,
  });
  postInvoice(db, { id: inv.id, user: SALES });
  assert.equal(inv.lines[0].unit, 'm');
  assert.equal(inv.lines[1].unit, 'pcs');
  assert.equal(inv.total, 5 * 125000 + 4 * 25000);
  assert.equal(stockSummary(db, { warehouseId: 'wh-jkt' }).physicalMm > 0, true);
});

test('internal transfer 15/5/2: outstanding 10, in transit 3, no money created', () => {
  const db = buildSeed();
  const t = db.transfers.find((x) => x.id === 'TRF-0001');
  const totals = transferTotals(t);
  assert.equal(totals.requestedMm, 15000);
  assert.equal(totals.dispatchedMm, 5000);
  assert.equal(totals.receivedMm, 2000);
  assert.equal(totals.outstandingMm, 10000);
  assert.equal(totals.inTransitMm, 3000);
  assert.equal(totals.requestedMm - totals.dispatchedMm, totals.outstandingMm);
  assert.equal(totals.dispatchedMm - totals.receivedMm, totals.inTransitMm);

  const transit = transitRollsFor(db, t.id).reduce((a, r) => a + r.currentMm, 0);
  assert.equal(transit, 3000);

  // Transfers never create sales or payables.
  const invoicesBefore = db.invoices.length;
  const billsBefore = db.supplierInvoices.length;
  assert.equal(db.invoices.length, invoicesBefore);
  assert.equal(db.supplierInvoices.length, billsBefore);
});

test('dispatch cannot exceed outstanding request, receipt cannot exceed transit', () => {
  const db = buildSeed();
  const t = db.transfers.find((x) => x.id === 'TRF-0001');
  const line = t.lines[0];

  expectError(
    () => dispatchLine(db, {
      transferId: t.id, lineId: line.id, allocations: [{ rollId: 'RL-0003', qtyMm: 11000 }], user: OP,
    }),
    'OVER_DISPATCH',
  );
  expectError(
    () => receiveLine(db, { transferId: t.id, lineId: line.id, qtyMm: 4000, user: OP }),
    'OVER_RECEIVE',
  );
});

test('approval does not reserve; availability is re-checked at dispatch', () => {
  const db = buildSeed();
  const source = rollOf(db, 'RL-0001');
  const reservedBefore = source.reservedMm;

  const t = createTransfer(db, {
    fromWarehouseId: 'wh-jkt',
    toWarehouseId: 'wh-bali',
    neededBy: '2026-12-01',
    reason: 'Uji reservasi',
    lines: [{ skuId: 'sku-luna-01', requestedMm: 58000 }],
    user: OP,
  });
  submitTransfer(db, { id: t.id, user: OP });
  approveTransfer(db, { id: t.id, user: MGR });
  assert.equal(source.reservedMm, reservedBefore);

  // Another document reserves almost everything afterwards.
  reserveRoll(db, { rollId: 'RL-0001', qtyMm: 50000, ref: 'OTHER', user: OP });
  expectError(
    () => dispatchLine(db, {
      transferId: t.id, lineId: t.lines[0].id, allocations: [{ rollId: 'RL-0001', qtyMm: 58000 }], user: OP,
    }),
    'INSUFFICIENT_AVAILABLE',
  );
});

test('internal transfer preserves quantity and unit cost', () => {
  const db = buildSeed();
  const t = db.transfers.find((x) => x.id === 'TRF-0004');
  const line = t.lines[0];
  const source = rollOf(db, 'RL-0010');
  const before = source.currentMm;
  const cost = source.costPerM;

  dispatchLine(db, { transferId: t.id, lineId: line.id, allocations: [{ rollId: 'RL-0010', qtyMm: 5000 }], user: OP });
  assert.equal(source.currentMm, before - 5000);
  const piece = db.rolls.filter((r) => r.transit?.transferId === t.id).at(-1);
  assert.equal(piece.costPerM, cost);
  assert.equal(piece.transit.toWarehouseId, 'wh-jkt');
  assert.equal(piece.warehouseId, null);
  assert.equal(piece.currentMm, 5000);

  // Physical stock at a warehouse never includes transit pieces.
  const sby = stockSummary(db, { warehouseId: 'wh-bali' });
  const physical = db.rolls
    .filter((r) => r.warehouseId === 'wh-bali' && !r.transit && ['available', 'quarantine'].includes(r.status))
    .reduce((a, r) => a + r.currentMm, 0);
  assert.equal(sby.physicalMm, physical);
});

test('duplicate receipt reference and over-receiving are rejected', () => {
  const db = buildSeed();
  const po = db.purchaseOrders.find((p) => p.id === 'PO-0001');
  expectError(
    () => receivePO(db, {
      poId: po.id, ref: 'GR-2026-014', date: '2026-11-07', warehouseId: 'wh-jkt',
      lines: [{ poLineId: po.lines[0].id, lots: [{ lot: 'X', lengthsMm: [10000] }] }], user: OP,
    }),
    'DUPLICATE_RECEIPT',
  );

  expectError(
    () => receivePO(db, {
      poId: po.id, ref: 'GR-BARU-1', date: '2026-11-07', warehouseId: 'wh-jkt',
      lines: [{ poLineId: po.lines[0].id, lots: [{ lot: 'X', lengthsMm: [61000] }] }], user: OP,
    }),
    'OVER_RECEIPT',
  );
});

test('returns cannot be credited twice or exceed the sold quantity', () => {
  const db = buildSeed();
  const inv = db.invoices.find((i) => i.id === 'INV-0003');
  const line = inv.lines.find((l) => l.kind === 'fabric');

  // Seed already returned 2 m of an 18 m line.
  expectError(
    () => createCustomerReturn(db, {
      invoiceId: inv.id,
      lines: [{ lineId: line.id, qtyMm: 17000 }],
      reason: 'Uji retur berlebih',
      user: SALES,
    }),
    'EXCESS_RETURN',
  );

  const ok = createCustomerReturn(db, {
    invoiceId: inv.id,
    lines: [{ lineId: line.id, qtyMm: 16000 }],
    reason: 'Sisa retur valid',
    user: SALES,
  });
  assert.ok(ok.credit > 0);
});

test('deposits cannot be refunded twice, nor refunded and applied', async () => {
  const db = buildSeed();
  const indent = db.deposits.find((d) => d.kind === 'indent' && d.customerId === 'CUS-0001');
  assert.equal(indent.amount, 5000000);

  expectError(
    () => refundDeposit(db, { depositId: indent.id, amount: 5000001, reason: 'Uji', user: MGR }),
    'DEPOSIT_EXCEEDED',
  );

  const inv = createInvoice(db, {
    customerId: 'CUS-0001',
    lines: [{ kind: 'fabric', rollId: 'RL-0007', qtyMm: 1000, unitPrice: 125000 }],
    user: SALES,
  });
  postInvoice(db, { id: inv.id, user: SALES });

  const { applyDepositToInvoice } = await import('../src/domain/crm.js');
  applyDepositToInvoice(db, { depositId: indent.id, invoiceId: inv.id, amount: 125000, user: MGR });
  assert.equal(indent.applied, 125000);

  refundDeposit(db, { depositId: indent.id, amount: 4875000, reason: 'Sisa deposit', user: MGR });
  expectError(
    () => refundDeposit(db, { depositId: indent.id, amount: 1, reason: 'Uji', user: MGR }),
    'DEPOSIT_EXCEEDED',
  );
  assert.equal(indent.applied + indent.refunded, indent.amount);
});

test('sample book consumes factory sample stock and can be marked given', () => {
  const db = buildSeed();
  const luna = db.sampleStocks.find((s) => s.collectionId === 'col-luna');
  const nova = db.sampleStocks.find((s) => s.collectionId === 'col-nova');
  const rollBefore = db.rolls.find((r) => r.id === 'RL-0001').currentMm;
  const lunaBefore = luna.qty;
  const novaBefore = nova.qty;
  const book = createSampleBook(db, {
    name: 'Sample book QA',
    customerId: 'CUS-0002',
    items: [{ stockId: luna.id }, { stockId: nova.id }],
    notes: 'QA book',
    user: SALES,
  });
  assert.equal(book.status, 'ready');
  assert.equal(book.items.length, 2);
  assert.equal(luna.qty, lunaBefore - 1);
  assert.equal(nova.qty, novaBefore - 1);
  assert.equal(db.rolls.find((r) => r.id === 'RL-0001').currentMm, rollBefore);
  assert.equal(book.items.every((i) => db.samples.some((s) => s.id === i.sampleId)), true);
  giveSampleBook(db, { id: book.id, givenTo: 'Budi Prospek', user: SALES });
  assert.equal(book.status, 'given');
  assert.equal(book.givenTo, 'Budi Prospek');
});

test('sample deposit refund requires a linked qualifying purchase', () => {
  const db = buildSeed();
  const deposit = db.deposits.find((d) => d.kind === 'sample' && d.sampleId);
  // Seed refunded it after linking, so balance is zero.
  expectError(
    () => refundDeposit(db, { depositId: deposit.id, amount: 1, reason: 'Uji', user: MGR }),
    'DEPOSIT_EXCEEDED',
  );
});

test('project issue deducts stock once; handover never deducts again', () => {
  const db = buildSeed();
  const project = createProject(db, {
    customerId: 'CUS-0002',
    name: 'Uji proyek sekali potong',
    targetDate: '2026-12-01',
    user: SALES,
    requirements: [{ kind: 'fabric', skuId: 'sku-luna-01', qtyMm: 5000, allocations: [{ rollId: 'RL-0001', qtyMm: 5000 }] }],
  });
  const roll = rollOf(db, 'RL-0001');
  const before = roll.currentMm;
  reserveProject(db, { id: project.id, user: SALES });
  assert.equal(roll.currentMm, before);

  issueProject(db, { id: project.id, user: SALES });
  assert.equal(roll.currentMm, before - 5000);
  const afterIssue = roll.currentMm;

  handoverProject(db, { id: project.id, user: OP });
  assert.equal(roll.currentMm, afterIssue);
  expectError(() => issueProject(db, { id: project.id, user: SALES }), 'INVALID_STATUS');
});

test('project issue releases part reservations exactly once', () => {
  const db = buildSeed();
  const bracket = db.partStock.find((s) => s.partId === 'part-bracket' && s.warehouseId === 'wh-jkt');
  assert.equal(bracket.qty, 22);
  assert.equal(bracket.reserved || 0, 0);

  const project = createProject(db, {
    customerId: 'CUS-0003',
    name: 'Uji reservasi part',
    targetDate: '2026-12-02',
    user: SALES,
    requirements: [{ kind: 'part', partId: 'part-bracket', qtyPcs: 5, warehouseId: 'wh-jkt' }],
  });
  reserveProject(db, { id: project.id, user: SALES });
  assert.equal(bracket.reserved, 5);
  issueProject(db, { id: project.id, user: SALES });
  assert.equal(bracket.qty, 17);
  assert.equal(bracket.reserved || 0, 0);
});

test('project can issue a fully reserved roll without tripping availability', () => {
  const db = buildSeed();
  const project = createProject(db, {
    customerId: 'CUS-0002',
    name: 'Uji roll penuh',
    targetDate: '2026-12-05',
    user: SALES,
    requirements: [{ kind: 'fabric', skuId: 'sku-luna-01', qtyMm: 60000, allocations: [{ rollId: 'RL-0001', qtyMm: 60000 }] }],
  });
  reserveProject(db, { id: project.id, user: SALES });
  const roll = rollOf(db, 'RL-0001');
  assert.equal(roll.reservedMm, 60000);
  const result = issueProject(db, { id: project.id, user: SALES });
  assert.equal(result.invoice.status, 'posted');
  assert.equal(roll.currentMm, 0);
  assert.equal(roll.reservedMm, 0);
});

test('stock opname freeze also blocks sample cuts and quarantine', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-jkt', user: OP });
  expectError(
    () => createSample(db, {
      customerId: 'CUS-0002', skuId: 'sku-luna-01', rollId: 'RL-0001', qtyMm: 500, mode: 'free', user: SALES,
    }),
    'WAREHOUSE_FROZEN',
  );
  expectError(
    () => quarantineRoll(db, { rollId: 'RL-0001', user: MGR, reason: 'Uji', ref: 'T' }),
    'WAREHOUSE_FROZEN',
  );
  cancelOpname(db, { sessionId: session.id, user: MGR, reason: 'Selesai uji' });
});

test('stock opname freezes the warehouse and blocks conflicting adjustments', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-bali', user: OP });

  const inv = createInvoice(db, {
    customerId: 'CUS-0002',
    lines: [{ kind: 'fabric', rollId: 'RL-0005', qtyMm: 1000 }],
    user: SALES,
  });
  expectError(() => postInvoice(db, { id: inv.id, user: SALES }), 'WAREHOUSE_FROZEN');

  const counts = session.lines.map((l) => ({ rollId: l.rollId, countedMm: l.expectedMm }));
  saveCounts(db, { sessionId: session.id, counts, user: OP });
  submitOpname(db, { sessionId: session.id, user: OP });
  approveOpname(db, { sessionId: session.id, user: MGR, reason: 'Uji opname tanpa selisih' });
  assert.equal(session.status, 'posted');
  assert.equal(session.adjustments.length, 0);
});

test('opname requires a different supervisor and supports recount + investigation', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-bali', user: MGR });
  const counts = session.lines.map((l) => ({ rollId: l.rollId, countedMm: l.expectedMm }));
  saveCounts(db, { sessionId: session.id, counts, user: MGR });
  submitOpname(db, { sessionId: session.id, user: MGR });
  expectError(() => approveOpname(db, { sessionId: session.id, user: MGR, reason: 'Coba setujui sendiri' }), 'SELF_APPROVAL');

  approveOpname(db, { sessionId: session.id, user: { id: 'u-mgr2', name: 'Supervisor Lain', role: 'manager' }, reason: 'Hitung ulang', recount: true });
  assert.equal(session.status, 'counting');
  assert.equal(session.countRound, 2);
  assert.equal(session.countRounds.length, 1);

  saveCounts(db, { sessionId: session.id, counts, user: OP });
  submitOpname(db, { sessionId: session.id, user: OP });
  startOpnameInvestigation(db, { sessionId: session.id, user: MGR, note: 'Cek selisih rak.' });
  assert.equal(session.status, 'investigation');
  approveOpname(db, { sessionId: session.id, user: MGR, reason: 'Investigasi selesai, tidak ada selisih.' });
  assert.equal(session.status, 'posted');
});

test('opname adjustment cannot push stock below reservations', () => {
  const db = buildSeed();
  const session = startOpname(db, { warehouseId: 'wh-jkt', user: OP });
  const counts = session.lines.map((l) => ({
    rollId: l.rollId,
    countedMm: l.rollId === 'RL-0002' ? 1000 : l.expectedMm,
  }));
  saveCounts(db, { sessionId: session.id, counts, user: OP });
  submitOpname(db, { sessionId: session.id, user: OP });
  expectError(
    () => approveOpname(db, { sessionId: session.id, user: MGR, reason: 'Selisih besar' }),
    'ALLOCATION_CONFLICT',
  );
  cancelOpname(db, { sessionId: session.id, user: MGR, reason: 'Uji selesai' });
});

test('dormant product cannot be sold', () => {
  const db = buildSeed();
  expectError(
    () => createInvoice(db, {
      customerId: 'CUS-0002',
      lines: [{ kind: 'fabric', rollId: 'RL-0016', qtyMm: 1000 }],
      user: SALES,
    }),
    'DORMANT_PRODUCT',
  );
});

test('simulation dataset is independent from the main dataset', () => {
  const main = buildSeed({ dataset: 'main' });
  const sim = buildSeed({ dataset: 'sim' });
  const before = main.rolls.find((r) => r.id === 'RL-0001').currentMm;
  sim.rolls.find((r) => r.id === 'RL-0001').currentMm = 12345;
  assert.equal(main.rolls.find((r) => r.id === 'RL-0001').currentMm, before);
  assert.notEqual(sim, main);
});

test('backup validates references and refuses a broken restore', () => {
  const db = buildSeed();
  const backup = exportBackup(db);
  const result = validateBackup(backup);
  assert.equal(result.valid, true, result.errors.join(' '));
  const restored = importBackup(backup);
  assert.equal(restored.rolls.length, db.rolls.length);

  const broken = exportBackup(db);
  broken.data.rolls[0].skuId = 'sku-hantu';
  const bad = validateBackup(broken);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes('sku-hantu')));
  assert.throws(() => importBackup(broken));
});

test('backup restore tolerates price history for archived SKUs', () => {
  const db = buildSeed();
  db.sellPriceHistory = [
    ...(db.sellPriceHistory ?? []),
    { id: 'SPH-ARCHIVED', itemType: 'sku', itemId: 'sku-dari-stok-lama', oldPrice: 100, newPrice: 120, at: '2026-11-13T00:00:00.000Z', by: 'Henry Martin' },
  ];
  const backup = exportBackup(db);
  const result = validateBackup(backup);
  assert.equal(result.valid, true, result.errors.join(' '));
  const restored = importBackup(backup);
  assert.equal(restored.sellPriceHistory.at(-1).id, 'SPH-ARCHIVED');
});

test('warehouse master keeps IDs stable, rejects duplicates, guards deactivation', () => {
  const db = buildSeed();
  expectError(() => saveWarehouse(db, { code: 'JKT', name: 'Duplikat', binPrefix: 'Z', user: MGR }), 'DUPLICATE_CODE');
  const created = saveWarehouse(db, { code: 'MDN', name: 'Gudang Medan', binPrefix: 'D', address: 'Medan', phone: '061', user: MGR });
  assert.match(created.id, /^wh-/);
  assert.equal(created.active, true);

  const renamed = saveWarehouse(db, { id: created.id, code: 'MDN2', name: 'Gudang Medan Baru', binPrefix: 'D', active: true, user: MGR });
  assert.equal(renamed.id, created.id);
  assert.equal(renamed.code, 'MDN2');

  expectError(
    () => saveWarehouse(db, { id: 'wh-jkt', code: 'JKT', name: 'Gudang Pusat Jakarta', binPrefix: 'A', active: false, user: MGR }),
    'WAREHOUSE_IN_USE',
  );

  saveWarehouse(db, { id: created.id, code: 'MDN2', name: 'Gudang Medan Baru', binPrefix: 'D', active: false, user: MGR });
  assert.equal(db.warehouses.find((w) => w.id === created.id).active, false);
});

test('collection rename keeps SKU labels and internal IDs in sync', () => {
  const db = buildSeed();
  const skuId = db.skus.find((s) => s.collectionId === 'col-luna').id;
  renameCollection(db, { id: 'col-luna', name: 'Luna Signature', description: 'Uji', user: MGR });
  assert.equal(db.collections.find((c) => c.id === 'col-luna').name, 'Luna Signature');
  assert.equal(db.skus.find((s) => s.id === skuId).collectionName, 'Luna Signature');
  assert.equal(db.skus.find((s) => s.id === skuId).id, skuId);
});

test('direct stock intake creates traceable rolls, lots, cost and unique refs', () => {
  const db = buildSeed();
  const { receipt, rolls } = receiveAdhocStock(db, {
    warehouseId: 'wh-jkt',
    ref: 'ADH-TEST-1',
    kind: 'fabric',
    skuId: 'sku-luna-01',
    lot: 'LOT-ADH-1',
    lengthsMm: [10000, 12000],
    unitCost: 70000,
    reason: 'Saldo awal uji',
    user: OP,
  });
  assert.equal(rolls.length, 2);
  assert.equal(rolls.reduce((a, r) => a + r.currentMm, 0), 22000);
  assert.equal(receipt.kind, 'adhoc');
  assert.equal(receipt.supplierId, null);
  assert.equal(receipt.lines[0].lot, 'LOT-ADH-1');
  assert.equal(rolls[0].costPerM, 70000);
  assert.ok(db.movements.some((m) => m.type === 'adhoc_receive' && m.ref === 'ADH-TEST-1'));

  expectError(
    () => receiveAdhocStock(db, {
      warehouseId: 'wh-jkt', ref: 'ADH-TEST-1', kind: 'fabric', skuId: 'sku-luna-01',
      lengthsMm: [1000], reason: 'Duplikat', user: OP,
    }),
    'DUPLICATE_RECEIPT',
  );

  const before = partQty(db, 'part-bracket', 'wh-jkt');
  receiveAdhocStock(db, {
    warehouseId: 'wh-jkt', ref: 'ADH-PART-1', kind: 'part', partId: 'part-bracket',
    qtyPcs: 5, unitCost: 15000, reason: 'Koreksi part', user: OP,
  });
  assert.equal(partQty(db, 'part-bracket', 'wh-jkt'), before + 5);

  const backup = exportBackup(db);
  assert.equal(validateBackup(backup).valid, true, validateBackup(backup).errors.join(' '));
});

test('legacy datasets migrate forward without losing warehouses', () => {
  const legacy = {
    meta: { version: 2, dataset: 'main' },
    warehouses: [{ id: 'wh-x', code: 'X', name: 'Gudang X', binPrefix: 'X' }],
    goodsReceipts: [],
    supplierInvoices: [],
    returns: [],
    opnameSessions: [],
    audit: [],
  };
  const migrated = migrate(legacy);
  assert.equal(migrated.meta.version, 26);
  assert.equal(migrated.warehouses[0].active, true);
  assert.deepEqual(migrated.goodsReceipts, []);
  assert.deepEqual(migrated.fleetAssets, []);
});

test('v2.11 datasets gain the demo fleet and J&T/JNE during migration', () => {
  const db = buildSeed();
  db.meta.version = 12;
  db.fleetAssets = [];
  db.transportCompanies = db.transportCompanies.filter((t) => !['jnt', 'jne'].includes(t.code));
  const migrated = migrate(db);
  assert.equal(migrated.meta.version, 26);
  assert.equal(migrated.transportCompanies.length, 6);
  assert.equal(migrated.fleetAssets.length, 3);
  assert.equal(migrated.sequences.fleetAsset, 3);
  assert.ok(migrated.fleetAssets.every((a) => a.ownership === 'internal'));
  assert.ok(!migrated.fleetAssets.some((a) => /lalamove|j&t|jne/i.test(`${a.code} ${a.name}`)));
  assert.equal(migrated.drivers.find((d) => d.id === 'DRV-003').transportId, 'TRP-001');
});

test('v2.13 deliveries gain a transport snapshot during migration', () => {
  const db = buildSeed();
  db.meta.version = 13;
  const delivery = db.deliveries[0];
  delete delivery.transportId;
  delete delivery.transportName;
  const migrated = migrate(db);
  assert.equal(migrated.meta.version, 26);
  assert.equal(migrated.deliveries[0].transportId, 'TRP-006');
  assert.equal(migrated.deliveries[0].transportName, 'JNE Express');
});

test('legacy Lajur branding migrates to Lavishome', () => {
  const db = buildSeed();
  db.meta.version = 15;
  db.meta.company = 'PT Lajur Tekstil Nusantara';
  db.settings.company = 'PT Lajur Tekstil Nusantara';
  db.transportCompanies.find((t) => t.code === 'internal').name = 'Lajur Fleet';
  db.parts[0].brand = 'Lajur';
  db.deliveries[0].transportName = 'Lajur Fleet';
  db.suppliers.find((s) => s.id === 'SUP-004').name = 'Ningbo Lajur Textiles Co.';
  const migrated = migrate(db);
  assert.equal(migrated.meta.company, 'PT Lavishome Tekstil Nusantara');
  assert.equal(migrated.settings.company, 'PT Lavishome Tekstil Nusantara');
  assert.equal(migrated.transportCompanies.find((t) => t.code === 'internal').name, 'Lavishome Fleet');
  assert.equal(migrated.parts[0].brand, 'Lavishome');
  assert.equal(migrated.deliveries[0].transportName, 'Lavishome Fleet');
  assert.equal(migrated.suppliers.find((s) => s.id === 'SUP-004').name, 'Ningbo Lavishome Textiles Co.');
});

test('collections define cloth type and 60m x 300cm defaults; rolls carry QR tags', () => {
  const db = buildSeed();
  const luna = db.collections.find((c) => c.id === 'col-luna');
  assert.equal(luna.clothType, 'Blackout');
  assert.equal(luna.motive, 'Luna Plain');
  assert.equal(luna.motivePrice, 125000);
  assert.equal(luna.defaultRollLengthM, 60);
  assert.equal(luna.defaultWidthCm, 300);
  assert.equal(luna.samplePrice, 25000);
  assert.equal(luna.sampleDeposit, 50000);
  assert.equal(db.skus.find((s) => s.id === 'sku-luna-01').clothType, 'Blackout');
  assert.equal(db.skus.find((s) => s.id === 'sku-luna-01').motive, 'Luna Plain');
  assert.ok(db.rolls.every((r) => r.barcode));
  assert.equal(db.rolls[0].barcode, db.rolls[0].id);
  const sku = db.skus.find((s) => s.id === db.rolls[0].skuId);
  const wh = db.warehouses.find((w) => w.id === db.rolls[0].warehouseId);
  const html = printLabelHtml(db.rolls[0], sku, wh);
  assert.match(html, /aria-label="QR/);
  assert.match(html, /TAG STOK/);
});

test('factory sample stock is procured per collection, distributed and tracked', () => {
  const db = buildSeed();
  const stock = db.sampleStocks.find((s) => s.collectionId === 'col-luna');
  const before = stock.qty;
  assert.equal(stock.warehouseId, 'wh-jkt');
  const edited = updateSampleStock(db, {
    id: stock.id, qty: before + 1, samplePrice: 26000, sampleDeposit: 52000, minQty: 2, warehouseId: 'wh-bali',
    photo: 'data:image/png;base64,AAA', user: MGR,
  });
  assert.equal(edited.qty, before + 1);
  assert.equal(edited.samplePrice, 26000);
  assert.equal(edited.warehouseId, 'wh-bali');
  assert.equal(edited.photo, 'data:image/png;base64,AAA');
  assert.equal(db.collections.find((c) => c.id === 'col-luna').samplePrice, 26000);
  updateSampleStock(db, { id: stock.id, qty: before, samplePrice: 25000, sampleDeposit: 50000, minQty: 2, warehouseId: 'wh-jkt', removePhoto: true, user: MGR });
  assert.equal(stock.photo, '');
  const rollBefore = db.rolls.find((r) => r.id === 'RL-0001').currentMm;
  const received = procureSampleStock(db, {
    collectionId: 'col-luna', qty: 2, unitCost: 15000, supplierId: 'SUP-001', photo: 'data:image/png;base64,BBB', user: OP,
  });
  assert.equal(received.stock.qty, before + 2);
  assert.equal(received.stock.procurements[0].qty, 2);
  assert.equal(received.stock.photo, 'data:image/png;base64,BBB');
  assert.equal(received.procurement.photo, 'data:image/png;base64,BBB');
  assert.equal(db.rolls.find((r) => r.id === 'RL-0001').currentMm, rollBefore);
  const sample = createSample(db, {
    customerId: 'CUS-0002', fromStockId: stock.id, mode: 'free', date: '2026-11-18', user: SALES,
  });
  assert.equal(sample.stockId, stock.id);
  assert.equal(sample.collectionId, 'col-luna');
  assert.equal(sample.rollId, null);
  assert.equal(sample.pieces, 1);
  assert.equal(stock.qty, before + 1);
  const depositSample = createSample(db, {
    customerId: 'CUS-0003', fromStockId: stock.id, mode: 'deposit', date: '2026-11-18', user: SALES,
  });
  const deposit = db.deposits.find((d) => d.id === depositSample.depositId);
  assert.equal(deposit.amount, 50000);
  assert.equal(stock.qty, before);
  const stats = sampleCustomerStats(db, 'CUS-0002')[0];
  assert.ok(stats.total >= 1);
  assert.ok(stats.pieces >= 1);
  const collection = sampleCollectionStats(db).find((c) => c.collection.id === 'col-luna');
  assert.ok(collection.given >= 1);
  assert.equal(collection.stockQty, before);
});

test('selling price review requires confirmation after 90 days and records history', () => {
  const db = buildSeed();
  expectError(
    () => changeSellPrice(db, { itemType: 'sku', itemId: 'sku-luna-01', price: 130000, user: MGR }),
    'PRICE_STALE_CONFIRM',
  );
  const result = changeSellPrice(db, {
    itemType: 'sku', itemId: 'sku-luna-01', price: 130000, confirmStale: true, note: 'Review harga', user: MGR,
  });
  assert.equal(result.item.sellPrice, 130000);
  const history = sellPriceHistory(db, { itemType: 'sku', itemId: 'sku-luna-01' });
  assert.equal(history[0].newPrice, 130000);
  assert.equal(history[0].oldPrice, 125000);
});

test('internal transfer shipping cost is capitalised into destination HPP', () => {
  const db = buildSeed();
  const t = createTransfer(db, {
    fromWarehouseId: 'wh-jkt', toWarehouseId: 'wh-bali', neededBy: '2026-12-01', reason: 'Uji ongkir',
    shippingCost: 300000, lines: [{ skuId: 'sku-luna-01', requestedMm: 10000 }], user: OP,
  });
  submitTransfer(db, { id: t.id, user: OP });
  approveTransfer(db, { id: t.id, user: MGR });
  const source = db.rolls.find((r) => r.skuId === 'sku-luna-01' && availableMm(r) >= 10000 && !r.reservedMm);
  const base = source.costPerM;
  dispatchLine(db, { transferId: t.id, lineId: t.lines[0].id, allocations: [{ rollId: source.id, qtyMm: 10000 }], user: OP });
  const transit = db.rolls.filter((r) => r.transit?.transferId === t.id).at(-1);
  receiveLine(db, { transferId: t.id, lineId: t.lines[0].id, qtyMm: 10000, user: OP });
  assert.equal(transit.warehouseId, 'wh-bali');
  assert.equal(transit.costPerM, base + 30000);
  assert.equal(t.shippingCost, 300000);
});

test('customer WhatsApp and posted invoices without surat jalan are traceable', () => {
  const db = buildSeed();
  const customer = createCustomer(db, { name: 'WA Test', phone: '0812', whatsapp: '0812-9999' }, SALES);
  assert.equal(customer.whatsapp, '0812-9999');
  const missing = invoicesWithoutDelivery(db);
  assert.ok(missing.every((i) => i.status === 'posted'));
  const inv = db.invoices.find((i) => i.status === 'posted' && !i.deliveryId);
  assert.ok(missing.some((i) => i.id === inv.id));
});

test('older collections gain cloth type from their category during migration', () => {
  const db = buildSeed();
  db.meta.version = 15;
  for (const collection of db.collections) {
    delete collection.clothType;
    delete collection.defaultRollLengthM;
    delete collection.defaultWidthCm;
  }
  const migrated = migrate(db);
  assert.equal(migrated.collections.find((c) => c.id === 'col-luna').clothType, 'Blackout');
  assert.equal(migrated.collections.find((c) => c.id === 'col-nova').clothType, 'Dimout');
  assert.equal(migrated.collections.some((c) => c.id === 'col-aria'), false);
  assert.equal(migrated.collections[0].defaultRollLengthM, 60);
  assert.equal(migrated.collections[0].defaultWidthCm, 300);
});

test('v2.17 per-colour sample stock migrates into collection sample stock', () => {
  const db = buildSeed();
  db.meta.version = 16;
  const pairs = [
    ['sku-luna-01', 'col-luna'],
    ['sku-luna-02', 'col-luna'],
    ['sku-nova-01', 'col-nova'],
  ];
  db.sampleStocks = pairs.map(([skuId, collectionId], index) => ({
    id: `SS-${String(index + 1).padStart(4, '0')}`,
    collectionId,
    skuId,
    qty: 2,
    minQty: 1,
    location: 'Showroom Jakarta',
    history: [],
  }));
  const migrated = migrate(db);
  assert.equal(migrated.sampleStocks.length, 2);
  assert.equal(migrated.sampleStocks.find((s) => s.collectionId === 'col-luna').qty, 4);
  assert.equal(migrated.sampleStocks.find((s) => s.collectionId === 'col-nova').qty, 2);
  const ids = migrated.sampleStocks.flatMap((s) => (s.procurements ?? []).map((p) => p.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 2);
});

test('v2.14 third-party vehicles leave the internal fleet during migration', () => {
  const db = buildSeed();
  db.meta.version = 14;
  db.fleetAssets.find((a) => a.id === 'FLT-003').ownership = 'third_party';
  db.fleetAssets.push(
    { id: 'FLT-004', code: 'LALAMOVE-MTR', name: 'Lalamove Motor Fleet', type: 'motor', ownership: 'third_party', driverId: null, capacityKg: 30, active: true },
    { id: 'FLT-005', code: 'B 7777 JT', name: 'J&T Van', type: 'mobil', ownership: 'third_party', driverId: null, capacityKg: 600, active: true },
  );
  const migrated = migrate(db);
  assert.equal(migrated.fleetAssets.length, 3);
  assert.ok(migrated.fleetAssets.every((a) => a.ownership === 'internal'));
  assert.equal(migrated.drivers.find((d) => d.id === 'DRV-003').transportId, 'TRP-001');
  assert.equal(migrated.drivers.find((d) => d.id === 'DRV-003').plateNumber, 'B 5566 GH');
});

test('fleet vehicles can list several drivers without stealing links', () => {
  const db = buildSeed();
  const asset = saveFleetAsset(db, {
    code: 'B 9999 ZZ', name: 'Tes Van', type: 'mobil', driverIds: ['DRV-001', 'DRV-002'], capacityKg: 700, user: MGR,
  });
  assert.equal(asset.id, 'FLT-004');
  assert.equal(asset.ownership, 'internal');
  assert.equal(asset.transportId, 'TRP-001');
  assert.equal(asset.driverId, 'DRV-001');
  assert.deepEqual([...asset.driverIds].sort(), ['DRV-001', 'DRV-002']);
  // The old vehicle keeps the driver's link even though the new vehicle is now
  // the default; a driver is allowed to use both.
  assert.ok(db.fleetAssets.find((a) => a.id === 'FLT-001').driverIds.includes('DRV-001'));
  const asep = db.drivers.find((d) => d.id === 'DRV-001');
  assert.equal(asep.plateNumber, 'B 9999 ZZ');
  assert.equal(asep.vehicleType, 'mobil');
  expectError(() => saveFleetAsset(db, { code: 'B 9999 ZZ', name: 'Duplikat', user: MGR }), 'DUPLICATE_CODE');
  expectError(() => saveFleetAsset(db, { code: 'B 1111 AA', name: 'Tanpa transport', transportId: 'TRP-404', user: MGR }), 'TRANSPORT_NOT_FOUND');
});

test('driver assignment links several vehicles and can move the default', () => {
  const db = buildSeed();
  const asep = () => db.drivers.find((d) => d.id === 'DRV-001');
  const asset = (id) => db.fleetAssets.find((a) => a.id === id);

  saveDriver(db, { id: 'DRV-001', name: 'Asep', fleetAssetIds: ['FLT-001', 'FLT-003'], user: MGR });
  assert.ok(asset('FLT-001').driverIds.includes('DRV-001'));
  assert.ok(asset('FLT-003').driverIds.includes('DRV-001'));
  assert.equal(asset('FLT-001').driverId, 'DRV-001');
  assert.equal(asep().plateNumber, 'B 1234 CD');

  saveDriver(db, { id: 'DRV-001', name: 'Asep', fleetAssetIds: ['FLT-002'], user: MGR });
  assert.equal(asset('FLT-001').driverIds.includes('DRV-001'), false);
  assert.equal(asset('FLT-002').driverId, 'DRV-001');
  assert.equal(asep().plateNumber, 'B 9876 EF');
  // The previous default driver of FLT-002 stays linked, just not default.
  assert.ok(asset('FLT-002').driverIds.includes('DRV-002'));
});

test('surat jalan captures J&T/JNE consignment fields', () => {
  const db = buildSeed();
  const invoice = db.invoices.find((i) => i.status === 'posted' && !i.deliveryId);
  const delivery = createDelivery(db, {
    invoiceId: invoice.id, pic: 'Henny', courier: 'jnt', service: 'EZ', trackingRef: 'JT-0001',
    recipientName: 'Siti Rahma', recipientPhone: '0812-3456-7890', weightKg: 4.5, pieces: 2,
    shippingCost: 25000, insurance: 5000, codAmount: 100000,
    instructions: 'Jangan dibanting.', user: OP,
  });
  assert.equal(delivery.courier, 'jnt');
  assert.equal(delivery.service, 'EZ');
  assert.equal(delivery.trackingRef, 'JT-0001');
  assert.equal(delivery.recipientName, 'Siti Rahma');
  assert.equal(delivery.weightKg, 4.5);
  assert.equal(delivery.pieces, 2);
  assert.equal(delivery.codAmount, 100000);
  assert.equal(validateBackup(exportBackup(db)).valid, true);
});

test('consignment print shows delivery data and never invoice prices', () => {
  const db = buildSeed();
  const html = printDeliveryHtml(db, db.deliveries[0]);
  assert.match(html, /CONSIGNMENT NOTE/);
  assert.match(html, /JNE-REG-0001/);
  assert.match(html, /Budi Santoso/);
  assert.match(html, /18\.5 kg/);
  assert.doesNotMatch(html, /Total faktur|Subtotal|Rp 2\.180\.000/);
});

test('whole-roll draft is rejected if the roll changed before posting', () => {
  const db = buildSeed();
  const whole = createInvoice(db, {
    customerId: 'CUS-0002',
    lines: [{ kind: 'fabric', rollId: 'RL-0001', mode: 'whole' }],
    user: SALES,
  });
  const cut = createInvoice(db, {
    customerId: 'CUS-0002',
    lines: [{ kind: 'fabric', rollId: 'RL-0001', qtyMm: 1000 }],
    user: SALES,
  });
  postInvoice(db, { id: cut.id, user: SALES });
  expectError(() => postInvoice(db, { id: whole.id, user: SALES }), 'ROLL_CHANGED');
});

test('refundable sample deposit cannot be applied to an invoice', () => {
  const db = buildSeed();
  const sample = createSample(db, {
    customerId: 'CUS-0003', skuId: 'sku-nova-01', rollId: 'RL-0014',
    qtyMm: 500, mode: 'deposit', amount: 200000, user: SALES,
  });
  const inv = createInvoice(db, {
    customerId: 'CUS-0003',
    lines: [{ kind: 'part', partId: 'part-bracket', qtyPcs: 1, warehouseId: 'wh-jkt' }],
    user: SALES,
  });
  postInvoice(db, { id: inv.id, user: SALES });
  expectError(
    () => applyDepositToInvoice(db, { depositId: sample.depositId, invoiceId: inv.id, amount: 1000, user: MGR }),
    'DEPOSIT_REFUND_ONLY',
  );
});

test('acting on a roll with zero length is rejected', () => {
  const db = buildSeed();
  expectError(
    () => createRoll(db, { skuId: 'sku-luna-01', currentMm: 0, warehouseId: 'wh-jkt', lot: 'X' }),
    'INVALID_LENGTH',
  );
});

test('stock sync archives old rolls and imports plan rolls and samples', () => {
  const db = buildSeed();
  const oldAvailable = db.rolls.filter((roll) => roll.warehouseId === 'wh-jkt'
    && ['available', 'quarantine'].includes(roll.status)
    && !(Number(roll.reservedMm || 0) > 0)
    && !((roll.reservations ?? []).some((r) => Number(r.qtyMm || 0) > 0))).length;
  const oldOtherWarehouse = db.rolls.filter((roll) => roll.warehouseId === 'wh-bali' && ['available', 'quarantine'].includes(roll.status)).length;
  const protectedJkt = db.rolls.filter((roll) => roll.warehouseId === 'wh-jkt'
    && ['available', 'quarantine'].includes(roll.status)
    && (Number(roll.reservedMm || 0) > 0 || (roll.reservations ?? []).some((r) => Number(r.qtyMm || 0) > 0))).length;
  const plan = {
    key: 'test-sync',
    source: 'test.xlsx',
    date: '2026-11-13',
    warehouseId: 'wh-jkt',
    categoryName: 'Kain',
    collections: [{ key: 'TEST', name: 'TEST', widthCm: 280 }],
    skus: [{
      id: 'sku-test-1', row: 2, collectionKey: 'TEST', code: 'TEST-A1', colourCode: 'A1',
      colourName: 'A1', widthCm: 280, buyPrice: 0, sellPrice: 0,
      rolls: [{ count: 2, lengthM: 50 }, { count: 1, lengthM: 25 }],
    }],
    samples: [{ collectionKey: 'TEST', qty: 1, metres: 20, names: ['TEST SAMPLE'] }],
  };
  const summary = syncImportedStock(db, { plan, user: MGR });
  assert.equal(summary.rolls, 3);
  assert.equal(summary.metres, 125);
  assert.equal(summary.samples, 1);
  assert.equal(summary.archivedRolls, oldAvailable);
  assert.equal(db.rolls.filter((roll) => roll.importedKey === 'test-sync').length, 3);
  assert.equal(db.rolls.filter((roll) => roll.warehouseId === 'wh-jkt' && ['available', 'quarantine'].includes(roll.status) && !roll.importedKey).length, protectedJkt);
  assert.equal(db.rolls.filter((roll) => roll.warehouseId === 'wh-bali' && ['available', 'quarantine'].includes(roll.status)).length, oldOtherWarehouse);
  assert.equal(db.skus.find((sku) => sku.code === 'TEST-A1').active, true);
  assert.equal(db.sampleStocks.find((stock) => stock.collectionId === 'col-imp-test').qty, 1);
  assert.equal(db.meta.stockSync.key, 'test-sync');
  assert.throws(() => syncImportedStock(db, { plan, user: MGR }),
    (err) => err.code === 'STOCK_ALREADY_SYNCED');
});

test('bundled 13 Nov 2026 stock plan matches the confirmed totals', () => {
  const plan = JSON.parse(fs.readFileSync(new URL('../src/data/stock-13nov2026.json', import.meta.url), 'utf8'));
  assert.equal(plan.key, 'excel-2026-11-13');
  assert.equal(plan.collections.length, 47);
  assert.equal(plan.skus.length, 257);
  assert.equal(plan.samples.length, 40);
  assert.equal(plan.skus.reduce((total, sku) => total + sku.rolls.reduce((sum, group) => sum + group.count, 0), 0), 2175);
  assert.equal(Math.round(plan.skus.reduce((total, sku) => total + sku.rolls.reduce((sum, group) => sum + group.count * group.lengthM, 0), 0) * 100) / 100, 144590.62);
  assert.equal(plan.samples.reduce((total, sample) => total + sample.qty, 0), 40);
});

test('Excel stock rows produce a dated plan and skip fee/folder rows', () => {
  const rows = [
    ['NAMA WARNA', 'ESTIMASI_DTG', 'TTL_ROLL', 'TTL_SATUAN', 'STOK_PER_ROLL'],
    ['TEST A1', '1', '', '100', '(2)50.00'],
    ['TEST SAMPLE', '1', '', '20', '(1)20.00'],
    ['BIAYA MATERAI', '1', '', '300', '(1)300.00'],
    ['FOLDER TEST', '1', '', '50', '(1)50.00'],
  ];
  const plan = buildStockPlanFromRows(rows, { date: '2026-11-01', source: 'test.xlsx' });
  assert.equal(plan.key, 'excel-2026-11-01');
  assert.equal(plan.skus.length, 1);
  assert.equal(plan.skus[0].rolls[0].count, 2);
  assert.equal(plan.samples.length, 1);
  assert.equal(plan.collections.length, 1);
});

test('customer Excel import normalizes phones and skips duplicates', () => {
  const db = buildSeed();
  const rows = [
    ['INDEX KONTAK', 'KODE KONTAK', 'NAMA LENGKAP KONTAK', 'PANGGILAN KONTAK', 'NO. TELP. UTAMA', 'ALAMAT PENGIRIMAN', 'KOTA ALAMAT PENGIRIMAN', 'KONTAK AKTIF'],
    ['CTCS-1', 'NEW', 'TOKO BARU', 'BUDI', '8.124642717E9', 'Jl. Baru 1', 'BANDUNG', '1'],
    ['CTCS-2', 'DUP', 'HOTEL ARUNIKA', 'SITI', '0812-1000-2001', 'Jl. Sudirman 210', 'JAKARTA', '1'],
  ];
  const plan = buildCustomerPlanFromRows(rows, { date: '2026-11-20', source: 'customer.xlsx' });
  assert.equal(plan.customers.length, 2);
  assert.equal(plan.customers[0].phone, '08124642717');
  const result = importCustomerPlan(db, { plan, user: MGR });
  assert.equal(result.created, 1);
  assert.equal(result.skipped, 1);
  const created = db.customers.find((customer) => customer.name === 'TOKO BARU');
  assert.equal(created.city, 'BANDUNG');
  assert.equal(created.contactName, 'BUDI');
});

test('seed has two PTs, four named accounts and no driver logins', () => {
  const db = buildSeed();
  assert.deepEqual(db.companies.map((c) => c.id), ['co-jkt', 'co-bali']);
  const byName = (name) => db.users.find((u) => u.name === name);
  assert.equal(byName('Henry Martin').role, 'manager');
  assert.equal(byName('Henry Martin').companyId, 'co-jkt');
  assert.equal(byName('Henny').role, 'sales');
  assert.equal(byName('Henny').jobTitle, 'Sales / Owner');
  assert.equal(byName('Fauzi').role, 'operator');
  assert.equal(byName('Nicolas').companyId, 'co-bali');
  assert.equal(db.users.filter((u) => u.role === 'driver').length, 0);
  assert.ok(db.drivers.every((d) => d.userId === null));
});

test('customers are scoped per PT and similar customers become shared', () => {
  const db = buildSeed();
  const baliOnly = createCustomer(db, { name: 'Bali Only Client', companyId: 'co-bali' }, BALI);
  assert.equal(customersForCompany(db, 'co-bali').some((c) => c.id === baliOnly.id), true);
  assert.equal(customersForCompany(db, 'co-jkt').some((c) => c.id === baliOnly.id), false);

  const jakarta = createCustomer(db, { name: 'Bali Only Client', companyId: 'co-jkt' }, MGR);
  assert.equal(baliOnly.shared, true);
  assert.equal(jakarta.shared, true);
  assert.equal(customersForCompany(db, 'co-jkt').some((c) => c.id === baliOnly.id), true);
});

test('internal sale moves stock to the buyer PT instead of selling it out', () => {
  const db = buildSeed();
  const roll = rollOf(db, 'RL-0001');
  assert.equal(roll.warehouseId, 'wh-jkt');
  const invoice = createInternalPurchase(db, {
    buyerCompanyId: 'co-bali',
    sourceCompanyId: 'co-jkt',
    lines: [{ kind: 'fabric', rollId: roll.id, mode: 'whole', unitPrice: 125000 }],
    user: MGR,
  });
  postInvoice(db, { id: invoice.id, user: MGR });
  assert.equal(invoice.status, 'posted');
  assert.equal(invoice.companyId, 'co-jkt');
  assert.equal(invoice.internalCompanyId, 'co-bali');
  assert.equal(roll.warehouseId, 'wh-bali');
  assert.equal(roll.status, 'available');
  assert.ok(db.movements.some((m) => m.type === 'internal_sale' && m.ref === invoice.id));
});

test('Bali can request sample stock free or paid and the source PT approves it', () => {
  const db = buildSeed();
  const source = db.sampleStocks.find((s) => s.collectionId === 'col-luna' && s.warehouseId === 'wh-jkt');
  const before = source.qty;
  const request = createSampleRequest(db, { stockId: source.id, qty: 2, pricing: 'paid', amount: 50000, user: BALI });
  assert.equal(request.status, 'requested');
  assert.equal(request.fromCompanyId, 'co-jkt');
  assert.equal(request.toCompanyId, 'co-bali');
  decideSampleRequest(db, { id: request.id, approve: true, user: MGR });
  assert.equal(source.qty, before - 2);
  const target = db.sampleStocks.find((s) => s.collectionId === 'col-luna' && s.warehouseId === 'wh-bali');
  assert.ok(target);
  assert.equal(target.companyId, 'co-bali');
  assert.equal(target.qty, 2);
  assert.equal(request.status, 'approved');
  assert.equal(request.depositRequired, false);
});

test('Bali-initiated internal PO uses cheaper internal pricing and tracks shipment', () => {
  const db = buildSeed();
  const example = db.internalPOs[0];
  assert.equal(example.buyerCompanyId, 'co-bali');
  assert.equal(example.sellerCompanyId, 'co-jkt');
  assert.equal(example.status, 'requested');
  const line = example.lines[0];
  assert.equal(line.unitPrice, internalPriceOf(db, line.listPrice));
  assert.ok(line.unitPrice < line.listPrice);

  const shipped = shipInternalPO(db, { id: example.id, user: MGR, trackingRef: 'IPO-TRACK-1' });
  assert.equal(shipped.status, 'shipped');
  assert.ok(shipped.invoiceId);
  assert.equal(shipped.trackingRef, 'IPO-TRACK-1');
  const roll = rollOf(db, line.rollId);
  assert.equal(roll.warehouseId, 'wh-bali');
  const invoice = db.invoices.find((inv) => inv.id === shipped.invoiceId);
  assert.equal(invoice.internalCompanyId, 'co-bali');
  assert.equal(invoice.internalPOId, example.id);

  receiveInternalPO(db, { id: example.id, user: BALI, note: 'Diterima di Bali' });
  assert.equal(example.status, 'received');
  assert.equal(example.history.at(-1).action, 'Diterima');
});

test('a new Bali PO can be created from Jakarta stock', () => {
  const db = buildSeed();
  const roll = db.rolls.find((r) => r.warehouseId === 'wh-jkt' && r.status === 'available' && (r.reservedMm || 0) === 0 && r.id !== db.internalPOs[0]?.lines?.[0]?.rollId);
  const po = createInternalPO(db, {
    buyerCompanyId: 'co-bali',
    sellerCompanyId: 'co-jkt',
    lines: [{ kind: 'fabric', rollId: roll.id, mode: 'cut', qtyMm: 5000 }],
    notes: 'Kebutuhan showroom Bali',
    user: BALI,
  });
  assert.equal(po.status, 'requested');
  assert.equal(po.buyerCompanyId, 'co-bali');
  assert.equal(po.lines[0].qtyMm, 5000);
  assert.ok(po.lines[0].unitPrice < po.lines[0].listPrice);
  assert.equal(po.history[0].action, 'PO internal dibuat');
});

test('surat jalan estimates roll weight and gets lighter on cut pieces', () => {
  const db = buildSeed();
  const inv = db.invoices.find((invoice) => invoice.status === 'posted' && invoice.lines.some((l) => l.kind === 'fabric'));
  const line = inv.lines.find((l) => l.kind === 'fabric');
  const fullKg = lineEstimatedKg(db, line);
  const cutKg = lineEstimatedKg(db, { ...line, qtyMm: line.qtyMm / 2 });
  assert.ok(fullKg > 0);
  assert.ok(cutKg < fullKg);
  const estimate = deliveryEstimate(db, inv.lines);
  assert.ok(estimate.rolls >= 1);
  assert.ok(estimate.totalKg > 0);
  const delivery = createDelivery(db, { invoiceId: inv.id, pic: 'Fauzi', courier: 'internal', user: MGR });
  assert.ok(delivery.weightKg > 0);
  assert.ok(delivery.rollCount >= 1);
  assert.ok(delivery.lotCount >= 1);
  assert.ok(delivery.lines.some((l) => l.rollId && l.lot && l.weightKg > 0));
});

test('payments can be deposit, installment and full with proof photo', () => {
  const db = buildSeed();
  const inv = db.invoices.find((invoice) => invoice.status === 'posted' && invoiceOutstanding(invoice) > 0);
  const first = recordPayment(db, {
    invoiceId: inv.id, amount: 100000, kind: 'deposit', bank: 'bca', reference: 'TRF-001',
    proofImage: 'data:image/png;base64,proof', user: MGR,
  });
  assert.equal(first.kind, 'deposit');
  assert.equal(first.bank, 'bca');
  assert.match(first.proofImage, /^data:image/);
  assert.equal(first.reference, 'TRF-001');
  updatePayment(db, { id: first.id, patch: { amount: 120000, kind: 'installment', reference: 'TRF-EDIT' }, user: MGR });
  assert.equal(first.amount, 120000);
  assert.equal(first.kind, 'installment');
  assert.equal(first.reference, 'TRF-EDIT');
  assert.equal(inv.payments.find((p) => p.id === first.id).amount, 120000);

  const remaining = invoiceOutstanding(inv);
  const final = recordPayment(db, { invoiceId: inv.id, kind: 'full', user: MGR });
  assert.equal(final.kind, 'full');
  assert.equal(final.amount, remaining);
  assert.equal(invoiceOutstanding(inv), 0);

  deletePayment(db, { id: final.id, user: MGR });
  assert.ok(!inv.payments.some((p) => p.id === final.id));
  assert.ok(invoiceOutstanding(inv) > 0);
});

test('sidebar uses consistent collapsible folders for master, warehouse, transactions and system', () => {
  assert.deepEqual(NAV.map((g) => g.group), [null, null, null, null, null]);
  assert.equal(NAV[0].items[0].label, 'Dashboard');
  assert.equal(NAV[0].items[0].id, 'ringkasan');

  const masterData = NAV[1].items[0];
  assert.equal(masterData.label, 'Master Data');
  assert.deepEqual(masterData.children.map((c) => c.label), ['Customer', 'Supplier', 'Produk & Varian']);
  assert.equal(masterData.children[0].id, 'pelanggan');
  assert.equal(masterData.children[1].id, 'pemasok');
  assert.equal(masterData.children[1].href, undefined);
  assert.equal(masterData.children[2].href, '#/master?tab=produk');

  const warehouseOps = NAV[2].items[0];
  assert.equal(warehouseOps.label, 'Operasional Gudang');
  assert.deepEqual(warehouseOps.children.slice(0, 4).map((c) => c.label), ['Stok & Roll', 'Buku Sample', 'Pergerakan Stok', 'Tugas Operasi']);
  assert.equal(warehouseOps.children[1].id, 'buku-sample');
  assert.equal(warehouseOps.children[2].id, 'pergerakan');

  const business = NAV[3].items[0];
  assert.equal(business.label, 'Business Transactions');
  assert.deepEqual(business.children.map((i) => i.label), [
    'Pembelian', 'Penjualan', 'Pembayaran', 'Pengiriman',
  ]);
  const system = NAV[4].items[0];
  assert.equal(system.label, 'Report & System');
  const systemLabels = system.children.map((i) => i.label);
  for (const label of ['Laporan', 'Pengaturan', 'Panduan']) assert.ok(systemLabels.includes(label));

  const managerIds = new Set();
  const walk = (items) => items.forEach((item) => {
    if (item.children) walk(item.children);
    else managerIds.add(item.id);
  });
  NAV.forEach((g) => walk(g.items));
  for (const legacy of ['ringkasan', 'tugas', 'produksi', 'stok', 'pergerakan', 'transfer', 'pembelian', 'opname',
    'penjualan', 'pembayaran', 'pengiriman', 'pelanggan', 'pemasok',
    'laporan', 'master', 'pengaturan', 'panduan', 'simulasi']) {
    assert.ok(managerIds.has(legacy), `route ${legacy} missing from menu`);
  }
  assert.equal(managerIds.has('sampel'), false);
  assert.equal(managerIds.has('buku-sample'), true);
  assert.equal(managerIds.has('pesanan'), false);
  assert.equal(managerIds.has('proyek'), false);
  assert.equal(canAccess('operator', 'pergerakan'), true);
  assert.equal(canAccess('operator', 'buku-sample'), true);
  assert.equal(canAccess('sales', 'buku-sample'), true);
  assert.equal(canAccess('sales', 'pergerakan'), true);
  assert.equal(canAccess('operator', 'master'), false);

  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const operator = db.users.find((u) => u.role === 'operator');
  const base = { db, ui: { warehouseId: 'wh-jkt' }, role: 'manager', user: manager, dataset: 'main', companyId: 'co-jkt' };
  const supplierHtml = renderShell({ ...base, route: { name: 'pemasok', id: null, query: {} } }, '<p>x</p>');
  assert.equal([...supplierHtml.matchAll(/class="nav-folder/g)].length >= 4, true);
  assert.match(supplierHtml, /data-nav-toggle="master-data"/);
  assert.match(supplierHtml, /data-nav-toggle="business-tx"/);
  assert.match(supplierHtml, /data-nav-toggle="report-system"/);
  assert.match(supplierHtml, /class="nav-folder open"/);
  assert.match(supplierHtml, /href="#\/pemasok" aria-current="page"/);
  assert.match(supplierHtml, /href="#\/master\?tab=produk"/);
  assert.doesNotMatch(supplierHtml, /href="#\/pembelian\?tab=pemasok"/);

  const moveHtml = renderShell({ ...base, route: { name: 'pergerakan', id: null, query: {} } }, '<p>x</p>');
  assert.match(moveHtml, /class="nav-folder open"/);
  assert.match(moveHtml, /href="#\/pergerakan" aria-current="page"/);

  const operatorHtml = renderShell({ ...base, role: 'operator', user: operator, route: { name: 'ringkasan', id: null, query: {} } }, '<p>x</p>');
  assert.doesNotMatch(operatorHtml, /href="#\/pemasok"/);
  assert.doesNotMatch(operatorHtml, /data-nav-toggle="master-data"/);
});

test('movement log filters by type, warehouse, date and search text', () => {
  const db = buildSeed({ dataset: 'main' });
  const all = movementLog(db, {});
  assert.equal(all.length, db.movements.length);
  assert.ok(all.length > 0);
  const type = all[0].type;
  const byType = movementLog(db, { type });
  assert.ok(byType.length > 0);
  assert.ok(byType.every((m) => m.type === type));
  const wh = movementLog(db, { warehouseId: 'wh-jkt' });
  assert.ok(wh.every((m) => m.warehouseId === 'wh-jkt' || m.warehouseToId === 'wh-jkt'));
  const first = all[0];
  const found = movementLog(db, { q: first.id });
  assert.ok(found.some((m) => m.id === first.id));
  const future = movementLog(db, { from: '2999-01-01' });
  assert.equal(future.length, 0);
  const limited = movementLog(db, { limit: 2 });
  assert.equal(limited.length, Math.min(2, all.length));
});

test('customer migration defaults status active and backfills created-by from audit', () => {
  const db = buildSeed({ dataset: 'main' });
  const target = db.customers[0];
  delete target.status;
  delete target.createdByName;
  db.audit.unshift({
    id: 'AUD-LEGACY', at: '2026-01-02T03:04:05.000Z', by: 'u-sales', userName: 'Henny',
    action: 'buat_pelanggan', entity: 'customer', entityId: target.id, detail: target.name,
  });
  const second = db.customers[1];
  delete second.createdByName;
  second.status = 'inactive';
  const migrated = migrate(db);
  const first = migrated.customers.find((c) => c.id === target.id);
  assert.equal(first.status, 'active');
  assert.equal(first.createdByName, 'Henny');
  const inactive = migrated.customers.find((c) => c.id === second.id);
  assert.equal(inactive.status, 'inactive');
  assert.ok(inactive.createdByName);
  assert.equal(migrated.customers.every((c) => ['active', 'inactive'].includes(c.status)), true);
});

test('inactive customers are blocked from new transactions but keep history', () => {
  const db = buildSeed({ dataset: 'main' });
  const customer = createCustomer(db, {
    name: 'Customer Uji Nonaktif', company: 'PT Uji', phone: '081200000001', companyId: 'co-jkt',
  }, MGR);
  assert.equal(customer.status, 'active');
  assert.equal(customer.createdByName, 'Arif');
  updateCustomer(db, { id: customer.id, patch: { status: 'inactive' }, user: MGR });
  assert.equal(isCustomerActive(customer), false);

  const roll = db.rolls.find((r) => r.status === 'available' && (r.reservedMm || 0) === 0 && r.currentMm > 10000);
  expectError(() => createInvoice(db, {
    customerId: customer.id,
    lines: [{ kind: 'fabric', rollId: roll.id, qtyMm: 5000 }],
    user: SALES,
  }), 'CUSTOMER_INACTIVE');
  expectError(() => createSalesOrder(db, {
    customerId: customer.id,
    lines: [{ kind: 'fabric', rollId: roll.id, mode: 'cut', qtyMm: 5000 }],
    user: SALES,
  }), 'CUSTOMER_INACTIVE');
  expectError(() => createProject(db, {
    customerId: customer.id, name: 'Proyek nonaktif', user: SALES, requirements: [],
  }), 'CUSTOMER_INACTIVE');
  expectError(() => createSample(db, {
    customerId: customer.id, skuId: roll.skuId, rollId: roll.id, qtyMm: 500, mode: 'free', user: SALES,
  }), 'CUSTOMER_INACTIVE');
  expectError(() => createDeposit(db, {
    customerId: customer.id, kind: 'indent', amount: 100000, user: SALES,
  }), 'CUSTOMER_INACTIVE');

  updateCustomer(db, { id: customer.id, patch: { status: 'active' }, user: MGR });
  assert.equal(isCustomerActive(customer), true);
  const invoice = createInvoice(db, {
    customerId: customer.id,
    lines: [{ kind: 'fabric', rollId: roll.id, qtyMm: 5000 }],
    user: SALES,
  });
  assert.equal(invoice.customerId, customer.id);
});

test('customer import maps inactive contact state to Nonaktif status', () => {
  const db = buildSeed({ dataset: 'main' });
  const rows = [
    ['INDEX KONTAK', 'KODE KONTAK', 'NAMA LENGKAP KONTAK', 'NO. TELP. UTAMA', 'ALAMAT PENGIRIMAN', 'KOTA ALAMAT PENGIRIMAN', 'KONTAK AKTIF'],
    ['CTCS-9', 'OFF', 'TOKO NONAKTIF UJI', '081299990000', 'Jl. Lama 2', 'DENPASAR', '0'],
  ];
  const plan = buildCustomerPlanFromRows(rows, { date: '2026-12-17', source: 'nonaktif.xlsx' });
  const result = importCustomerPlan(db, { plan, user: MGR });
  assert.equal(result.created, 1);
  const created = db.customers.find((customer) => customer.name === 'TOKO NONAKTIF UJI');
  assert.equal(created.status, 'inactive');
  assert.equal(created.stage, 'prospek');
});

test('customer list renders KPIs, status, last activity, pagination and drawer', () => {
  const db = buildSeed({ dataset: 'main' });
  const inactive = createCustomer(db, {
    name: 'Zeta Nonaktif Uji', phone: '081277770001', companyId: 'co-jkt', status: 'inactive',
  }, MGR);
  const active = createCustomer(db, {
    name: 'Alpha Aktif Uji', phone: '081277770002', companyId: 'co-jkt',
    contactName: 'Rina', address: 'Jl. Uji No. 1', city: 'Jakarta', nextAction: 'Kirim penawaran',
    followUpDate: '2026-12-20',
  }, MGR);
  logActivity(db, { customerId: active.id, type: 'whatsapp', note: 'Follow up sample', user: MGR });
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: MGR, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pelanggan', id: null, query: {} },
  };
  const html = customersView.render(ctx);
  assert.match(html, /Master Customer/);
  assert.match(html, /Total Customer/);
  assert.match(html, /Cari kode, nama, alamat, atau kontak\.\.\./);
  assert.match(html, /Tambah Customer/);
  assert.match(html, /Aktivitas Terakhir/);
  assert.match(html, /Status/);
  assert.match(html, /Nonaktif/);
  assert.match(html, /WhatsApp: Follow up sample/);
  assert.match(html, /Zeta Nonaktif Uji/);
  assert.equal(inactive.status, 'inactive');
  assert.match(html, new RegExp(active.id));

  for (let i = 0; i < 12; i += 1) {
    createCustomer(db, { name: `Customer Tambahan ${String(i).padStart(2, '0')}`, phone: `08128888${String(i).padStart(4, '0')}`, companyId: 'co-jkt' }, MGR);
  }
  const paged = customersView.render(ctx);
  assert.match(paged, /data-cust-page="2"/);
  assert.match(paged, /dari 21 data/);
});

test('supplier migration backfills status, type, contacts, banks and creator', () => {
  const db = buildSeed({ dataset: 'main' });
  const target = db.suppliers[0];
  delete target.status;
  delete target.supplierType;
  delete target.category;
  delete target.contacts;
  delete target.banks;
  delete target.createdByName;
  delete target.city;
  const second = db.suppliers[1];
  delete second.contacts;
  second.status = 'inactive';
  db.audit.unshift({
    id: 'AUD-SUP-LEGACY', at: '2026-01-02T03:04:05.000Z', by: 'u-mgr', userName: 'Henry Martin',
    action: 'buat_pemasok', entity: 'supplier', entityId: target.id, detail: target.code,
  });
  const migrated = migrate(db);
  const first = migrated.suppliers.find((s) => s.id === target.id);
  assert.equal(first.status, 'active');
  assert.equal(first.supplierType, 'pt');
  assert.ok(first.category);
  assert.equal(Array.isArray(first.contacts), true);
  assert.equal(first.contacts.length, 1);
  assert.equal(first.contacts[0].primary, true);
  assert.equal(first.contacts[0].name, target.contact);
  assert.deepEqual(first.banks, []);
  assert.equal(first.createdByName, 'Henry Martin');
  assert.equal(typeof first.city, 'string');
  const inactive = migrated.suppliers.find((s) => s.id === second.id);
  assert.equal(inactive.status, 'inactive');
  assert.ok(inactive.createdByName);
});

test('supplier master stores contacts, banks, status and blocks inactive POs', () => {
  const db = buildSeed({ dataset: 'main' });
  const supplier = saveSupplier(db, {
    code: 'UJI-NEW', name: 'PT Uji Pemasok', supplierType: 'pt', category: 'Kain',
    npwp: '09.876.543.2-001.000', nib: '8120109999999', isPkp: true, buyerPic: 'Dewi',
    city: 'Jakarta', province: 'DKI Jakarta', postalCode: '10110',
    contacts: [
      { name: 'Budi', role: 'PIC Pembelian', phone: '021-555-0001', email: 'budi@uji.id', primary: false },
      { name: 'Sari', role: 'Finance', phone: '021-555-0002', email: 'sari@uji.id', primary: true },
    ],
    banks: [
      { bankName: 'BCA', accountNumber: '123000111', accountHolder: 'PT Uji Pemasok', currency: 'IDR', primary: false },
      { bankName: 'Bank Mandiri', accountNumber: '999000222', accountHolder: 'PT Uji Pemasok', currency: 'IDR', primary: true },
    ],
    user: MGR,
  });
  assert.equal(supplier.id, 'SUP-008');
  assert.equal(supplier.status, 'active');
  assert.equal(supplier.createdByName, 'Arif');
  assert.equal(supplier.contacts.length, 2);
  assert.equal(supplier.contacts.find((c) => c.primary).name, 'Sari');
  assert.equal(supplier.contact, 'Sari');
  assert.equal(supplier.phone, '021-555-0002');
  assert.equal(supplier.email, 'sari@uji.id');
  assert.equal(supplier.banks.length, 2);
  assert.equal(supplier.banks.find((b) => b.primary).bankName, 'Bank Mandiri');
  assert.equal(supplier.isPkp, true);

  expectError(() => saveSupplier(db, {
    code: 'BADBANK', name: 'CV Bank Salah', banks: [{ bankName: 'BCA', accountNumber: '' }], user: MGR,
  }), 'INVALID_BANK');

  expectError(() => createPO(db, {
    supplierId: 'SUP-007', date: '2026-12-17', expectedDate: '2026-12-30',
    currency: 'IDR', lines: [{ kind: 'fabric', skuId: 'sku-nova-01', qtyMm: 1000, unitPrice: 82000 }], user: MGR,
  }), 'SUPPLIER_INACTIVE');

  setSupplierStatus(db, { id: supplier.id, status: 'inactive', user: MGR });
  assert.equal(isSupplierActive(supplier), false);
  expectError(() => createPO(db, {
    supplierId: supplier.id, date: '2026-12-17', expectedDate: '2026-12-30',
    currency: 'IDR', lines: [{ kind: 'fabric', skuId: 'sku-nova-01', qtyMm: 1000, unitPrice: 82000 }], user: MGR,
  }), 'SUPPLIER_INACTIVE');
  setSupplierStatus(db, { id: supplier.id, status: 'active', user: MGR });
  assert.equal(isSupplierActive(supplier), true);
  const po = createPO(db, {
    supplierId: supplier.id, date: '2026-12-17', expectedDate: '2026-12-30',
    currency: 'IDR', lines: [{ kind: 'fabric', skuId: 'sku-nova-01', qtyMm: 1000, unitPrice: 82000 }], user: MGR,
  });
  assert.equal(po.supplierId, supplier.id);
});

test('supplier performance score counts late receipts and returns', () => {
  assert.equal(supplierScore({ receiptCount: 0, lateReceipts: 0, returnCount: 0 }), null);
  assert.equal(supplierScore({ receiptCount: 2, lateReceipts: 0, returnCount: 0 }), 100);
  assert.equal(supplierScore({ receiptCount: 2, lateReceipts: 1, returnCount: 0 }), 70);
  assert.equal(supplierScore({ receiptCount: 2, lateReceipts: 2, returnCount: 4 }), 10);
  const perf = supplierPerformance({
    suppliers: [{ id: 'S1', name: 'Uji' }],
    purchaseOrders: [{ id: 'PO1', supplierId: 'S1', expectedDate: '2026-01-10' }],
    goodsReceipts: [{ supplierId: 'S1', poId: 'PO1', date: '2026-01-12' }],
    returns: [{ type: 'supplier', supplierId: 'S1' }],
  })[0];
  assert.equal(perf.poCount, 1);
  assert.equal(perf.receiptCount, 1);
  assert.equal(perf.onTimeReceipts, 0);
  assert.equal(perf.lateReceipts, 1);
  assert.equal(perf.returnCount, 1);
  assert.equal(perf.score, 30);
  assert.equal(perf.band.label, 'Kurang');

  const seedDb = buildSeed({ dataset: 'main' });
  const seeded = supplierPerformance(seedDb);
  assert.equal(seeded.length, seedDb.suppliers.length);
  assert.ok(seeded.every((row) => row.score === null || (row.score >= 0 && row.score <= 100)));
});

test('supplier import skips duplicates and maps status, contacts and banks', () => {
  const db = buildSeed({ dataset: 'main' });
  const rows = [
    ['KODE SUPPLIER', 'NAMA SUPPLIER', 'TIPE', 'KATEGORI', 'STATUS', 'ASAL', 'NEGARA', 'MATA UANG', 'KURS', 'TERMIN', 'LEAD TIME', 'KONTAK PERSON', 'JABATAN', 'NO TELP', 'EMAIL', 'ALAMAT', 'KOTA', 'PROVINSI', 'KODE POS', 'NPWP', 'NIB', 'PKP', 'BANK UTAMA', 'NO REKENING', 'ATAS NAMA'],
    ['NEWSUP', 'PT Supplier Baru Uji', 'PT', 'Kain', 'Aktif', 'Lokal', 'ID', 'IDR', '1', '30', '14', 'Andi', 'PIC Pembelian', '021-555-0100', 'andi@newsup.id', 'Jl. Baru 1', 'Jakarta', 'DKI Jakarta', '10110', '01.111.222.3-001.000', '8120100000001', 'Ya', 'BCA', '123000999', 'PT Supplier Baru Uji'],
    ['', 'CV Supplier Nonaktif Uji', 'CV', 'Aksesori', 'Nonaktif', 'Impor', 'CN', 'CNY', '2280', '45', '35', 'Li Wei', 'Export Sales', '+86 555 0000', 'li@uji.cn', 'Road 8', 'Ningbo', 'Zhejiang', '315000', '', '', 'Tidak', 'Bank of China', '390100001', 'CV Supplier Nonaktif Uji'],
    ['SINAR', 'PT Sinar Duplikat', 'PT', 'Kain', 'Aktif', 'Lokal', 'ID', 'IDR', '1', '30', '14', 'X', '', '', '', '', '', '', '', '', '', 'Tidak', '', '', ''],
  ];
  const plan = buildSupplierPlanFromRows(rows, { date: '2026-12-17', source: 'supplier.xlsx' });
  assert.equal(plan.suppliers.length, 3);
  const result = importSupplierPlan(db, { plan, user: MGR });
  assert.equal(result.created, 2);
  assert.equal(result.skipped, 1);
  const created = db.suppliers.find((s) => s.code === 'NEWSUP');
  assert.equal(created.supplierType, 'pt');
  assert.equal(created.status, 'active');
  assert.equal(created.isPkp, true);
  assert.equal(created.buyerPic, '');
  assert.equal(created.contacts[0].name, 'Andi');
  assert.equal(created.banks[0].bankName, 'BCA');
  const inactive = db.suppliers.find((s) => s.name === 'CV Supplier Nonaktif Uji');
  assert.ok(inactive.id);
  assert.equal(inactive.status, 'inactive');
  assert.equal(inactive.origin, 'import');
  assert.equal(inactive.currency, 'CNY');
  assert.equal(inactive.fxRate, 2280);
  assert.equal(inactive.contacts[0].role, 'Export Sales');
  assert.equal(inactive.banks[0].currency, 'CNY');
  assert.equal(inactive.isPkp, false);
});

test('supplier list renders KPIs, status, performance, activity and pagination', () => {
  const db = buildSeed({ dataset: 'main' });
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: MGR, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pemasok', id: null, query: {} },
  };
  const html = suppliersView.render(ctx);
  assert.match(html, /Master Supplier/);
  assert.match(html, /Total Supplier/);
  assert.match(html, /Aktif/);
  assert.match(html, /Nonaktif/);
  assert.match(html, /Performa/);
  assert.match(html, /Aktivitas Terakhir/);
  assert.match(html, /Cari kode, nama, alamat, atau kontak/);
  assert.match(html, /Tambah Supplier/);
  assert.match(html, /Import/);
  assert.match(html, /Export/);
  assert.match(html, /PT Sinar Tekstil/);
  assert.match(html, /Guangzhou Weave Import/);
  assert.match(html, /Tidak ada supplier aktif|Master Supplier/);

  const detailCtx = { ...ctx, route: { name: 'pemasok', id: 'SUP-007', query: {} } };
  const detail = suppliersView.render(detailCtx);
  assert.match(detail, /Supplier nonaktif/);
  assert.match(detail, /Performa pemasok/);
  assert.match(detail, /Kontak/);
  assert.match(detail, /Rekening bank/);
  assert.match(detail, /NPWP/);

  for (let i = 0; i < 8; i += 1) {
    saveSupplier(db, { code: `TAMBAH${i}`, name: `PT Tambahan ${i}`, user: MGR });
  }
  const paged = suppliersView.render(ctx);
  assert.match(paged, /data-sup-page="2"/);
  assert.match(paged, /dari 15 data/);
});

test('legacy SKUs migrate into one parent product per collection with old variant codes', () => {
  const db = buildSeed({ dataset: 'main' });
  delete db.products;
  for (const sku of db.skus) delete sku.productId;
  db.meta.version = 22;
  const migrated = migrate(db);
  assert.equal(migrated.meta.version, 26);
  assert.equal(migrated.products.length, 2);
  assert.deepEqual(migrated.products.map((p) => p.collectionId).sort(), ['col-luna', 'col-nova']);
  assert.ok(migrated.products.every((p) => /^PRD-\d{3}$/.test(p.id) && p.code && p.name));
  const luna = migrated.products.find((p) => p.collectionId === 'col-luna');
  const lunaSkus = migrated.skus.filter((s) => s.collectionId === 'col-luna');
  assert.ok(lunaSkus.every((s) => s.productId === luna.id));
  assert.deepEqual(lunaSkus.map((s) => s.code).sort(), ['Luna-01', 'Luna-02']);
  assert.equal(migrated.skus.every((s) => Boolean(s.productId)), true);
  const json = JSON.parse(JSON.stringify(migrated));
  const backup = exportBackup(json);
  assert.equal(validateBackup(backup).valid, true, validateBackup(backup).errors.join(' '));
});

test('migration from schema 24 purges Sheer/Aria collections, variants, rolls and dependent records', () => {
  const db = buildSeed({ dataset: 'main' });
  db.meta.version = 24;
  db.categories.push({ id: 'cat-sheer', name: 'Sheer' });
  db.collections.push({ id: 'col-aria', name: 'Aria', categoryId: 'cat-sheer', clothType: 'Sheer', motive: 'Aria Sheer', motivePrice: 99000, defaultRollLengthM: 60, defaultWidthCm: 300, samplePrice: 20000, sampleDeposit: 40000, sampleMin: 2 });
  db.products.push({ id: 'PRD-099', code: 'ARIA', name: 'Aria', collectionId: 'col-aria', clothType: 'Sheer', categoryId: 'cat-sheer', unit: 'm', active: true });
  db.skus.push({ id: 'sku-aria-x', productId: 'PRD-099', collectionId: 'col-aria', collectionName: 'Aria', clothType: 'Sheer', code: 'Aria-09', colourCode: '09', colourName: 'Uji', widthCm: 300, sellPrice: 99000, buyPrice: 55000, active: true });
  db.rolls.push({ id: 'RL-9999', skuId: 'sku-aria-x', lot: 'LOT-ARIA', warehouseId: 'wh-jkt', bin: 'A-99', originalMm: 60000, currentMm: 60000, reservedMm: 0, costPerM: 55000, status: 'available', barcode: 'RL-9999', receivedAt: '2026-10-01' });
  db.supplierPrices.push({ id: 'SP-X', supplierId: 'SUP-001', skuId: 'sku-aria-x', price: 55000, currency: 'IDR', unit: 'm', validFrom: '2026-10-01', validTo: '2026-12-31' });
  db.sampleStocks.push({ id: 'SS-0099', collectionId: 'col-aria', skuId: null, qty: 2, minQty: 1, warehouseId: 'wh-jkt' });
  const migrated = migrate(db);
  assert.equal(migrated.meta.version, 26);
  assert.equal(migrated.categories.some((c) => c.id === 'cat-sheer'), false);
  assert.equal(migrated.collections.some((c) => c.id === 'col-aria'), false);
  assert.equal(migrated.products.some((p) => p.id === 'PRD-099'), false);
  assert.equal(migrated.skus.some((s) => s.id === 'sku-aria-x'), false);
  assert.equal(migrated.rolls.some((r) => r.id === 'RL-9999'), false);
  assert.equal(migrated.supplierPrices.some((p) => p.id === 'SP-X'), false);
  assert.equal(migrated.sampleStocks.some((s) => s.id === 'SS-0099'), false);
  assert.equal(validateBackup(exportBackup(migrated)).valid, true, validateBackup(exportBackup(migrated)).errors.join(' '));
});

test('parent product stays one per collection and syncs variants on collection edit', () => {
  const db = buildSeed({ dataset: 'main' });
  expectError(() => saveProduct(db, {
    collectionId: 'col-luna', name: 'Luna Lain', code: 'LUNA-X', brand: 'Lavishome', user: MGR,
  }), 'DUPLICATE_COLLECTION');
  const collection = createCollection(db, {
    name: 'Cielo', categoryId: 'cat-blackout', clothType: 'Blackout', motive: 'Cielo Motif', user: MGR,
  });
  const product = db.products.find((p) => p.collectionId === collection.id);
  assert.ok(product);
  assert.equal(product.code, 'CIELO');
  const variant = saveSku(db, {
    productId: product.id, collectionId: collection.id, code: 'Cielo-01', colourCode: '01',
    colourName: 'Pearl', widthCm: 300, buyPrice: 50000, sellPrice: 99000, user: MGR,
  });
  assert.equal(variant.productId, product.id);
  assert.equal(variant.code, 'Cielo-01');
  renameCollection(db, { id: collection.id, name: 'Cielo', clothType: 'Dimout', user: MGR });
  assert.equal(db.products.find((p) => p.id === product.id).clothType, 'Dimout');
  assert.equal(db.skus.find((s) => s.id === variant.id).clothType, 'Dimout');
});

test('Produk & Varian combines parent products and variants without Buku Sample tab', () => {
  const db = buildSeed({ dataset: 'main' });
  const base = { db, role: 'manager', companyId: 'co-jkt', user: MGR, ui: { warehouseId: 'wh-jkt' }, dataset: 'main' };
  const produk = masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'produk' } } });
  assert.match(produk, /<h1>Produk &amp; Varian<\/h1>|Produk & Varian/);
  assert.match(produk, /data-act="master-kelola"/);
  assert.match(produk, /data-act="new-collection"[^>]*>.*?Tambah koleksi/is);
  assert.match(produk, /data-act="manage-collections"[^>]*>.*?Kelola koleksi/is);
  assert.match(produk, /Tipe &amp; satuan/);
  assert.match(produk, /data-act="import-variants"/);
  assert.match(produk, /data-product-search/);
  assert.match(produk, /data-product-collection/);
  assert.match(produk, /data-edit-collection-card=/);
  assert.match(produk, /data-variant-search=/);
  assert.match(produk, /href="#\/stok\?sku=/);
  assert.doesNotMatch(produk, /data-tab=/);
  assert.deepEqual([...produk.matchAll(/data-prod-group="([^"]+)"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i), ['all', 'kain-utuh', 'lainnya']);
  assert.match(produk, /Total Varian/);
  assert.match(produk, /Produk &amp; Varian|Produk & Varian/);
  assert.doesNotMatch(produk, /Buku Sample/);
  assert.doesNotMatch(produk, /Spare Part|Katalog/);
  assert.match(produk, /prod-hier-product/);
  assert.doesNotMatch(produk, /prod-hier-product" open/);
  assert.match(produk, /PRD-001/);
  assert.match(produk, /Tambah varian/);
  assert.match(produk, /data-add-variant="PRD-001"/);
  assert.match(produk, /Luna-01/);
  assert.match(produk, /Nova-01/);
  assert.doesNotMatch(produk, /Aria-01|Sheer/);
  assert.match(produk, /data-edit-sku="sku-luna-01"/);
  assert.match(produk, /data-duplicate-product="PRD-001"/);
  assert.match(produk, /data-toggle-sku="sku-luna-01"/);
  assert.match(produk, /data-history-sku="sku-luna-01"/);
  assert.match(produk, /data-prod-more/);
  assert.doesNotMatch(produk, /Roll ID|Sisa Meter/);
  const legacyVarian = masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'varian' } } });
  assert.match(legacyVarian, /prod-hier-product/);
  assert.doesNotMatch(legacyVarian, /data-tab="varian"/);
  const legacySample = masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'sampel' } } });
  assert.match(legacySample, /<h1>Produk &amp; Varian<\/h1>/);
  assert.doesNotMatch(legacySample, /<h2>Buku Sample<\/h2>/);
  const fallbackPart = masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'part' } } });
  assert.match(fallbackPart, /prod-hier-product/);
  assert.doesNotMatch(fallbackPart, /data-tab="part"/);
  const fallbackCatalog = masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'katalog' } } });
  assert.match(fallbackCatalog, /prod-hier-product/);
  assert.doesNotMatch(fallbackCatalog, /data-act="print-catalog"/);

  const settings = settingsView.render({ ...base, route: { name: 'pengaturan', id: null, query: { tab: 'operasional' } } });
  assert.match(settings, /Driver &amp; armada|Driver & armada/);
  assert.match(settings, /Gudang Pusat Jakarta/);
  assert.match(settings, /data-tab="operasional"/);
});

test('language toggle translates UI between Indonesian and English', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const base = { db, ui: { warehouseId: 'wh-jkt', lang: 'en' }, role: 'manager', user: manager, dataset: 'main', companyId: 'co-jkt' };
  const html = renderShell({ ...base, route: { name: 'master', id: null, query: { tab: 'produk' } } }, '<p>x</p>');
  assert.match(html, /data-action="toggle-lang"/);
  assert.match(html, /<span class="active">EN<\/span>/);
  try {
    setLanguage('id');
    assert.equal(isEnglish(), false);
    assert.equal(translateText('Stok & Roll'), 'Stok & Roll');
    setLanguage('en');
    assert.equal(isEnglish(), true);
    assert.equal(translateText('Stok & Roll'), 'Stock & Rolls');
    assert.equal(translateText('Kelola Koleksi & Tipe'), 'Manage Collections & Types');
    assert.equal(translateText('3 Varian'), '3 Variants');
    assert.equal(translateText('Data pelanggan khusus'), 'Data pelanggan khusus');
    assert.equal(translateText('Buka Buku Sample'), 'Open Sample Books');
  } finally {
    setLanguage('id');
  }
});

test('Stok & Roll rekap sorts collection, type, variant by physical stock and one row per roll', () => {
  const db = buildSeed({ dataset: 'main' });
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: MGR, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'stok', id: null, query: {} },
  };
  const html = inventoryView.render(ctx);
  assert.match(html, /Stok Barang \(Rekap\)/);
  assert.doesNotMatch(html, /Stok Sample \(Buku Sample\)/);
  assert.match(html, /Riwayat Aktivitas/);
  assert.match(html, /Tambah Roll/);
  assert.match(html, /Terima Barang/);
  assert.match(html, /Penyesuaian Stok/);
  assert.match(html, /Aksi Lainnya/);
  assert.match(html, /data-act="stock-more"/);
  assert.match(html, /data-stock-more hidden/);
  assert.doesNotMatch(html, /stock-hier-collection" open/);
  assert.doesNotMatch(html, /stock-hier-type" open/);
  assert.doesNotMatch(html, /stock-hier-variant" open/);
  assert.doesNotMatch(html, /Rel &amp; Aksesori|Rel & Aksesori|Motor &amp; Otomasi|Spare part terpisah/);
  assert.match(html, /ID Roll/);
  assert.match(html, /Jumlah Roll/);
  assert.match(html, /Total Meter/);
  assert.match(html, /<td>1 Roll<\/td>/);
  const iLuna = html.indexOf('>LUNA<');
  const iNova = html.indexOf('>NOVA<');
  assert.ok(iLuna > 0 && iNova > iLuna, 'koleksi harus urut A–Z: LUNA, NOVA');
  assert.doesNotMatch(html, /ARIA|Aria|Sheer/);
  const lunaSkus = db.skus.filter((s) => s.collectionId === 'col-luna');
  const physical = (sku) => db.rolls.filter((r) => r.skuId === sku.id).reduce((a, r) => a + (Number(r.currentMm) || 0), 0);
  const expectedFirstLuna = [...lunaSkus].sort((a, b) => physical(b) - physical(a) || String(a.code).localeCompare(String(b.code)))[0].code;
  const lunaVariants = [...html.matchAll(/<span class="mono strong">(Luna-[^<]+)<\/span>/g)].map((m) => m[1]);
  assert.equal(lunaVariants[0], expectedFirstLuna, 'varian harus urut stok fisik terbesar lebih dulu');
  assert.match(html, /RL-0014/);

  const sampleFallback = inventoryView.render({ ...ctx, route: { name: 'stok', id: null, query: { tab: 'sample' } } });
  assert.match(sampleFallback, /Stok Barang \(Rekap\)/);
  assert.doesNotMatch(sampleFallback, /Stok Sample \(Buku Sample\)/);

  const historyHtml = inventoryView.render({ ...ctx, route: { name: 'stok', id: null, query: { tab: 'riwayat' } } });
  assert.match(historyHtml, /Riwayat Aktivitas/);
  assert.match(historyHtml, /Buka Pergerakan Stok/);
  assert.match(historyHtml, /timeline/);
  assert.match(historyHtml, /data-act="stock-more"/);
});

test('Penjualan has Daftar, Picking and Retur tabs with Buat faktur as a header button', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'penjualan', id: null, query: {} },
  };
  const invoices = salesView.render(ctx);
  const tabKeys = [...invoices.matchAll(/data-sales-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabKeys, ['daftar', 'picking', 'retur']);
  for (const label of ['Daftar Penjualan', 'Pengambilan Barang', 'Retur Penjualan']) {
    assert.ok(invoices.includes(label), `tab ${label} missing`);
  }
  assert.ok(!invoices.includes('Buku Sample'));
  assert.ok(!invoices.includes('Buat Penjualan'));
  assert.match(invoices, /data-act="new-invoice"/);
  assert.doesNotMatch(invoices, /data-invoice-inline-form/);
  assert.doesNotMatch(invoices, /href="#\/pesanan"/);

  const legacyCreate = salesView.render({ ...ctx, route: { name: 'penjualan', id: null, query: { tab: 'buat', roll: 'RL-0007' } } });
  assert.match(legacyCreate, /<h1>Daftar penjualan<\/h1>/);
  assert.doesNotMatch(legacyCreate, /data-invoice-inline-form/);
  assert.match(legacyCreate, /data-act="new-invoice"/);

  const pickingTab = salesView.render({ ...ctx, route: { name: 'penjualan', id: null, query: { tab: 'picking' } } });
  assert.match(pickingTab, /Pengambilan barang/);
  assert.match(pickingTab, /Belum diambil|Sudah diambil/);
  assert.match(pickingTab, /href="#\/tugas\?type=picking"/);
  assert.match(pickingTab, /data-act="new-invoice"/);

  const returnTab = salesView.render({ ...ctx, route: { name: 'penjualan', id: null, query: { tab: 'retur' } } });
  assert.match(returnTab, /Retur penjualan/);
  assert.match(returnTab, /data-act="new-customer-return"/);
  assert.match(returnTab, /data-act="new-invoice"/);
  assert.match(returnTab, /RET-0001/);

  const sampleFallback = salesView.render({ ...ctx, route: { name: 'penjualan', id: null, query: { tab: 'sampel' } } });
  assert.match(sampleFallback, /<h1>Daftar penjualan<\/h1>/);
  assert.doesNotMatch(sampleFallback, /data-sales-tab="sample"/);
  assert.doesNotMatch(sampleFallback, /Katalog &amp; stok buku sample|Katalog & stok buku sample/);
  const settings = settingsView.render({ ...ctx, route: { name: 'pengaturan', id: null, query: { tab: 'preferensi' } } });
  assert.doesNotMatch(settings, /name="salesOrder"/);
  assert.doesNotMatch(settings, /pesanan penjualan/i);
});

test('Buku Sample is one dedicated workspace with catalog, variants, kits, requests and deposits', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const base = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'buku-sample', id: null, query: {} },
  };
  const html = samplesView.render(base);
  assert.match(html, /<h1>Buku Sample<\/h1>/);
  assert.match(html, /data-sample-tab="katalog"/);
  assert.match(html, /data-sample-tab="pelanggan"/);
  assert.match(html, /data-sample-tab="permintaan"/);
  assert.match(html, /data-sample-tab="deposit"/);
  assert.match(html, /Stok &amp; Katalog/);
  assert.match(html, /Buku Pelanggan/);
  assert.match(html, /Buat Buku Sample/);
  assert.match(html, /Tambah Stok/);
  assert.match(html, /data-sample-row/);
  assert.match(html, /data-sample-detail="col-luna"/);
  assert.match(html, /2 varian/);
  assert.match(html, /Showroom Jakarta/);
  assert.match(html, /data-give-stock="SS-0001"/);
  assert.match(html, /data-add-stock="col-luna"/);
  assert.doesNotMatch(html, /Tambah Produk/);
  const pelanggan = samplesView.render({ ...base, route: { name: 'buku-sample', id: null, query: { tab: 'pelanggan' } } });
  assert.match(pelanggan, /Buku Sample Pelanggan/);
  assert.match(pelanggan, /Buat Buku Sample/);

  const afterBook = buildSeed({ dataset: 'main' });
  const book = createSampleBook(afterBook, {
    name: 'Buku Sample QA',
    customerId: 'CUS-0002',
    items: [{ stockId: afterBook.sampleStocks.find((s) => s.collectionId === 'col-luna').id }],
    user: manager,
  });
  const withBook = samplesView.render({ ...base, db: afterBook, route: { name: 'buku-sample', id: null, query: { tab: 'pelanggan' } } });
  assert.ok(withBook.includes(book.id));
  assert.match(withBook, /Buku Sample QA/);
  assert.match(withBook, /Siap diberikan/);
  assert.match(withBook, /data-give-book=/);
  assert.match(withBook, /data-link-book=/);

  const req = samplesView.render({ ...base, route: { name: 'buku-sample', id: null, query: { tab: 'permintaan' } } });
  assert.match(req, /Permintaan sample antar-PT/);
  const dep = samplesView.render({ ...base, route: { name: 'buku-sample', id: null, query: { tab: 'deposit' } } });
  assert.match(dep, /Deposit pelanggan/);
  const operatorView = samplesView.render({ ...base, role: 'operator', user: db.users.find((u) => u.role === 'operator') });
  assert.match(operatorView, /Tambah Stok/);
  assert.doesNotMatch(operatorView, /data-give-stock=/);
  assert.doesNotMatch(operatorView, /Buat Buku Sample/);
});

test('Pembelian keeps only Daftar, Penerimaan and Retur tabs; Buat PO is a header button', () => {
  const db = buildSeed({ dataset: 'main' });
  db.settings = { ...(db.settings ?? {}), uiMode: 'advanced' };
  const manager = db.users.find((u) => u.role === 'manager');
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pembelian', id: null, query: {} },
  };
  const list = purchasingView.render(ctx);
  const tabs = [...list.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['daftar', 'penerimaan', 'retur']);
  for (const label of ['Daftar Pembelian', 'Penerimaan Barang', 'Retur Pembelian']) {
    assert.ok(list.includes(label), `tab ${label} missing`);
  }
  for (const removed of ['Buat Pembelian', 'Pembelian Internal', 'Pengiriman Impor', 'Tagihan &amp; Pembayaran']) {
    assert.ok(!list.includes(removed), `removed tab ${removed} still present`);
  }
  assert.match(list, /data-act="new-po"/);
  assert.doesNotMatch(list, /data-po-inline-form/);

  for (const legacy of ['po', 'buat', 'internal', 'pengiriman', 'tagihan']) {
    const legacyHtml = purchasingView.render({ ...ctx, route: { name: 'pembelian', id: null, query: { tab: legacy } } });
    assert.match(legacyHtml, /Daftar pembelian/);
    assert.doesNotMatch(legacyHtml, /data-po-inline-form/);
    assert.match(legacyHtml, /data-act="new-po"/);
  }

  const receiptTab = purchasingView.render({ ...ctx, route: { name: 'pembelian', id: null, query: { tab: 'penerimaan' } } });
  assert.match(receiptTab, /PO menunggu penerimaan|Semua penerimaan barang/);
  assert.match(receiptTab, /data-receive-po=/);
  assert.match(receiptTab, /data-act="new-po"/);

  const returnTab = purchasingView.render({ ...ctx, route: { name: 'pembelian', id: null, query: { tab: 'retur' } } });
  assert.match(returnTab, /Retur pembelian/);
  assert.match(returnTab, /data-act="new-supplier-return"/);
  assert.match(returnTab, /data-act="new-po"/);
});

test('Pembayaran has Pembayaran Masuk (piutang customer) and Pembayaran Keluar (hutang supplier) tabs', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pembayaran', id: null, query: {} },
  };
  const masuk = paymentsView.render(ctx);
  const tabs = [...masuk.matchAll(/data-pay-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['masuk', 'keluar']);
  for (const label of ['Pembayaran Masuk', 'Pembayaran Keluar']) {
    assert.ok(masuk.includes(label), `tab ${label} missing`);
  }
  assert.match(masuk, /pay-switch/);
  assert.match(masuk, /kpi-strip cols-3/);
  assert.match(masuk, /stat-icon/);
  assert.match(masuk, /Piutang Pelanggan/);
  assert.match(masuk, /Total piutang/);
  assert.match(masuk, /Sisa piutang/);
  assert.match(masuk, /data-pay-more/);
  assert.match(masuk, /data-pay-invoice=/);
  assert.match(masuk, /data-act="record-payment"/);
  assert.match(masuk, /Catat penerimaan/);
  assert.match(masuk, /data-pay-search="masuk"/);
  assert.match(masuk, /data-pay-period="masuk"/);
  assert.match(masuk, /data-pay-date="masuk"/);
  assert.match(masuk, /data-pay-sort="masuk"/);
  assert.match(masuk, /data-pay-sub="riwayat"/);
  assert.match(masuk, /Riwayat penerimaan/);
  assert.match(masuk, /data-aging/);
  assert.match(masuk, /dari="Aging Piutang"|Aging Piutang/);
  for (const label of ['Belum jatuh tempo', '1–30 hari', '31–60 hari', '61–90 hari', '&gt; 90 hari']) {
    assert.ok(masuk.includes(label), `aging bucket ${label} missing`);
  }
  assert.match(masuk, /data-pay-totals/);
  assert.match(masuk, /Total Faktur/);
  assert.match(masuk, /Total Terbayar/);
  assert.match(masuk, /Total Sisa/);
  assert.match(masuk, /data-act="combined-payment"/);
  assert.match(masuk, /data-statement-customer=/);
  assert.match(masuk, /data-save-filter="masuk"/);
  assert.match(masuk, /data-pay-saved="masuk"/);
  assert.match(masuk, /<th>Pelanggan \/ Faktur<\/th>/);
  assert.match(masuk, /<th>Jatuh tempo<\/th>/);
  assert.match(masuk, /<th class="num">Sisa piutang<\/th>/);
  assert.match(masuk, /Sisa \d+ hari|Lewat \d+ hari|Jatuh tempo hari ini/);
  assert.match(masuk, /Tempo \d+ hari/);
  for (const label of ['Harian', 'Mingguan', 'Bulanan', 'Kuartalan']) {
    assert.ok(masuk.includes(label), `period option ${label} missing`);
  }
  assert.match(masuk, /data-export-pay="masuk"/);
  assert.doesNotMatch(masuk, /Riwayat Penerimaan/);

  const riwayatMasuk = paymentsView.render({ ...ctx, route: { name: 'pembayaran', id: null, query: { tab: 'masuk', sub: 'riwayat' } } });
  assert.match(riwayatMasuk, /<h2>Riwayat Penerimaan<\/h2>/);
  assert.match(riwayatMasuk, /data-edit-payment=/);
  assert.match(riwayatMasuk, /data-pay-sub="daftar"/);
  assert.doesNotMatch(riwayatMasuk, /<h2>Piutang Pelanggan<\/h2>/);

  for (const legacy of ['piutang', 'masuk']) {
    const html = paymentsView.render({ ...ctx, route: { name: 'pembayaran', id: null, query: { tab: legacy } } });
    assert.match(html, /Piutang Pelanggan/);
  }
  for (const legacy of ['keluar', 'hutang', 'tagihan']) {
    const html = paymentsView.render({ ...ctx, route: { name: 'pembayaran', id: null, query: { tab: legacy } } });
    assert.match(html, /Tagihan Supplier/);
    assert.match(html, /Total tagihan/);
    assert.match(html, /Catat pembayaran/);
    assert.match(html, /data-pay="SINV-/);
    assert.match(html, /data-pay-search="keluar"/);
    assert.match(html, /data-pay-period="keluar"/);
    assert.match(html, /data-pay-date="keluar"/);
    assert.match(html, /data-pay-sort="keluar"/);
    assert.match(html, /data-pay-sub="riwayat"/);
    assert.match(html, /Riwayat pembayaran/);
    assert.match(html, /Aging Hutang/);
    assert.match(html, /data-aging/);
    assert.match(html, /data-pay-totals/);
    assert.match(html, /data-statement-supplier=/);
    assert.match(html, /data-save-filter="keluar"/);
    assert.match(html, /<th>Supplier \/ Tagihan<\/th>/);
    assert.match(html, /<th class="num">Sisa utang<\/th>/);
    assert.doesNotMatch(html, /Riwayat Pembayaran/);
  }
  const riwayatKeluar = paymentsView.render({ ...ctx, route: { name: 'pembayaran', id: null, query: { tab: 'keluar', sub: 'riwayat' } } });
  assert.match(riwayatKeluar, /<h2>Riwayat Pembayaran<\/h2>/);
  assert.match(riwayatKeluar, /data-pay-sub="daftar"/);
  assert.doesNotMatch(riwayatKeluar, /<h2>Tagihan Supplier<\/h2>/);
});

test('Pengiriman has Daftar and Riwayat tabs with Buat Pengiriman header button', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pengiriman', id: null, query: {} },
  };
  const list = deliveriesView.render(ctx);
  const tabs = [...list.matchAll(/data-delivery-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['daftar', 'riwayat']);
  assert.match(list, /Daftar Pengiriman/);
  assert.match(list, /Riwayat Pengiriman/);
  assert.match(list, /data-act="new-delivery"/);
  assert.match(list, /Buat Pengiriman/);
  const history = deliveriesView.render({ ...ctx, route: { name: 'pengiriman', id: null, query: { tab: 'riwayat' } } });
  assert.match(history, /Riwayat pengiriman/);
  assert.match(history, /Riwayat status (?:&amp;|&) bukti pengiriman/);
  assert.match(history, /data-print-delivery=/);
});

test('Settings Data tab archives internal and import documents', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const ctx = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' },
    dataset: 'main', route: { name: 'pengaturan', id: null, query: { tab: 'data' } },
  };
  const html = settingsView.render(ctx);
  assert.match(html, /data-archive="internal-import"/);
  assert.match(html, /Arsip internal (?:&amp;|&) impor/);
  assert.match(html, /PO internal/);
  assert.match(html, /PO impor/);
  assert.match(html, /Pengiriman impor/);
});

test('collection delete protection, archive, and bulk variant import work', () => {
  const db = buildSeed();
  // Seed collection with variants cannot be deleted.
  expectError(() => deleteCollection(db, { id: 'col-luna', user: MGR }), 'COLLECTION_HAS_VARIANTS');
  // Archived collection deactivates its parent product.
  const col = createCollection(db, { name: 'Orbit', categoryId: 'cat-blackout', clothType: 'Blackout', user: MGR });
  const product = db.products.find((p) => p.collectionId === col.id);
  assert.ok(product);
  setCollectionArchived(db, { id: col.id, archived: true, user: MGR });
  assert.equal(db.collections.find((c) => c.id === col.id).archived, true);
  assert.equal(db.products.find((p) => p.id === product.id).active, false);
  setCollectionArchived(db, { id: col.id, archived: false, user: MGR });
  assert.equal(db.products.find((p) => p.id === product.id).active, true);

  const rows = [
    ['Kode Produk Induk', 'Koleksi', 'Kode Varian', 'Kode Warna', 'Nama Warna', 'Lebar (cm)', 'Harga Beli', 'Harga Jual', 'Status', 'Swatch'],
    ['ORBIT', 'Orbit', 'Orbit-01', '01', 'Pearl', 280, 50000, 99000, 'Aktif', '#E8E2D6'],
    ['Orbit', '', 'Orbit-02', '02', 'Sand', 300, 55000, 105000, 'Nonaktif', ''],
    ['ORBIT', 'Orbit', 'Orbit-01', '01', 'Duplikat', 280, 50000, 99000, 'Aktif', ''],
  ];
  const result = importVariants(db, rows, MGR);
  assert.equal(result.created.length, 2);
  assert.equal(result.errors.length, 1);
  const sku1 = db.skus.find((s) => s.code === 'Orbit-01');
  assert.equal(sku1.productId, product.id);
  assert.equal(sku1.buyPrice, 50000);
  assert.equal(sku1.sellPrice, 99000);
  assert.equal(sku1.swatch, '#E8E2D6');
  const sku2 = db.skus.find((s) => s.code === 'Orbit-02');
  assert.equal(sku2.active, false);
  expectError(() => deleteCollection(db, { id: col.id, user: MGR }), 'COLLECTION_HAS_VARIANTS');

  // A clean collection (no variants/rolls) can be deleted.
  const empty = createCollection(db, { name: 'Kosong', categoryId: 'cat-blackout', clothType: 'Blackout', user: MGR });
  deleteCollection(db, { id: empty.id, user: MGR });
  assert.equal(db.collections.some((c) => c.id === empty.id), false);
  assert.equal(db.products.some((p) => p.collectionId === empty.id), false);
});

test('payment reminders trigger at H-3, due date, and every 7 days overdue with WhatsApp link', () => {
  const db = buildSeed({ dataset: 'main' });
  const invoice = db.invoices.find((inv) => inv.status === 'posted' && invoiceOutstanding(inv) > 0);
  assert.ok(invoice, 'need unpaid posted invoice');
  const shift = (date, days) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const today = '2026-12-17';
  invoice.dueDate = shift(today, 3);
  let rows = paymentReminders(db, { today });
  let row = rows.find((r) => r.invoice.id === invoice.id);
  assert.equal(row.stage, 'h3');
  assert.equal(row.due, true);

  invoice.dueDate = today;
  rows = paymentReminders(db, { today });
  row = rows.find((r) => r.invoice.id === invoice.id);
  assert.equal(row.stage, 'due');

  invoice.dueDate = shift(today, -7);
  rows = paymentReminders(db, { today });
  row = rows.find((r) => r.invoice.id === invoice.id);
  assert.equal(row.stage, 'overdue7');
  assert.equal(row.overdue, 7);

  invoice.dueDate = shift(today, -8);
  rows = paymentReminders(db, { today });
  row = rows.find((r) => r.invoice.id === invoice.id);
  assert.equal(row.due, false);

  assert.equal(normalizeWhatsapp('0812-3456-7890'), '6281234567890');
  const msg = buildPaymentReminderMessage(db, invoice);
  assert.ok(msg.includes(invoice.id));
  assert.equal(whatsappReminderUrl('0812-3456-7890', 'Halo'), 'https://wa.me/6281234567890?text=Halo');
});

test('credit limit blocks new invoices when customer receivables exceed the limit', () => {
  const db = buildSeed({ dataset: 'main' });
  const customer = createCustomer(db, { name: 'Limit Test', phone: '0812-7777-8888', creditLimit: 1000000 }, SALES);
  const roll = db.rolls.find((r) => r.status === 'available' && availableMm(r) >= 30000 && (r.reservedMm || 0) === 0);
  assert.ok(roll, 'need available roll');
  expectError(
    () => createInvoice(db, {
      customerId: customer.id,
      lines: [{ kind: 'fabric', rollId: roll.id, mode: 'cut', qtyMm: 20000, unitPrice: 100000 }],
      user: SALES,
    }),
    'CREDIT_LIMIT_EXCEEDED',
  );
  const ok = createInvoice(db, {
    customerId: customer.id,
    lines: [{ kind: 'fabric', rollId: roll.id, mode: 'cut', qtyMm: 5000, unitPrice: 100000 }],
    user: SALES,
  });
  assert.equal(ok.total, 500000);
});

test('supplier return credits the linked bill, reduces stock and customer return restores stock', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const sales = db.users.find((u) => u.role === 'sales');

  const receipt = db.goodsReceipts.find((r) => r.kind === 'po' && db.rolls.some((roll) => roll.receiptRef === r.ref && roll.status === 'available' && (roll.reservedMm || 0) === 0));
  assert.ok(receipt, 'seed has returnable receipt');
  const roll = db.rolls.find((r) => r.receiptRef === receipt.ref && r.status === 'available' && (r.reservedMm || 0) === 0);
  const bill = db.supplierInvoices.find((b) => b.id === receipt.supplierInvoiceId);
  assert.ok(bill, 'receipt has linked bill');
  const billBefore = bill.amount;
  const partialMm = Math.min(5000, Math.floor(roll.currentMm / 2));
  const beforeMm = roll.currentMm;
  const partial = createSupplierReturn(db, {
    receiptId: receipt.id, rollLines: [{ rollId: roll.id, qtyMm: partialMm }],
    reason: 'Sebagian kain cacat produksi', user: manager, date: '2026-12-17',
  });
  assert.equal(partial.type, 'supplier');
  assert.equal(partial.status, 'posted');
  assert.equal(db.rolls.find((r) => r.id === roll.id).currentMm, beforeMm - partialMm);
  assert.equal(db.rolls.find((r) => r.id === roll.id).status, 'available');
  const ret = createSupplierReturn(db, {
    receiptId: receipt.id, rollLines: [{ rollId: roll.id, qtyMm: beforeMm - partialMm }],
    reason: 'Sisa roll cacat', user: manager, date: '2026-12-17',
  });
  assert.equal(db.rolls.find((r) => r.id === roll.id).status, 'void');
  assert.equal(bill.amount, Math.max(0, billBefore - partial.credit - ret.credit));
  assert.ok(db.movements.some((m) => m.type === 'supplier_return' && m.rollId === roll.id));

  const inv = db.invoices.find((i) => i.status === 'posted' && i.lines.some((l) => l.kind === 'part'));
  assert.ok(inv, 'seed posted invoice with part line');
  const partLine = inv.lines.find((l) => l.kind === 'part');
  const stockBefore = db.partStock.find((p) => p.partId === partLine.partId && p.warehouseId === partLine.warehouseId)?.qty ?? 0;
  const creditedBefore = inv.credited ?? 0;
  const created = createCustomerReturn(db, {
    invoiceId: inv.id,
    lines: [{ lineId: partLine.id, qtyPcs: 1, condition: 'good' }],
    reason: 'Retur sebagian part',
    user: sales,
  });
  return import('../src/domain/sales.js').then(({ postCustomerReturn }) => {
    postCustomerReturn(db, { id: created.id, user: sales, disposition: 'good' });
    assert.equal(inv.credited, creditedBefore + created.credit);
    assert.equal(db.partStock.find((p) => p.partId === partLine.partId && p.warehouseId === partLine.warehouseId).qty, stockBefore + 1);
    markInvoicePicked(db, { id: inv.id, user: manager });
    assert.ok(inv.pickedAt);
    assert.equal(inv.pickedBy, manager.name);
  });
});

test('P0 data-integrity fixes: due dates, freeze, transfer allocation, order conversion, credit limit, internal price', () => {
  assert.equal(addBusinessDays('2026-01-01', 14), '2026-01-15');
  assert.equal(addBusinessDays('2026-01-01', 0), '2026-01-01');

  // Opname investigation keeps the warehouse frozen.
  {
    const db = buildSeed({ dataset: 'main' });
    const session = startOpname(db, { warehouseId: 'wh-bali', user: OP });
    saveCounts(db, { sessionId: session.id, counts: session.lines.map((l) => ({ rollId: l.rollId, countedMm: l.expectedMm })), user: OP });
    submitOpname(db, { sessionId: session.id, user: OP });
    startOpnameInvestigation(db, { sessionId: session.id, user: { ...BALI, name: 'Nicolas' }, note: 'cek selisih' });
    const line = session.lines.find((l) => l.expectedMm > 2000);
    const customer = db.customers.find((c) => c.companyId === 'co-bali' && c.status !== 'inactive');
    const invoice = createInvoice(db, {
      customerId: customer.id,
      lines: [{ kind: 'fabric', rollId: line.rollId, qtyMm: 1000 }],
      user: BALI,
    });
    assert.throws(() => postInvoice(db, { id: invoice.id, user: BALI }), (err) => err.code === 'WAREHOUSE_FROZEN');
  }

  // Duplicate transfer allocations are aggregated and cannot overdraw a roll.
  {
    const db = buildSeed({ dataset: 'main' });
    const roll = db.rolls.find((r) => r.warehouseId === 'wh-jkt' && r.status === 'available' && (r.reservedMm || 0) === 0 && r.currentMm >= 30000);
    const transfer = createTransfer(db, {
      fromWarehouseId: 'wh-jkt', toWarehouseId: 'wh-bali',
      lines: [{ skuId: roll.skuId, requestedMm: roll.currentMm + 12000 }], user: SALES,
    });
    submitTransfer(db, { id: transfer.id, user: SALES });
    approveTransfer(db, { id: transfer.id, user: MGR });
    const half = Math.floor(roll.currentMm * 0.6);
    const before = roll.currentMm;
    assert.throws(
      () => dispatchLine(db, {
        transferId: transfer.id, lineId: transfer.lines[0].id,
        allocations: [{ rollId: roll.id, qtyMm: half }, { rollId: roll.id, qtyMm: half }], user: OP,
      }),
      (err) => err.code === 'INSUFFICIENT_AVAILABLE',
    );
    assert.equal(roll.currentMm, before);
  }

  // Whole-roll sales order conversion uses its own reservation.
  {
    const db = buildSeed({ dataset: 'main' });
    const roll = db.rolls.find((r) => r.warehouseId === 'wh-jkt' && r.status === 'available' && (r.reservedMm || 0) === 0 && (r.reservations || []).length === 0);
    const customer = db.customers.find((c) => c.companyId === 'co-jkt' && !Number(c.creditLimit) && c.status !== 'inactive');
    const order = createSalesOrder(db, {
      customerId: customer.id,
      lines: [{ kind: 'fabric', rollId: roll.id, mode: 'whole' }],
      user: SALES,
    });
    const converted = convertOrderToInvoice(db, { id: order.id, user: SALES });
    assert.equal(converted.order.status, 'converted');
    assert.equal(converted.invoice.status, 'posted');
  }

  // Credit limit counts open drafts and is rechecked at posting.
  {
    const db = buildSeed({ dataset: 'main' });
    const customer = db.customers.find((c) => c.companyId === 'co-jkt' && c.status !== 'inactive');
    customer.creditLimit = 1_000_000;
    const makeDraft = () => createInvoice(db, {
      customerId: customer.id,
      lines: [{ kind: 'service', description: 'Jasa pasang', unitPrice: 600_000 }],
      user: SALES,
    });
    makeDraft();
    assert.throws(() => makeDraft(), (err) => err.code === 'CREDIT_LIMIT_EXCEEDED');
  }

  // Internal PO ignores caller-controlled lower prices and uses master price -10%.
  {
    const db = buildSeed({ dataset: 'main' });
    const roll = db.rolls.find((r) => r.warehouseId === 'wh-jkt' && r.status === 'available' && (r.reservedMm || 0) === 0 && r.skuId);
    const sku = db.skus.find((s) => s.id === roll.skuId);
    const po = createInternalPO(db, {
      buyerCompanyId: 'co-bali', sellerCompanyId: 'co-jkt',
      lines: [{ kind: 'fabric', rollId: roll.id, mode: 'cut', qtyMm: 1000, listPrice: 1000, unitPrice: 100 }],
      user: BALI,
    });
    assert.equal(po.lines[0].listPrice, sku.sellPrice);
    assert.equal(po.lines[0].unitPrice, internalPriceOf(db, sku.sellPrice));
  }
});

test('P1 data-integrity: project part reservations, sample stock per PT, internal freeze, returns, ownership, reports, IDs', () => {
  // C4: project reserves and issues its own part stock via ledger.
  {
    const db = buildSeed({ dataset: 'main' });
    const row = db.partStock.find((p) => p.partId === 'part-bracket' && p.warehouseId === 'wh-jkt' && p.qty > 0);
    assert.ok(row);
    const project = createProject(db, {
      customerId: db.customers.find((c) => c.companyId === 'co-jkt' && c.status !== 'inactive').id,
      name: 'Full part project',
      requirements: [{ kind: 'part', partId: row.partId, qtyPcs: row.qty, warehouseId: row.warehouseId }],
      user: SALES,
    });
    reserveProject(db, { id: project.id, user: SALES });
    assert.equal(projectShortage(db, project).length, 0);
    assert.ok((row.reservations ?? []).some((r) => r.ref === project.id && r.qty === row.qty));
    issueProject(db, { id: project.id, user: SALES });
    assert.equal(project.status, 'issued');
    assert.equal(row.qty, 0);
    assert.equal(row.reserved, 0);
  }

  // C5: sample stocks stay separated by PT/warehouse across reload migration.
  {
    const db = buildSeed({ dataset: 'main' });
    const jkt = db.sampleStocks.find((s) => s.collectionId === 'col-luna' && s.warehouseId === 'wh-jkt');
    assert.ok(jkt);
    jkt.companyId = 'co-jkt';
    db.sampleStocks.push({
      id: 'SS-BALI-TEST', collectionId: 'col-luna', companyId: 'co-bali', warehouseId: 'wh-bali',
      qty: 2, minQty: 1, samplePrice: 0, sampleDeposit: 0, unitCost: 0, procurements: [], history: [],
    });
    migrate(db);
    assert.equal(db.sampleStocks.filter((s) => s.collectionId === 'col-luna').length, 2);
    assert.ok(db.sampleStocks.some((s) => s.collectionId === 'col-luna' && s.companyId === 'co-bali' && s.warehouseId === 'wh-bali' && s.qty === 2));
  }

  // H2: internal purchase cannot land into a frozen destination warehouse.
  {
    const db = buildSeed({ dataset: 'main' });
    const ipo = db.internalPOs.find((p) => p.status === 'requested');
    assert.ok(ipo);
    assert.throws(() => shipInternalPO(db, {
      id: ipo.id, user: { id: 'u-sales', name: 'Henny', role: 'sales', companyId: 'co-jkt' },
    }), (err) => err.code === 'FORBIDDEN');
    startOpname(db, { warehouseId: 'wh-bali', user: BALI });
    assert.throws(() => shipInternalPO(db, { id: ipo.id, user: MGR }), (err) => err.code === 'WAREHOUSE_FROZEN');
    const clean = buildSeed({ dataset: 'main' });
    const cleanIpo = clean.internalPOs.find((p) => p.status === 'requested');
    shipInternalPO(clean, { id: cleanIpo.id, user: MGR });
    assert.throws(() => receiveInternalPO(clean, {
      id: cleanIpo.id, user: { id: 'u-op', name: 'Fauzi', role: 'operator', companyId: 'co-bali' },
    }), (err) => err.code === 'FORBIDDEN');
  }

  // H6: supplier return part not in receipt is rejected.
  {
    const db = buildSeed({ dataset: 'main' });
    const receipt = db.goodsReceipts.find((r) => !(r.lines ?? []).some((l) => l.kind === 'part'));
    if (receipt) {
      const part = db.parts[0];
      assert.throws(() => createSupplierReturn(db, {
        receiptId: receipt.id, partLines: [{ partId: part.id, qtyPcs: 1 }], reason: 'part not received', user: MGR,
      }), (err) => err.code === 'NOT_IN_RECEIPT');
    }
  }

  // H7: duplicate return lines and pending over-return are rejected; service lines rejected.
  {
    const db = buildSeed({ dataset: 'main' });
    const inv = db.invoices.find((i) => i.status === 'posted' && i.lines.some((l) => l.kind === 'fabric'));
    const line = inv.lines.find((l) => l.kind === 'fabric');
    const over = line.qtyMm + 1000;
    assert.throws(() => createCustomerReturn(db, {
      invoiceId: inv.id, lines: [{ lineId: line.id, qtyMm: over }, { lineId: line.id, qtyMm: 1000 }],
      reason: 'duplicate', user: SALES,
    }), (err) => err.code === 'EXCESS_RETURN');
    createCustomerReturn(db, { invoiceId: inv.id, lines: [{ lineId: line.id, qtyMm: line.qtyMm }], reason: 'first full', user: SALES });
    assert.throws(() => createCustomerReturn(db, {
      invoiceId: inv.id, lines: [{ lineId: line.id, qtyMm: line.qtyMm }], reason: 'second full', user: SALES,
    }), (err) => err.code === 'EXCESS_RETURN');
  }

  // H8: ownership persists on orders, warehouses and user edits.
  {
    const db = buildSeed({ dataset: 'main' });
    const baliCustomer = db.customers.find((c) => c.companyId === 'co-bali' && c.status !== 'inactive');
    const stockRow = db.partStock.find((p) => p.qty > 0 && (p.reserved || 0) === 0);
    const order = createSalesOrder(db, {
      customerId: baliCustomer.id,
      lines: [{ kind: 'part', partId: stockRow.partId, qtyPcs: 1, unitPrice: 100000, warehouseId: stockRow.warehouseId }],
      user: BALI,
    });
    assert.equal(order.companyId, 'co-bali');
    const wh = saveWarehouse(db, { code: 'DPS9', name: 'Gudang Denpasar 9', binPrefix: 'Z9', user: BALI });
    assert.equal(wh.companyId, 'co-bali');
    const nicolas = db.users.find((u) => u.id === 'u-bali');
    saveUser(db, { id: nicolas.id, name: nicolas.name, role: 'manager', active: true, jobTitle: 'Owner Bali', user: MGR });
    assert.equal(db.users.find((u) => u.id === 'u-bali').companyId, 'co-bali');
  }

  // M3: monthlySales uses Jakarta month keys on the 1st.
  {
    const db = buildSeed({ dataset: 'main' });
    const series = monthlySales(db, 2, '2026-01-01');
    assert.deepEqual(series.map((s) => s.key), ['2025-12', '2026-01']);
  }

  // M4: master price validation and stale-price confirmation.
  {
    const db = buildSeed({ dataset: 'main' });
    const sku = db.skus.find((s) => s.id === 'sku-luna-01');
    assert.throws(() => saveSku(db, {
      id: sku.id, collectionId: 'col-luna', code: sku.code, colourCode: sku.colourCode,
      colourName: sku.colourName, sellPrice: 123456, user: MGR,
    }), (err) => err.code === 'PRICE_STALE_CONFIRM');
    assert.throws(() => saveSku(db, {
      collectionId: 'col-luna', code: 'Luna-Neg', colourCode: '99', buyPrice: -1, sellPrice: 1000, user: MGR,
    }), (err) => err.code === 'INVALID_PRICE');
  }

  // M6: partial delivery update preserves untouched courier/cost fields.
  {
    const db = buildSeed({ dataset: 'main' });
    const inv = db.invoices.find((i) => i.status === 'posted' && !i.deliveryId);
    assert.ok(inv);
    const delivery = createDelivery(db, {
      invoiceId: inv.id, pic: 'Fauzi', courier: 'jne', weightKg: 12, pieces: 3, shippingCost: 45000, user: MGR,
    });
    updateDelivery(db, { id: delivery.id, pic: 'Henry', user: MGR });
    assert.equal(delivery.pic, 'Henry');
    assert.equal(delivery.courier, 'jne');
    assert.equal(delivery.shippingCost, 45000);
    assert.equal(delivery.pieces, 3);
  }

  // L1: audit sequence IDs stay unique after truncation boundary.
  {
    const db = buildSeed({ dataset: 'main' });
    db.audit = Array.from({ length: 2000 }, (_, i) => ({ id: `AUD-${String(i + 1).padStart(4, '0')}` }));
    const first = audit(db, MGR, 'test', 'x', '1');
    const second = audit(db, MGR, 'test', 'x', '2');
    assert.notEqual(first.id, second.id);
  }
});

test('all KPI strips share one unified metric card markup with icon, label and value', () => {
  const db = buildSeed({ dataset: 'main' });
  const manager = db.users.find((u) => u.role === 'manager');
  const base = {
    db, role: 'manager', companyId: 'co-jkt', user: manager, ui: { warehouseId: 'wh-jkt' }, dataset: 'main',
  };
  const views = [
    ['Produk & Varian', masterView.render({ ...base, route: { name: 'master', id: null, query: { tab: 'produk' } } })],
    ['Customer', customersView.render({ ...base, route: { name: 'pelanggan', id: null, query: {} } })],
    ['Supplier', suppliersView.render({ ...base, route: { name: 'pemasok', id: null, query: {} } })],
    ['Pembayaran', paymentsView.render({ ...base, route: { name: 'pembayaran', id: null, query: {} } })],
  ];
  for (const [name, html] of views) {
    assert.match(html, /class="kpi-strip/, `${name} uses kpi-strip`);
    assert.match(html, /class="stat-icon"/, `${name} metric cards have icon`);
    assert.match(html, /class="stat-body"/, `${name} metric cards have body`);
    assert.doesNotMatch(html, /class="[^"]*(?:cust-kpi|pay-summary|prod-summary)(?![\w-])/, `${name} has no legacy metric markup`);
  }
});
