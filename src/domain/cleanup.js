/**
 * One-time cleanup for the retired Sheer fabric type (schema 25).
 * Removes every Sheer collection/product/variant/roll and cascades dependent
 * demo records so existing local/cloud documents stay referentially valid.
 * It runs only during migration from an older schema, so the type can be
 * re-added manually later without being purged again.
 */

const SHEER = /^sheer$/i;

export function purgeSheerData(db) {
  if (!db || typeof db !== 'object') return { removed: 0 };

  const categoryIds = new Set((db.categories ?? [])
    .filter((c) => SHEER.test(String(c.name ?? '').trim()) || c.id === 'cat-sheer')
    .map((c) => c.id));
  const collectionIds = new Set((db.collections ?? [])
    .filter((c) => categoryIds.has(c.categoryId) || SHEER.test(String(c.clothType ?? '').trim())
      || c.id === 'col-aria' || /^aria$/i.test(String(c.name ?? '').trim()))
    .map((c) => c.id));
  const productIds = new Set((db.products ?? [])
    .filter((p) => collectionIds.has(p.collectionId) || categoryIds.has(p.categoryId)
      || SHEER.test(String(p.clothType ?? '').trim()))
    .map((p) => p.id));
  const skuIds = new Set((db.skus ?? [])
    .filter((s) => collectionIds.has(s.collectionId) || productIds.has(s.productId)
      || SHEER.test(String(s.clothType ?? '').trim())
      || s.id === 'sku-aria-01' || s.id === 'sku-aria-02')
    .map((s) => s.id));
  const skuCodes = (db.skus ?? []).filter((s) => skuIds.has(s.id)).map((s) => String(s.code ?? '').toLowerCase()).filter(Boolean);
  const rollIds = new Set((db.rolls ?? []).filter((r) => skuIds.has(r.skuId)).map((r) => r.id));
  const stockIds = new Set((db.sampleStocks ?? [])
    .filter((s) => collectionIds.has(s.collectionId) || skuIds.has(s.skuId))
    .map((s) => s.id));

  if (!skuIds.size && !collectionIds.size && !categoryIds.size && !productIds.size) {
    return { removed: 0 };
  }

  const sampleIds = new Set((db.samples ?? [])
    .filter((s) => skuIds.has(s.skuId) || rollIds.has(s.rollId)
      || collectionIds.has(s.collectionId) || stockIds.has(s.stockId))
    .map((s) => s.id));
  const bookIds = new Set((db.sampleBooks ?? [])
    .filter((b) => (b.items ?? []).some((i) => stockIds.has(i.stockId) || sampleIds.has(i.sampleId)))
    .map((b) => b.id));
  const invoiceIds = new Set((db.invoices ?? [])
    .filter((inv) => (inv.lines ?? []).some((l) => skuIds.has(l.skuId) || rollIds.has(l.rollId)))
    .map((inv) => inv.id));
  const projectIds = new Set((db.projects ?? [])
    .filter((p) => (p.requirements ?? []).some((r) => skuIds.has(r.skuId)
      || (r.allocations ?? []).some((a) => rollIds.has(a.rollId))))
    .map((p) => p.id));
  for (const inv of db.invoices ?? []) {
    if (inv.projectId && projectIds.has(inv.projectId)) invoiceIds.add(inv.id);
  }
  const poIds = new Set((db.purchaseOrders ?? [])
    .filter((po) => (po.lines ?? []).some((l) => skuIds.has(l.skuId)))
    .map((po) => po.id));
  const receiptIds = new Set((db.goodsReceipts ?? [])
    .filter((r) => poIds.has(r.poId) || (r.lines ?? []).some((l) => rollIds.has(l.rollId)
      || (l.rollIds ?? []).some((id) => rollIds.has(id))))
    .map((r) => r.id));
  const billIds = new Set((db.supplierInvoices ?? [])
    .filter((b) => poIds.has(b.poId) || receiptIds.has(b.receiptId))
    .map((b) => b.id));
  const orderIds = new Set((db.orders ?? [])
    .filter((o) => (o.lines ?? []).some((l) => rollIds.has(l.rollId) || skuIds.has(l.skuId)))
    .map((o) => o.id));
  const transferIds = new Set((db.transfers ?? [])
    .filter((t) => (t.lines ?? []).some((l) => skuIds.has(l.skuId)
      || (l.allocations ?? []).some((a) => rollIds.has(a.rollId))))
    .map((t) => t.id));
  const productionIds = new Set((db.productionOrders ?? [])
    .filter((o) => (o.lines ?? []).some((l) => rollIds.has(l.rollId)))
    .map((o) => o.id));
  const depositSampleIds = new Set((db.deposits ?? [])
    .filter((d) => sampleIds.has(d.sampleId))
    .map((d) => d.id));

  db.categories = (db.categories ?? []).filter((c) => !categoryIds.has(c.id));
  db.collections = (db.collections ?? []).filter((c) => !collectionIds.has(c.id));
  db.products = (db.products ?? []).filter((p) => !productIds.has(p.id));
  db.skus = (db.skus ?? []).filter((s) => !skuIds.has(s.id));
  db.rolls = (db.rolls ?? []).filter((r) => !rollIds.has(r.id));
  db.supplierPrices = (db.supplierPrices ?? []).filter((p) => !skuIds.has(p.skuId));
  db.sellPriceHistory = (db.sellPriceHistory ?? []).filter((p) => !(p.itemType === 'sku' && skuIds.has(p.itemId)));
  db.sampleStocks = (db.sampleStocks ?? []).filter((s) => !stockIds.has(s.id));
  db.sampleBooks = (db.sampleBooks ?? []).filter((b) => !bookIds.has(b.id));
  db.samples = (db.samples ?? []).filter((s) => !sampleIds.has(s.id));
  db.projects = (db.projects ?? []).filter((p) => !projectIds.has(p.id));
  db.invoices = (db.invoices ?? []).filter((inv) => !invoiceIds.has(inv.id));
  db.payments = (db.payments ?? []).filter((p) => !invoiceIds.has(p.invoiceId));
  db.purchaseOrders = (db.purchaseOrders ?? []).filter((po) => !poIds.has(po.id));
  db.goodsReceipts = (db.goodsReceipts ?? []).filter((r) => !receiptIds.has(r.id));
  db.supplierInvoices = (db.supplierInvoices ?? []).filter((b) => !billIds.has(b.id));
  db.orders = (db.orders ?? []).filter((o) => !orderIds.has(o.id));
  db.transfers = (db.transfers ?? []).filter((t) => !transferIds.has(t.id));
  db.shipments = (db.shipments ?? []).filter((s) => !poIds.has(s.poId));
  db.productionOrders = (db.productionOrders ?? []).filter((o) => !productionIds.has(o.id));
  db.productionPieces = (db.productionPieces ?? []).filter((p) => !productionIds.has(p.orderId));
  db.payrollEntries = (db.payrollEntries ?? []).filter((p) => !productionIds.has(p.orderId));
  db.returns = (db.returns ?? []).filter((r) => !invoiceIds.has(r.invoiceId)
    && !receiptIds.has(r.receiptId)
    && !(r.lines ?? []).some((l) => rollIds.has(l.rollId) || skuIds.has(l.skuId)));
  db.deliveries = (db.deliveries ?? []).filter((d) => !invoiceIds.has(d.invoiceId));
  db.sampleRequests = (db.sampleRequests ?? []).filter((r) => !collectionIds.has(r.collectionId) && !stockIds.has(r.stockId));
  db.deposits = (db.deposits ?? []).filter((d) => !depositSampleIds.has(d.id));
  for (const deposit of db.deposits ?? []) {
    if (!Array.isArray(deposit.ledger)) continue;
    let reversed = 0;
    deposit.ledger = deposit.ledger.filter((entry) => {
      const ref = entry.ref || entry.invoiceId || '';
      if (!invoiceIds.has(ref)) return true;
      if (entry.type === 'apply') reversed += Number(entry.amount) || 0;
      return false;
    });
    deposit.applied = Math.max(0, (Number(deposit.applied) || 0) - reversed);
    if (deposit.status === 'cleared' && deposit.applied === 0 && (deposit.refunded || 0) === 0) deposit.status = 'open';
  }
  db.movements = (db.movements ?? []).filter((m) => !rollIds.has(m.rollId) && !skuIds.has(m.skuId));
  db.tasks = (db.tasks ?? []).filter((t) => !rollIds.has(t.rollId) && !projectIds.has(t.projectId)
    && !skuIds.has(t.skuId) && ![...skuCodes, 'aria-01', 'aria-02'].some((code) => `${t.title ?? ''} ${t.notes ?? ''}`.toLowerCase().includes(code)));
  db.opnameSessions = (db.opnameSessions ?? []).map((session) => ({
    ...session,
    lines: (session.lines ?? []).filter((l) => !rollIds.has(l.rollId)),
  })).filter((session) => (session.lines ?? []).length > 0);
  for (const customer of db.customers ?? []) {
    const text = `${customer.nextAction ?? ''} ${customer.notes ?? ''}`.toLowerCase();
    if ([...skuCodes, 'aria-02', 'aria-01'].some((code) => text.includes(code))) {
      customer.nextAction = '';
    }
    if (Array.isArray(customer.activities)) {
      customer.activities = customer.activities.filter((a) => ![...skuCodes, 'aria-01', 'aria-02'].some((code) => String(a.note ?? '').toLowerCase().includes(code)));
    }
  }
  const removedIds = new Set([
    ...categoryIds, ...collectionIds, ...productIds, ...skuIds, ...rollIds, ...stockIds,
    ...sampleIds, ...invoiceIds, ...projectIds, ...poIds, ...receiptIds, ...transferIds, ...productionIds,
  ]);
  db.audit = (db.audit ?? []).filter((a) => !removedIds.has(a.entityId)
    && !/aria|sheer/i.test(String(a.detail ?? '')));

  return {
    removed: removedIds.size,
    skus: skuIds.size,
    rolls: rollIds.size,
    collections: collectionIds.size,
  };
}
