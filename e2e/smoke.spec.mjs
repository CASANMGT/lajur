import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function loginManager(page) {
  await page.goto('/');
  await page.locator('[data-user="u-mgr"]').click();
  await page.locator('#login-pin').fill('2468');
  await page.locator('.auth-form button[type="submit"]').click();
  await expect(page.locator('h1')).toBeVisible();
}

test.describe('Lavishome smoke + accessibility', () => {
  test('manager can login, navigate key pages and keep sidebars usable', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await loginManager(page);
    await expect(page.locator('.version-link')).toContainText('v2.');
    await expect(page.locator('[data-product-search], [data-cloud-panel], .kpi-strip').first()).toBeVisible();

    await page.goto('/#/master?tab=produk');
    await expect(page.locator('h1')).toContainText('Produk & Varian');
    await expect(page.locator('.master-tabs')).toHaveCount(0);
    await expect(page.locator('.prod-cat-tabs .prod-cat-tab')).toHaveCount(3);
    await expect(page.locator('[data-product-card]').first()).toBeVisible();

    await page.goto('/#/penjualan');
    await expect(page.locator('h1')).toContainText('Daftar penjualan');
    await page.goto('/#/pembayaran');
    await expect(page.locator('.pay-switch')).toBeVisible();
    // Laporan is an advanced-mode view; switch mode as manager first.
    await page.locator('[data-action="toggle-mode"]').click();
    await page.goto('/#/laporan?tab=keuangan');
    await expect(page.locator('h1')).toContainText('Laporan');

    expect(errors).toEqual([]);
  });

  test('language toggle switches html lang and back', async ({ page }) => {
    await loginManager(page);
    await page.locator('[data-action="toggle-lang"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.locator('[data-action="toggle-lang"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
  });

  test('IndexedDB hydrates the dataset when localStorage is unavailable', async ({ page }) => {
    await loginManager(page);
    await page.locator('[data-action="toggle-mode"]').click();
    await expect(page.locator('.version-link')).toContainText('Mode Lanjutan');
    await page.waitForTimeout(700);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('.version-link')).toContainText('Mode Lanjutan');
  });

  test('mobile viewport has no page-level horizontal overflow', async ({ page }) => {
    await loginManager(page);
    await page.locator('[data-action="toggle-mode"]').click();
    await page.setViewportSize({ width: 360, height: 740 });
    for (const hash of ['#/ringkasan', '#/master?tab=produk', '#/penjualan', '#/pembayaran', '#/stok', '#/buku-sample', '#/laporan?tab=keuangan', '#/opname']) {
      await page.goto(`/${hash}`);
      await expect(page.locator('h1')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow on ${hash}`).toBeLessThanOrEqual(8);
    }
  });

  test('mobile tables without dedicated cards stack into readable cards', async ({ page }) => {
    await loginManager(page);
    await page.locator('[data-action="toggle-mode"]').click();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/#/laporan?tab=keuangan');
    const stacked = page.locator('table.data.stack-mobile').first();
    await expect(stacked).toBeVisible();
    await expect(stacked.locator('tbody td[data-label]').first()).toBeVisible();
    const labels = await stacked.locator('tbody td[data-label]').evaluateAll((cells) => [...new Set(cells.map((c) => c.getAttribute('data-label')))]);
    expect(labels.length).toBeGreaterThan(1);
  });

  test('local encryption locks dataset at rest and unlocks with passphrase', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/pengaturan?tab=data');
    await page.locator('[data-act="enable-lock"]').click();
    await expect(page.locator('.modal')).toContainText('Aktifkan enkripsi lokal');
    await page.locator('input[name="passphrase"]').fill('rahasia-lokal-123');
    await page.locator('input[name="repeat"]').fill('rahasia-lokal-123');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('[data-act="disable-lock"]')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('lajur.v2.main') || '{}').__enc ?? null)).toBe(1);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lajur.v2.main') || '{}'));
    expect(JSON.stringify(stored)).not.toContain('customers');

    await page.reload();
    await expect(page.locator('h2')).toContainText('Masukkan passphrase lokal');
    await page.locator('#unlock-passphrase').fill('passphrase-salah');
    await page.locator('[data-unlock-submit]').click();
    await expect(page.locator('#unlock-error')).toContainText('Passphrase salah');
    await page.locator('#unlock-passphrase').fill('rahasia-lokal-123');
    await page.locator('[data-unlock-submit]').click();
    await expect(page.locator('h1')).toBeVisible();

    await page.goto('/#/pengaturan?tab=data');
    await expect(page.locator('[data-act="disable-lock"]')).toBeVisible();
    await page.locator('[data-act="disable-lock"]').click();
    await expect(page.locator('.modal')).toContainText('Matikan enkripsi lokal');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('[data-act="enable-lock"]')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('lajur.v2.main') || '{}').__enc ?? null)).toBeNull();
    const plain = await page.evaluate(() => JSON.parse(localStorage.getItem('lajur.v2.main') || '{}'));
    expect(plain.meta?.version).toBe(26);
  });

  test('print popup and dynamic styles work under strict CSP', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginManager(page);
    const cspErrors = [];
    page.on('popup', (popup) => {
      popup.on('console', (msg) => {
        if (/content security policy|refused/i.test(msg.text())) cspErrors.push(msg.text());
      });
    });
    await expect(page.locator('.bar i').first()).toHaveAttribute('style', /height/);
    expect(await page.locator('[data-dyn-style]').count()).toBe(0);

    await page.goto('/#/penjualan/INV-0003');
    await expect(page.locator('h1')).toBeVisible();
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('[data-act="print"]').click(),
    ]);
    await popup.waitForSelector('.doc-head');
    await popup.waitForFunction(() => getComputedStyle(document.querySelector('.pdf-toolbar')).position === 'fixed');
    const styles = await popup.evaluate(() => ({
      toolbarBg: getComputedStyle(document.querySelector('.pdf-toolbar')).backgroundColor,
      h1Size: getComputedStyle(document.querySelector('h1')).fontSize,
      adopted: document.adoptedStyleSheets?.length ?? 0,
    }));
    expect(styles.toolbarBg).toBe('rgb(23, 43, 58)');
    expect(styles.h1Size).toBe('18px');
    expect(styles.adopted).toBeGreaterThanOrEqual(1);
    expect(cspErrors).toEqual([]);
    await popup.close();
  });

  test('product creation creates collection and variant locks parent with auto code', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/master?tab=produk');
    await expect(page.locator('h1')).toContainText('Produk & Varian');
    await expect(page.locator('.prod-cat-tabs')).toBeVisible();
    await expect(page.locator('.prod-list-table > thead')).toContainText('Produk');
    await expect(page.locator('.prod-list-table > thead')).toContainText('Kode Produk');
    await expect(page.locator('.prod-list-table > thead')).toContainText('Kategori');
    await expect(page.locator('.prod-list-table > thead')).toContainText('Jumlah Varian');
    await expect(page.locator('.prod-list-table > thead')).toContainText('Status');
    await expect(page.locator('[data-prod-group="buku-sample"]')).toHaveCount(0);
    await expect(page.locator('.page-head')).not.toContainText('Buku Sample');
    await page.locator('[data-prod-group="lainnya"]').click();
    await expect(page.locator('[data-product-count]')).toContainText('Menampilkan 0 dari');
    await page.locator('[data-prod-group="all"]').click();
    const cardsBefore = await page.locator('[data-product-card]').count();

    await page.locator('[data-act="new-product"]').click();
    await expect(page.locator('.modal')).toContainText('Informasi Produk');
    await expect(page.locator('.modal')).toContainText('Tambah Produk');
    await expect(page.locator('.modal input[name="code"]')).toHaveAttribute('readonly', '');
    await page.locator('.modal input[name="name"]').fill('Alpha');
    await expect(page.locator('.modal input[name="code"]')).toHaveValue('ALPHA');
    await page.locator('.modal select[name="categoryId"]').selectOption('cat-blackout');
    await expect(page.locator('.modal input[name="clothType"]')).toHaveValue('Blackout');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.toast', { hasText: 'dibuat' })).toBeVisible();
    await expect(page.locator('[data-product-card]')).toHaveCount(cardsBefore + 1);

    const card = page.locator('[data-product-card]', { hasText: 'Alpha' }).first();
    await expect(card).toBeVisible();
    await card.locator('[data-add-variant]').click();
    await expect(page.locator('.modal')).toContainText('Tambah Varian');
    await expect(page.locator('.modal')).toContainText('Produk Induk');
    await expect(page.locator('.modal')).toContainText('Terkunci');
    await expect(page.locator('.modal select[name="productId"]')).toHaveCount(0);
    const codeInput = page.locator('.modal input[name="code"]');
    await expect(codeInput).toHaveValue('ALPHA-A');
    await expect(codeInput).toHaveAttribute('readonly', '');
    await page.locator('.modal input[name="colourName"]').fill('Alpha 1');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.toast', { hasText: 'Varian dibuat' })).toBeVisible();
    await expect(card.locator('[data-product-detail]')).toBeHidden();
    await card.locator('[data-toggle-product-row]').click();
    await expect(card.locator('[data-product-detail]')).toBeVisible();
    await expect(card.locator('[data-product-detail]')).toContainText('ALPHA-A');
  });

  test('Buku Sample workspace consolidates stock, kit books and legacy redirects', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/buku-sample');
    await expect(page.locator('h1')).toHaveText('Buku Sample');
    await expect(page.locator('.page-actions')).toContainText('Buat Buku Sample');
    await expect(page.locator('.page-actions')).toContainText('Tambah Stok');
    await expect(page.locator('.page-actions')).not.toContainText('Tambah Produk');
    await expect(page.locator('[data-sample-tab]')).toHaveCount(4);
    await expect(page.locator('.sample-catalog-card')).toContainText('Luna');
    await expect(page.locator('.sample-catalog-card')).toContainText('2 varian');
    await expect(page.locator('.sample-catalog-card')).toContainText('Showroom Jakarta');
    await page.locator('[data-sample-search]').fill('Nova');
    await expect(page.locator('[data-sample-count]')).toContainText('Menampilkan 1 dari 2');
    await page.locator('[data-sample-search]').fill('');
    await expect(page.locator('[data-sample-count]')).toContainText('Menampilkan 2 dari 2');
    await page.locator('[data-stock-filter="restock"]').click();
    await expect(page.locator('[data-sample-count]')).toContainText('Menampilkan 1 dari 2');
    await page.locator('[data-stock-filter="all"]').click();

    // Legacy Buku Sample locations now point to the single workspace.
    await page.goto('/#/penjualan?tab=sampel');
    await expect(page).toHaveURL(/#\/buku-sample$/);
    await expect(page.locator('h1')).toHaveText('Buku Sample');
    await page.goto('/#/master?tab=sampel');
    await expect(page).toHaveURL(/#\/buku-sample$/);
    await page.goto('/#/stok?tab=sample');
    await expect(page).toHaveURL(/#\/buku-sample$/);
    await page.goto('/#/penjualan');
    await expect(page.locator('[data-sales-tab="sample"]')).toHaveCount(0);

    // Tambah Stok from the row prefills the collection and adds stock.
    await page.goto('/#/buku-sample');
    await page.locator('[data-add-stock="col-luna"]').first().click();
    await expect(page.locator('.modal')).toContainText('Tambah Stok Buku Sample');
    await expect(page.locator('.modal select[name="collection"]')).toHaveValue('col-luna');
    await page.locator('.modal input[name="qty"]').fill('2');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.toast', { hasText: 'Stok buku sample Luna ditambah 2 pcs' })).toBeVisible();

    // Detail drawer shows variant/SKU, stock locations and history.
    await page.locator('[data-sample-detail="col-luna"]').first().click();
    await expect(page.locator('.drawer')).toContainText('Varian & produk');
    await expect(page.locator('.drawer')).toContainText('Luna-01');
    await expect(page.locator('.drawer')).toContainText('Showroom Jakarta');
    await page.locator('.drawer-foot button[type="submit"]').click();

    // Build a multi-collection customer sample book from available stock.
    await page.locator('.page-actions [data-act="new-sample-book"]').click();
    await expect(page.locator('.modal')).toContainText('Buat Buku Sample');
    await expect(page.locator('.modal input[name="name"]')).not.toHaveValue('');
    await page.locator('.modal input[name="name"]').fill('Buku Sample E2E');
    await page.locator('.modal input[name="items"]').first().check();
    await expect(page.locator('[data-book-summary]')).toContainText('1 koleksi dipilih');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.toast', { hasText: 'Buku sample SB-' })).toBeVisible();
    await expect(page.locator('h1')).toHaveText('Buku Sample');
    await expect(page.locator('[data-sample-tab="pelanggan"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.sample-section-card').first()).toContainText('Buku Sample E2E');
    await expect(page.locator('.sample-section-card').first()).toContainText('Siap diberikan');

    // Mark the book as given and verify status changes.
    await page.locator('[data-give-book]').first().click();
    await expect(page.locator('.modal')).toContainText('Tandai Buku Sample E2E diberikan');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.toast', { hasText: 'ditandai sudah diberikan' })).toBeVisible();
    await expect(page.locator('.sample-section-card').first()).toContainText('Sudah diberikan');
  });

  test('maps loads on demand and stays off Google until requested', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/pelanggan/CUS-0002');
    await expect(page.locator('h1')).toContainText('Sari Wijaya');
    await expect(page.locator('[data-map-placeholder]')).toBeVisible();
    await expect(page.locator('iframe.map-iframe')).toHaveCount(0);
    await page.locator('[data-map-load]').click();
    const frame = page.locator('iframe.map-iframe');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('src', /google\.com\/maps\?q=/);
    await expect(page.locator('[data-map-placeholder]')).toBeHidden();
  });

  test('inline customer filters and stock action modals work after splitting', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/pelanggan');
    await expect(page.locator('h1')).toContainText('Master Customer');
    await expect(page.locator('#cust-filter-status')).toBeVisible();
    await page.locator('#cust-filter-status').selectOption('inactive');
    await page.waitForTimeout(150);
    await expect(page.locator('#cust-filter-count')).toContainText('filter aktif');
    await page.locator('[data-act="reset-customer-filter"]').click();
    await expect(page.locator('#cust-filter-count')).toBeHidden();

    await page.goto('/#/stok');
    await page.locator('[data-act="add-stock"]').click();
    await expect(page.locator('.modal')).toContainText('Tambah Roll');
    await page.locator('[data-modal-close]').first().click();
    await page.locator('[data-act="stock-more"]').click();
    await page.locator('[data-act="print-tags"]').click();
    await expect(page.locator('.modal')).toContainText('Cetak tag stok A4');
    await page.locator('[data-modal-close]').first().click();
    if (!(await page.locator('[data-stock-more]').isVisible().catch(() => false))) {
      await page.locator('[data-act="stock-more"]').click();
    }
    await page.locator('[data-act="share-stock"]').click();
    await expect(page.locator('.modal')).toContainText('Info stok via WhatsApp');
    await page.locator('[data-modal-close]').first().click();
  });

  test('settings can wipe local device data and log out', async ({ page }) => {
    await loginManager(page);
    await page.goto('/#/pengaturan?tab=data');
    await expect(page.locator('[data-local-privacy]')).toBeVisible();
    await page.evaluate(() => localStorage.setItem('lajur.test.extra', '1'));
    await page.locator('[data-act="wipe-local"]').click();
    await expect(page.locator('.modal')).toContainText('Hapus semua data lokal perangkat');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('.auth-form')).toBeVisible();
    const leftover = await page.evaluate(() => localStorage.getItem('lajur.test.extra'));
    expect(leftover).toBeNull();
    await expect(page.locator('.auth-legal')).toContainText('Mode lokal demo');
  });

  test('critical accessibility violations are absent across key routes', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginManager(page);
    await page.locator('[data-action="toggle-mode"]').click();
    await page.goto('/#/ringkasan');
    await expect(page.locator('h1')).toBeVisible();
    const routes = [
      '#/ringkasan', '#/tugas', '#/produksi', '#/stok', '#/pergerakan', '#/transfer',
      '#/pembelian', '#/pengiriman', '#/penjualan', '#/pembayaran', '#/pesanan', '#/proyek',
      '#/pelanggan', '#/pemasok', '#/buku-sample', '#/sampel', '#/katalog', '#/opname', '#/laporan?tab=keuangan',
      '#/master?tab=produk', '#/pengaturan', '#/panduan', '#/simulasi',
    ];
    for (const hash of routes) {
      await page.goto(`/${hash}`);
      await expect(page.locator('h1')).toBeVisible();
      await page.waitForTimeout(350);
      const results = await new AxeBuilder({ page }).analyze();
      const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
      expect(severe, `serious/critical axe violations on ${hash}: ${severe.map((v) => v.id).join(', ')}`).toEqual([]);
      const landmarks = results.violations.filter((v) => v.id === 'landmark-unique');
      expect(landmarks, `duplicate landmarks on ${hash}`).toEqual([]);
    }
  });
});
