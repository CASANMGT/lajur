/**
 * Inventory: physical rolls, availability, splits, parts, movements.
 *
 * Invariants enforced here:
 *  - quantity never goes negative;
 *  - available = physical - reserved, and cuts may never consume reserved metres;
 *  - a split conserves length (parent + child === before);
 *  - in-transit stock is never counted as stock at a warehouse;
 *  - metres and pieces never share an arithmetic total.
 */

import {
  DomainError, MM_PER_M, assert, audit, byId, isoNow, nextId, todayJakarta,
} from './core.js';

export const ROLL_STATUS = {
  available: { label: 'Tersedia', tone: 'ok' },
  quarantine: { label: 'Karantina', tone: 'warn' },
  sold: { label: 'Terjual', tone: 'muted' },
  consumed: { label: 'Terpakai', tone: 'muted' },
  void: { label: 'Dibatalkan', tone: 'danger' },
};

export const isPhysical = (r) => !r.transit && (r.status === 'available' || r.status === 'quarantine');
export const isSellable = (r) => !r.transit && r.status === 'available';
export const availableMm = (r) => (isSellable(r) ? Math.max(0, r.currentMm - (r.reservedMm || 0)) : 0);
export const physicalMm = (r) => (isPhysical(r) ? r.currentMm : 0);

export function getRoll(db, rollId) {
  return db.rolls.find((r) => r.id === rollId) ?? null;
}

export function requireRoll(db, rollId) {
  const roll = getRoll(db, rollId);
  if (!roll) throw new DomainError('ROLL_NOT_FOUND', `Roll ${rollId} tidak ditemukan.`);
  return roll;
}

/* -------------------------------------------------------------------------- */
/* Warehouse freeze (stock opname)                                            */
/* -------------------------------------------------------------------------- */

export const OPNAME_FREEZE_STATUSES = ['counting', 'review', 'investigation'];

export function activeOpname(db, warehouseId) {
  return db.opnameSessions.find(
    (s) => s.warehouseId === warehouseId && OPNAME_FREEZE_STATUSES.includes(s.status),
  ) ?? null;
}

export function assertWarehouseOpen(db, warehouseId, action = 'transaksi') {
  const session = activeOpname(db, warehouseId);
  if (session) {
    const label = session.status === 'counting' ? 'penghitungan' : session.status === 'review' ? 'review' : 'investigasi';
    throw new DomainError(
      'WAREHOUSE_FROZEN',
      `Gudang dibekukan oleh opname ${session.id} (${label}). ${action} diblokir.`,
      { opnameId: session.id },
    );
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/* Summaries                                                                  */
/* -------------------------------------------------------------------------- */

export function summarizeRolls(rolls) {
  let physical = 0;
  let available = 0;
  let reserved = 0;
  let quarantine = 0;
  let incoming = 0;
  let outgoing = 0;
  let count = 0;

  for (const r of rolls) {
    if (r.transit) {
      if (r.transit.toWarehouseId) incoming += r.currentMm;
      if (r.transit.fromWarehouseId) outgoing += r.currentMm;
      continue;
    }
    if (r.status === 'available') {
      count += 1;
      physical += r.currentMm;
      available += availableMm(r);
      reserved += r.reservedMm || 0;
    } else if (r.status === 'quarantine') {
      count += 1;
      physical += r.currentMm;
      quarantine += r.currentMm;
    }
  }

  return {
    count,
    physicalMm: physical,
    availableMm: available,
    reservedMm: reserved,
    quarantineMm: quarantine,
    incomingMm: incoming,
    outgoingMm: outgoing,
    inTransitMm: incoming,
  };
}

export function stockSummary(db, { warehouseId = null, skuId = null } = {}) {
  const rolls = db.rolls.filter(
    (r) =>
      (!skuId || r.skuId === skuId) &&
      (!warehouseId ||
        r.warehouseId === warehouseId ||
        r.transit?.toWarehouseId === warehouseId ||
        r.transit?.fromWarehouseId === warehouseId),
  );
  return summarizeRolls(rolls);
}

export function warehouseStock(db, warehouseId) {
  return stockSummary(db, { warehouseId });
}

export function skuStockByWarehouse(db, skuId) {
  const map = new Map();
  for (const wh of db.warehouses) {
    const s = stockSummary(db, { warehouseId: wh.id, skuId });
    if (s.physicalMm || s.inTransitMm) map.set(wh.id, s);
  }
  return map;
}

export function rollsAt(db, warehouseId, { skuId = null, includeReserved = true } = {}) {
  return db.rolls
    .filter((r) => r.warehouseId === warehouseId && !r.transit)
    .filter((r) => (skuId ? r.skuId === skuId : true))
    .filter((r) => (includeReserved ? true : availableMm(r) > 0))
    .filter((r) => r.status === 'available' || r.status === 'quarantine')
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Available stock grouped by collection/colour/width, including roll tags.
 * Used by the WhatsApp stock-share message.
 */
export function stockOfferLines(db, { warehouseId = null } = {}) {
  const groups = new Map();
  for (const roll of db.rolls) {
    if (warehouseId && roll.warehouseId !== warehouseId) continue;
    const available = availableMm(roll);
    if (available <= 0) continue;
    const sku = byId(db.skus, roll.skuId);
    if (!sku || sku.dormant) continue;
    const key = sku.id;
    if (!groups.has(key)) {
      groups.set(key, {
        skuId: sku.id,
        code: sku.code,
        collectionName: sku.collectionName,
        clothType: sku.clothType ?? '',
        colourName: sku.colourName || sku.colourCode || '',
        widthCm: sku.widthCm,
        sellPrice: sku.sellPrice,
        availableMm: 0,
        rolls: [],
      });
    }
    const row = groups.get(key);
    row.availableMm += available;
    row.rolls.push({ id: roll.id, barcode: roll.barcode ?? roll.id, bin: roll.bin, warehouseId: roll.warehouseId, availableMm: available });
  }
  return [...groups.values()].sort((a, b) => a.collectionName.localeCompare(b.collectionName));
}

export function rollByBarcode(db, barcode) {
  const code = String(barcode ?? '').trim();
  if (!code) return null;
  return db.rolls.find((r) => r.barcode === code || r.id === code) ?? null;
}

export function sellableRolls(db, skuId, warehouseId) {
  return db.rolls
    .filter((r) => r.skuId === skuId && r.warehouseId === warehouseId && availableMm(r) > 0)
    .sort((a, b) => {
      // Whole untouched rolls first, then by receipt date (FIFO).
      const untouched = Number(a.currentMm !== a.originalMm) - Number(b.currentMm !== b.originalMm);
      if (untouched !== 0) return untouched;
      return String(a.receivedAt).localeCompare(String(b.receivedAt)) || a.id.localeCompare(b.id);
    });
}

/* -------------------------------------------------------------------------- */
/* Part stock                                                                 */
/* -------------------------------------------------------------------------- */

export function partStockRow(db, partId, warehouseId) {
  return db.partStock.find((p) => p.partId === partId && p.warehouseId === warehouseId) ?? null;
}

export function partQty(db, partId, warehouseId) {
  const row = partStockRow(db, partId, warehouseId);
  return row ? row.qty : 0;
}

export function partAvailable(db, partId, warehouseId) {
  const row = partStockRow(db, partId, warehouseId);
  return row ? Math.max(0, row.qty - (row.reserved || 0)) : 0;
}

function ensurePartRow(db, partId, warehouseId) {
  let row = partStockRow(db, partId, warehouseId);
  if (!row) {
    row = { partId, warehouseId, qty: 0, reserved: 0 };
    db.partStock.push(row);
  }
  return row;
}

export function totalParts(db, warehouseId = null) {
  const rows = db.partStock.filter((p) => !warehouseId || p.warehouseId === warehouseId);
  return rows.reduce((acc, p) => acc + p.qty, 0);
}

/** Weight defaults by cloth type when the master has no GSM yet. */
export function defaultWeightGsm(clothType = '', name = '') {
  const text = `${clothType} ${name}`.toLowerCase();
  if (text.includes('sheer')) return 80;
  if (text.includes('dimout')) return 180;
  if (text.includes('blackout')) return 250;
  if (text.includes('rel') || text.includes('track') || text.includes('aksesori')) return 500;
  if (text.includes('motor') || text.includes('otomasi')) return 1200;
  return 200;
}

export function skuWeightGsm(db, skuId) {
  const sku = byId(db.skus, skuId);
  if (!sku) return 200;
  const collection = byId(db.collections, sku.collectionId);
  return Number(sku.weightGsm || collection?.weightGsm || defaultWeightGsm(sku.clothType, collection?.name));
}

/** Estimated kg per metre = width (m) × GSM / 1000. */
export function skuKgPerM(db, skuId) {
  const sku = byId(db.skus, skuId);
  const collection = byId(db.collections, sku?.collectionId);
  const widthCm = Number(sku?.widthCm || collection?.defaultWidthCm || 280);
  return (widthCm / 100) * (skuWeightGsm(db, skuId) / 1000);
}

export function lineEstimatedKg(db, line) {
  if (line.kind === 'fabric') return (Number(line.qtyMm) || 0) / 1000 * skuKgPerM(db, line.skuId ?? byId(db.rolls, line.rollId)?.skuId);
  if (line.kind === 'part') {
    const part = byId(db.parts, line.partId);
    return (Number(line.qtyPcs) || 0) * Number(part?.weightKg ?? 0.4);
  }
  return 0;
}

/** Rolls, unique lots and estimated kg for a set of invoice or delivery lines. */
export function deliveryEstimate(db, lines) {
  let totalKg = 0;
  let rolls = 0;
  let pieces = 0;
  const lots = new Set();
  for (const line of lines ?? []) {
    totalKg += lineEstimatedKg(db, line);
    if (line.kind === 'fabric') {
      rolls += 1;
      if (line.lot) lots.add(String(line.lot));
    } else if (line.kind === 'part') {
      pieces += Number(line.qtyPcs) || 0;
    }
  }
  return {
    totalKg: Math.round(totalKg * 100) / 100,
    rolls,
    pieces,
    lots: lots.size,
  };
}

/* -------------------------------------------------------------------------- */
/* Movements                                                                  */
/* -------------------------------------------------------------------------- */

export const MOVEMENT_TYPE_LABELS = {
  receive: 'Penerimaan',
  receive_po: 'Terima PO',
  adhoc_receive: 'Tambah stok',
  opening: 'Saldo awal',
  sale: 'Penjualan',
  sale_whole: 'Jual roll utuh',
  internal_sale: 'Penjualan internal',
  cut: 'Potong',
  production_cut: 'Potong produksi',
  transfer_out: 'Kirim transfer',
  transfer_in: 'Terima transfer',
  adjust: 'Penyesuaian',
  reserve: 'Reservasi',
  release: 'Lepas reservasi',
  reserve_part: 'Reservasi part',
  release_part: 'Lepas reservasi part',
  return_in: 'Retur masuk',
  supplier_return: 'Retur pemasok',
  issue_part: 'Keluar part',
  consume: 'Terpakai',
  quarantine: 'Karantina',
  sample: 'Sample',
  void: 'Arsip / void',
};

export function movementTypeLabel(type) {
  return MOVEMENT_TYPE_LABELS[type] ?? type;
}

export function recordMovement(db, data) {
  db.sequences = db.sequences ?? {};
  const nextMovement = Math.max(Number(db.sequences.movement) || 0, db.movements.length) + 1;
  db.sequences.movement = nextMovement;
  const mv = {
    id: `MV-${String(nextMovement).padStart(5, '0')}`,
    at: isoNow(),
    date: data.date ?? todayJakarta(),
    type: data.type,
    ref: data.ref ?? '',
    warehouseId: data.warehouseId ?? null,
    warehouseToId: data.warehouseToId ?? null,
    skuId: data.skuId ?? null,
    partId: data.partId ?? null,
    rollId: data.rollId ?? null,
    parentRollId: data.parentRollId ?? null,
    qtyMm: data.qtyMm ?? null,
    qtyPcs: data.qtyPcs ?? null,
    beforeMm: data.beforeMm ?? null,
    afterMm: data.afterMm ?? null,
    beforePcs: data.beforePcs ?? null,
    afterPcs: data.afterPcs ?? null,
    unitCost: data.unitCost ?? null,
    value: data.value ?? null,
    userId: data.user?.id ?? 'system',
    userName: data.user?.name ?? 'Sistem',
    role: data.user?.role ?? 'system',
    note: data.note ?? '',
  };
  db.movements.unshift(mv);
  return mv;
}

export function rollTrail(db, rollId) {
  const roll = getRoll(db, rollId);
  const lineage = [];
  if (roll?.parentRollId) lineage.push(roll.parentRollId);
  if (roll?.rootRollId && roll.rootRollId !== roll.id) lineage.push(roll.rootRollId);
  const related = new Set([rollId, ...lineage].filter(Boolean));
  db.movements.forEach((m) => {
    if (m.rollId === rollId || m.parentRollId === rollId || (m.rollId && related.has(m.rollId))) {
      related.add(m.rollId);
    }
  });
  return db.movements
    .filter((m) => m.rollId === rollId || m.parentRollId === rollId || related.has(m.parentRollId))
    .slice(0, 60);
}

export function rollChildren(db, rollId) {
  return db.rolls.filter((r) => r.parentRollId === rollId || (r.rootRollId === rollId && r.id !== rollId));
}

/** Ancestors from the root down to the direct parent (cycle-safe). */
export function rollAncestors(db, rollId) {
  const chain = [];
  const seen = new Set([rollId]);
  let current = getRoll(db, rollId);
  while (current?.parentRollId && !seen.has(current.parentRollId)) {
    const parent = getRoll(db, current.parentRollId);
    if (!parent) break;
    chain.push(parent);
    seen.add(parent.id);
    current = parent;
  }
  return chain.reverse();
}

export function rollDescendants(db, rollId) {
  const out = [];
  const queue = [rollId];
  const seen = new Set([rollId]);
  while (queue.length) {
    const id = queue.shift();
    for (const child of db.rolls.filter((r) => r.parentRollId === id)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push(child);
      queue.push(child.id);
    }
  }
  return out;
}

function hierarchyNode(roll, childrenMap, seen) {
  const children = [];
  for (const child of childrenMap.get(roll.id) ?? []) {
    if (seen.has(child.id)) continue;
    seen.add(child.id);
    children.push(hierarchyNode(child, childrenMap, seen));
  }
  const physicalMm = roll.currentMm || 0;
  const reservedMm = roll.reservedMm || 0;
  const avail = availableMm(roll);
  const closed = ['sold', 'consumed', 'void'].includes(roll.status);
  return {
    roll,
    children,
    physicalMm,
    reservedMm,
    availableMm: avail,
    subtreePhysicalMm: physicalMm + children.reduce((a, c) => a + c.subtreePhysicalMm, 0),
    subtreeAvailableMm: avail + children.reduce((a, c) => a + c.subtreeAvailableMm, 0),
    // Count rolls that are still in stock (not sold/consumed/void), so a fully
    // reserved or quarantined roll stays in the available section, not "sold".
    subtreeActive: (closed ? 0 : 1) + children.reduce((a, c) => a + c.subtreeActive, 0),
  };
}

/**
 * Parent/child hierarchy grouped per collection → colour/SKU → root roll →
 * children. Only rolls in `rolls` (already filtered by the caller) are used, so
 * a search/status filter cannot hide a parent while showing an orphan child.
 */
export function rollHierarchy(db, { warehouseId = null, rolls = null } = {}) {
  const list = (rolls ?? db.rolls).filter((r) => !warehouseId || r.warehouseId === warehouseId);
  const collections = new Map();

  for (const roll of list) {
    const sku = byId(db.skus, roll.skuId);
    const collectionId = sku?.collectionId ?? '__none';
    if (!collections.has(collectionId)) {
      collections.set(collectionId, {
        id: collectionId,
        name: byId(db.collections, collectionId)?.name ?? 'Tanpa koleksi',
        categoryId: byId(db.collections, collectionId)?.categoryId ?? null,
        skus: new Map(),
      });
    }
    const group = collections.get(collectionId);
    if (!group.skus.has(roll.skuId)) group.skus.set(roll.skuId, { sku, rolls: [] });
    group.skus.get(roll.skuId).rolls.push(roll);
  }

  const result = [];
  for (const group of collections.values()) {
    const skus = [];
    for (const { sku, rolls } of group.skus.values()) {
      const ids = new Set(rolls.map((r) => r.id));
      const childrenMap = new Map();
      for (const roll of rolls) {
        if (!roll.parentRollId || !ids.has(roll.parentRollId)) continue;
        if (!childrenMap.has(roll.parentRollId)) childrenMap.set(roll.parentRollId, []);
        childrenMap.get(roll.parentRollId).push(roll);
      }
      const roots = rolls
        .filter((r) => !r.parentRollId || !ids.has(r.parentRollId))
        .sort((a, b) => a.id.localeCompare(b.id));
      const seen = new Set(roots.map((r) => r.id));
      const nodes = roots.map((r) => hierarchyNode(r, childrenMap, seen));
      // Available rolls come first, sorted by the most available length. Rolls
      // that are sold/consumed move to a separate group, including sold child
      // pieces that hang under a still-active parent roll.
      nodes.sort((a, b) => b.subtreeAvailableMm - a.subtreeAvailableMm || a.roll.id.localeCompare(b.roll.id));
      const soldNodes = [];
      const pruneClosed = (node) => ({
        ...node,
        children: node.children.flatMap((child) => {
          if (child.subtreeActive === 0) {
            soldNodes.push(child);
            return [];
          }
          return [pruneClosed(child)];
        }),
      });
      const availableNodes = nodes.flatMap((node) => {
        if (node.subtreeActive === 0) {
          soldNodes.push(node);
          return [];
        }
        return [pruneClosed(node)];
      });
      soldNodes.sort((a, b) => b.subtreePhysicalMm - a.subtreePhysicalMm || a.roll.id.localeCompare(b.roll.id));
      const physicalMm = nodes.reduce((a, n) => a + n.subtreePhysicalMm, 0);
      const availableMmTotal = nodes.reduce((a, n) => a + n.subtreeAvailableMm, 0);
      const reservedMm = rolls.reduce((a, r) => a + (r.reservedMm || 0), 0);
      skus.push({
        sku,
        nodes,
        availableNodes,
        soldNodes,
        rollCount: rolls.length,
        rootCount: roots.length,
        childCount: rolls.length - roots.length,
        physicalMm,
        availableMm: availableMmTotal,
        reservedMm,
      });
    }
    // Colour/SKU groups are ordered by the most available stock first.
    skus.sort((a, b) => b.availableMm - a.availableMm || String(a.sku?.code ?? '').localeCompare(String(b.sku?.code ?? '')));
    result.push({
      id: group.id,
      name: group.name,
      categoryId: group.categoryId,
      skus,
      rollCount: skus.reduce((a, s) => a + s.rollCount, 0),
      physicalMm: skus.reduce((a, s) => a + s.physicalMm, 0),
      availableMm: skus.reduce((a, s) => a + s.availableMm, 0),
      reservedMm: skus.reduce((a, s) => a + s.reservedMm, 0),
    });
  }
  // Collections/motifs are ordered by the most available stock first.
  result.sort((a, b) => b.availableMm - a.availableMm || a.name.localeCompare(b.name));
  return result;
}

/* -------------------------------------------------------------------------- */
/* Creation and splits                                                        */
/* -------------------------------------------------------------------------- */

export function createRoll(db, input) {
  const sku = byId(db.skus, input.skuId);
  assert(sku, 'SKU_NOT_FOUND', `SKU ${input.skuId} tidak ditemukan.`);
  assert(input.currentMm > 0, 'INVALID_LENGTH', 'Panjang roll harus lebih dari 0 m.');
  const id = input.id ?? nextId(db, 'roll', 'RL');
  const roll = {
    id,
    barcode: input.barcode ?? id,
    skuId: input.skuId,
    lot: input.lot || 'TANPA-LOT',
    receivedAt: input.receivedAt ?? todayJakarta(),
    receiptRef: input.receiptRef ?? '',
    originalMm: input.originalMm ?? input.currentMm,
    currentMm: input.currentMm,
    reservedMm: 0,
    warehouseId: input.warehouseId ?? null,
    bin: input.bin ?? '',
    status: input.status ?? 'available',
    condition: input.condition ?? 'good',
    costPerM: input.costPerM ?? sku.buyPrice ?? 0,
    transit: input.transit ?? null,
    parentRollId: input.parentRollId ?? null,
    rootRollId: input.rootRollId ?? input.parentRollId ?? id,
    reservations: [],
    notes: input.notes ?? '',
    createdBy: input.user?.id ?? 'system',
    createdAt: isoNow(),
  };
  db.rolls.push(roll);
  return roll;
}

/**
 * Cut `qtyMm` from a roll. The cut piece becomes its own identified roll
 * (`parentRollId` points at the source), so every metre stays traceable.
 */
export function splitRoll(db, { rollId, qtyMm, user, ref = '', reason = '', pieceStatus = 'available', warehouseId, transit = null, note = '' }) {
  const roll = requireRoll(db, rollId);
  const qty = Math.round(Number(qtyMm));
  assert(Number.isFinite(qty) && qty > 0, 'INVALID_LENGTH', 'Panjang potong harus lebih dari 0 m.');
  if (!roll.transit && roll.warehouseId) assertWarehouseOpen(db, roll.warehouseId, 'Pemotongan roll');
  const quarantinedCut = roll.status === 'quarantine' && pieceStatus === 'quarantine';
  assert(isSellable(roll) || quarantinedCut, 'ROLL_NOT_AVAILABLE', `Roll ${roll.id} tidak dapat dipotong (${ROLL_STATUS[roll.status]?.label ?? roll.status}).`);
  assert(roll.currentMm >= qty, 'CUT_EXCEEDS_ROLL', `Potongan ${qty / MM_PER_M} m melebihi panjang roll ${roll.currentMm / MM_PER_M} m.`);
  if (quarantinedCut) {
    assert((roll.reservedMm || 0) === 0, 'CUT_RESERVED', `Roll karantina ${roll.id} masih memiliki reservasi aktif.`);
  } else {
    assert(availableMm(roll) >= qty, 'CUT_RESERVED', `Potongan melebihi stok tersedia. ${(roll.reservedMm || 0) / MM_PER_M} m pada roll ini terpesan.`);
  }

  const before = roll.currentMm;
  roll.currentMm = before - qty;

  const piece = createRoll(db, {
    skuId: roll.skuId,
    lot: roll.lot,
    receivedAt: roll.receivedAt,
    receiptRef: roll.receiptRef,
    originalMm: qty,
    currentMm: qty,
    warehouseId: warehouseId ?? roll.warehouseId,
    bin: roll.bin,
    status: pieceStatus,
    condition: roll.condition,
    costPerM: roll.costPerM,
    transit,
    parentRollId: roll.id,
    rootRollId: roll.rootRollId || roll.id,
    notes: note,
    user,
  });

  recordMovement(db, {
    type: 'cut',
    ref,
    warehouseId: roll.warehouseId,
    skuId: roll.skuId,
    rollId: roll.id,
    parentRollId: piece.id,
    qtyMm: qty,
    beforeMm: before,
    afterMm: roll.currentMm,
    unitCost: roll.costPerM,
    value: Math.round((qty / MM_PER_M) * roll.costPerM),
    user,
    note: reason || `Potong ${qty / MM_PER_M} m → ${piece.id}`,
  });

  audit(db, user, 'potong_roll', 'roll', roll.id, `${qty / MM_PER_M} m → ${piece.id}; sisa ${roll.currentMm / MM_PER_M} m`);
  return { roll, piece };
}

/** Sell an untouched (or complete remaining) roll without splitting it. */
export function sellWholeRoll(db, { rollId, user, ref, invoiceId, note = '' }) {
  const roll = requireRoll(db, rollId);
  assert(!roll.transit, 'ROLL_IN_TRANSIT', 'Roll dalam perjalanan tidak dapat dijual.');
  if (roll.warehouseId) assertWarehouseOpen(db, roll.warehouseId, 'Penjualan');
  assert(isSellable(roll), 'ROLL_NOT_AVAILABLE', `Roll ${roll.id} tidak tersedia untuk dijual.`);
  assert((roll.reservedMm || 0) === 0, 'ROLL_RESERVED', `Roll ${roll.id} memiliki ${roll.reservedMm / MM_PER_M} m terpesan dan tidak bisa dijual utuh.`);
  assert(roll.currentMm > 0, 'ROLL_EMPTY', 'Roll sudah habis.');

  const before = roll.currentMm;
  roll.status = 'sold';
  roll.soldAt = isoNow();
  roll.soldRef = ref;

  recordMovement(db, {
    type: 'sale_whole',
    ref,
    warehouseId: roll.warehouseId,
    skuId: roll.skuId,
    rollId: roll.id,
    qtyMm: before,
    beforeMm: before,
    afterMm: 0,
    unitCost: roll.costPerM,
    value: Math.round((before / MM_PER_M) * roll.costPerM),
    user,
    note: note || `Roll utuh terjual (${invoiceId ?? ref})`,
  });
  audit(db, user, 'jual_roll_utuh', 'roll', roll.id, `${before / MM_PER_M} m (${invoiceId ?? ref})`);
  return roll;
}

export function markRollConsumed(db, { rollId, user, ref, note = '' }) {
  const roll = requireRoll(db, rollId);
  assert(!roll.transit, 'ROLL_IN_TRANSIT', 'Roll dalam perjalanan tidak dapat ditandai terpakai.');
  assert(['available', 'quarantine'].includes(roll.status), 'INVALID_STATUS', `Roll ${roll.id} berstatus ${roll.status} dan tidak dapat ditandai terpakai.`);
  assert((roll.reservedMm || 0) === 0, 'ROLL_RESERVED', `Roll ${roll.id} masih terpesan.`);
  const before = roll.currentMm;
  roll.status = 'consumed';
  roll.currentMm = 0;
  recordMovement(db, {
    type: 'consume',
    ref,
    warehouseId: roll.warehouseId,
    skuId: roll.skuId,
    rollId: roll.id,
    qtyMm: before,
    beforeMm: before,
    afterMm: 0,
    unitCost: roll.costPerM,
    user,
    note,
  });
  audit(db, user, 'tandai_terpakai', 'roll', roll.id, `${before / MM_PER_M} m`);
  return roll;
}

export function quarantineRoll(db, { rollId, user, reason, ref }) {
  const roll = requireRoll(db, rollId);
  assert(!roll.transit, 'ROLL_IN_TRANSIT', 'Roll dalam perjalanan tidak dapat dikarantina.');
  assert(['available', 'quarantine'].includes(roll.status), 'INVALID_STATUS',
    `Roll ${roll.id} berstatus ${roll.status} dan tidak dapat dikarantina.`);
  if (roll.warehouseId) assertWarehouseOpen(db, roll.warehouseId, 'Karantina');
  const before = roll.status;
  // Quarantine must not strand reservations: release active refs first.
  const refs = [...new Set((roll.reservations ?? []).filter((r) => r.qtyMm > 0).map((r) => r.ref).filter(Boolean))];
  for (const activeRef of refs) releaseReservation(db, { rollId: roll.id, ref: activeRef, user, note: `Karantina ${roll.id}` });
  roll.reservedMm = 0;
  roll.reservations = [];
  roll.status = 'quarantine';
  roll.condition = 'damaged';
  recordMovement(db, {
    type: 'quarantine', ref, warehouseId: roll.warehouseId, skuId: roll.skuId, rollId: roll.id,
    qtyMm: roll.currentMm, unitCost: roll.costPerM, user, note: reason,
  });
  audit(db, user, 'karantina', 'roll', roll.id, `${before} → quarantine: ${reason}`);
  return roll;
}

/* -------------------------------------------------------------------------- */
/* Receiving fabric                                                           */
/* -------------------------------------------------------------------------- */

export function receiveFabricRolls(db, { skuId, warehouseId, lot, receivedAt, receiptRef, lengthsMm, costPerM, binPrefix = '', user, condition = 'good' }) {
  assertWarehouseOpen(db, warehouseId, 'Penerimaan barang');
  const sku = byId(db.skus, skuId);
  assert(sku, 'SKU_NOT_FOUND', 'SKU kain tidak ditemukan.');
  assert(Array.isArray(lengthsMm) && lengthsMm.length > 0, 'EMPTY_RECEIPT', 'Minimal satu roll harus dicatat.');
  const created = [];
  lengthsMm.forEach((len, idx) => {
    assert(Number.isFinite(len) && len > 0, 'INVALID_LENGTH', `Panjang roll ke-${idx + 1} tidak valid.`);
    const roll = createRoll(db, {
      skuId,
      lot,
      receivedAt,
      receiptRef,
      originalMm: len,
      currentMm: len,
      warehouseId,
      bin: `${binPrefix || whBinPrefix(db, warehouseId)}-${String(idx + 1).padStart(2, '0')}`,
      status: 'available',
      condition,
      costPerM: costPerM ?? sku.buyPrice,
      user,
    });
    recordMovement(db, {
      type: 'receive',
      ref: receiptRef,
      warehouseId,
      skuId,
      rollId: roll.id,
      qtyMm: len,
      beforeMm: 0,
      afterMm: len,
      unitCost: roll.costPerM,
      value: Math.round((len / MM_PER_M) * roll.costPerM),
      user,
      note: `Penerimaan lot ${lot}`,
    });
    created.push(roll);
  });
  audit(db, user, 'terima_roll', 'roll', created.map((r) => r.id).join(','), `${created.length} roll / ${lengthsMm.reduce((a, b) => a + b, 0) / MM_PER_M} m`);
  return created;
}

export function receiveParts(db, { partId, warehouseId, qty, user, ref = '', unitCost = null }) {  assertWarehouseOpen(db, warehouseId, 'Penerimaan barang');
  const part = byId(db.parts, partId);
  assert(part, 'PART_NOT_FOUND', 'Spare part tidak ditemukan.');
  const n = Math.round(Number(qty));
  assert(Number.isFinite(n) && n > 0, 'INVALID_QTY', 'Jumlah barang harus bilangan bulat lebih dari 0.');
  const row = ensurePartRow(db, partId, warehouseId);
  const before = row.qty;
  row.qty += n;
  recordMovement(db, {
    type: 'receive',
    ref,
    warehouseId,
    partId,
    qtyPcs: n,
    beforePcs: before,
    afterPcs: row.qty,
    unitCost: unitCost ?? part.buyPrice,
    value: n * (unitCost ?? part.buyPrice),
    user,
    note: 'Penerimaan spare part',
  });
  return row;
}

export function issueParts(db, { partId, warehouseId, qty, user, ref = '', note = '' }) {
  assertWarehouseOpen(db, warehouseId, 'Pengeluaran barang');
  const row = partStockRow(db, partId, warehouseId);
  const n = Math.round(Number(qty));
  assert(Number.isInteger(n) && n > 0, 'INVALID_QTY', 'Jumlah spare part harus bilangan bulat.');
  assert(row, 'NO_STOCK', 'Stok spare part tidak ada di gudang ini.');
  assert(row.qty - (row.reserved || 0) >= n, 'INSUFFICIENT_PART', `Stok tersedia hanya ${row.qty - (row.reserved || 0)} pcs.`);
  const before = row.qty;
  row.qty -= n;
  recordMovement(db, {
    type: 'issue_part',
    ref,
    warehouseId,
    partId,
    qtyPcs: n,
    beforePcs: before,
    afterPcs: row.qty,
    unitCost: byId(db.parts, partId)?.buyPrice ?? 0,
    user,
    note,
  });
  return row;
}

/**
 * Direct stock intake without a PO (opening balance, correction, consignment).
 * It still creates a receipt document with a unique reference, individual roll
 * IDs, lot, cost and movements, so no stock appears without a trace.
 */
export function receiveAdhocStock(db, {
  warehouseId, ref, date = todayJakarta(), kind = 'fabric', skuId, partId,
  lot, lengthsMm = [], qtyPcs = 0, unitCost = 0, reason, user,
}) {
  const wh = byId(db.warehouses, warehouseId);
  assert(wh, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan.');
  assert(wh.active !== false, 'WAREHOUSE_INACTIVE', 'Gudang nonaktif tidak dapat menerima stok.');
  assertWarehouseOpen(db, warehouseId, 'Penerimaan stok');

  const cleanRef = String(ref ?? '').trim();
  assert(cleanRef.length >= 3, 'REF_REQUIRED', 'Nomor dokumen wajib diisi (minimal 3 karakter).');
  const duplicate = db.goodsReceipts.find((r) => r.ref.toLowerCase() === cleanRef.toLowerCase());
  assert(!duplicate, 'DUPLICATE_RECEIPT', `Nomor ${cleanRef} sudah dipakai (${duplicate?.id ?? ''}).`);
  assert(reason && reason.trim().length >= 3, 'REASON_REQUIRED', 'Alasan penerimaan wajib diisi.');

  const lines = [];
  let rolls = [];
  let total = 0;

  if (kind === 'fabric') {
    const sku = byId(db.skus, skuId);
    assert(sku, 'SKU_NOT_FOUND', 'SKU kain tidak ditemukan.');
    assert(sku.active !== false && !sku.dormant, 'DORMANT_PRODUCT', 'SKU nonaktif tidak dapat menerima stok baru.');
    const lengths = (lengthsMm ?? []).map((x) => Math.round(Number(x))).filter((x) => x > 0);
    assert(lengths.length > 0, 'EMPTY_RECEIPT', 'Minimal satu panjang roll harus diisi.');
    const cost = Math.max(0, Math.round(Number(unitCost) || 0)) || sku.buyPrice;
    const lotCode = String(lot ?? '').trim() || `ADH-${date.replaceAll('-', '')}`;

    rolls = lengths.map((len, idx) => {
      const roll = createRoll(db, {
        skuId: sku.id,
        lot: lotCode,
        receivedAt: date,
        receiptRef: cleanRef,
        originalMm: len,
        currentMm: len,
        warehouseId,
        bin: `${wh.binPrefix}-AD${String(idx + 1).padStart(2, '0')}`,
        costPerM: cost,
        user,
        notes: reason.trim(),
      });
      recordMovement(db, {
        type: 'adhoc_receive',
        ref: cleanRef,
        date,
        warehouseId,
        skuId: sku.id,
        rollId: roll.id,
        qtyMm: len,
        beforeMm: 0,
        afterMm: len,
        unitCost: cost,
        value: Math.round((len / MM_PER_M) * cost),
        user,
        note: reason.trim(),
      });
      return roll;
    });
    const qtyMm = lengths.reduce((a, b) => a + b, 0);
    total = Math.round((qtyMm / MM_PER_M) * cost);
    lines.push({
      kind: 'fabric',
      skuId: sku.id,
      description: `${sku.collectionName} — ${sku.colourName || sku.colourCode} (${sku.code})`,
      lot: lotCode,
      lengthsMm: lengths,
      rollIds: rolls.map((r) => r.id),
      qtyMm,
      unitCost: cost,
    });
  } else if (kind === 'part') {
    const part = byId(db.parts, partId);
    assert(part, 'PART_NOT_FOUND', 'Spare part tidak ditemukan.');
    const qty = Math.round(Number(qtyPcs));
    assert(Number.isInteger(qty) && qty > 0, 'INVALID_QTY', 'Jumlah part harus bilangan bulat lebih dari 0.');
    const cost = Math.max(0, Math.round(Number(unitCost) || 0)) || part.buyPrice;
    receiveParts(db, { partId: part.id, warehouseId, qty, user, ref: cleanRef, unitCost: cost });
    total = qty * cost;
    lines.push({
      kind: 'part',
      partId: part.id,
      description: part.name,
      qtyPcs: qty,
      unitCost: cost,
    });
  } else {
    throw new DomainError('INVALID_KIND', 'Jenis penerimaan tidak dikenal.');
  }

  const receipt = {
    id: nextId(db, 'goodsReceipt', 'GR', 4),
    ref: cleanRef,
    kind: 'adhoc',
    poId: null,
    supplierId: null,
    date,
    warehouseId,
    lines,
    total,
    note: reason.trim(),
    supplierInvoiceId: null,
    createdAt: isoNow(),
    createdBy: user?.name ?? 'Sistem',
  };
  db.goodsReceipts.unshift(receipt);
  audit(db, user, 'terima_stok_langsung', 'goodsReceipt', receipt.id, `${cleanRef} · ${lines.length} baris · ${total}`);
  return { receipt, rolls };
}

export function whBinPrefix(db, warehouseId) {
  const wh = byId(db.warehouses, warehouseId);
  return wh?.binPrefix ?? 'A';
}

/* -------------------------------------------------------------------------- */
/* Reservations                                                               */
/* -------------------------------------------------------------------------- */

export function reserveRoll(db, { rollId, qtyMm, ref, user, note = '' }) {  const roll = requireRoll(db, rollId);
  const qty = Math.round(qtyMm);
  assert(qty > 0, 'INVALID_LENGTH', 'Jumlah reservasi harus lebih dari 0 m.');
  assert(availableMm(roll) >= qty, 'INSUFFICIENT_AVAILABLE', `Tersedia hanya ${availableMm(roll) / MM_PER_M} m pada ${roll.id}.`);
  roll.reservedMm = (roll.reservedMm || 0) + qty;
  roll.reservations = roll.reservations || [];
  roll.reservations.push({ ref, qtyMm: qty, at: isoNow(), by: user?.id ?? 'system', note });
  recordMovement(db, {
    type: 'reserve', ref, warehouseId: roll.warehouseId, skuId: roll.skuId, rollId: roll.id,
    qtyMm: qty, unitCost: roll.costPerM, user, note: note || `Reservasi ${qty / MM_PER_M} m`,
  });
  return roll;
}

export function partReservedFor(row, ref) {
  if (!row || !ref) return 0;
  return (row.reservations ?? []).filter((r) => r.ref === ref).reduce((acc, r) => acc + r.qty, 0);
}

export function reservePart(db, { partId, warehouseId, qty, ref, user, note = '' }) {
  const row = partStockRow(db, partId, warehouseId);
  const n = Math.round(Number(qty));
  assert(n > 0, 'INVALID_QTY', 'Jumlah reservasi part harus lebih dari 0.');
  assert(row, 'NO_STOCK', 'Stok part tidak ada di gudang ini.');
  assert(row.qty - (row.reserved || 0) >= n, 'INSUFFICIENT_PART', `Tersedia ${row.qty - (row.reserved || 0)} pcs.`);
  row.reserved = (row.reserved || 0) + n;
  row.reservations = row.reservations ?? [];
  row.reservations.push({ ref, qty: n, at: isoNow(), by: user?.id ?? 'system', note });
  recordMovement(db, {
    type: 'reserve_part', ref, warehouseId, partId, qtyPcs: n, unitCost: byId(db.parts, partId)?.buyPrice ?? 0,
    user, note: note || `Reservasi ${n} pcs`,
  });
  return row;
}

export function consumePartReservation(row, ref, qty) {
  if (!row || !ref) return 0;
  let remaining = Math.round(Number(qty));
  let consumed = 0;
  for (const res of row.reservations ?? []) {
    if (res.ref !== ref || remaining <= 0) continue;
    const take = Math.min(res.qty, remaining);
    res.qty -= take;
    remaining -= take;
    consumed += take;
  }
  row.reservations = (row.reservations ?? []).filter((r) => r.qty > 0);
  row.reserved = Math.max(0, (row.reserved || 0) - consumed);
  return consumed;
}

export function releasePartReservation(db, { partId, warehouseId, ref, user, note = '' }) {
  const row = partStockRow(db, partId, warehouseId);
  const qty = partReservedFor(row, ref);
  if (!row || !qty) return row;
  row.reserved = Math.max(0, (row.reserved || 0) - qty);
  row.reservations = (row.reservations ?? []).filter((r) => r.ref !== ref);
  recordMovement(db, {
    type: 'release_part', ref, warehouseId, partId, qtyPcs: qty, user,
    note: note || `Reservasi part dilepas ${qty} pcs`,
  });
  return row;
}

export function releaseReservation(db, { rollId, ref, user, note = '' }) {
  const roll = requireRoll(db, rollId);
  const active = (roll.reservations || []).filter((r) => r.ref === ref);
  const qty = active.reduce((acc, r) => acc + r.qtyMm, 0);
  if (!qty) return roll;
  roll.reservedMm = Math.max(0, (roll.reservedMm || 0) - qty);
  roll.reservations = (roll.reservations || []).filter((r) => r.ref !== ref);
  recordMovement(db, {
    type: 'release', ref, warehouseId: roll.warehouseId, skuId: roll.skuId, rollId: roll.id,
    qtyMm: qty, user, note: note || `Reservasi dilepas ${qty / MM_PER_M} m`,
  });
  return roll;
}

export function releaseAllReservations(db, ref, user, note = '') {
  const rolls = db.rolls.filter((r) => (r.reservations || []).some((x) => x.ref === ref));
  for (const roll of rolls) releaseReservation(db, { rollId: roll.id, ref, user, note });
  return rolls.length;
}

/** Consume a reservation when the reserved metres are actually issued. */
export function consumeReservation(roll, ref, qtyMm) {
  const active = (roll.reservations || []).filter((r) => r.ref === ref);
  let remaining = qtyMm;
  let consumed = 0;
  for (const res of active) {
    if (remaining <= 0) break;
    const take = Math.min(res.qtyMm, remaining);
    res.qtyMm -= take;
    remaining -= take;
    consumed += take;
  }
  roll.reservations = (roll.reservations || []).filter((r) => r.qtyMm > 0);
  roll.reservedMm = Math.max(0, (roll.reservedMm || 0) - consumed);
  return consumed;
}

export function binPrefixFor(db, warehouseId) {
  return whBinPrefix(db, warehouseId);
}
