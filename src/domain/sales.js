/**
 * Sales: invoices, stock issue, payments, customer returns.
 *
 * Posting the invoice is the single authoritative stock-issue event. Nothing
 * else (handover, delivery note, project close) deducts inventory again.
 *
 * Lines snapshot description, quantity, unit price and unit cost so later
 * master-data edits never rewrite posted history. Fabric and parts can share
 * one invoice while metres and pieces remain separate quantities.
 */

import {
  DomainError, MM_PER_M, addDays, assert, audit, byId, daysBetween, isoNow, money, nextId, normalizeNpwp,
  todayJakarta,
} from './core.js';
import {
  assertWarehouseOpen, availableMm, consumePartReservation, consumeReservation, createRoll, issueParts,
  partReservedFor, partStockRow, recordMovement, requireRoll, sellWholeRoll,
} from './inventory.js';

export function reservedFor(roll, ref) {
  if (!ref) return 0;
  return (roll.reservations || []).filter((r) => r.ref === ref).reduce((acc, r) => acc + r.qtyMm, 0);
}

export const INVOICE_STATUS = {
  draft: { label: 'Draf', tone: 'muted' },
  posted: { label: 'Terbit', tone: 'ok' },
  void: { label: 'Dibatalkan', tone: 'danger' },
};

export function getInvoice(db, id) {
  return db.invoices.find((i) => i.id === id) ?? null;
}

/**
 * Buyer-side internal purchase: Bali creates a draft invoice owned by the
 * seller PT. The seller posts it; stock moves to the buyer's warehouse.
 */
export function createInternalPurchase(db, { buyerCompanyId, sourceCompanyId, lines, date, dueDays = 14, notes = '', user }) {
  const customer = (db.customers ?? []).find((c) => (
    c.internal === true
    && c.companyId === sourceCompanyId
    && c.linkedCompanyId === buyerCompanyId
  ));
  assert(customer, 'INTERNAL_CUSTOMER_NOT_FOUND', 'Pelanggan internal antar-PT belum tersedia.');
  return createInvoice(db, {
    customerId: customer.id,
    lines,
    date,
    dueDays,
    notes,
    user,
    companyId: sourceCompanyId,
    internalCompanyId: buyerCompanyId,
    salespersonId: user?.id ?? null,
  });
}

/** Invoices owned by a PT plus internal purchases received by that PT. */
export function invoicesForCompany(db, companyId) {
  if (!companyId) return [...db.invoices];
  return db.invoices.filter((invoice) => (
    (invoice.companyId ?? 'co-jkt') === companyId || invoice.internalCompanyId === companyId
  ));
}

export function requireInvoice(db, id) {
  const inv = getInvoice(db, id);
  if (!inv) throw new DomainError('INVOICE_NOT_FOUND', 'Faktur tidak ditemukan.');
  return inv;
}

export const PPN_RATE = 0.11;

export function taxBreakdown(invoice, ratePercent = 11) {
  const rate = Math.min(Math.max(Number(ratePercent) || 0, 0), 100) / 100;
  const total = money(invoice.total);
  const dpp = rate > 0 ? money(total / (1 + rate)) : total;
  const ppn = total - dpp;
  return { ratePercent: rate * 100, dpp, ppn, total };
}

export function issueTaxInvoice(db, { id, number = '', npwp = '', ratePercent = 11, user }) {
  const inv = requireInvoice(db, id);
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Faktur pajak hanya untuk faktur yang sudah terbit.');
  assert(!inv.taxInvoice, 'TAX_INVOICE_EXISTS', 'Faktur pajak untuk faktur ini sudah diterbitkan.');
  const customer = byId(db.customers, inv.customerId);
  const breakdown = taxBreakdown(inv, ratePercent);
  const tax = {
    number: String(number ?? '').trim() || `FP-${inv.id.replace('INV-', '')}/${inv.date.slice(0, 4)}`,
    npwp: String(npwp ?? '').trim() ? normalizeNpwp(npwp) : String(customer?.npwp ?? '').trim(),
    customerName: inv.customerName,
    invoiceId: inv.id,
    date: inv.date,
    ratePercent: breakdown.ratePercent,
    dpp: breakdown.dpp,
    ppn: breakdown.ppn,
    total: breakdown.total,
    issuedAt: isoNow(),
    issuedBy: user?.name ?? 'Sistem',
  };
  inv.taxInvoice = tax;
  audit(db, user, 'terbit_faktur_pajak', 'invoice', inv.id, `${tax.number} · PPN ${fmtTax(tax.ppn)}`);
  return tax;
}

const fmtTax = (value) => `Rp ${Number(value).toLocaleString('id-ID')}`;

export function invoicePaid(invoice) {
  return invoice.payments?.reduce((acc, p) => acc + p.amount, 0) ?? 0;
}

export function invoiceOutstanding(invoice) {
  const credited = invoice.credited ?? 0;
  return Math.max(0, invoice.total - (invoice.depositApplied ?? 0) - invoicePaid(invoice) - credited);
}

export function invoiceStatusLabel(invoice) {
  if (invoice.status !== 'posted') return INVOICE_STATUS[invoice.status].label;
  if (invoiceOutstanding(invoice) <= 0) return 'Lunas';
  if (invoicePaid(invoice) > 0 || invoice.depositApplied) return 'Dibayar sebagian';
  return 'Belum dibayar';
}

/* -------------------------------------------------------------------------- */
/* Draft                                                                      */
/* -------------------------------------------------------------------------- */

function buildFabricLine(db, input, reservationRef = null) {
  const roll = requireRoll(db, input.rollId);
  const sku = byId(db.skus, roll.skuId);
  assert(sku, 'SKU_NOT_FOUND', 'SKU kain tidak ditemukan.');
  assert(sku.active !== false && !sku.dormant, 'DORMANT_PRODUCT',
    `${sku.code} dormant/tidak aktif. Penjualan baru diblokir; aktifkan produk terlebih dahulu.`);
  const whole = input.mode === 'whole';
  let qtyMm;
  const held = reservedFor(roll, reservationRef);
  if (whole) {
    assert((roll.reservedMm || 0) - held === 0, 'ROLL_RESERVED', `Roll ${roll.id} memiliki reservasi aktif dan tidak dapat dijual utuh.`);
    qtyMm = roll.currentMm;
  } else {
    qtyMm = Math.round(Number(input.qtyMm));
    assert(qtyMm > 0, 'INVALID_LENGTH', 'Panjang potong harus lebih dari 0 m.');
    assert(qtyMm <= availableMm(roll) + held, 'INSUFFICIENT_AVAILABLE',
      `Tersedia hanya ${availableMm(roll) / MM_PER_M} m pada ${roll.id}.`);
  }
  const unitPrice = input.unitPrice != null ? money(input.unitPrice) : sku.sellPrice;
  assert(Number.isFinite(Number(unitPrice)) && Number(unitPrice) > 0, 'INVALID_AMOUNT', 'Harga jual kain harus lebih dari 0.');
  return {
    id: nextId(db, 'invoiceLine', 'IL', 5),
    kind: 'fabric',
    skuId: roll.skuId,
    rollId: roll.id,
    lot: roll.lot,
    mode: whole ? 'whole' : 'cut',
    description: `${sku.collectionName ?? sku.code} — ${sku.colourName || sku.colourCode} (${sku.code})`,
    unit: 'm',
    qtyMm,
    qtyPcs: null,
    unitPrice,
    unitCost: roll.costPerM,
    amount: money((qtyMm / MM_PER_M) * unitPrice),
    warehouseId: roll.warehouseId,
    note: input.note ?? '',
  };
}

function buildPartLine(db, input) {
  const part = byId(db.parts, input.partId);
  assert(part, 'PART_NOT_FOUND', 'Spare part tidak ditemukan.');
  const raw = Number(input.qtyPcs);
  assert(Number.isInteger(raw) && raw > 0, 'INVALID_QTY', 'Jumlah spare part harus bilangan bulat lebih dari 0.');
  const qtyPcs = raw;
  const unitPrice = input.unitPrice != null ? money(input.unitPrice) : part.sellPrice;
  assert(Number.isFinite(Number(unitPrice)) && Number(unitPrice) > 0, 'INVALID_AMOUNT', 'Harga jual spare part harus lebih dari 0.');
  return {
    id: nextId(db, 'invoiceLine', 'IL', 5),
    kind: 'part',
    partId: part.id,
    description: part.name,
    unit: 'pcs',
    qtyMm: null,
    qtyPcs,
    unitPrice,
    unitCost: part.buyPrice,
    amount: money(qtyPcs * unitPrice),
    warehouseId: input.warehouseId,
    note: input.note ?? '',
  };
}

/** A service line (e.g. a paid sample) carries revenue but no stock movement. */
function buildServiceLine(db, input) {
  const unitPrice = money(input.unitPrice);
  assert(unitPrice > 0, 'INVALID_AMOUNT', 'Harga layanan harus lebih dari 0.');
  return {
    id: nextId(db, 'invoiceLine', 'IL', 5),
    kind: 'service',
    description: input.description || 'Layanan',
    unit: 'jasa',
    qtyMm: null,
    qtyPcs: 1,
    unitPrice,
    unitCost: 0,
    amount: unitPrice,
    warehouseId: null,
    note: input.note ?? '',
  };
}

function creditExposure(db, customerId, excludeId = null) {
  return (db.invoices ?? [])
    .filter((row) => row.customerId === customerId && row.id !== excludeId
      && (row.status === 'posted' || row.status === 'draft'))
    .reduce((acc, row) => acc + (row.status === 'posted' ? invoiceOutstanding(row) : Number(row.total || 0)), 0);
}

export function createInvoice(db, {
  customerId, projectId = null, lines, discount = 0, discountType = 'amount', discountValue = null,
  date = todayJakarta(), dueDays = 14, notes = '', user, salespersonId = null, reservationRef = null,
  companyId = null, internalCompanyId = null,
}) {
  const customer = byId(db.customers, customerId);
  assert(customer, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.');
  assert(customer.status !== 'inactive', 'CUSTOMER_INACTIVE',
    `Pelanggan "${customer.name}" berstatus Nonaktif. Aktifkan kembali sebelum membuat faktur baru.`);
  assert(Array.isArray(lines) && lines.length > 0, 'EMPTY_LINES', 'Faktur harus memiliki minimal satu baris.');
  const built = lines.map((l) => {
    if (l.kind === 'part') return buildPartLine(db, l);
    if (l.kind === 'service') return buildServiceLine(db, l);
    return buildFabricLine(db, l, reservationRef);
  });
  const subtotal = built.reduce((acc, l) => acc + l.amount, 0);
  const type = discountType === 'percent' ? 'percent' : 'amount';
  const inputValue = Math.max(0, Number(discountValue ?? discount) || 0);
  const normalized = type === 'percent' ? Math.min(inputValue, 100) : inputValue;
  const disc = type === 'percent'
    ? Math.min(money((subtotal * normalized) / 100), subtotal)
    : Math.min(money(normalized), subtotal);
  const sellerCompanyId = companyId ?? customer.companyId ?? user?.companyId ?? 'co-jkt';
  const invoice = {
    id: nextId(db, 'invoice', 'INV', 4),
    companyId: sellerCompanyId,
    internalCompanyId: internalCompanyId || null,
    customerId,
    projectId,
    customerName: customer.name,
    date,
    dueDate: addBusinessDays(date, dueDays),
    status: 'draft',
    lines: built,
    subtotal,
    discount: disc,
    discountType: type,
    discountValue: type === 'percent' ? normalized : disc,
    total: subtotal - disc,
    depositApplied: 0,
    credited: 0,
    payments: [],
    notes,
    salespersonId: salespersonId ?? customer.salespersonId ?? null,
    createdAt: isoNow(),
    createdBy: user?.id ?? 'system',
    postedAt: null,
    postedBy: null,
    pickedAt: null,
    pickedBy: null,
    taxInvoice: null,
    deliveryId: null,
  };
  const creditLimit = Math.max(0, Number(customer.creditLimit) || 0);
  if (creditLimit > 0 && !internalCompanyId) {
    const used = creditExposure(db, customerId);
    assert(used + invoice.total <= creditLimit, 'CREDIT_LIMIT_EXCEEDED',
      `Limit kredit ${customer.name} Rp ${creditLimit.toLocaleString('id-ID')}. Piutang + draf terbuka Rp ${used.toLocaleString('id-ID')}; transaksi Rp ${invoice.total.toLocaleString('id-ID')} melebihi plafon.`);
  }
  db.invoices.unshift(invoice);
  audit(db, user, 'buat_faktur_draf', 'invoice', invoice.id, `total ${invoice.total}`);
  return invoice;
}

export function addBusinessDays(dateStr, days) {
  return addDays(dateStr, days);
}

/* -------------------------------------------------------------------------- */
/* Posting                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Internal sale between PTs. The invoice stays a real receivable for the seller,
 * but stock moves to the buyer's warehouse instead of being sold to a customer.
 */
function postInternalInvoice(db, inv, { user }) {
  assert(!user?.companyId || user.companyId === inv.companyId, 'INTERNAL_SELLER_ONLY',
    'Faktur internal hanya dapat diterbitkan oleh PT penjual.');
  const destination = (db.warehouses ?? []).find((w) => (
    (w.companyId ?? 'co-jkt') === inv.internalCompanyId && w.active !== false
  ));
  const destinationCompany = (db.companies ?? []).find((c) => c.id === inv.internalCompanyId);
  assert(destinationCompany, 'COMPANY_NOT_FOUND', 'PT tujuan tidak ditemukan.');
  assert(destination, 'WAREHOUSE_NOT_FOUND', `Gudang ${destinationCompany.name} belum tersedia.`);
  assertWarehouseOpen(db, destination.id, 'Penjualan internal');

  for (const line of inv.lines) {
    if (line.kind === 'service') continue;
    if (line.kind === 'fabric') {
      const roll = requireRoll(db, line.rollId);
      assert(roll.warehouseId === line.warehouseId, 'ROLL_MOVED', `Roll ${roll.id} sudah berpindah gudang.`);
      assertWarehouseOpen(db, roll.warehouseId, 'Penjualan internal');
      assert(roll.status === 'available' && !roll.transit, 'ROLL_NOT_AVAILABLE', `Roll ${roll.id} tidak tersedia.`);
      if (line.mode === 'whole') {
        assert((roll.reservedMm || 0) === 0, 'ROLL_RESERVED', `Roll ${roll.id} memiliki reservasi aktif.`);
        assert(roll.currentMm === line.qtyMm, 'ROLL_CHANGED', `Panjang ${roll.id} berubah sejak draf.`);
      } else {
        assert(line.qtyMm <= availableMm(roll), 'INSUFFICIENT_AVAILABLE',
          `Roll ${roll.id}: tersedia ${availableMm(roll) / MM_PER_M} m, diminta ${line.qtyMm / MM_PER_M} m.`);
      }
    } else {
      assertWarehouseOpen(db, line.warehouseId, 'Penjualan internal');
      assertWarehouseOpen(db, destination.id, 'Penjualan internal');
      const row = partStockRow(db, line.partId, line.warehouseId);
      assert(row && row.qty - (row.reserved || 0) >= line.qtyPcs, 'INSUFFICIENT_PART',
        `Stok ${line.description} tidak cukup di gudang asal.`);
    }
  }

  for (const line of inv.lines) {
    if (line.kind === 'service') continue;
    if (line.kind === 'fabric') {
      const roll = requireRoll(db, line.rollId);
      let moved = roll;
      if (line.mode !== 'whole') {
        const before = roll.currentMm;
        roll.currentMm = before - line.qtyMm;
        moved = createRoll(db, {
          skuId: roll.skuId,
          lot: roll.lot,
          receivedAt: roll.receivedAt,
          receiptRef: roll.receiptRef,
          originalMm: line.qtyMm,
          currentMm: line.qtyMm,
          warehouseId: destination.id,
          bin: '',
          status: 'available',
          condition: roll.condition,
          costPerM: roll.costPerM,
          parentRollId: roll.id,
          rootRollId: roll.rootRollId || roll.id,
          user,
        });
        recordMovement(db, {
          type: 'internal_sale',
          ref: inv.id,
          warehouseId: roll.warehouseId,
          skuId: roll.skuId,
          rollId: roll.id,
          qtyMm: line.qtyMm,
          beforeMm: before,
          afterMm: roll.currentMm,
          unitCost: roll.costPerM,
          value: line.unitCost * (line.qtyMm / MM_PER_M),
          user,
          note: `${inv.id} keluar ke ${destinationCompany.name}`,
        });
        recordMovement(db, {
          type: 'internal_sale',
          ref: inv.id,
          warehouseId: destination.id,
          skuId: roll.skuId,
          rollId: moved.id,
          parentRollId: roll.id,
          qtyMm: line.qtyMm,
          beforeMm: before,
          afterMm: roll.currentMm,
          unitCost: roll.costPerM,
          value: line.unitCost * (line.qtyMm / MM_PER_M),
          user,
          note: `${inv.id} · ${destinationCompany.name}`,
        });
      } else {
        const before = roll.currentMm;
        const sourceWarehouseId = roll.warehouseId;
        roll.warehouseId = destination.id;
        roll.bin = '';
        roll.transit = null;
        roll.status = 'available';
        roll.reservedMm = 0;
        roll.reservations = [];
        recordMovement(db, {
          type: 'internal_sale',
          ref: inv.id,
          warehouseId: sourceWarehouseId,
          skuId: roll.skuId,
          rollId: roll.id,
          qtyMm: line.qtyMm,
          beforeMm: before,
          afterMm: 0,
          unitCost: roll.costPerM,
          value: line.unitCost * (line.qtyMm / MM_PER_M),
          user,
          note: `${inv.id} keluar ke ${destinationCompany.name}`,
        });
        recordMovement(db, {
          type: 'internal_sale',
          ref: inv.id,
          warehouseId: destination.id,
          skuId: roll.skuId,
          rollId: roll.id,
          qtyMm: line.qtyMm,
          beforeMm: 0,
          afterMm: before,
          unitCost: roll.costPerM,
          value: line.unitCost * (line.qtyMm / MM_PER_M),
          user,
          note: `${inv.id} · ${destinationCompany.name}`,
        });
      }
    } else {
      const source = partStockRow(db, line.partId, line.warehouseId);
      const sourceWarehouseId = line.warehouseId;
      source.qty -= line.qtyPcs;
      const target = partStockRow(db, line.partId, destination.id);
      if (target) target.qty += line.qtyPcs;
      else db.partStock.push({ partId: line.partId, warehouseId: destination.id, qty: line.qtyPcs, reserved: 0 });
      const value = line.unitCost * line.qtyPcs;
      recordMovement(db, {
        type: 'internal_sale', ref: inv.id, warehouseId: sourceWarehouseId, partId: line.partId,
        qtyPcs: -line.qtyPcs, unitCost: line.unitCost, value, user,
        note: `${inv.id} keluar ke ${destinationCompany.name}`,
      });
      recordMovement(db, {
        type: 'internal_sale', ref: inv.id, warehouseId: destination.id, partId: line.partId,
        qtyPcs: line.qtyPcs, unitCost: line.unitCost, value, user,
        note: `${inv.id} · ${destinationCompany.name}`,
      });
    }
  }

  inv.status = 'posted';
  inv.postedAt = isoNow();
  inv.postedBy = user?.name ?? 'Sistem';
  inv.paidAmount = 0;
  inv.payments = [];
  inv.internalReceivedAt = isoNow();
  audit(db, user, 'terbitkan_faktur_internal', 'invoice', inv.id, `${destinationCompany.name} · total ${inv.total}`);
  return inv;
}

/**
 * Post the invoice: validates every line, issues stock exactly once, snapshots
 * costs, and freezes the document. Partial issue is not allowed.
 */
export function postInvoice(db, { id, user, warehouseId = null, reservationRef = null }) {
  const inv = requireInvoice(db, id);
  assert(inv.status === 'draft', 'INVALID_STATUS', 'Hanya draf faktur yang dapat diterbitkan.');
  assert(inv.lines.length > 0, 'EMPTY_LINES', 'Faktur tanpa baris.');
  assert(new Set(inv.lines.map((l) => l.id)).size === inv.lines.length, 'DUPLICATE_LINE', 'Baris faktur duplikat.');
  if (inv.internalCompanyId) return postInternalInvoice(db, inv, { user });
  const customer = byId(db.customers, inv.customerId);
  const creditLimit = Math.max(0, Number(customer?.creditLimit) || 0);
  if (creditLimit > 0 && customer) {
    const used = creditExposure(db, inv.customerId, inv.id);
    assert(used + inv.total <= creditLimit, 'CREDIT_LIMIT_EXCEEDED',
      `Limit kredit ${customer.name} Rp ${creditLimit.toLocaleString('id-ID')}. Piutang + draf terbuka Rp ${used.toLocaleString('id-ID')}; transaksi Rp ${inv.total.toLocaleString('id-ID')} melebihi plafon.`);
  }

  // Validate before mutating anything.
  for (const line of inv.lines) {
    if (line.kind === 'service') continue;
    if (line.kind === 'fabric') {
      const roll = requireRoll(db, line.rollId);
      assert(roll.warehouseId === line.warehouseId, 'ROLL_MOVED', `Roll ${roll.id} sudah berpindah gudang.`);
      assertWarehouseOpen(db, roll.warehouseId, 'Penjualan');
      const sku = byId(db.skus, roll.skuId);
      assert(sku && sku.active !== false && !sku.dormant, 'DORMANT_PRODUCT',
        `${sku?.code ?? roll.skuId} dormant/tidak aktif; penjualan baru diblokir.`);
      if (line.mode === 'whole') {
        const held = reservedFor(roll, reservationRef);
        assert((roll.reservedMm || 0) - held === 0, 'ROLL_RESERVED', `Roll ${roll.id} terpesan untuk dokumen lain.`);
        assert(roll.status === 'available', 'ROLL_NOT_AVAILABLE', `Roll ${roll.id} tidak tersedia.`);
        assert(roll.currentMm === line.qtyMm, 'ROLL_CHANGED',
          `Panjang ${roll.id} berubah sejak draf (${line.qtyMm / MM_PER_M} m → ${roll.currentMm / MM_PER_M} m). Buat ulang baris faktur.`);
      } else {
        const held = reservedFor(roll, reservationRef);
        assert(line.qtyMm <= availableMm(roll) + held, 'INSUFFICIENT_AVAILABLE',
          `Roll ${roll.id}: tersedia ${availableMm(roll) / MM_PER_M} m, diminta ${line.qtyMm / MM_PER_M} m.`);
        if (reservationRef) {
          assert(held >= line.qtyMm, 'RESERVATION_SHORT',
            `Reservasi proyek pada ${roll.id} tidak mencukupi (${held / MM_PER_M} m).`);
        }
      }
    } else {
      const wh = line.warehouseId ?? warehouseId;
      assertWarehouseOpen(db, wh, 'Penjualan');
      const row = partStockRow(db, line.partId, wh);
      const held = reservationRef ? partReservedFor(row, reservationRef) : 0;
      assert(row && row.qty - (row.reserved || 0) + held >= line.qtyPcs, 'INSUFFICIENT_PART',
        `Stok ${line.description} tidak cukup di gudang ini.`);
    }
  }

  // Issue.
  for (const line of inv.lines) {
    if (line.kind === 'service') continue;
    if (line.kind === 'fabric') {
      const roll = requireRoll(db, line.rollId);
      if (line.mode === 'whole') {
        const heldWhole = reservedFor(roll, reservationRef);
        if (reservationRef && heldWhole) consumeReservation(roll, reservationRef, heldWhole);
        sellWholeRoll(db, { rollId: roll.id, user, ref: inv.id, invoiceId: inv.id, note: line.description });
      } else {
        const before = roll.currentMm;
        const held = reservedFor(roll, reservationRef);
        if (reservationRef && held) consumeReservation(roll, reservationRef, line.qtyMm);
        assert(line.qtyMm <= before - (roll.reservedMm || 0), 'INSUFFICIENT_AVAILABLE', 'Potongan menabrak reservasi.');
        roll.currentMm = before - line.qtyMm;
        const piece = createRoll(db, {
          skuId: roll.skuId,
          lot: roll.lot,
          receivedAt: roll.receivedAt,
          receiptRef: roll.receiptRef,
          originalMm: line.qtyMm,
          currentMm: line.qtyMm,
          warehouseId: roll.warehouseId,
          bin: roll.bin,
          status: 'sold',
          condition: roll.condition,
          costPerM: roll.costPerM,
          parentRollId: roll.id,
          rootRollId: roll.rootRollId || roll.id,
          user,
        });
        recordMovement(db, {
          type: 'sale',
          ref: inv.id,
          warehouseId: roll.warehouseId,
          skuId: roll.skuId,
          rollId: piece.id,
          parentRollId: roll.id,
          qtyMm: line.qtyMm,
          beforeMm: before,
          afterMm: roll.currentMm,
          unitCost: roll.costPerM,
          value: line.unitCost * (line.qtyMm / MM_PER_M),
          user,
          note: `${inv.id} · ${line.description}`,
        });
      }
    } else {
      const row = partStockRow(db, line.partId, line.warehouseId);
      if (reservationRef) consumePartReservation(row, reservationRef, line.qtyPcs);
      issueParts(db, {
        partId: line.partId,
        warehouseId: line.warehouseId,
        qty: line.qtyPcs,
        user,
        ref: inv.id,
        note: `${inv.id} · ${line.description}`,
      });
    }
  }

  inv.status = 'posted';
  inv.postedAt = isoNow();
  inv.postedBy = user?.name ?? 'Sistem';
  inv.paidAmount = 0;
  inv.payments = [];
  audit(db, user, 'terbitkan_faktur', 'invoice', inv.id, `total ${inv.total}`);
  return inv;
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

export const PAYMENT_KIND = {
  deposit: { label: 'Deposit / uang muka', tone: 'info' },
  installment: { label: 'Angsuran', tone: 'warn' },
  full: { label: 'Pelunasan', tone: 'ok' },
};

export function recordPayment(db, {
  invoiceId, amount, method = 'transfer', bank = '', reference = '', date = todayJakarta(), user, note = '',
  kind = 'installment', proofImage = '',
}) {
  const inv = requireInvoice(db, invoiceId);
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Pembayaran hanya untuk faktur terbit.');
  const outstanding = invoiceOutstanding(inv);
  const paymentKind = ['deposit', 'installment', 'full'].includes(kind) ? kind : 'installment';
  const value = paymentKind === 'full' ? outstanding : money(amount);
  assert(value > 0, 'INVALID_AMOUNT', 'Nominal pembayaran harus lebih dari 0.');
  assert(value <= outstanding, 'OVERPAYMENT', `Pembayaran melebihi sisa tagihan (${outstanding}).`);

  const payment = {
    id: nextId(db, 'payment', 'PAY', 4),
    invoiceId,
    customerId: inv.customerId,
    date,
    kind: paymentKind,
    amount: value,
    method,
    bank: String(bank ?? ''),
    reference,
    proofImage: String(proofImage ?? ''),
    note,
    at: isoNow(),
    by: user?.name ?? 'Sistem',
  };
  inv.payments.push(payment);
  db.payments.unshift(payment);
  audit(db, user, 'terima_pembayaran', 'invoice', inv.id, `${value} via ${method}`);
  return payment;
}

export function updatePayment(db, { id, patch = {}, user }) {
  assert(user?.role === 'manager', 'FORBIDDEN', 'Hanya manajer yang dapat mengubah pembayaran.');
  const payment = (db.payments ?? []).find((p) => p.id === id)
    ?? (db.invoices ?? []).flatMap((inv) => inv.payments ?? []).find((p) => p.id === id);
  assert(payment, 'PAYMENT_NOT_FOUND', 'Pembayaran tidak ditemukan.');
  const inv = requireInvoice(db, payment.invoiceId);
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Pembayaran hanya untuk faktur terbit.');
  assert(!user?.companyId || !inv.companyId || user.companyId === inv.companyId, 'FORBIDDEN_PT',
    'Pembayaran ini milik PT lain.');
  const before = {
    amount: payment.amount, kind: payment.kind, method: payment.method, bank: payment.bank,
    reference: payment.reference, date: payment.date, note: payment.note, hasProof: Boolean(payment.proofImage),
  };
  const paidOthers = invoicePaid(inv) - Number(payment.amount || 0);
  const max = Math.max(0, inv.total - (inv.depositApplied ?? 0) - (inv.credited ?? 0) - paidOthers);
  const nextKind = ['deposit', 'installment', 'full'].includes(patch.kind) ? patch.kind : payment.kind;
  const amount = nextKind === 'full' ? max : (patch.amount === undefined ? payment.amount : money(patch.amount));
  assert(amount > 0, 'INVALID_AMOUNT', 'Nominal pembayaran harus lebih dari 0.');
  assert(amount <= max, 'OVERPAYMENT', `Pembayaran melebihi sisa tagihan (${max}).`);
  const fields = {
    amount,
    kind: nextKind,
    method: patch.method ?? payment.method,
    bank: patch.bank ?? payment.bank,
    reference: patch.reference ?? payment.reference,
    date: patch.date ?? payment.date,
    note: patch.note ?? payment.note,
    proofImage: patch.proofImage === undefined ? payment.proofImage : String(patch.proofImage ?? ''),
    updatedAt: isoNow(),
    updatedBy: user?.name ?? 'Sistem',
  };
  Object.assign(payment, fields);
  const linked = (inv.payments ?? []).find((p) => p.id === id);
  if (linked && linked !== payment) Object.assign(linked, fields);
  const global = (db.payments ?? []).find((p) => p.id === id);
  if (global && global !== payment) Object.assign(global, fields);
  const after = {
    amount: payment.amount, kind: payment.kind, method: payment.method, bank: payment.bank,
    reference: payment.reference, date: payment.date, note: payment.note, hasProof: Boolean(payment.proofImage),
  };
  audit(db, user, 'ubah_pembayaran', 'payment', id, JSON.stringify({ invoiceId: inv.id, before, after }));
  return payment;
}

export function deletePayment(db, { id, user }) {
  assert(user?.role === 'manager', 'FORBIDDEN', 'Hanya manajer yang dapat menghapus pembayaran.');
  const inv = (db.invoices ?? []).find((invoice) => (invoice.payments ?? []).some((p) => p.id === id));
  assert(inv, 'PAYMENT_NOT_FOUND', 'Pembayaran tidak ditemukan.');
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Pembayaran hanya untuk faktur terbit.');
  assert(!user?.companyId || !inv.companyId || user.companyId === inv.companyId, 'FORBIDDEN_PT',
    'Pembayaran ini milik PT lain.');
  const payment = (inv.payments ?? []).find((p) => p.id === id) ?? (db.payments ?? []).find((p) => p.id === id);
  const snapshot = payment ? {
    invoiceId: inv.id, customerId: payment.customerId, date: payment.date, kind: payment.kind,
    amount: payment.amount, method: payment.method, bank: payment.bank, reference: payment.reference,
    note: payment.note, hasProof: Boolean(payment.proofImage), by: payment.by,
  } : { invoiceId: inv.id };
  inv.payments = (inv.payments ?? []).filter((p) => p.id !== id);
  db.payments = (db.payments ?? []).filter((p) => p.id !== id);
  audit(db, user, 'hapus_pembayaran', 'payment', id, JSON.stringify(snapshot));
  return inv;
}

/** Picking confirmation. Stock already left when the invoice was posted. */
export function markInvoicePicked(db, { id, user }) {
  const inv = requireInvoice(db, id);
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Hanya faktur terbit yang dapat diambil barangnya.');
  if (!inv.pickedAt) {
    inv.pickedAt = isoNow();
    inv.pickedBy = user?.name ?? 'Sistem';
    audit(db, user, 'ambil_barang', 'invoice', inv.id, 'Barang disiapkan');
  }
  return inv;
}

export function invoiceMargin(invoice) {
  const cost = invoice.lines.reduce((acc, l) => {
    const qty = l.kind === 'fabric' ? l.qtyMm / MM_PER_M : l.qtyPcs;
    return acc + qty * l.unitCost;
  }, 0);
  return { revenue: invoice.total, cost: Math.round(cost), margin: invoice.total - Math.round(cost) };
}

/* -------------------------------------------------------------------------- */
/* Customer returns                                                           */
/* -------------------------------------------------------------------------- */

export function returnedQty(db, invoiceId, lineId) {
  return db.returns
    .filter((r) => r.type === 'customer' && r.invoiceId === invoiceId && r.status === 'posted')
    .flatMap((r) => r.lines)
    .filter((l) => l.lineId === lineId)
    .reduce((acc, l) => acc + (l.qtyMm ?? l.qtyPcs ?? 0), 0);
}

function committedReturnedQty(db, invoiceId, lineId, excludeReturnId = null) {
  return db.returns
    .filter((r) => r.type === 'customer' && r.invoiceId === invoiceId
      && ['draft', 'inspected', 'posted'].includes(r.status) && r.id !== excludeReturnId)
    .flatMap((r) => r.lines)
    .filter((l) => l.lineId === lineId)
    .reduce((acc, l) => acc + (l.qtyMm ?? l.qtyPcs ?? 0), 0);
}

export function createCustomerReturn(db, { invoiceId, lines, reason, user, date = todayJakarta(), inspect = true }) {
  const inv = requireInvoice(db, invoiceId);
  assert(inv.status === 'posted', 'INVALID_STATUS', 'Retur hanya terhadap faktur terbit.');
  assert(Array.isArray(lines) && lines.length > 0, 'EMPTY_LINES', 'Pilih minimal satu baris retur.');
  assert(reason && reason.trim().length >= 3, 'REASON_REQUIRED', 'Alasan retur wajib diisi.');

  const grouped = new Map();
  for (const input of lines) {
    const line = inv.lines.find((l) => l.id === input.lineId);
    assert(line, 'LINE_NOT_FOUND', 'Baris faktur tidak ditemukan.');
    assert(line.kind !== 'service', 'SERVICE_NOT_RETURNABLE', 'Baris jasa tidak dapat diretur sebagai barang.');
    const qty = line.kind === 'fabric' ? Math.round(Number(input.qtyMm)) : Math.round(Number(input.qtyPcs));
    assert(qty > 0, 'INVALID_QTY', 'Jumlah retur harus lebih dari 0.');
    const current = grouped.get(line.id) ?? { qty: 0, input };
    current.qty += qty;
    current.input = input;
    grouped.set(line.id, current);
  }

  const discountFactor = Number(inv.subtotal) > 0 ? Number(inv.total) / Number(inv.subtotal) : 1;
  const pendingCredit = (db.returns ?? [])
    .filter((r) => r.type === 'customer' && r.invoiceId === invoiceId && ['draft', 'inspected'].includes(r.status))
    .reduce((acc, r) => acc + Number(r.credit || 0), 0);
  const built = [...grouped.entries()].map(([lineId, entry]) => {
    const line = inv.lines.find((l) => l.id === lineId);
    const already = committedReturnedQty(db, invoiceId, line.id);
    const sold = line.kind === 'fabric' ? line.qtyMm : line.qtyPcs;
    const qty = entry.qty;
    assert(already + qty <= sold, 'EXCESS_RETURN', `Retur melebihi jumlah terjual pada ${line.description}.`);
    const rawCredit = line.kind === 'fabric' ? (qty / MM_PER_M) * line.unitPrice : qty * line.unitPrice;
    return {
      lineId: line.id,
      kind: line.kind,
      skuId: line.skuId ?? null,
      partId: line.partId ?? null,
      rollId: line.rollId ?? null,
      warehouseId: line.warehouseId ?? null,
      description: line.description,
      unit: line.unit,
      qtyMm: line.kind === 'fabric' ? qty : null,
      qtyPcs: line.kind === 'part' ? qty : null,
      unitPrice: line.unitPrice,
      condition: entry.input.condition ?? 'good',
      credit: money(rawCredit * discountFactor),
    };
  });
  const totalCredit = built.reduce((acc, l) => acc + l.credit, 0);
  const availableValue = Math.max(0, Number(inv.total || 0) - Number(inv.credited || 0) - pendingCredit);
  assert(totalCredit <= availableValue + 0.5, 'EXCESS_RETURN',
    `Total kredit retur melebihi nilai faktur yang masih dapat diretur (${availableValue}).`);

  const ret = {
    id: nextId(db, 'return', 'RET', 4),
    type: 'customer',
    invoiceId,
    customerId: inv.customerId,
    date,
    reason: reason.trim(),
    status: inspect ? 'inspected' : 'draft',
    lines: built,
    credit: totalCredit,
    warehouseId: built.find((l) => l.warehouseId)?.warehouseId ?? null,
    createdAt: isoNow(),
    postedAt: null,
    postedBy: null,
  };
  db.returns.unshift(ret);
  audit(db, user, 'buat_retur_pelanggan', 'return', ret.id, `${ret.credit}`);
  return ret;
}

export function postCustomerReturn(db, { id, user, disposition = 'quarantine' }) {
  const ret = db.returns.find((r) => r.id === id);
  assert(ret, 'RETURN_NOT_FOUND', 'Retur tidak ditemukan.');
  assert(ret.type === 'customer', 'INVALID_TYPE', 'Bukan retur pelanggan.');
  assert(['draft', 'inspected'].includes(ret.status), 'INVALID_STATUS', 'Retur sudah diposting.');
  const inv = requireInvoice(db, ret.invoiceId);
  assert(ret.lines.every((l) => l.kind !== 'service'), 'SERVICE_NOT_RETURNABLE', 'Baris jasa tidak dapat diretur.');
  assert(Number(inv.credited || 0) + Number(ret.credit || 0) <= Number(inv.total || 0) + 0.5,
    'EXCESS_RETURN', 'Kredit retur melebihi nilai faktur.');

  const grouped = new Map();
  for (const line of ret.lines) {
    const bucket = grouped.get(line.lineId) ?? { qty: 0, line };
    bucket.qty += Number(line.qtyMm ?? line.qtyPcs ?? 0);
    grouped.set(line.lineId, bucket);
  }
  for (const { qty, line } of grouped.values()) {
    const sourceLine = inv.lines.find((l) => l.id === line.lineId);
    assert(sourceLine, 'LINE_NOT_FOUND', 'Baris faktur tidak ditemukan.');
    const sold = sourceLine.kind === 'fabric' ? sourceLine.qtyMm : sourceLine.qtyPcs;
    const already = returnedQty(db, ret.invoiceId, line.lineId);
    assert(already + qty <= sold, 'EXCESS_RETURN', `Retur melebihi jumlah terjual pada ${line.description}.`);
  }

  for (const line of ret.lines) {
    if (line.kind === 'fabric') {
      const source = db.rolls.find((r) => r.id === line.rollId);
      const skuId = line.skuId ?? source?.skuId;
      assert(skuId, 'SKU_NOT_FOUND', 'SKU retur tidak ditemukan.');
      const wh = line.warehouseId ?? ret.warehouseId;
      assert(wh && byId(db.warehouses, wh), 'WAREHOUSE_NOT_FOUND', 'Gudang retur tidak diketemukan.');
      assertWarehouseOpen(db, wh, 'Retur');
      const roll = createRoll(db, {
        skuId,
        lot: source?.lot ?? 'RETUR',
        receivedAt: ret.date,
        receiptRef: ret.id,
        originalMm: line.qtyMm,
        currentMm: line.qtyMm,
        warehouseId: wh,
        bin: 'RET-01',
        status: disposition === 'good' && line.condition !== 'damaged' ? 'available' : 'quarantine',
        condition: line.condition === 'damaged' ? 'damaged' : 'good',
        costPerM: source?.costPerM ?? 0,
        user,
        notes: `Retur ${ret.id}`,
      });
      recordMovement(db, {
        type: 'return_in',
        ref: ret.id,
        warehouseId: wh,
        skuId,
        rollId: roll.id,
        qtyMm: line.qtyMm,
        beforeMm: 0,
        afterMm: line.qtyMm,
        unitCost: roll.costPerM,
        user,
        note: `Retur pelanggan (${disposition})`,
      });
    } else if (disposition === 'good' && line.condition !== 'damaged') {
      const wh = line.warehouseId ?? ret.warehouseId;
      assert(wh && byId(db.warehouses, wh), 'WAREHOUSE_NOT_FOUND', 'Gudang retur tidak diketemukan.');
      assertWarehouseOpen(db, wh, 'Retur');
      const row = partStockRow(db, line.partId, wh);
      if (row) row.qty += line.qtyPcs;
      else db.partStock.push({ partId: line.partId, warehouseId: wh, qty: line.qtyPcs, reserved: 0 });
      recordMovement(db, {
        type: 'return_in',
        ref: ret.id,
        warehouseId: wh,
        partId: line.partId,
        qtyPcs: line.qtyPcs,
        user,
        note: 'Retur spare part',
      });
    }
  }

  ret.status = 'posted';
  ret.postedAt = isoNow();
  ret.postedBy = user?.name ?? 'Sistem';
  inv.credited = (inv.credited ?? 0) + ret.credit;
  audit(db, user, 'posting_retur_pelanggan', 'return', ret.id, `kredit ${ret.credit}`);
  return ret;
}

/* -------------------------------------------------------------------------- */
/* Queries                                                                    */
/* -------------------------------------------------------------------------- */

export function receivablesAging(db, today = todayJakarta(), companyId = null) {
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
  const items = [];
  for (const inv of db.invoices.filter((i) => i.status === 'posted'
    && (!companyId || (i.companyId ?? 'co-jkt') === companyId || i.internalCompanyId === companyId))) {
    const outstanding = invoiceOutstanding(inv);
    if (outstanding <= 0) continue;
    const age = Math.max(0, daysBetween(inv.dueDate, today));
    const bucket = age === 0 ? 'current' : age <= 30 ? 'd1_30' : age <= 60 ? 'd31_60' : age <= 90 ? 'd61_90' : 'over90';
    buckets[bucket] += outstanding;
    items.push({ invoice: inv, outstanding, daysLate: age, bucket });
  }
  return { buckets, items, total: items.reduce((a, b) => a + b.outstanding, 0) };
}

export function salesBetween(db, from, to) {
  return db.invoices.filter((i) => i.status === 'posted' && i.date >= from && i.date <= to);
}
