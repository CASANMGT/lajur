/** Shared customer/supplier statement print layout (used by payments and sales). */
import { esc } from '../dom.js';
import { todayJakarta } from '../../domain/core.js';

export function statementFrame({ title, subtitle, partyName, metaRows, columns, rows, totals, payments }) {
  return `<div style="font-family:Inter,'Segoe UI',system-ui,sans-serif;color:#172b3a">
    <div style="display:flex;justify-content:space-between;border-bottom:2px solid #cfc6b6;padding-bottom:10px;margin-bottom:14px">
      <div><div style="font-weight:800;font-size:20px;letter-spacing:-.03em">lavishome</div><div style="font-size:10px;color:#62727c">${esc(title)}</div></div>
      <div style="text-align:right;font-size:10px;color:#62727c">Dicetak ${esc(todayJakarta())}<br>${esc(subtitle)}</div>
    </div>
    <div style="margin-bottom:12px"><strong style="font-size:15px">${esc(partyName)}</strong><div style="font-size:11px;color:#62727c">${metaRows.map((r) => esc(r)).join(' · ')}</div></div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr>${columns.map((c) => `<th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((cell, i) => `<td style="padding:5px 4px;border-bottom:1px solid #eee;${i > 2 ? 'text-align:right;white-space:nowrap' : ''}">${esc(cell)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length}" style="padding:10px;color:#62727c">Belum ada dokumen.</td></tr>`}</tbody>
    </table>
    <div style="margin-top:12px;width:280px;margin-left:auto;font-size:12px">
      ${totals.map(([label, value]) => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}
    </div>
    ${payments?.length ? `<h2 style="font-size:13px;margin:18px 0 6px">Riwayat pembayaran</h2><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Tanggal</th><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Dokumen</th><th style="text-align:left;border-bottom:1px solid #cfc6b6;padding:6px 4px">Metode</th><th style="text-align:right;border-bottom:1px solid #cfc6b6;padding:6px 4px">Nominal</th></tr></thead><tbody>${payments.map((p) => `<tr><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.date)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.doc)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee">${esc(p.method)}</td><td style="padding:5px 4px;border-bottom:1px solid #eee;text-align:right">${esc(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}
