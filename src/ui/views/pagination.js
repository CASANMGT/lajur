/** Shared pagination helpers for list views. */
import { esc } from '../dom.js';

export function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current, current - 1, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((n) => pages.add(n));
  if (current >= total - 2) [total - 1, total - 2, total - 3].forEach((n) => pages.add(n));
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out = [];
  let previous = 0;
  for (const n of sorted) {
    if (previous && n - previous > 1) out.push('gap');
    out.push(n);
    previous = n;
  }
  return out;
}

export function pagerHtml(data, { dataAttr, navLabel = 'Navigasi halaman' } = {}) {
  const info = `Menampilkan ${data.start.toLocaleString('id-ID')}–${data.end.toLocaleString('id-ID')} dari ${data.total.toLocaleString('id-ID')} data`;
  if (data.totalPages <= 1) return `<div class="cust-pagination"><span class="xs muted">${info}</span></div>`;
  const pages = pageNumbers(data.page, data.totalPages).map((item) => (
    item === 'gap'
      ? '<span class="pager-gap" aria-hidden="true">…</span>'
      : `<button class="pager-btn ${item === data.page ? 'active' : ''}" type="button" ${dataAttr}="${item}" ${item === data.page ? 'aria-current="page"' : ''} aria-label="Halaman ${item}">${item}</button>`
  )).join('');
  return `<div class="cust-pagination">
    <span class="xs muted">${info}</span>
    <div class="pager" aria-label="${esc(navLabel)}">
      <button class="pager-btn" type="button" ${dataAttr}="${data.page - 1}" ${data.page === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">‹</button>
      ${pages}
      <button class="pager-btn" type="button" ${dataAttr}="${data.page + 1}" ${data.page === data.totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">›</button>
    </div>
  </div>`;
}
