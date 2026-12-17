/** Shared human-readable labels for enum values rendered in views. */

export const ROLE_LABEL = {
  manager: 'Manajer',
  operator: 'Operator',
  sales: 'Sales',
  driver: 'Driver',
};

export const DEPOSIT_STATUS = {
  open: { label: 'Terbuka', tone: 'warn' },
  partial: { label: 'Sebagian', tone: 'warn' },
  cleared: { label: 'Lunas', tone: 'ok' },
  refunded: { label: 'Direfund', tone: 'muted' },
};

export const RETURN_TYPE = {
  customer: 'Pelanggan',
  supplier: 'Pemasok',
};

export const RETURN_STATUS = {
  posted: { label: 'Diposting', tone: 'ok' },
  draft: { label: 'Draf', tone: 'muted' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
};

const AUDIT_ACTIONS = {
  buat_po_internal: 'Buat PO internal',
  terima_deposit: 'Terima deposit',
  alokasi_deposit: 'Alokasi deposit',
  refund_deposit: 'Refund deposit',
  kirim_sample: 'Kirim sample',
  konversi_sample: 'Konversi sample',
  nonaktifkan_pemasok: 'Nonaktifkan pemasok',
  aktifkan_pemasok: 'Aktifkan pemasok',
};

/** Convert snake_case audit codes into readable labels, keeping unknown codes safe. */
export function auditActionLabel(action) {
  const raw = String(action ?? '').trim();
  if (!raw) return '—';
  if (AUDIT_ACTIONS[raw]) return AUDIT_ACTIONS[raw];
  const text = raw.replace(/[_.-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
