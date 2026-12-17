/** Turn a supplier Excel/CSV sheet into a supplier import plan. */

import { assert, isoNow } from './core.js';
import { saveSupplier } from './purchasing.js';

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const upper = (value) => clean(value).toUpperCase();

function textCell(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value);
  return clean(value);
}

export function parseSupplierNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  let text = String(value).trim().replace(/[^\d.,-]/g, '');
  if (!text) return fallback;
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.')
      ? text.replace(/\./g, '').replace(',', '.')
      : text.replace(/,/g, '');
  } else if (text.includes(',')) {
    text = /,\d{1,2}$/.test(text) ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if ((text.match(/\./g) ?? []).length > 1) {
    text = text.replace(/\./g, '');
  }
  const num = Number(text);
  return Number.isFinite(num) ? num : fallback;
}

function autoSupplierCode(name, used) {
  let base = String(name ?? '')
    .replace(/^(PT|CV|UD|PD|FA|TBK)\.?\s+/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (base.length < 2) base = 'SUP';
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 6)}${counter}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

const SUPPLIER_TYPE_MAP = {
  PT: 'pt',
  CV: 'cv',
  UD: 'ud',
  PERORANGAN: 'perorangan',
  INDIVIDU: 'perorangan',
  LAINNYA: 'lainnya',
  OTHER: 'lainnya',
};

export function buildSupplierPlanFromRows(rows, {
  date, source = 'Upload Excel', key = null, existingCodes = [],
} = {}) {
  assert(Array.isArray(rows) && rows.length > 1, 'EMPTY_EXCEL', 'File tidak memiliki baris data.');
  const cleanDate = String(date ?? '').trim();
  assert(/^\d{4}-\d{2}-\d{2}$/.test(cleanDate), 'INVALID_DATE', 'Tanggal import harus YYYY-MM-DD.');

  const normalizeHeader = (row) => (row ?? []).map((value) => clean(value).toUpperCase().replace(/[_./]+/g, ' ').replace(/\s+/g, ' '));
  let headerIndex = -1;
  let header = [];
  for (let index = 0; index < Math.min(15, rows.length); index += 1) {
    const cells = normalizeHeader(rows[index]);
    const hasSupplierHeader = cells.some((cell) => (
      cell.includes('NAMA SUPPLIER')
      || cell.includes('NAMA PEMASOK')
      || cell === 'KODE SUPPLIER'
      || cell === 'KODE PEMASOK'
      || cell.includes('NAMA PERUSAHAAN')
    ));
    if (hasSupplierHeader) {
      headerIndex = index;
      header = cells;
      break;
    }
  }
  assert(headerIndex >= 0, 'INVALID_EXCEL', 'Header supplier tidak ditemukan. Gunakan kolom NAMA SUPPLIER atau KODE SUPPLIER.');

  const col = (...aliases) => {
    for (const alias of aliases) {
      const found = header.findIndex((value) => value === alias);
      if (found >= 0) return found;
    }
    for (const alias of aliases) {
      if (alias.length < 5) continue;
      const found = header.findIndex((value) => value.includes(alias));
      if (found >= 0) return found;
    }
    return -1;
  };

  const codeIndex = col('KODE SUPPLIER', 'KODE PEMASOK', 'KODE');
  const nameIndex = col('NAMA SUPPLIER', 'NAMA PEMASOK', 'NAMA PERUSAHAAN', 'NAMA');
  const typeIndex = col('TIPE', 'BADAN USAHA', 'SUPPLIER TYPE');
  const categoryIndex = col('KATEGORI', 'CATEGORY');
  const statusIndex = col('STATUS', 'STATUS SUPPLIER', 'STATUS AKTIF');
  const originIndex = col('ASAL', 'ORIGIN');
  const countryIndex = col('NEGARA', 'COUNTRY');
  const currencyIndex = col('MATA UANG', 'CURRENCY');
  const fxIndex = col('KURS', 'FX RATE', 'FX');
  const termsIndex = col('TERMIN', 'TOP', 'TERMS');
  const leadIndex = col('LEAD TIME', 'LEADTIME', 'LEAD');
  const buyerIndex = col('BUYER PIC', 'PIC PEMBELIAN', 'PIC BELI');
  const contactIndex = col('KONTAK PERSON', 'KONTAK UTAMA', 'NAMA KONTAK', 'KONTAK');
  const contactRoleIndex = col('JABATAN', 'ROLE');
  const phoneIndex = col('NO TELP', 'NO TELEPON', 'TELEPON', 'TELP', 'PHONE');
  const emailIndex = col('EMAIL', 'E-MAIL');
  const addressIndex = col('ALAMAT', 'ADDRESS');
  const cityIndex = col('KOTA', 'CITY');
  const provinceIndex = col('PROVINSI', 'PROVINCE');
  const postalIndex = col('KODE POS', 'POSTAL');
  const npwpIndex = col('NPWP');
  const nibIndex = col('NIB');
  const pkpIndex = col('PKP');
  const bankIndex = col('BANK UTAMA', 'NAMA BANK', 'BANK');
  const accountNumberIndex = col('NO REKENING', 'NOMOR REKENING', 'REKENING');
  const accountHolderIndex = col('ATAS NAMA', 'NAMA PEMILIK');
  const incotermIndex = col('INCOTERM');
  const portIndex = col('PELABUHAN', 'PORT');
  const notesIndex = col('CATATAN', 'NOTES');
  const activeIndex = col('AKTIF', 'ACTIVE');
  assert(nameIndex >= 0, 'INVALID_EXCEL', 'Kolom NAMA SUPPLIER wajib ada.');

  const used = new Set(existingCodes.map((code) => String(code ?? '').trim().toUpperCase()).filter(Boolean));
  const suppliers = [];
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    const name = clean(row[nameIndex]);
    if (!name) continue;

    let code = upper(row[codeIndex]);
    if (!code) code = autoSupplierCode(name, used);
    else used.add(code);

    const originRaw = upper(row[originIndex]);
    const countryRaw = clean(row[countryIndex]);
    const origin = /IMPOR|IMPORT|LUAR/.test(originRaw)
      ? 'import'
      : (!originRaw && countryRaw && !['ID', 'INDONESIA', 'IDN'].includes(countryRaw.toUpperCase()) ? 'import' : 'local');

    const currencyRaw = upper(row[currencyIndex]);
    const currency = /CNY|YUAN|RMB/.test(currencyRaw)
      ? 'CNY'
      : /USD|DOLLAR/.test(currencyRaw)
        ? 'USD'
        : /IDR|\bRP\b/.test(currencyRaw)
          ? 'IDR'
          : (origin === 'import' ? 'CNY' : 'IDR');
    const fxRate = currency === 'IDR' ? 1 : (parseSupplierNumber(row[fxIndex], 0) || 1);

    const statusRaw = upper(row[statusIndex]);
    const activeRaw = upper(row[activeIndex]);
    const inactive = ['NONAKTIF', 'INACTIVE', 'TIDAK AKTIF', '0', 'FALSE', 'N', 'NO', 'TIDAK'].includes(statusRaw)
      || ['0', 'FALSE', 'N', 'NO', 'TIDAK'].includes(activeRaw);
    const supplierType = SUPPLIER_TYPE_MAP[upper(row[typeIndex])] ?? null;
    const contactName = clean(row[contactIndex]);
    const phone = textCell(row[phoneIndex]);
    const email = clean(row[emailIndex]);
    const contactRole = clean(row[contactRoleIndex]) || 'PIC Utama';

    const contacts = (contactName || phone || email)
      ? [{ name: contactName, role: contactRole, phone, email, primary: true }]
      : [];
    const bankName = clean(row[bankIndex]);
    const accountNumber = textCell(row[accountNumberIndex]);
    const accountHolder = clean(row[accountHolderIndex]);
    const banks = (bankName && accountNumber)
      ? [{ bankName, accountNumber, accountHolder, branch: '', currency, primary: true }]
      : [];

    const pkpRaw = upper(row[pkpIndex]);
    suppliers.push({
      row: index + 1,
      code,
      name,
      supplierType,
      category: clean(row[categoryIndex]) || 'Lainnya',
      status: inactive ? 'inactive' : 'active',
      origin,
      country: countryRaw || (origin === 'import' ? 'CN' : 'ID'),
      currency,
      fxRate,
      termsDays: Math.max(0, Math.round(parseSupplierNumber(row[termsIndex], 30))),
      leadTimeDays: Math.max(0, Math.round(parseSupplierNumber(row[leadIndex], origin === 'import' ? 40 : 7))),
      buyerPic: clean(row[buyerIndex]),
      contactName,
      contactRole,
      phone,
      email,
      address: clean(row[addressIndex]),
      city: clean(row[cityIndex]),
      province: clean(row[provinceIndex]),
      postalCode: textCell(row[postalIndex]),
      npwp: clean(row[npwpIndex]),
      nib: clean(row[nibIndex]),
      isPkp: ['YA', 'YES', 'Y', '1', 'TRUE', 'PKP'].includes(pkpRaw),
      incoterm: clean(row[incotermIndex]),
      port: clean(row[portIndex]),
      notes: clean(row[notesIndex]),
      contacts,
      banks,
    });
  }
  assert(suppliers.length, 'EMPTY_EXCEL', 'Tidak ada supplier yang dapat dibaca.');
  return {
    key: key ?? `suppliers-${cleanDate}`,
    source,
    date: cleanDate,
    suppliers,
  };
}

export function importSupplierPlan(db, { plan, user } = {}) {
  assert(plan?.key && Array.isArray(plan.suppliers), 'INVALID_SUPPLIER_PLAN', 'Rencana supplier tidak valid.');
  let created = 0;
  let skipped = 0;
  for (const item of plan.suppliers) {
    const name = clean(item.name);
    const code = upper(item.code);
    if (!name) {
      skipped += 1;
      continue;
    }
    const duplicate = (db.suppliers ?? []).some((supplier) => (
      String(supplier.name ?? '').trim().toLowerCase() === name.toLowerCase()
      || (code && String(supplier.code ?? '').trim().toUpperCase() === code)
    ));
    if (duplicate) {
      skipped += 1;
      continue;
    }
    let uniqueCode = code;
    if (!uniqueCode) {
      const used = new Set((db.suppliers ?? []).map((supplier) => String(supplier.code ?? '').toUpperCase()));
      uniqueCode = autoSupplierCode(name, used);
    }
    const saved = saveSupplier(db, {
      code: uniqueCode,
      name,
      contact: item.contactName ?? '',
      phone: item.phone ?? '',
      email: item.email ?? '',
      address: item.address ?? '',
      city: item.city ?? '',
      province: item.province ?? '',
      postalCode: item.postalCode ?? '',
      country: item.country ?? (item.origin === 'import' ? 'CN' : 'ID'),
      origin: item.origin ?? 'local',
      currency: item.currency ?? 'IDR',
      fxRate: item.fxRate ?? 1,
      incoterm: item.incoterm ?? '',
      port: item.port ?? '',
      termsDays: item.termsDays ?? 30,
      leadTimeDays: item.leadTimeDays ?? 7,
      notes: item.notes ?? '',
      status: item.status === 'inactive' ? 'inactive' : 'active',
      supplierType: item.supplierType ?? null,
      category: item.category ?? '',
      npwp: item.npwp ?? '',
      nib: item.nib ?? '',
      isPkp: item.isPkp === true,
      buyerPic: item.buyerPic ?? '',
      contacts: item.contacts ?? [],
      banks: item.banks ?? [],
      user,
    });
    saved.importSource = plan.source;
    saved.importKey = plan.key;
    saved.importedAt = isoNow();
    created += 1;
  }
  return { key: plan.key, date: plan.date, source: plan.source, created, skipped };
}
