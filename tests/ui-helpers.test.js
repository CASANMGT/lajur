import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLE_LABEL, DEPOSIT_STATUS, RETURN_STATUS, auditActionLabel } from '../src/ui/labels.js';
import { pageNumbers, pagerHtml } from '../src/ui/views/pagination.js';

test('enum label maps and audit action labels are human-readable', () => {
  assert.equal(ROLE_LABEL.manager, 'Manajer');
  assert.equal(DEPOSIT_STATUS.open.label, 'Terbuka');
  assert.equal(RETURN_STATUS.posted.label, 'Diposting');
  assert.equal(auditActionLabel('terima_deposit'), 'Terima deposit');
  assert.equal(auditActionLabel('buat_invoice'), 'Buat invoice');
  assert.equal(auditActionLabel(''), '—');
});

test('shared pagination renders page numbers, gaps and data attributes', () => {
  assert.deepEqual(pageNumbers(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageNumbers(5, 10), [1, 'gap', 4, 5, 6, 'gap', 10]);
  const html = pagerHtml({
    page: 2,
    totalPages: 4,
    start: 11,
    end: 20,
    total: 40,
  }, { dataAttr: 'data-cust-page', navLabel: 'Navigasi halaman customer' });
  assert.match(html, /data-cust-page="1"/);
  assert.match(html, /data-cust-page="2"[^>]*aria-current="page"/);
  assert.match(html, /data-cust-page="3"/);
  assert.match(html, /aria-label="Navigasi halaman customer"/);
  assert.match(html, /Menampilkan 11–20 dari 40 data/);
});
