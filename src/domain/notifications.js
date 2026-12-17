/** Notification helpers: payment reminders and WhatsApp message composer. */

import { byId, daysBetween, todayJakarta } from './core.js';
import { invoiceOutstanding } from './sales.js';

export const PAYMENT_REMINDER = {
  h3: { label: 'H-3 jatuh tempo', tone: 'info' },
  due: { label: 'Jatuh tempo hari ini', tone: 'warn' },
  overdue7: { label: 'Lewat jatuh tempo', tone: 'danger' },
};

/** Customer invoices that need a payment reminder on the given date. */
export function paymentReminders(db, { today = todayJakarta() } = {}) {
  const rows = [];
  for (const invoice of db.invoices ?? []) {
    if (invoice.status !== 'posted') continue;
    const outstanding = invoiceOutstanding(invoice);
    if (outstanding <= 0) continue;
    const daysLeft = daysBetween(today, invoice.dueDate);
    const overdue = Math.max(0, -daysLeft);
    let stage = null;
    let label = '';
    let tone = 'muted';
    if (daysLeft === 3) {
      stage = 'h3';
      label = PAYMENT_REMINDER.h3.label;
      tone = PAYMENT_REMINDER.h3.tone;
    } else if (daysLeft === 0) {
      stage = 'due';
      label = PAYMENT_REMINDER.due.label;
      tone = PAYMENT_REMINDER.due.tone;
    } else if (daysLeft < 0 && overdue > 0 && overdue % 7 === 0) {
      stage = 'overdue7';
      label = `Lewat ${overdue} hari`;
      tone = PAYMENT_REMINDER.overdue7.tone;
    }
    const customer = byId(db.customers, invoice.customerId);
    rows.push({
      invoice,
      customer,
      outstanding,
      daysLeft,
      overdue,
      stage,
      due: Boolean(stage),
      label,
      tone,
    });
  }
  return rows.sort((a, b) => Number(b.due) - Number(a.due)
    || String(a.invoice.dueDate ?? '').localeCompare(String(b.invoice.dueDate ?? ''))
    || String(a.invoice.id).localeCompare(String(b.invoice.id)));
}

export function normalizeWhatsapp(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

export function buildPaymentReminderMessage(db, invoice, customer = null) {
  const c = customer ?? byId(db.customers, invoice.customerId);
  const company = (db.companies ?? []).find((row) => row.id === (invoice.companyId ?? 'co-jkt'));
  const outstanding = invoiceOutstanding(invoice);
  const lines = [
    `Halo ${c?.name ?? invoice.customerName},`,
    '',
    `Kami mengingatkan tagihan faktur ${invoice.id} sebesar Rp ${Number(outstanding || 0).toLocaleString('id-ID')} dengan jatuh tempo ${invoice.dueDate}.`,
    'Mohon segera melakukan pembayaran. Jika sudah transfer, silakan kirim bukti pembayaran.',
    '',
    `Terima kasih,`,
    company?.name ?? db.meta?.company ?? 'Lavishome',
  ];
  return lines.join('\n');
}

export function whatsappReminderUrl(phone, message) {
  const number = normalizeWhatsapp(phone);
  if (!number) return '';
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
