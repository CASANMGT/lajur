/**
 * External purchasing: suppliers, purchase orders, receiving, payables.
 *
 * Kept strictly separate from internal warehouse requests. Receiving rejects
 * duplicate document references and any over-receipt against the PO line.
 *
 * Demo simplification: goods receipt and supplier bill are created together.
 * Production must model GR and supplier invoice separately and reconcile them
 * before posting payables (documented in PRD §7).
 */

import {
  DomainError, MM_PER_M, addDays, assert, audit, byId, daysBetween, isoNow, money, nextId, todayJakarta,
} from './core.js';
import {
  assertWarehouseOpen, createRoll, receiveParts, recordMovement, requireRoll,
} from './inventory.js';
import { landedAddPerUnit } from './shipments.js';
import { latestFxRate, latestSupplierPrice, recordFxRate } from './pricing.js';

export const PO_STATUS = {
  draft: { label: 'Draf', tone: 'muted' },
  approved: { label: 'Disetujui', tone: 'info' },
  partial: { label: 'Diterima sebagian', tone: 'copper' },
  received: { label: 'Diterima lengkap', tone: 'ok' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
};

export const SUPPLIER_STATUS = {
  active: { label: 'Aktif', tone: 'ok' },
  inactive: { label: 'Nonaktif', tone: 'warn' },
};

export const SUPPLIER_TYPES = {
  pt: 'PT',
  cv: 'CV',
  ud: 'UD',
  perorangan: 'Perorangan',
  lainnya: 'Lainnya',
};

export const SUPPLIER_CATEGORIES = ['Kain', 'Aksesori', 'Rel & Motor', 'Jasa', 'Lainnya'];

export function isSupplierActive(supplier) {
  return supplier?.status !== 'inactive';
}

export function assertActiveSupplier(supplier, label = 'transaksi baru') {
  if (!supplier) throw new DomainError('SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
  if (!isSupplierActive(supplier)) {
    throw new DomainError('SUPPLIER_INACTIVE', `Pemasok ${supplier.name} berstatus Nonaktif dan tidak dapat dipakai untuk ${label}.`);
  }
  return supplier;
}

export function supplierTypeFromName(name) {
  const upper = String(name ?? '').trim().toUpperCase();
  if (/^PT[.\s]/.test(upper)) return 'pt';
  if (/^CV[.\s]/.test(upper)) return 'cv';
  if (/^UD[.\s]/.test(upper)) return 'ud';
  return 'lainnya';
}

const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

function normalizeSupplierContacts(raw) {
  const input = Array.isArray(raw) ? raw : [];
  const kept = [];
  for (let index = 0; index < input.length; index += 1) {
    const row = input[index] ?? {};
    const name = cleanText(row.name);
    const role = cleanText(row.role);
    const phone = cleanText(row.phone);
    const email = cleanText(row.email);
    if (!name && !role && !phone && !email) continue;
    assert(name || phone || email, 'INVALID_CONTACT', `Kontak baris ${index + 1}: isi nama, telepon, atau email.`);
    kept.push({ id: row.id || `SC-${String(kept.length + 1).padStart(3, '0')}`, name, role, phone, email, primary: Boolean(row.primary) });
  }
  if (!kept.length) return [];
  let primary = kept.findIndex((row) => row.primary);
  if (primary < 0) primary = 0;
  kept.forEach((row, index) => { row.primary = index === primary; });
  return kept;
}

function normalizeSupplierBanks(raw) {
  const input = Array.isArray(raw) ? raw : [];
  const kept = [];
  for (let index = 0; index < input.length; index += 1) {
    const row = input[index] ?? {};
    const bankName = cleanText(row.bankName ?? row.bank);
    const accountNumber = cleanText(row.accountNumber);
    const accountHolder = cleanText(row.accountHolder);
    const branch = cleanText(row.branch);
    const currency = ['IDR', 'CNY', 'USD'].includes(String(row.currency ?? '').toUpperCase())
      ? String(row.currency).toUpperCase() : 'IDR';
    if (!bankName && !accountNumber && !accountHolder && !branch) continue;
    assert(bankName && accountNumber, 'INVALID_BANK', `Rekening bank baris ${index + 1}: nama bank dan nomor rekening wajib diisi.`);
    kept.push({
      id: row.id || `SB-${String(kept.length + 1).padStart(3, '0')}`,
      bankName, accountNumber, accountHolder, branch, currency, primary: Boolean(row.primary),
    });
  }
  if (!kept.length) return [];
  let primary = kept.findIndex((row) => row.primary);
  if (primary < 0) primary = 0;
  kept.forEach((row, index) => { row.primary = index === primary; });
  return kept;
}

function nextSupplierId(db) {
  let max = 0;
  for (const supplier of db.suppliers ?? []) {
    const match = /^SUP-(\d+)$/.exec(String(supplier.id ?? ''));
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `SUP-${String(Math.max(max + 1, (db.suppliers?.length ?? 0) + 1)).padStart(3, '0')}`;
}

export function peekSupplierId(db) {
  return nextSupplierId(db);
}

export function getPO(db, id) {
  return db.purchaseOrders.find((p) => p.id === id) ?? null;
}

export function requirePO(db, id) {
  const po = getPO(db, id);
  if (!po) throw new DomainError('PO_NOT_FOUND', 'Purchase order tidak ditemukan.');
  return po;
}

export function poLineOpen(line) {
  return line.kind === 'fabric'
    ? Math.max(0, line.qtyMm - line.receivedMm)
    : Math.max(0, line.qtyPcs - line.receivedPcs);
}

export function createPO(db, { supplierId, date = todayJakarta(), expectedDate, lines, note = '', termsDays = 30, currency: currencyInput = null, fxRate: fxInput = null, fxSource: fxSourceInput = null, fxAsOf: fxAsOfInput = null, recordRate = true, user }) {
  const supplier = byId(db.suppliers, supplierId);
  assert(supplier, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
  assertActiveSupplier(supplier, 'purchase order baru');
  const currency = currencyInput ?? supplier.currency ?? 'IDR';
  const fxRate = currency === 'IDR' ? 1 : Number(fxInput ?? 0);
  assert(fxRate > 0, 'INVALID_FX', 'Kurs ke IDR wajib diisi untuk pembelian mata uang asing. Kurs tidak diisi otomatis.');
  assert(Array.isArray(lines) && lines.length > 0, 'EMPTY_LINES', 'PO harus memiliki minimal satu baris.');

  const supplierPrice = (skuId, partId) => latestSupplierPrice(db, {
    supplierId, skuId, partId, date,
  });
  const priceInCurrency = (record, fallbackIdr) => {
    if (!record) return currency === 'IDR' ? fallbackIdr : fallbackIdr / fxRate;
    const recCurrency = record.currency ?? supplier.currency ?? 'IDR';
    const recRate = recCurrency === 'IDR' ? 1 : (latestFxRate(db, recCurrency, date)?.rate ?? supplier.fxRate ?? fxRate);
    const idr = Number(record.price) * recRate;
    return currency === 'IDR' ? idr : idr / fxRate;
  };

  const built = lines.map((l) => {
    if (l.kind === 'part') {
      const part = byId(db.parts, l.partId);
      assert(part, 'PART_NOT_FOUND', 'Spare part tidak ditemukan.');
      const qty = Math.round(Number(l.qtyPcs));
      assert(qty > 0, 'INVALID_QTY', 'Jumlah harus lebih dari 0.');
      const rawPrice = l.unitPrice ?? priceInCurrency(supplierPrice(null, part.id), part.buyPrice);
      const unitPrice = Math.round(Number(rawPrice) * 100) / 100;
      return {
        id: nextId(db, 'poLine', 'PL', 5), kind: 'part', partId: part.id, skuId: null,
        description: part.name, qtyPcs: qty, qtyMm: null, receivedPcs: 0, receivedMm: 0,
        unitPrice, unitCostIdr: money(unitPrice * fxRate), unit: 'pcs', currency,
      };
    }
    const sku = byId(db.skus, l.skuId);
    assert(sku, 'SKU_NOT_FOUND', 'SKU kain tidak ditemukan.');
    const qtyMm = Math.round(Number(l.qtyMm));
    assert(qtyMm > 0, 'INVALID_LENGTH', 'Jumlah kain harus lebih dari 0 m.');
    const rawPrice = l.unitPrice ?? priceInCurrency(supplierPrice(sku.id, null), sku.buyPrice);
    const unitPrice = Math.round(Number(rawPrice) * 100) / 100;
    return {
      id: nextId(db, 'poLine', 'PL', 5), kind: 'fabric', skuId: sku.id, partId: null,
      description: `${sku.collectionName ?? sku.code} — ${sku.colourName || sku.colourCode} (${sku.code})`,
      qtyMm, qtyPcs: null, receivedMm: 0, receivedPcs: 0,
      unitPrice, unitCostIdr: money(unitPrice * fxRate), unit: 'm', currency,
    };
  });
  const totalForeign = built.reduce((acc, l) => acc + (l.qtyMm ? l.qtyMm / MM_PER_M : l.qtyPcs) * l.unitPrice, 0);
  const fxAsOf = currency === 'IDR' ? date : (fxAsOfInput ?? isoNow());
  const fxSource = currency === 'IDR' ? 'Rupiah' : (fxSourceInput ?? 'Kurs manual PO');
  const po = {
    id: nextId(db, 'po', 'PO', 4),
    supplierId,
    supplierName: supplier.name,
    currency,
    fxRate,
    fxAsOf,
    fxSource,
    date,
    expectedDate: expectedDate || date,
    termsDays,
    status: 'draft',
    lines: built,
    note,
    createdAt: isoNow(),
    createdBy: user?.id ?? 'system',
    approvedBy: null,
    approvedAt: null,
    receipts: [],
    totalForeign: Math.round(totalForeign * 100) / 100,
    total: money(totalForeign * fxRate),
  };
  db.purchaseOrders.unshift(po);
  if (currency !== 'IDR' && recordRate) {
    recordFxRate(db, { currency, rate: fxRate, source: fxSource, asOf: fxAsOf, poId: po.id, user });
  }
  audit(db, user, 'buat_po', 'po', po.id, `${supplier.name} · ${currency}`);
  return po;
}

export function saveSupplier(db, {
  id = null, code, name, contact = '', phone = '', email = '', address = '',
  city = '', province = '', postalCode = '', country = 'ID', origin = 'local', currency = 'IDR', fxRate = 1,
  incoterm = '', port = '', termsDays = 30, leadTimeDays = 7, notes = '', user,
  status, supplierType = null, category = '', npwp = '', nib = '', isPkp = false, buyerPic = '',
  contacts, banks,
}) {
  const existing = id ? byId(db.suppliers, id) : null;
  if (id) assert(existing, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
  const cleanCode = String(code ?? '').trim().toUpperCase();
  const cleanName = cleanText(name);
  assert(cleanCode.length >= 2, 'INVALID_CODE', 'Kode pemasok minimal 2 karakter.');
  assert(cleanName.length >= 2, 'INVALID_NAME', 'Nama pemasok minimal 2 karakter.');
  assert(['local', 'import'].includes(origin), 'INVALID_ORIGIN', 'Asal pemasok tidak dikenal.');
  assert(['IDR', 'CNY', 'USD'].includes(currency), 'INVALID_CURRENCY', 'Mata uang tidak dikenal.');
  const rawStatus = status === undefined ? (existing?.status ?? 'active') : status;
  assert(['active', 'inactive'].includes(rawStatus), 'INVALID_STATUS', 'Status pemasok tidak dikenal.');
  const rawType = supplierType ?? existing?.supplierType ?? supplierTypeFromName(cleanName);
  assert(Object.hasOwn(SUPPLIER_TYPES, rawType), 'INVALID_SUPPLIER_TYPE', 'Tipe badan usaha pemasok tidak dikenal.');
  const rate = currency === 'IDR' ? 1 : Number(fxRate);
  assert(rate > 0, 'INVALID_FX', 'Kurs harus lebih dari 0.');
  assert(!db.suppliers.some((s) => s.id !== id && String(s.code ?? '').toUpperCase() === cleanCode), 'DUPLICATE_CODE', `Kode ${cleanCode} sudah dipakai.`);

  let cleanContacts;
  if (contacts === undefined) {
    cleanContacts = normalizeSupplierContacts(existing?.contacts ?? []);
    if (!cleanContacts.length && (contact || phone || email)) {
      cleanContacts = normalizeSupplierContacts([{ name: contact, role: 'PIC Utama', phone, email, primary: true }]);
    } else if (cleanContacts.length) {
      const primaryIndex = cleanContacts.findIndex((row) => row.primary);
      cleanContacts[primaryIndex] = {
        ...cleanContacts[primaryIndex],
        name: cleanText(contact) || cleanContacts[primaryIndex].name,
        phone: cleanText(phone) || cleanContacts[primaryIndex].phone,
        email: cleanText(email) || cleanContacts[primaryIndex].email,
      };
    }
  } else {
    cleanContacts = normalizeSupplierContacts(contacts);
  }
  const cleanBanks = banks === undefined
    ? normalizeSupplierBanks(existing?.banks ?? [])
    : normalizeSupplierBanks(banks);
  const primaryContact = cleanContacts.find((row) => row.primary) ?? cleanContacts[0] ?? null;
  const cleanPkp = isPkp === true || ['true', '1', 'ya', 'yes'].includes(String(isPkp ?? '').trim().toLowerCase());

  const patch = {
    code: cleanCode, name: cleanName,
    contact: primaryContact?.name ?? '', phone: primaryContact?.phone ?? '', email: primaryContact?.email ?? '',
    address: cleanText(address), city: cleanText(city), province: cleanText(province), postalCode: cleanText(postalCode),
    country: origin === 'import' ? cleanText(country) || 'CN' : 'ID',
    origin, currency, fxRate: rate, incoterm: cleanText(incoterm), port: cleanText(port),
    termsDays: Number(termsDays) || 0,
    leadTimeDays: Number(leadTimeDays) || 0,
    notes: cleanText(notes),
    status: rawStatus,
    supplierType: rawType,
    category: cleanText(category),
    npwp: cleanText(npwp), nib: cleanText(nib), isPkp: cleanPkp,
    buyerPic: cleanText(buyerPic),
    contacts: cleanContacts,
    banks: cleanBanks,
    updatedAt: isoNow(),
    updatedByName: user?.name ?? 'Sistem',
  };
  if (existing) {
    Object.assign(existing, patch);
    audit(db, user, 'ubah_pemasok', 'supplier', id, `${cleanCode} · ${currency}${rawStatus === 'inactive' ? ' · Nonaktif' : ''}`);
    return existing;
  }
  const now = isoNow();
  const supplier = {
    id: nextSupplierId(db),
    ...patch,
    createdAt: now,
    createdBy: user?.id ?? 'system',
    createdByName: user?.name ?? 'Sistem',
    updatedByName: user?.name ?? 'Sistem',
  };
  db.suppliers.push(supplier);
  audit(db, user, 'buat_pemasok', 'supplier', supplier.id, `${cleanCode} · ${currency}`);
  return supplier;
}

export function setSupplierStatus(db, { id, status, user }) {
  const supplier = byId(db.suppliers, id);
  assert(supplier, 'SUPPLIER_NOT_FOUND', 'Pemasok tidak ditemukan.');
  assert(['active', 'inactive'].includes(status), 'INVALID_STATUS', 'Status pemasok tidak dikenal.');
  supplier.status = status;
  supplier.updatedAt = isoNow();
  supplier.updatedByName = user?.name ?? 'Sistem';
  audit(db, user, status === 'inactive' ? 'nonaktifkan_pemasok' : 'aktifkan_pemasok', 'supplier', id, supplier.name);
  return supplier;
}

export function approvePO(db, { id, user }) {
  const po = requirePO(db, id);
  assert(user?.role === 'manager', 'FORBIDDEN', 'Hanya manajer yang dapat menyetujui PO.');
  assert(po.status === 'draft', 'INVALID_STATUS', 'PO sudah diproses.');
  po.status = 'approved';
  po.approvedBy = user.name;
  po.approvedAt = isoNow();
  audit(db, user, 'setujui_po', 'po', po.id, '');
  return po;
}

/* -------------------------------------------------------------------------- */
/* Receiving                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * @param lines [{ poLineId, lots: [{ lot, lengthsMm: [] }], qtyPcs }]
 */
export function receivePO(db, { poId, ref, date = todayJakarta(), warehouseId, lines, user, createBill = true, note = '' }) {
  const po = requirePO(db, poId);
  assert(['approved', 'partial'].includes(po.status), 'INVALID_STATUS', 'PO belum disetujui atau sudah selesai.');
  assert(ref && ref.trim(), 'REF_REQUIRED', 'Nomor dokumen penerimaan wajib diisi.');
  assertWarehouseOpen(db, warehouseId, 'Penerimaan pemasok');
  const duplicate = db.goodsReceipts.find((r) => r.ref.toLowerCase() === ref.trim().toLowerCase());
  assert(!duplicate, 'DUPLICATE_RECEIPT', `Nomor penerimaan ${ref} sudah pernah dipakai (${duplicate?.id ?? ''}).`);

  const receiptLines = [];
  let total = 0;
  let totalForeign = 0;
  const fxRate = po.fxRate ?? 1;
  const landed = landedAddPerUnit(db, po.id);
  const costOf = (line) => {
    const base = line.unitCostIdr ?? money(line.unitPrice * fxRate);
    const add = landed?.totals.get(line.id) ?? 0;
    return { base, add, cost: Math.round(base + add) };
  };

  for (const input of lines) {
    const line = po.lines.find((l) => l.id === input.poLineId);
    assert(line, 'LINE_NOT_FOUND', 'Baris PO tidak ditemukan.');
    if (line.kind === 'fabric') {
      const costs = costOf(line);
      const lengths = (input.lots ?? []).flatMap((lot) => (lot.lengthsMm ?? []).map((len) => ({ lot: lot.lot, len: Math.round(len) })));
      const receivedMm = lengths.reduce((acc, l) => acc + l.len, 0);
      assert(receivedMm > 0, 'EMPTY_RECEIPT', 'Tidak ada panjang roll yang dicatat.');
      assert(receivedMm <= poLineOpen(line), 'OVER_RECEIPT',
        `${line.description}: menerima ${receivedMm / MM_PER_M} m dari sisa ${poLineOpen(line) / MM_PER_M} m.`);
      const byLot = new Map();
      for (const item of lengths) {
        if (!byLot.has(item.lot)) byLot.set(item.lot, []);
        byLot.get(item.lot).push(item.len);
      }
      const rollIds = [];
      for (const [lot, lens] of byLot) {
        const rolls = lens.map((len, idx) => {
          const roll = createRoll(db, {
            skuId: line.skuId,
            lot,
            receivedAt: date,
            receiptRef: ref.trim(),
            originalMm: len,
            currentMm: len,
            warehouseId,
            bin: `${byId(db.warehouses, warehouseId)?.binPrefix ?? 'A'}-${String(db.rolls.length + 1).padStart(2, '0')}`,
            costPerM: costs.cost,
            user,
            notes: `PO ${po.id}${landed ? ` · landed ${landed.shipmentId}` : ''}`,
          });
          recordMovement(db, {
            type: 'receive_po', ref: ref.trim(), warehouseId, skuId: line.skuId, rollId: roll.id,
            qtyMm: len, beforeMm: 0, afterMm: len, unitCost: costs.cost,
            value: Math.round((len / MM_PER_M) * costs.cost), user, note: `Penerimaan ${po.id} lot ${lot}`,
          });
          return roll;
        });
        rollIds.push(...rolls.map((r) => r.id));
      }
      line.receivedMm += receivedMm;
      total += Math.round((receivedMm / MM_PER_M) * costs.cost);
      totalForeign += (receivedMm / MM_PER_M) * line.unitPrice;
      receiptLines.push({
        poLineId: line.id,
        kind: 'fabric',
        skuId: line.skuId,
        description: line.description,
        lot: [...byLot.keys()].join(', '),
        lengthsMm: lengths.map((l) => l.len),
        rollIds,
        qtyMm: receivedMm,
        unitCost: costs.cost,
        unitPriceForeign: line.unitPrice,
        landedPerUnit: Math.round(costs.add),
        currency: po.currency ?? 'IDR',
      });
    } else {
      const costs = costOf(line);
      const qty = Math.round(Number(input.qtyPcs));
      assert(qty > 0, 'EMPTY_RECEIPT', 'Jumlah spare part harus lebih dari 0.');
      assert(qty <= poLineOpen(line), 'OVER_RECEIPT',
        `${line.description}: menerima ${qty} dari sisa ${poLineOpen(line)} pcs.`);
      receiveParts(db, { partId: line.partId, warehouseId, qty, user, ref: ref.trim(), unitCost: costs.cost });
      line.receivedPcs += qty;
      total += qty * costs.cost;
      totalForeign += qty * line.unitPrice;
      receiptLines.push({
        poLineId: line.id, kind: 'part', partId: line.partId, description: line.description,
        qtyPcs: qty, unitCost: costs.cost, unitPriceForeign: line.unitPrice,
        landedPerUnit: Math.round(costs.add), currency: po.currency ?? 'IDR',
      });
    }
  }

  assert(receiptLines.length > 0, 'EMPTY_RECEIPT', 'Tidak ada baris penerimaan valid.');

  const receipt = {
    id: nextId(db, 'goodsReceipt', 'GR', 4),
    ref: ref.trim(),
    kind: 'po',
    poId: po.id,
    supplierId: po.supplierId,
    date,
    warehouseId,
    currency: po.currency ?? 'IDR',
    fxRate,
    amountForeign: Math.round(totalForeign * 100) / 100,
    landedCostIdr: landed?.landedCostIdr ?? 0,
    lines: receiptLines,
    total,
    note,
    supplierInvoiceId: null,
    createdAt: isoNow(),
    createdBy: user?.name ?? 'Sistem',
  };
  db.goodsReceipts.unshift(receipt);
  po.receipts.push(receipt.id);

  const complete = po.lines.every((l) => poLineOpen(l) === 0);
  const any = po.lines.some((l) => (l.kind === 'fabric' ? l.receivedMm : l.receivedPcs) > 0);
  po.status = complete ? 'received' : any ? 'partial' : po.status;

  if (createBill && total > 0) {
    const bill = createSupplierInvoice(db, {
      supplierId: po.supplierId,
      poId: po.id,
      receiptId: receipt.id,
      date,
      dueDate: addDaysLocal(date, po.termsDays ?? 30),
      amount: total,
      currency: po.currency ?? 'IDR',
      fxRate,
      amountForeign: Math.round(totalForeign * 100) / 100,
      note: `Gabungan penerimaan ${receipt.id} (demo)`,
      user,
    });
    receipt.supplierInvoiceId = bill.id;
  }

  audit(db, user, 'terima_po', 'po', po.id, `${receipt.id} · ${total}`);
  return { po, receipt };
}

function addDaysLocal(dateStr, days) {
  return addDays(dateStr, days);
}

/* -------------------------------------------------------------------------- */
/* Supplier invoices & payables                                               */
/* -------------------------------------------------------------------------- */

export function createSupplierInvoice(db, {
  supplierId, poId = null, receiptId = null, date = todayJakarta(), dueDate, amount,
  currency = 'IDR', fxRate = 1, amountForeign = null, note = '', user,
}) {
  const rate = currency === 'IDR' ? 1 : Number(fxRate || 1);
  const idr = money(amount);
  const billDate = date ?? todayJakarta();
  const bill = {
    id: nextId(db, 'supplierInvoice', 'SINV', 4),
    supplierId,
    poId,
    receiptId,
    date: billDate,
    dueDate: dueDate ?? addDaysLocal(billDate, 30),
    currency,
    fxRate: rate,
    amount: idr,
    amountForeign: amountForeign ?? Math.round((idr / rate) * 100) / 100,
    paid: 0,
    paidForeign: 0,
    payments: [],
    note,
    status: 'open',
    createdAt: isoNow(),
  };
  db.supplierInvoices.unshift(bill);
  return bill;
}

export function paySupplierInvoice(db, { id, amount, amountForeign = null, date = todayJakarta(), method = 'transfer', user, note = '' }) {
  const bill = db.supplierInvoices.find((b) => b.id === id);
  assert(bill, 'BILL_NOT_FOUND', 'Tagihan pemasok tidak ditemukan.');
  const value = money(amount);
  const outstanding = bill.amount - bill.paid;
  assert(value > 0, 'INVALID_AMOUNT', 'Nominal pembayaran harus lebih dari 0.');
  assert(value <= outstanding, 'OVERPAYMENT', `Pembayaran melebihi sisa tagihan (${outstanding}).`);
  const rate = bill.fxRate || 1;
  const foreign = amountForeign ?? Math.round((value / rate) * 100) / 100;
  bill.paid += value;
  bill.paidForeign = Math.round(((bill.paidForeign ?? 0) + foreign) * 100) / 100;
  const payment = {
    id: nextId(db, 'supplierPayment', 'SPAY', 4), date, amount: value, amountForeign: foreign,
    currency: bill.currency ?? 'IDR', fxRate: rate, method, note, at: isoNow(), by: user?.name ?? 'Sistem',
  };
  bill.payments.push(payment);
  bill.status = bill.paid >= bill.amount ? 'paid' : 'partial';
  audit(db, user, 'bayar_pemasok', 'supplierInvoice', bill.id, `${value}${bill.currency !== 'IDR' ? ` · ${foreign} ${bill.currency}` : ''}`);
  return payment;
}

export function payablesAging(db, today = todayJakarta(), companyId = null) {
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
  const items = [];
  for (const bill of db.supplierInvoices) {
    const receipt = (db.goodsReceipts ?? []).find((r) => r.id === bill.receiptId);
    const billCompany = bill.companyId ?? (receipt ? byId(db.warehouses, receipt.warehouseId)?.companyId ?? 'co-jkt' : 'co-jkt');
    if (companyId && billCompany !== companyId) continue;
    const outstanding = bill.amount - bill.paid;
    if (outstanding <= 0) continue;
    const due = bill.dueDate ?? bill.date ?? bill.createdAt?.slice(0, 10) ?? today;
    const age = Math.max(0, daysBetween(due, today));
    const bucket = age === 0 ? 'current' : age <= 30 ? 'd1_30' : age <= 60 ? 'd31_60' : age <= 90 ? 'd61_90' : 'over90';
    buckets[bucket] += outstanding;
    items.push({ bill, outstanding, daysLate: age, bucket });
  }
  return { buckets, items, total: items.reduce((a, b) => a + b.outstanding, 0) };
}

/* -------------------------------------------------------------------------- */
/* Supplier returns                                                           */
/* -------------------------------------------------------------------------- */

export function createSupplierReturn(db, { receiptId, rollIds = [], rollLines = [], partLines = [], reason, user, date = todayJakarta() }) {
  const receipt = db.goodsReceipts.find((r) => r.id === receiptId) ?? db.goodsReceipts.find((r) => r.ref === receiptId);
  assert(receipt, 'RECEIPT_NOT_FOUND', 'Dokumen penerimaan tidak ditemukan.');
  assertWarehouseOpen(db, receipt.warehouseId, 'Retur pemasok');
  assert(reason && reason.trim().length >= 3, 'REASON_REQUIRED', 'Alasan retur pemasok wajib diisi.');
  const rollRequests = [
    ...rollIds.map((rollId) => ({ rollId, qtyMm: null })),
    ...rollLines.map((line) => ({
      rollId: line.rollId,
      qtyMm: line.qtyMm === null || line.qtyMm === undefined ? null : Math.round(Number(line.qtyMm)),
    })),
  ];
  assert(rollRequests.length > 0 || partLines.length > 0, 'EMPTY_LINES', 'Pilih barang yang diretur.');

  let credit = 0;
  const lines = [];
  const previouslyReturned = (kind, id) => (db.returns ?? [])
    .filter((r) => r.type === 'supplier' && r.status === 'posted' && r.receiptId === receipt.id)
    .flatMap((r) => r.lines ?? [])
    .filter((l) => l.kind === kind && (kind === 'fabric' ? l.rollId === id : l.partId === id))
    .reduce((acc, l) => acc + (kind === 'fabric' ? Number(l.qtyMm || 0) : Number(l.qtyPcs || 0)), 0);
  for (const request of rollRequests) {
    const roll = requireRoll(db, request.rollId);
    assert(roll.receiptRef === receipt.ref, 'NOT_IN_RECEIPT', `Roll ${roll.id} bukan bagian dari ${receipt.ref}.`);
    assert(roll.warehouseId === receipt.warehouseId, 'WRONG_WAREHOUSE', `Roll ${roll.id} sudah berpindah gudang dari penerimaan.`);
    assert(['available', 'quarantine'].includes(roll.status) && !roll.transit, 'ROLL_NOT_RETURNABLE', `Roll ${roll.id} tidak dapat diretur.`);
    assert((roll.reservedMm || 0) === 0, 'ROLL_RESERVED', `Roll ${roll.id} terpesan.`);
    const qtyMm = request.qtyMm === null ? roll.currentMm : request.qtyMm;
    assert(qtyMm > 0 && qtyMm <= roll.currentMm, 'INVALID_QTY',
      `Qty retur ${roll.id} harus lebih dari 0 dan maksimal ${(roll.currentMm / MM_PER_M).toLocaleString('id-ID')} m.`);
    const beforeMm = roll.currentMm;
    if (qtyMm >= beforeMm) {
      roll.status = 'void';
      roll.currentMm = 0;
    } else {
      roll.currentMm = beforeMm - qtyMm;
    }
    roll.notes = `${roll.notes} · Retur pemasok ${reason}`.trim();
    const value = Math.round((qtyMm / MM_PER_M) * roll.costPerM);
    credit += value;
    recordMovement(db, {
      type: 'supplier_return', ref: `SRET-${receipt.id}`, warehouseId: roll.warehouseId, skuId: roll.skuId,
      rollId: roll.id, qtyMm, beforeMm, afterMm: roll.currentMm, unitCost: roll.costPerM, value, user, note: reason,
    });
    lines.push({ kind: 'fabric', rollId: roll.id, description: roll.id, qtyMm, credit: value });
  }
  for (const pl of partLines) {
    const part = byId(db.parts, pl.partId);
    assert(part, 'PART_NOT_FOUND', 'Spare part tidak ditemukan.');
    const qty = Math.round(Number(pl.qtyPcs));
    assert(qty > 0, 'INVALID_QTY', 'Jumlah retur part harus lebih dari 0.');
    const receiptPartLines = (receipt.lines ?? []).filter((l) => l.kind === 'part' && l.partId === pl.partId);
    assert(receiptPartLines.length > 0, 'NOT_IN_RECEIPT', `Spare part ${part.name} tidak ada pada penerimaan ${receipt.id}.`);
    const receivedQty = receiptPartLines.reduce((acc, l) => acc + Number(l.qtyPcs || 0), 0);
    const returnableQty = receivedQty - previouslyReturned('part', pl.partId);
    assert(qty <= returnableQty, 'EXCESS_RETURN', `Retur ${part.name} melebihi jumlah yang diterima (${returnableQty} pcs).`);
    const row = db.partStock.find((p) => p.partId === pl.partId && p.warehouseId === receipt.warehouseId);
    assert(row && row.qty >= qty, 'INSUFFICIENT_PART', 'Stok spare part tidak cukup untuk retur.');
    const unitCost = Number(receiptPartLines[0].unitCost ?? part.buyPrice ?? 0);
    row.qty -= qty;
    const value = qty * unitCost;
    credit += value;
    lines.push({ kind: 'part', partId: part.id, description: part.name, qtyPcs: qty, unitCost, credit: value });
    recordMovement(db, {
      type: 'supplier_return', ref: `SRET-${receipt.id}`, warehouseId: receipt.warehouseId, partId: part.id,
      qtyPcs: qty, unitCost, value, user, note: reason,
    });
  }

  const ret = {
    id: nextId(db, 'supplierReturn', 'SRET', 4),
    type: 'supplier',
    receiptId: receipt.id,
    supplierId: receipt.supplierId,
    date,
    reason: reason.trim(),
    lines,
    credit,
    status: 'posted',
    createdAt: isoNow(),
    postedBy: user?.name ?? 'Sistem',
  };
  db.returns.unshift(ret);

  // Reduce the linked supplier bill while preserving actual payments; excess
  // credit is tracked as a supplier credit balance instead of erasing cash.
  const bill = receipt.supplierInvoiceId ? db.supplierInvoices.find((b) => b.id === receipt.supplierInvoiceId) : null;
  if (bill) {
    const oldAmount = Number(bill.amount || 0);
    const applied = Math.min(credit, oldAmount);
    const excess = Math.max(0, credit - applied);
    bill.amount = oldAmount - applied;
    const rate = Number(bill.fxRate || 1) || 1;
    if (bill.amountForeign !== undefined && bill.amountForeign !== null) {
      bill.amountForeign = Math.max(0, Math.round((Number(bill.amountForeign) - applied / rate) * 100) / 100);
    }
    if (excess > 0) bill.creditBalance = Math.round((Number(bill.creditBalance || 0) + excess) * 100) / 100;
    bill.status = Number(bill.paid || 0) >= Number(bill.amount || 0) ? 'paid' : Number(bill.paid || 0) > 0 ? 'partial' : 'open';
    ret.billCredit = { applied, excess, paidPreserved: Number(bill.paid || 0) };
  }
  audit(db, user, 'retur_pemasok', 'supplierReturn', ret.id, `${credit}`);
  return ret;
}

export function supplierScoreBand(score) {
  if (score === null || score === undefined) return { key: 'none', label: 'Belum ada data', tone: 'muted' };
  if (score >= 85) return { key: 'excellent', label: 'Sangat baik', tone: 'ok' };
  if (score >= 70) return { key: 'good', label: 'Baik', tone: 'info' };
  if (score >= 50) return { key: 'watch', label: 'Perlu perhatian', tone: 'warn' };
  return { key: 'poor', label: 'Kurang', tone: 'danger' };
}

/**
 * Performance score (0–100) from received POs and supplier returns.
 * No receipts yet → null (not enough data to judge).
 * 60% weight on on-time delivery, up to 30 points penalty for returns.
 */
export function supplierScore({ receiptCount = 0, lateReceipts = 0, returnCount = 0 } = {}) {
  if (!receiptCount) return null;
  const onTimeRate = Math.max(0, Math.min(1, (receiptCount - lateReceipts) / receiptCount));
  const latePenalty = (1 - onTimeRate) * 60;
  const returnPenalty = Math.min(30, returnCount * 10);
  return Math.max(0, Math.round(100 - latePenalty - returnPenalty));
}

export function supplierPerformance(db) {
  return (db.suppliers ?? []).map((s) => {
    const pos = (db.purchaseOrders ?? []).filter((p) => p.supplierId === s.id);
    const receipts = (db.goodsReceipts ?? []).filter((r) => r.supplierId === s.id);
    const lateReceipts = receipts.filter((r) => {
      const po = pos.find((p) => p.id === r.poId);
      return po && r.date > po.expectedDate;
    });
    const supplierReturns = (db.returns ?? []).filter((r) => r.type === 'supplier' && r.supplierId === s.id);
    const score = supplierScore({
      receiptCount: receipts.length,
      lateReceipts: lateReceipts.length,
      returnCount: supplierReturns.length,
    });
    return {
      supplier: s,
      poCount: pos.length,
      receiptCount: receipts.length,
      lateReceipts: lateReceipts.length,
      onTimeReceipts: receipts.length - lateReceipts.length,
      returnCount: supplierReturns.length,
      score,
      band: supplierScoreBand(score),
    };
  });
}
