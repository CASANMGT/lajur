/** Static import check: every module must parse and resolve in Node. */
const modules = [
  '../api/cloud.js',
  '../src/domain/core.js', '../src/domain/inventory.js', '../src/domain/transfers.js',
  '../src/domain/sales.js', '../src/domain/purchasing.js', '../src/domain/projects.js', '../src/domain/notifications.js', '../src/domain/variant-import.js',
  '../src/domain/crm.js', '../src/domain/opname.js', '../src/domain/reports.js',
  '../src/domain/seed.js', '../src/domain/master.js', '../src/domain/cleanup.js', '../src/domain/pricing.js', '../src/domain/features.js', '../src/version.js',
  '../src/domain/tasks.js', '../src/domain/shipments.js', '../src/domain/attachments.js', '../src/domain/deliveries.js',
  '../src/domain/stock-sync.js', '../src/domain/stock-plan.js', '../src/domain/customer-plan.js', '../src/domain/supplier-plan.js', '../src/domain/internal-po.js', '../src/ui/excel.js',
  '../src/data/store.js', '../src/data/migrate.js', '../src/data/idb.js', '../src/data/privacy.js', '../src/data/crypto.js', '../src/data/backup.js', '../src/data/auth.js',
  '../src/data/cloud.js', '../src/data/cloud-sync.js', '../src/data/changelog.js', '../src/data/banks.js', '../src/ui/changelog.js',
  '../src/data/simulation.js', '../src/ui/dom.js', '../src/ui/shell.js', '../src/ui/i18n.js', '../src/ui/awb.js', '../src/ui/notify.js', '../src/ui/qr-scanner.js',
  '../src/ui/views/common.js', '../src/ui/views/print.js', '../src/ui/views/dashboard.js',
  '../src/ui/views/inventory.js', '../src/ui/views/movements.js', '../src/ui/views/transfers.js', '../src/ui/views/purchasing.js',
  '../src/ui/views/sales.js', '../src/ui/views/payments.js', '../src/ui/views/payment-statement.js', '../src/ui/views/payment-proof.js', '../src/ui/views/map-embed.js', '../src/ui/views/inventory-shared.js', '../src/ui/views/inventory-modals.js', '../src/ui/views/projects.js', '../src/ui/views/customers.js',
  '../src/ui/views/suppliers.js', '../src/ui/labels.js', '../src/ui/views/pagination.js',
  '../src/ui/views/opname.js', '../src/ui/views/reports.js', '../src/ui/views/master.js', '../src/ui/views/master-ops.js', '../src/style-runtime.js',
  '../src/ui/views/simulation.js', '../src/ui/views/login.js', '../src/ui/views/unlock.js',
  '../src/ui/views/tasks.js', '../src/ui/views/samples.js',
  '../src/ui/views/orders.js', '../src/ui/views/settings.js',
  '../src/ui/views/production.js', '../src/ui/views/deliveries.js', '../src/ui/views/delivery-print.js', '../src/ui/views/catalog.js', '../src/ui/views/guide.js',
  '../src/ui/views/scan.js',
];

let failed = 0;
for (const path of modules) {
  try {
    await import(path);
    console.log('ok  ', path);
  } catch (err) {
    failed += 1;
    console.error('FAIL', path, '\n', err);
  }
}
if (failed) {
  console.error(`\n${failed} modul gagal dimuat.`);
  process.exit(1);
}
console.log(`\n${modules.length} modul dimuat tanpa error.`);
