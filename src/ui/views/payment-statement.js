/** Shared customer/supplier statement print layout (used by payments and sales). */
import { esc } from '../dom.js';
import { todayJakarta } from '../../domain/core.js';

export function statementFrame({ title, subtitle, partyName, metaRows, columns, rows, totals, payments }) {
  return `<div class="u-5dbfb81e">
    <div class="u-fa1a0bd5">
      <div><div class="u-cbd789de">lavishome</div><div class="u-8b832f9a">${esc(title)}</div></div>
      <div class="u-7bf80637">Dicetak ${esc(todayJakarta())}<br>${esc(subtitle)}</div>
    </div>
    <div class="u-da12f285"><strong class="u-de00808e">${esc(partyName)}</strong><div class="u-c9d3c1b3">${metaRows.map((r) => esc(r)).join(' · ')}</div></div>
    <table class="u-a2a61f81">
      <thead><tr>${columns.map((c) => `<th class="u-dd6e88d6">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((cell, i) => `<td data-dyn-style="padding:5px 4px;border-bottom:1px solid #eee;${i > 2 ? 'text-align:right;white-space:nowrap' : ''}">${esc(cell)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length}" class="u-13573900">Belum ada dokumen.</td></tr>`}</tbody>
    </table>
    <div class="u-49788956">
      ${totals.map(([label, value]) => `<div class="u-160277d1"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}
    </div>
    ${payments?.length ? `<h2 class="u-5065041a">Riwayat pembayaran</h2><table class="u-a2a61f81"><thead><tr><th class="u-dd6e88d6">Tanggal</th><th class="u-dd6e88d6">Dokumen</th><th class="u-dd6e88d6">Metode</th><th class="u-6cc216b5">Nominal</th></tr></thead><tbody>${payments.map((p) => `<tr><td class="u-307993e4">${esc(p.date)}</td><td class="u-307993e4">${esc(p.doc)}</td><td class="u-307993e4">${esc(p.method)}</td><td class="u-00bfde3f">${esc(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}
